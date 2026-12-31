<?php

namespace Tests\Feature;

use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class AssyaErpWorkflowTest extends TestCase
{
    use RefreshDatabase;

    private function loginAs(string $identifier, string $password = 'AssyaDemo!2026'): string
    {
        $res = $this->postJson('/api/v1/auth/login', [
            'tenantCode' => 'assya-clinic',
            'identifier' => $identifier,
            'password' => $password,
        ]);
        $res->assertOk();
        return $res->json('data.accessToken');
    }

    public function test_jwt_auth_and_rbac_cost_price_masking(): void
    {
        $this->seed(DatabaseSeeder::class);
        $vetToken = $this->loginAs('rina@assya.id');

        // Vet can read products, but costPrice must be masked and cost-reveal must be forbidden
        $listRes = $this->withHeader('Authorization', "Bearer {$vetToken}")
            ->getJson('/api/v1/products');
        $listRes->assertOk();
        $this->assertTrue($listRes->json('data.0.costMasked'));
        $this->assertNull($listRes->json('data.0.costPrice'));

        $productId = $listRes->json('data.0.id');
        $this->withHeader('Authorization', "Bearer {$vetToken}")
            ->postJson("/api/v1/products/{$productId}/cost-reveal")
            ->assertForbidden();

        // Owner can reveal costPrice and it writes an immutable audit log
        $ownerToken = $this->loginAs('admin@assya.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/products/{$productId}/cost-reveal")
            ->assertOk()
            ->assertJsonPath('data.costPrice', 62000);

        $this->assertDatabaseHas('audit_logs', [
            'module_key' => 'INV',
            'action' => 'COST_REVEAL',
            'entity_id' => $productId,
        ]);
    }

    public function test_appointment_conflict_detection_and_checkin_spawns_queue_token(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');

        $locationId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $customerId = DB::table('customers')->value('id');
        $subId = DB::table('customer_sub_accounts')->value('id');
        $serviceId = DB::table('services')->value('id');
        $staffId = DB::table('staff_profiles')->where('first_name', 'Dr. Rina')->value('id');

        $existing = DB::table('appointments')->first();

        // Overlapping booking for the same staff must return 409 SCHEDULING_CONFLICT
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/appointments', [
                'locationId' => $locationId,
                'customerId' => $customerId,
                'subAccountId' => $subId,
                'serviceId' => $serviceId,
                'staffId' => $staffId,
                'startAt' => $existing->start_at,
                'endAt' => $existing->end_at,
            ])
            ->assertStatus(409)
            ->assertJsonPath('error.code', 'SCHEDULING_CONFLICT');

        // Checking in existing appointment auto-issues a WAITING queue token
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->patchJson("/api/v1/appointments/{$existing->id}/status", [
                'status' => 'CHECKED_IN',
            ])
            ->assertOk();

        $this->assertDatabaseHas('queue_tokens', [
            'appointment_id' => $existing->id,
            'status' => 'WAITING',
        ]);
    }

    public function test_restrict_to_own_bookings_policy_enforced_for_staff(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $vetToken = $this->loginAs('rina@assya.id');

        // Add another booking assigned to a different staff (Admin)
        $locationId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $customerId = DB::table('customers')->value('id');
        $serviceId = DB::table('services')->value('id');
        $adminStaffId = DB::table('staff_profiles')->where('first_name', 'Assya')->value('id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/appointments', [
                'locationId' => $locationId,
                'customerId' => $customerId,
                'serviceId' => $serviceId,
                'staffId' => $adminStaffId,
                'startAt' => now()->addHours(4)->toIso8601String(),
                'endAt' => now()->addHours(5)->toIso8601String(),
            ])
            ->assertCreated();

        // Before enabling restrict_to_own_bookings, Vet sees 2 appointments
        $before = $this->withHeader('Authorization', "Bearer {$vetToken}")
            ->getJson('/api/v1/appointments')
            ->assertOk();
        $this->assertCount(2, $before->json('data'));

        // Enable restrict_to_own_bookings via Access Control endpoint
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/iam/access-control', [
                'restrictToOwnBookings' => true,
                'enforceLocationScope' => true,
            ])
            ->assertOk();

        // Now Vet sees only her own 1 appointment
        $after = $this->withHeader('Authorization', "Bearer {$vetToken}")
            ->getJson('/api/v1/appointments')
            ->assertOk();
        $this->assertCount(1, $after->json('data'));
    }

    public function test_invoice_payment_with_deposit_credit_updates_balances_atomically(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $invoice = DB::table('sales_invoices')->first();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/sales-invoices/{$invoice->id}/payments", [
                'paymentMethod' => 'DEPOSIT_CREDIT',
                'amount' => (float) $invoice->total_amount,
            ])
            ->assertOk()
            ->assertJsonPath('data.paymentStatus', 'PAID')
            ->assertJsonPath('data.balanceDue', 0);

        $remainingCredit = DB::table('customer_credit_balances')
            ->where('customer_id', $invoice->customer_id)
            ->value('balance_amount');

        $this->assertEquals(450000 - 277500, (float) $remainingCredit);
    }

    public function test_customer_merge_transfers_sub_accounts_and_writes_merge_log(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $tenantId = DB::table('tenants')->value('id');
        $target = DB::table('customers')->first();

        $dupId = (string) Str::uuid();
        DB::table('customers')->insert([
            'id' => $dupId,
            'tenant_id' => $tenantId,
            'record_number' => 'ASSYA-DUP01',
            'customer_type' => 'INDIVIDUAL',
            'first_name' => 'Andi',
            'last_name' => 'Duplikat',
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/customers/merge', [
                'sourceCustomerId' => $dupId,
                'targetCustomerId' => $target->id,
                'resolutionStrategy' => ['firstName' => 'KEEP_TARGET'],
            ])
            ->assertOk();

        $this->assertDatabaseHas('customers', ['id' => $dupId, 'status' => 'MERGED', 'merged_into_customer_id' => $target->id]);
        $this->assertDatabaseHas('customer_merge_logs', ['source_customer_id' => $dupId, 'target_customer_id' => $target->id]);
    }

    public function test_full_crud_workflows_across_domains(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');

        // 1. Service CRUD
        $svcCreate = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/services', [
                'name' => 'Vaksinasi Rabies',
                'serviceType' => 'SERVICE',
                'durationMinutes' => 20,
                'basePrice' => 185000,
            ])->assertCreated();
        $svcId = $svcCreate->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/services/{$svcId}", [
                'name' => 'Vaksinasi Rabies Premium',
                'serviceType' => 'SERVICE',
                'durationMinutes' => 25,
                'basePrice' => 210000,
                'status' => 'ACTIVE',
            ])->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson("/api/v1/services/{$svcId}")
            ->assertOk();

        // 2. Customer + Sub-Account CRUD
        $custCreate = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/customers', [
                'customerType' => 'INDIVIDUAL',
                'firstName' => 'Budi',
                'lastName' => 'Pratama',
                'phone' => '0813-9999-0000',
            ])->assertCreated();
        $custId = $custCreate->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/customers/{$custId}/sub-accounts", [
                'name' => 'Snowy',
                'subjectKind' => 'PET',
                'species' => 'Kucing',
            ])->assertCreated();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/customers/{$custId}", [
                'customerType' => 'INDIVIDUAL',
                'firstName' => 'Budi',
                'lastName' => 'Pratama Update',
                'status' => 'ACTIVE',
            ])->assertOk();

        // 3. Product CRUD
        $prodCreate = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/products', [
                'sku' => 'VIT-CAT-01',
                'name' => 'Vitamin Bulu Kucing',
                'productType' => 'STANDARD',
                'sellPrice' => 75000,
                'initialStock' => 20,
            ])->assertCreated();
        $prodId = $prodCreate->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson("/api/v1/products/{$prodId}")
            ->assertOk();

        // 4. Invoice Create & Void/Delete
        $locationId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $serviceId = DB::table('services')->whereNull('deleted_at')->value('id');
        $invCreate = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locationId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $serviceId, 'quantity' => 2]],
            ])->assertCreated();
        $invId = $invCreate->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson("/api/v1/sales-invoices/{$invId}")
            ->assertOk();
    }

    public function test_extended_kreloses_submodules_restock_rx_quote_expense_promo_messaging_reports(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');

        $locationId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $customerId = DB::table('customers')->value('id');
        $subId = DB::table('customer_sub_accounts')->value('id');
        $staffId = DB::table('staff_profiles')->where('first_name', 'Dr. Rina')->value('id');
        $serviceId = DB::table('services')->value('id');
        $productId = DB::table('products')->where('sku', 'OBT-AMX-250')->value('id');

        // Facility & Closed Date
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/facilities', [
                'locationId' => $locationId,
                'name' => 'Kandang Rawat Inap B',
                'facilityType' => 'INPATIENT_CAGE',
                'capacity' => 4,
            ])->assertCreated();

        // Restock Order + Receive into Batch + Stock Ledger
        $rstRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/restock-orders', [
                'locationId' => $locationId,
                'reasonType' => 'SCHEDULED',
                'productId' => $productId,
                'orderedQty' => 10,
                'unitCost' => 60000,
            ])->assertCreated();
        $rstId = $rstRes->json('data.id');
        $rstItemId = DB::table('restock_order_items')->where('restock_order_id', $rstId)->value('id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/restock-orders/{$rstId}/receive", [
                'receivedItems' => [[
                    'restockItemId' => $rstItemId,
                    'receivedQty' => 10,
                    'batchNumber' => 'B-NEW-2026',
                    'expiryDate' => now()->addYear()->toDateString(),
                ]],
            ])->assertOk();

        // Prescription Create + Sign & Dispense
        $rxRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/prescriptions', [
                'locationId' => $locationId,
                'customerId' => $customerId,
                'subAccountId' => $subId,
                'prescriberStaffId' => $staffId,
                'productId' => $productId,
                'quantity' => 2,
                'dosageInstruction' => '2x1 sehari',
            ])->assertCreated();
        $rxId = $rxRes->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/prescriptions/{$rxId}/sign-and-dispense")
            ->assertOk()
            ->assertJsonPath('data.status', 'DISPENSED');

        // Quotation -> Convert to Sales Invoice
        $qtRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/quotations', [
                'locationId' => $locationId,
                'customerId' => $customerId,
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $serviceId, 'quantity' => 1]],
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/quotations/' . $qtRes->json('data.id') . '/convert')
            ->assertCreated();

        // Expense 5-tab + Promotions + Message Hub + Live Report
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/expenses', [
                'locationId' => $locationId,
                'reportingDate' => now()->toDateString(),
                'amount' => 350000,
                'status' => 'CURRENT',
                'description' => 'Listrik & Air',
            ])->assertCreated();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/promotions/discounts', [
                'name' => 'Promo Akhir Tahun',
                'scope' => 'PER_ORDER',
                'discountType' => 'PERCENTAGE',
                'discountValue' => 15,
            ])->assertCreated();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/messages/threads', [
                'category' => 'CUSTOMER',
                'customerId' => $customerId,
                'channel' => 'WHATSAPP',
                'subject' => 'Pengingat Vaksinasi',
                'bodyText' => 'Halo, jadwal kontrol Milo besok pukul 09:00.',
            ])->assertCreated();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/reports/run?reportKey=Sales%20-%20Unpaid')
            ->assertOk();
    }

    public function test_fase4_rbac_matrix_bulk_csv_import_templates_uploads_and_satusehat(): void
    {
        $this->seed(DatabaseSeeder::class);
        Storage::fake('public');
        $ownerToken = $this->loginAs('admin@assya.id');

        $groupId = DB::table('security_groups')->where('name', 'Veterinarian')->value('id');
        $subId = DB::table('customer_sub_accounts')->value('id');

        // 1. RBAC Permission Matrix Editor
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/iam/security-groups/{$groupId}/permissions", [
                'permissions' => [
                    ['moduleKey' => 'CAL', 'resourceKey' => 'appointment', 'action' => 'READ', 'scope' => 'ALL'],
                    ['moduleKey' => 'SVC', 'resourceKey' => 'clinical_note', 'action' => 'CREATE', 'scope' => 'LOCATION'],
                ],
            ])
            ->assertOk()
            ->assertJsonPath('data.updated', true);
        $this->assertEquals(2, DB::table('security_group_permissions')->where('security_group_id', $groupId)->count());

        // 2. Message Templates & Messaging Channel Config
        $tplRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/message-templates', [
                'name' => 'Reminder H-1 Vaksin',
                'triggerEvent' => 'APPOINTMENT_REMINDER',
                'channel' => 'WHATSAPP',
                'bodyTpl' => 'Halo {{customer_name}}, jangan lupa kontrol besok.',
            ])->assertCreated();
        $tplId = $tplRes->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/message-templates')
            ->assertOk()
            ->assertJsonCount(1, 'data');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/messaging-channels', [
                'channel' => 'WHATSAPP',
                'providerName' => 'Fonnte Gateway',
                'apiKeyOrConfig' => 'secret-demo-key-123',
                'isActive' => true,
            ])->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson("/api/v1/message-templates/{$tplId}")
            ->assertOk();

        // 3. Bulk CSV Import with partial row error logging
        $csvContent = "code,name,service_type,duration_minutes,base_price\nSVC-IMP1,Terapi Laser Kucing,SERVICE,45,250000\nSVC-ERR,,SERVICE,30,100000\n";
        $csvFile = UploadedFile::fake()->createWithContent('services_import.csv', $csvContent);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->post('/api/v1/bulk-imports', [
                'moduleKey' => 'SERVICE',
                'file' => $csvFile,
            ])
            ->assertCreated()
            ->assertJsonPath('data.totalRows', 2)
            ->assertJsonPath('data.importedCount', 1)
            ->assertJsonPath('data.rejectedCount', 1)
            ->assertJsonPath('data.status', 'COMPLETED_WITH_ERRORS');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/bulk-imports')
            ->assertOk()
            ->assertJsonPath('data.0.errors.0.row_number', 3);

        // 4. Media Upload bound to sub-account photo_url
        $photoFile = UploadedFile::fake()->image('milo.jpg', 120, 120);
        $uploadRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->post('/api/v1/uploads', [
                'file' => $photoFile,
                'entityType' => 'customer_sub_account',
                'entityId' => $subId,
            ])->assertCreated();
        $this->assertStringStartsWith('/storage/uploads/', $uploadRes->json('data.url'));
        $this->assertEquals($uploadRes->json('data.url'), DB::table('customer_sub_accounts')->where('id', $subId)->value('photo_url'));

        // 5. SATUSEHAT FHIR Sync + IHS ID assignment
        $syncRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/integrations/satusehat/sync', [
                'subAccountId' => $subId,
                'resourceType' => 'PATIENT',
            ])->assertCreated();
        $ihsId = $syncRes->json('data.ihsResourceId');
        $this->assertStringStartsWith('IHS-', $ihsId);
        $this->assertEquals($ihsId, DB::table('customer_sub_accounts')->where('id', $subId)->value('satusehat_ihs_id'));

        // 6. Clinic Expense Receipt Upload & GET /expenses receiptUrl exposure
        $locationId = DB::table('locations')->value('id');
        $expRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/expenses', [
                'locationId' => $locationId,
                'reportingDate' => now()->toDateString(),
                'amount' => 175000,
                'status' => 'CURRENT',
                'description' => 'Pembelian Kasa Steril',
            ])->assertCreated();
        $expId = $expRes->json('data.id');

        $receiptFile = UploadedFile::fake()->image('struk.jpg', 100, 100);
        $expUpload = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->post('/api/v1/uploads', [
                'file' => $receiptFile,
                'entityType' => 'clinic_expense',
                'entityId' => $expId,
            ])->assertCreated();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/expenses')
            ->assertOk()
            ->assertJsonFragment(['id' => $expId, 'receiptUrl' => $expUpload->json('data.url')]);

        // 7. Customer Reminders & photoUrl persistence + Expanded Reports coverage
        $custId = DB::table('customers')->value('id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/customers/{$custId}/reminders", [
                'title' => 'Kontrol Vaksin Tahunan',
                'dueDate' => now()->addDays(7)->toDateString(),
                'channel' => 'WHATSAPP',
            ])->assertCreated();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/customers')
            ->assertOk()
            ->assertJsonFragment(['photoUrl' => $uploadRes->json('data.url')])
            ->assertJsonFragment(['title' => 'Kontrol Vaksin Tahunan']);

        foreach (['Customers - Total', 'Products - Stock count', 'Expenses - Summary', 'Staff - Staff list', 'Sales - Dashboard'] as $repKey) {
            $this->withHeader('Authorization', "Bearer {$ownerToken}")
                ->getJson('/api/v1/reports/run?reportKey=' . urlencode($repKey))
                ->assertOk()
                ->assertJsonPath('data.reportKey', $repKey);
        }

        // 8. Live Dashboard Overview aggregates & feeds (bookingsByCategory, salesByReportingGroup, upcomingBookings, recentActivities)
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/dashboard/overview')
            ->assertOk()
            ->assertJsonStructure([
                'data' => [
                    'kpis',
                    'salesComparison',
                    'bookingsByCategory',
                    'salesByReportingGroup',
                    'upcomingBookings',
                    'recentActivities',
                ],
            ]);

        // 9. Public Self-Registration Portal (Config -> Public Submit -> Staff Approve -> Auto Customer & Pet)
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/self-registrations/config', [
                'locationId' => $locationId,
                'publicSlug' => 'assya-kemang-reg',
                'requireApproval' => true,
                'isEnabled' => true,
            ])->assertOk();

        $this->getJson('/api/v1/public/self-register/assya-kemang-reg')
            ->assertOk()
            ->assertJsonPath('data.public_slug', 'assya-kemang-reg');

        $subRes = $this->postJson('/api/v1/public/self-register/assya-kemang-reg', [
            'firstName' => 'Nadia',
            'lastName' => 'Putri',
            'phone' => '0813-9900-8877',
            'email' => 'nadia@example.id',
            'petName' => 'Coco',
            'species' => 'Kucing',
        ])->assertCreated()->assertJsonPath('data.status', 'PENDING');

        $submissionId = $subRes->json('data.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/self-registrations/{$submissionId}/decision", ['decision' => 'APPROVE'])
            ->assertOk()
            ->assertJsonPath('data.status', 'APPROVED');

        $this->assertNotNull(DB::table('customer_sub_accounts')->where('name', 'Coco')->value('id'));

        // 10. POS Invoice creation with active Promo Discount applied
        $discRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/promotions/discounts', [
                'name' => 'Diskon Member 10%',
                'scope' => 'PER_ORDER',
                'discountType' => 'PERCENTAGE',
                'discountValue' => 10,
            ])->assertCreated();
        $discId = $discRes->json('data.id');
        $serviceId = DB::table('services')->value('id');

        $invDiscRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locationId,
                'customerId' => $custId,
                'discountId' => $discId,
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $serviceId, 'quantity' => 1]],
            ])->assertCreated();

        $createdInv = DB::table('sales_invoices')->where('id', $invDiscRes->json('data.id'))->first();
        $this->assertGreaterThan(0, (float) $createdInv->discount_total);

        // 11. Walk-In Queue Token Issuance & Multi-Item POS Invoice
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/queue/tokens', [
                'locationId' => $locationId,
                'customerId' => $custId,
                'subAccountId' => $subId,
                'laneName' => 'GROOMING',
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'WAITING');

        $stockedRow = DB::table('product_location_stocks')->first();
        $productId = $stockedRow->product_id;
        $multiInvRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $stockedRow->location_id,
                'customerId' => $custId,
                'items' => [
                    ['itemKind' => 'SERVICE', 'itemRefId' => $serviceId, 'quantity' => 1],
                    ['itemKind' => 'PRODUCT', 'itemRefId' => $productId, 'quantity' => 2],
                ],
            ])->assertCreated();
        $this->assertEquals(2, DB::table('sales_invoice_items')->where('invoice_id', $multiInvRes->json('data.id'))->count());
        $this->assertEquals(1, DB::table('stock_ledger_entries')->where('reference_type', 'SALES_INVOICE')->where('reference_id', $multiInvRes->json('data.id'))->count());

        // 12. Staff Multi-Location & Security Group Access Assignment
        $vetStaffId = DB::table('staff_profiles')->whereNotNull('user_id')->value('id');
        $vetGroupId = DB::table('security_groups')->where('name', 'Veterinarian')->value('id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/staff/{$vetStaffId}/access", [
                'locationIds' => [$locationId],
                'securityGroupIds' => [$vetGroupId],
            ])
            ->assertOk()
            ->assertJsonPath('data.updated', true);

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/staff')
            ->assertOk()
            ->assertJsonFragment(['id' => $vetStaffId]);

        // 13. Waitlist Conversion, Stock Ledger & New Staff Login Provisioning
        $wlRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/waitlist', [
                'locationId' => $locationId,
                'customerId' => $custId,
                'subAccountId' => $subId,
                'serviceId' => $serviceId,
                'preferredDate' => now()->addDays(2)->toDateString(),
                'notes' => 'Prioritas pagi',
            ])->assertCreated();
        $wlId = $wlRes->json('data.id');

        $convRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/waitlist/{$wlId}/convert", [])
            ->assertCreated()
            ->assertJsonPath('data.status', 'CONVERTED');
        $this->assertNotNull($convRes->json('data.appointmentId'));

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/stock-ledger')
            ->assertOk();

        $newStaffRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/staff', [
                'firstName' => 'Dr. Maya',
                'lastName' => 'Sari',
                'jobTitle' => 'Veterinarian',
                'defaultLocationId' => $locationId,
            ])->assertCreated();
        $newStaffId = $newStaffRes->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/staff/{$newStaffId}/account", [
                'username' => 'maya.vet',
                'email' => 'maya@assya.id',
                'password' => 'MayaPass!2026',
                'securityGroupId' => $vetGroupId,
            ])->assertCreated();

        $this->postJson('/api/v1/auth/login', [
            'tenantCode' => 'assya-clinic',
            'identifier' => 'maya@assya.id',
            'password' => 'MayaPass!2026',
        ])->assertOk();
    }

    public function test_invoice_void_reverses_deducted_product_stock_and_ledger(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');

        $stockedRow = DB::table('product_location_stocks')->first();
        $initialQty = (float) $stockedRow->qty_on_hand;
        $custId = DB::table('customers')->value('id');

        $invRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $stockedRow->location_id,
                'customerId' => $custId,
                'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $stockedRow->product_id, 'quantity' => 3]],
            ])->assertCreated();
        $invId = $invRes->json('data.id');

        $afterSaleQty = (float) DB::table('product_location_stocks')->where('id', $stockedRow->id)->value('qty_on_hand');
        $this->assertEquals($initialQty - 3, $afterSaleQty);

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson("/api/v1/sales-invoices/{$invId}")
            ->assertOk();

        $afterVoidQty = (float) DB::table('product_location_stocks')->where('id', $stockedRow->id)->value('qty_on_hand');
        $this->assertEquals($initialQty, $afterVoidQty);
        $this->assertEquals(1, DB::table('stock_ledger_entries')->where('reference_type', 'SALES_INVOICE_VOID')->where('reference_id', $invId)->count());
    }

    public function test_multi_tenant_isolation_blocks_cross_tenant_data_access(): void
    {
        $this->seed(DatabaseSeeder::class);
        $assyaCustId = DB::table('customers')->value('id');
        $assyaInvId = DB::table('sales_invoices')->value('id');

        $tenantB = (string) Str::uuid();
        $userB = (string) Str::uuid();
        DB::table('tenants')->insert(['id' => $tenantB, 'code' => 'other-vet', 'name' => 'Other Vet Clinic', 'status' => 'ACTIVE', 'created_at' => now(), 'updated_at' => now()]);
        DB::table('users')->insert([
            'id' => $userB,
            'tenant_id' => $tenantB,
            'username' => 'owner_b',
            'email' => 'owner@othervet.id',
            'password_hash' => Hash::make('OtherPass!2026'),
            'is_active' => true,
            'is_tenant_owner' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $loginB = $this->postJson('/api/v1/auth/login', [
            'tenantCode' => 'other-vet',
            'identifier' => 'owner@othervet.id',
            'password' => 'OtherPass!2026',
        ])->assertOk();
        $tokenB = $loginB->json('data.accessToken');

        $this->withHeader('Authorization', "Bearer {$tokenB}")->getJson('/api/v1/customers')->assertOk()->assertJsonCount(0, 'data');
        $this->withHeader('Authorization', "Bearer {$tokenB}")->getJson('/api/v1/products')->assertOk()->assertJsonCount(0, 'data');
        $this->withHeader('Authorization', "Bearer {$tokenB}")->deleteJson("/api/v1/customers/{$assyaCustId}")->assertNotFound();
        $this->withHeader('Authorization', "Bearer {$tokenB}")->deleteJson("/api/v1/sales-invoices/{$assyaInvId}")->assertNotFound();
    }

    public function test_customer_deposit_topup_credit_ledger_and_pos_credit_payment(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');

        $custId = DB::table('customers')->value('id');
        $locId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $svcId = DB::table('services')->value('id');
        $initialBal = (float) DB::table('customer_credit_balances')->where('customer_id', $custId)->value('balance_amount');

        $topupRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/customers/{$custId}/credit-topup", [
                'amount' => 300000,
                'notes' => 'Uang muka bedah',
            ])
            ->assertCreated();
        $this->assertEquals($initialBal + 300000, (float) $topupRes->json('data.balanceAmount'));

        $invRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $svcId, 'quantity' => 1]],
            ])->assertCreated();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices/' . $invRes->json('data.id') . '/payments', [
                'paymentMethod' => 'DEPOSIT_CREDIT',
                'amount' => 100000,
            ])->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson("/api/v1/customers/{$custId}/credit-ledger")
            ->assertOk()
            ->assertJsonFragment(['entry_type' => 'TOP_UP'])
            ->assertJsonFragment(['entry_type' => 'INVOICE_APPLIED']);

        // POS explicit taxRateId override calculation
        $taxRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/tax-rates', ['code' => 'TAX12', 'name' => 'Pajak 12%', 'ratePercent' => 12])
            ->assertCreated();
        $taxInv = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'taxRateId' => $taxRes->json('data.id'),
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $svcId, 'quantity' => 1]],
            ])->assertCreated();
        $this->assertGreaterThan(0, (float) DB::table('sales_invoices')->where('id', $taxInv->json('data.id'))->value('tax_total'));

        // Product Categories & Delivery Agents CRUD
        $pCatRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/product-categories', ['name' => 'Suplemen Hewan'])
            ->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/product-categories')
            ->assertOk()
            ->assertJsonFragment(['name' => 'Suplemen Hewan']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/product-categories/' . $pCatRes->json('data.id'))
            ->assertOk();

        $delRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/delivery-agents', ['name' => 'Paxel Cold Chain', 'contactPhone' => '021-800999'])
            ->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/delivery-agents')
            ->assertOk()
            ->assertJsonFragment(['name' => 'Paxel Cold Chain']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/delivery-agents/' . $delRes->json('data.id'))
            ->assertOk();

        // Customer Promo Package Enrollment & Redemption
        $pkgRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/promotions/packages', [
                'name' => 'Paket Grooming 3x',
                'locationId' => $locId,
                'packagePrice' => 300000,
                'validityDays' => 60,
                'itemKind' => 'SERVICE',
                'itemRefId' => $svcId,
                'quantity' => 3,
            ])->assertCreated();
        $enrollRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/promotions/customer-packages', [
                'customerId' => $custId,
                'promoPackageId' => $pkgRes->json('data.id'),
            ])->assertCreated();
        $cpId = $enrollRes->json('data.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/promotions/customer-packages/{$cpId}/redeem")
            ->assertOk()
            ->assertJsonPath('data.remainingUnits', 2);

        // Service Subscriptions & Promotion Settings
        $subPlanRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/service-subscriptions', [
                'name' => 'Membership Wellness Bulanan',
                'serviceId' => $svcId,
                'billingCycle' => 'MONTHLY',
                'cyclePrice' => 350000,
                'sessionsPerCycle' => 2,
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/service-subscriptions')
            ->assertOk()
            ->assertJsonFragment(['name' => 'Membership Wellness Bulanan']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/service-subscriptions/' . $subPlanRes->json('data.id'))
            ->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/promotions/settings', [
                'expiryReminderEnabled' => true,
                'expiryReminderChannel' => 'WHATSAPP',
                'expiryReminderUnit' => 'DAYS',
                'expiryReminderTiming' => 5,
            ])->assertOk()
            ->assertJsonPath('data.expiryReminderTiming', 5);

        // Staff Commission Rules, POS Auto-Accrual, Settlement & Refunds
        $ruleRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/commissions/rules', [
                'commissionType' => 'SERVICE_FEE',
                'serviceId' => $svcId,
                'calcMode' => 'PERCENTAGE',
                'rateValue' => 10,
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $svcId, 'quantity' => 1]],
            ])->assertCreated();
        $ledgerRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/commissions/ledger')
            ->assertOk();
        $ledgerId = $ledgerRes->json('data.0.id');
        $this->assertNotEmpty($ledgerId);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/commissions/ledger/{$ledgerId}/settle")
            ->assertOk()
            ->assertJsonPath('data.status', 'PAID');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/commissions/rules/' . $ruleRes->json('data.id'))
            ->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/refunds', [
                'locationId' => $locId,
                'customerId' => $custId,
                'refundType' => 'PAYMENT_REFUND',
                'refundMethod' => 'BANK_TRANSFER',
                'amount' => 25000,
                'notes' => 'Refund uji coba Fase 20',
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/refunds')
            ->assertOk()
            ->assertJsonFragment(['refundMethod' => 'BANK_TRANSFER']);

        // Treatment Plan Items & Customer Service Subscriptions (Fase 21)
        $planRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/treatment-plans', [
                'name' => 'Paket Pemulihan Pasca Operasi',
                'diagnosis' => 'Post-Op Ortho',
                'locationId' => $locId,
                'durationDays' => 14,
                'totalPrice' => 650000,
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $svcId, 'quantitySessions' => 3]],
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/treatment-plans')
            ->assertOk()
            ->assertJsonFragment(['itemName' => 'Konsultasi Umum']);

        $activeSubPlan = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/service-subscriptions', [
                'name' => 'VIP Care Bulanan',
                'serviceId' => $svcId,
                'billingCycle' => 'MONTHLY',
                'cyclePrice' => 400000,
                'sessionsPerCycle' => 2,
            ])->assertCreated();
        $enrollSub = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/customer-service-subscriptions', [
                'subscriptionPlanId' => $activeSubPlan->json('data.id'),
                'customerId' => $custId,
                'autoRenew' => true,
            ])->assertCreated()
            ->assertJsonPath('data.remainingSessions', 2);
        $cssId = $enrollSub->json('data.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/customer-service-subscriptions/{$cssId}/consume")
            ->assertOk()
            ->assertJsonPath('data.remainingSessions', 1);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/customer-service-subscriptions/{$cssId}/renew")
            ->assertOk()
            ->assertJsonPath('data.remainingSessions', 2);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson("/api/v1/customer-service-subscriptions/{$cssId}")
            ->assertOk()
            ->assertJsonPath('data.status', 'CANCELLED');
        $this->assertNotEmpty($planRes->json('data.id'));

        // Staff Leave Balances & Annual Performance Reviews (Fase 22)
        $staffId = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/staff')
            ->assertOk()
            ->json('data.0.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/staff/leave-balances', [
                'staffId' => $staffId,
                'year' => 2026,
                'leaveType' => 'ANNUAL',
                'entitledDays' => 10,
            ])->assertOk()
            ->assertJsonPath('data.entitledDays', 10);
        $leaveReq = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/staff/leaves', [
                'staffId' => $staffId,
                'leaveType' => 'ANNUAL',
                'startDate' => '2026-12-15',
                'endDate' => '2026-12-16',
                'reason' => 'Cuti akhir tahun',
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/staff/leaves/' . $leaveReq->json('data.id') . '/decision', ['decision' => 'APPROVED'])
            ->assertOk();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/staff/leave-balances')
            ->assertOk()
            ->assertJsonFragment(['usedDays' => 2, 'remainingDays' => 8]);

        $revRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/staff/reviews', [
                'staffId' => $staffId,
                'reviewDate' => '2026-12-09',
                'ratingScore' => 4.8,
                'summary' => 'Performa klinis sangat baik',
                'status' => 'COMPLETED',
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/staff/reviews')
            ->assertOk()
            ->assertJsonFragment(['summary' => 'Performa klinis sangat baik']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/staff/reviews/' . $revRes->json('data.id'))
            ->assertOk();

        // Credit Note Line Items & Accounting Exports (Fase 23)
        $invForCn = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $svcId, 'quantity' => 1]],
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/credit-notes', [
                'invoiceId' => $invForCn->json('data.id'),
                'reason' => 'Diskon koreksi layanan',
                'disposition' => 'CUSTOMER_CREDIT',
                'amount' => 10000,
                'items' => [[
                    'description' => 'Koreksi tarif konsultasi',
                    'quantity' => 1,
                    'amount' => 10000,
                    'restockProduct' => false,
                ]],
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/credit-notes')
            ->assertOk()
            ->assertJsonFragment(['description' => 'Koreksi tarif konsultasi']);

        $accComp = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/accounting/companies', [
                'companyName' => 'PT Assya Vet Indonesia',
                'taxIdNpwp' => '01.234.567.8-901.000',
                'provider' => 'CSV_EXPORT',
            ])->assertCreated();
        $accExport = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/accounting/exports', [
                'companyId' => $accComp->json('data.id'),
                'periodStart' => now()->startOfMonth()->toDateString(),
                'periodEnd' => now()->endOfMonth()->toDateString(),
            ])->assertCreated()
            ->assertJsonPath('data.status', 'COMPLETED');
        $this->assertNotEmpty($accExport->json('data.fileUrl'));
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/accounting/exports')
            ->assertOk()
            ->assertJsonFragment(['companyName' => 'PT Assya Vet Indonesia']);

        // Location Queue Configs & Dynamic Customer Field Values (Fase 24)
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/queue/configs', [
                'locationId' => $locId,
                'queuePrefix' => 'C',
                'soundEnabled' => true,
                'displayWelcomeText' => 'Antrean VIP Assya',
                'autoCallNext' => false,
            ])->assertOk()
            ->assertJsonPath('data.queuePrefix', 'C');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/queue/configs')
            ->assertOk()
            ->assertJsonFragment(['queuePrefix' => 'C']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/queue/tokens', [
                'locationId' => $locId,
                'customerId' => $custId,
                'laneName' => 'CONSULTATION',
            ])->assertCreated()
            ->assertJsonPath('data.displayCode', 'C-001');

        $tplRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/customer-templates', [
                'name' => 'Preferensi Grooming',
                'targetScope' => 'CUSTOMER',
                'fieldsSchema' => [['key' => 'catatan_bulu', 'label' => 'Catatan Bulu', 'fieldType' => 'TEXT']],
            ])->assertCreated();
        $tplId = $tplRes->json('data.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/customers/{$custId}/field-values", [
                'templateId' => $tplId,
                'values' => ['catatan_bulu' => 'Sensitif air dingin'],
            ])->assertOk();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson("/api/v1/customers/{$custId}/field-values")
            ->assertOk()
            ->assertJsonFragment(['catatan_bulu' => 'Sensitif air dingin']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson("/api/v1/customer-templates/{$tplId}")
            ->assertOk();

        // Package Policies & Targeted Discounts applied selectively in POS (Fase 25)
        $polRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/promotions/package-policies', [
                'name' => 'Kebijakan Paket Fleksibel',
                'termsText' => 'Dapat ditransfer ke anggota keluarga dalam 90 hari',
                'allowTransfer' => true,
                'allowPartialRefund' => false,
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/promotions/package-policies')
            ->assertOk()
            ->assertJsonFragment(['name' => 'Kebijakan Paket Fleksibel']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/promotions/package-policies/' . $polRes->json('data.id'))
            ->assertOk();

        $targetedDisc = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/promotions/discounts', [
                'name' => 'Diskon Khusus Layanan',
                'code' => 'SVC10',
                'scope' => 'PER_ITEM',
                'discountType' => 'PERCENTAGE',
                'discountValue' => 10,
                'targets' => [['targetKind' => 'SERVICE', 'targetId' => $svcId]],
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/promotions/discounts')
            ->assertOk()
            ->assertJsonFragment(['targetKind' => 'SERVICE']);
        // Invoice with ONLY the targeted service should get 10% discount
        $invTargeted = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'discountId' => $targetedDisc->json('data.id'),
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $svcId, 'quantity' => 1]],
            ])->assertCreated();
        $this->assertGreaterThan(0, (float) $invTargeted->json('data.totalAmount'));

        // System Announcements, Quick Learning & Real-Time KPIs (Fase 26)
        $annRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/dashboard/announcements', [
                'category' => 'NOTICE',
                'title' => 'Jadwal Operasional Libur',
                'summary' => 'Klinik buka pukul 09:00-15:00 WIB',
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/dashboard/announcements')
            ->assertOk()
            ->assertJsonFragment(['title' => 'Jadwal Operasional Libur']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/dashboard/announcements/' . $annRes->json('data.id'))
            ->assertOk();

        $qlRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/dashboard/quick-learning', [
                'categoryName' => 'Klinik',
                'title' => 'Panduan Cepat Check-In',
                'mediaType' => 'GUIDE',
                'contentUrl' => 'queue',
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/dashboard/quick-learning')
            ->assertOk()
            ->assertJsonFragment(['title' => 'Panduan Cepat Check-In']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/dashboard/quick-learning/' . $qlRes->json('data.id'))
            ->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/dashboard/overview')
            ->assertOk()
            ->assertJsonFragment(['key' => 'rebook_rate']);

        // Branch Service Pricing, Service Templates & Tax Mappings in POS (Fase 27)
        $slRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/service-locations', [
                'serviceId' => $svcId,
                'locationId' => $locId,
                'priceOverride' => 220000,
            ])->assertOk()
            ->assertJsonPath('data.priceOverride', 220000);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/service-locations')
            ->assertOk()
            ->assertJsonFragment(['priceOverride' => 220000]);

        $stRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/service-templates', [
                'name' => 'Checklist Pra-Grooming',
                'serviceId' => $svcId,
                'fieldsSchema' => ['Kondisi Kulit', 'Suhu Normal'],
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/service-templates')
            ->assertOk()
            ->assertJsonFragment(['name' => 'Checklist Pra-Grooming']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/service-templates/' . $stRes->json('data.id'))
            ->assertOk();

        $taxRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/tax-rates', [
                'code' => 'MAP10',
                'name' => 'Pajak Pemetaan 10%',
                'ratePercent' => 10,
            ])->assertCreated();
        $mapRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/tax-mappings', [
                'locationId' => $locId,
                'targetKind' => 'SERVICE',
                'taxRateId' => $taxRes->json('data.id'),
                'priority' => 10,
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/tax-mappings')
            ->assertOk()
            ->assertJsonFragment(['taxCode' => 'MAP10']);
        $invMapped = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $svcId, 'quantity' => 1]],
            ])->assertCreated();
        $this->assertEquals(242000, (float) $invMapped->json('data.totalAmount'));
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/tax-mappings/' . $mapRes->json('data.id'))
            ->assertOk();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->deleteJson('/api/v1/service-locations/' . $slRes->json('data.id'))
            ->assertOk();

        // Kreloses-Parity 8-Stage Patient Queue + Inpatient Ward (Fase 29)
        $pqAppt = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/appointments', [
                'locationId' => $locId,
                'customerId' => $custId,
                'serviceId' => $svcId,
                'startAt' => now()->addHours(4)->toIso8601String(),
                'endAt' => now()->addHours(4)->addMinutes(30)->toIso8601String(),
                'queueStage' => 'ONLINE',
                'isConfirmed' => false,
                'notes' => 'Booking uji antrean 8 tahap',
            ])->assertCreated();
        $pqId = $pqAppt->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/patient-queue?tab=ONLINE')
            ->assertOk()
            ->assertJsonFragment(['id' => $pqId]);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$pqId}/transition", ['action' => 'CONFIRM'])
            ->assertOk()
            ->assertJsonPath('data.queueStage', 'SCHEDULED');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$pqId}/transition", ['action' => 'TOGGLE_LATE'])
            ->assertOk()
            ->assertJsonPath('data.isRunningLate', true);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$pqId}/transition", ['action' => 'MARK_ARRIVED'])
            ->assertOk()
            ->assertJsonPath('data.queueStage', 'ARRIVED');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$pqId}/transition", ['action' => 'START_CONSULT'])
            ->assertOk()
            ->assertJsonPath('data.queueStage', 'STARTED');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$pqId}/transition", [
                'action' => 'ADMIT_INPATIENT',
                'inpatientDiagnosis' => 'Feline Gastritis',
                'inpatientTreatment' => 'Infus & Antiemetik',
            ])->assertOk()
            ->assertJsonPath('data.queueStage', 'INPATIENT');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/patient-queue?tab=INPATIENT')
            ->assertOk()
            ->assertJsonFragment(['inpatientDiagnosis' => 'Feline Gastritis']);
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$pqId}/transition", ['action' => 'DISCHARGE_INPATIENT'])
            ->assertOk()
            ->assertJsonPath('data.queueStage', 'DONE');

        // Booking Overview, Vitals, Cart Auto-Routing to Apotek, & POS Auto-Completion (Fase 30)
        $ovAppt = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/appointments', [
                'locationId' => $locId,
                'customerId' => $custId,
                'serviceId' => $svcId,
                'startAt' => now()->addHours(6)->toIso8601String(),
                'endAt' => now()->addHours(6)->addMinutes(30)->toIso8601String(),
                'queueStage' => 'ARRIVED',
            ])->assertCreated();
        $ovId = $ovAppt->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/appointments/{$ovId}/services", ['serviceId' => $svcId])
            ->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/appointments/{$ovId}/vitals", ['temperatureC' => 38.7, 'weightKg' => 3.5, 'heartRateBpm' => 118])
            ->assertCreated();
        $prodId = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/products')
            ->assertOk()
            ->json('data.0.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/appointments/{$ovId}/cart-items", [
                'itemKind' => 'PRODUCT',
                'itemRefId' => $prodId,
                'quantity' => 1,
                'isPrescribed' => true,
            ])->assertCreated()
            ->assertJsonPath('data.isPrescribed', true);

        // Complete consultation -> auto-routes to DISPENSE (Apotek) due to prescribed item
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$ovId}/transition", ['action' => 'COMPLETE_CONSULT'])
            ->assertOk()
            ->assertJsonPath('data.queueStage', 'DISPENSE');

        // Dispense meds -> auto-routes to PAYMENT
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$ovId}/transition", ['action' => 'DISPENSE_ALL'])
            ->assertOk()
            ->assertJsonPath('data.queueStage', 'PAYMENT');

        // Create POS Invoice directly from appointmentId & pay in full -> auto-completes to DONE
        $ovInv = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'appointmentId' => $ovId,
            ])->assertCreated();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices/' . $ovInv->json('data.id') . '/payments', [
                'paymentMethod' => 'QRIS',
                'amount' => $ovInv->json('data.totalAmount'),
            ])->assertOk()
            ->assertJsonPath('data.paymentStatus', 'PAID');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson("/api/v1/appointments/{$ovId}/overview")
            ->assertOk()
            ->assertJsonPath('data.booking.queueStage', 'DONE')
            ->assertJsonFragment(['weightKg' => 3.5]);
    }

    public function test_fase31_kreloses_product_lifecycle_volume_pricing_restock_goods_in_bundle_and_audit(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $locId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $custId = DB::table('customers')->value('id');

        // 1. Supplier Create & Update
        $supRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/suppliers', [
                'name' => 'PT Vet Distribusi Fase31',
                'phone' => '08123456789',
                'email' => 'distribusi@example.com',
                'address' => 'Jakarta Selatan',
            ])->assertCreated();
        $supId = $supRes->json('data.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/suppliers/{$supId}", [
                'name' => 'PT Vet Distribusi Updated',
                'status' => 'ACTIVE',
            ])->assertOk();

        // 2. Product Create with MarketPrice soft warning + Initial Batch + Edit History
        $prdRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/products', [
                'sku' => 'F31-PRD-01',
                'name' => 'Obat Uji Fase 31',
                'shortName' => 'Uji31',
                'defaultSupplierId' => $supId,
                'productType' => 'STANDARD',
                'sellPrice' => 20000,
                'costPrice' => 10000,
                'marketPrice' => 15000,
                'initialStock' => 10,
                'locationId' => $locId,
                'reorderPoint' => 2,
                'prescriptionMode' => 'DOSAGE',
                'concentration' => '50mg/ml',
                'dosageRules' => [['min' => 5, 'max' => 10, 'unit' => 'mg per kg', 'title' => 'Standar']],
            ])->assertCreated()
            ->assertJsonPath('data.warnings.0.code', 'PRICE_ABOVE_MARKET');
        $prdId = $prdRes->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/products/{$prdId}", [
                'sku' => 'F31-PRD-01',
                'name' => 'Obat Uji Fase 31',
                'defaultSupplierId' => $supId,
                'sellPrice' => 25000,
                'status' => 'ACTIVE',
            ])->assertOk();

        // 3. Multi-tier Volume Pricing & POS correlation
        $volRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/volume-pricing', [
                'name' => 'Grosir Fase 31',
                'productIds' => [$prdId],
                'tiers' => [
                    ['minQty' => 0, 'maxQty' => 5, 'discountPercent' => 5],
                    ['minQty' => 6, 'maxQty' => 10, 'discountPercent' => 10],
                ],
            ])->assertCreated();
        $volId = $volRes->json('data.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/volume-pricing/{$volId}", [
                'name' => 'Grosir Fase 31 Edited',
                'productIds' => [$prdId],
                'status' => 'ACTIVE',
                'tiers' => [
                    ['minQty' => 0, 'maxQty' => 5, 'discountPercent' => 5],
                    ['minQty' => 6, 'maxQty' => 20, 'discountPercent' => 10],
                ],
            ])->assertOk();

        // Product should report effective TIERED pricing and Overview volumeRules
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson("/api/v1/products/{$prdId}")
            ->assertOk()
            ->assertJsonPath('data.volumeRules.0.tiers.1.computedUnitPrice', 22500);

        // POS invoice for qty 6 triggers 10% tier discount (25000 -> 22500 * 6 = 135000 subtotal)
        $invRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $prdId, 'quantity' => 6]],
            ])->assertCreated();
        $this->assertEquals(135000.0, (float) DB::table('sales_invoices')->where('id', $invRes->json('data.id'))->value('subtotal'));

        // 4. Restock Draft -> Ordered -> Receive Goods-In updates stock, batch, ledger & product cost
        $rstRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/restock-orders', [
                'locationId' => $locId,
                'supplierId' => $supId,
                'reasonType' => 'SCHEDULED',
                'status' => 'DRAFT',
                'productId' => $prdId,
                'orderedQty' => 5,
                'unitCost' => 12000,
            ])->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT');
        $rstId = $rstRes->json('data.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/restock-orders/{$rstId}", ['status' => 'ORDERED'])
            ->assertOk();
        $rstItemId = DB::table('restock_order_items')->where('restock_order_id', $rstId)->value('id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/restock-orders/{$rstId}/receive", [
                'markCompleted' => true,
                'receivedItems' => [[
                    'restockItemId' => $rstItemId,
                    'receivedQty' => 5,
                    'rejectedQty' => 0,
                    'cancelledQty' => 0,
                    'batchNumber' => 'BATCH-F31',
                    'unitCost' => 12000,
                    'updateCostPrice' => true,
                ]],
            ])->assertOk()
            ->assertJsonPath('data.status', 'RECEIVED');

        // Stock after: 10 init - 6 POS + 5 restock = 9; cost_price updated to 12000
        $this->assertEquals(9.0, (float) DB::table('product_location_stocks')->where('location_id', $locId)->where('product_id', $prdId)->value('qty_on_hand'));
        $this->assertEquals(12000.0, (float) DB::table('products')->where('id', $prdId)->value('cost_price'));

        // Adjust (+2 -> 11) and Transfer (3 to KLN-BSD02 -> JKT 8, BSD 3)
        $bsdLocId = DB::table('locations')->where('code', 'KLN-BSD02')->value('id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/products/{$prdId}/adjust-stock", [
                'mode' => 'ADJUST',
                'locationId' => $locId,
                'qtyDelta' => 2,
                'notes' => 'Bonus opname',
            ])->assertOk();
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/products/{$prdId}/adjust-stock", [
                'mode' => 'TRANSFER',
                'locationId' => $locId,
                'targetLocationId' => $bsdLocId,
                'qtyDelta' => 3,
                'notes' => 'Kirim stok ke cabang BSD',
            ])->assertOk();
        $this->assertEquals(8.0, (float) DB::table('product_location_stocks')->where('location_id', $locId)->where('product_id', $prdId)->value('qty_on_hand'));
        $this->assertEquals(3.0, (float) DB::table('product_location_stocks')->where('location_id', $bsdLocId)->where('product_id', $prdId)->value('qty_on_hand'));

        // 5. Bundle Create & Update + Notes + Settings
        $bndRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/product-bundles', [
                'name' => 'Bundel Fase 31',
                'bundleType' => 'REGULAR',
                'bundlePrice' => 24000,
                'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $prdId, 'quantity' => 1]],
            ])->assertCreated();
        $bndId = $bndRes->json('data.id');
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson("/api/v1/product-bundles/{$bndId}", [
                'name' => 'Bundel Fase 31 Edited',
                'bundlePrice' => 23500,
                'status' => 'ACTIVE',
            ])->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/product-notes', [
                'entityType' => 'PRODUCT',
                'entityId' => $prdId,
                'content' => 'Catatan stok fase 31',
            ])->assertCreated();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/product-settings', [
                'requireClickToViewCost' => false,
                'restrictCostToSecurityGroups' => true,
                'requireStaffSignatureOnRx' => true,
                'allowNegativeStock' => false,
            ])->assertOk()
            ->assertJsonPath('data.requireClickToViewCost', false);
    }

    public function test_fase32_and_fase33_booking_and_product_full_kreloses_parity(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $locId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $custId = DB::table('customers')->value('id');
        $subAccounts = DB::table('customer_sub_accounts')->where('customer_id', $custId)->get();
        $subId = $subAccounts->first()->id;
        $svcId = DB::table('services')->where('code', 'SRV-CONS-01')->value('id') ?? DB::table('services')->value('id');
        $staffId = DB::table('staff_profiles')->value('id');

        // 1. Repeat / Recurrence Booking + Visit Reason
        $apptRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/appointments', [
                'locationId' => $locId,
                'customerId' => $custId,
                'subAccountId' => $subId,
                'serviceId' => $svcId,
                'staffId' => $staffId,
                'startAt' => now()->addDays(2)->setTime(10, 0)->toIso8601String(),
                'endAt' => now()->addDays(2)->setTime(10, 30)->toIso8601String(),
                'visitReason' => 'Vaksinasi',
                'repeatConfig' => ['period' => 'WEEKLY', 'occurrences' => 2],
            ])->assertCreated();

        $createdIds = $apptRes->json('data.createdIds');
        $this->assertCount(2, $createdIds);
        $firstApptId = $createdIds[0];

        // 2. Two Vitals entries -> 11-Metric Vital Comparison (Latest vs Previous + change delta)
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/appointments/{$firstApptId}/vitals", [
                'temperatureC' => 38.2,
                'weightKg' => 4.0,
                'behavior' => 'Calm',
                'heartRateBpm' => 110,
            ])->assertCreated();

        $this->travel(5)->seconds();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/appointments/{$firstApptId}/vitals", [
                'temperatureC' => 38.8,
                'weightKg' => 4.5,
                'behavior' => 'Alert',
                'heartRateBpm' => 125,
                'spo2Percent' => 98,
            ])->assertCreated();

        // 3. Booking Letters create & sign
        $letRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/appointments/{$firstApptId}/letters", [
                'letterType' => 'CONSENT',
                'title' => 'Surat Persetujuan Vaksinasi',
                'body' => 'Pemilik menyetujui tindakan vaksinasi rabies dan core.',
            ])->assertCreated();
        $letterId = $letRes->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/appointments/{$firstApptId}/letters/{$letterId}/sign", [
                'signedByName' => 'Budi Santoso',
            ])->assertOk()
            ->assertJsonPath('data.isSigned', true);

        // 4. Clinical Note with Category & Anatomical Annotations
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/clinical-notes', [
                'customerId' => $custId,
                'subAccountId' => $subId,
                'appointmentId' => $firstApptId,
                'diagnosisLabel' => 'Dermatitis ringan',
                'noteCategory' => 'Operasi',
                'subjectiveText' => 'Kucing terlihat menggaruk area punggung.',
                'anatomicalAnnotations' => [
                    ['diagram' => 'CAT_DORSAL', 'x' => 50, 'y' => 40, 'label' => 'Luka garuk'],
                ],
            ])->assertCreated();

        $overviewRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson("/api/v1/appointments/{$firstApptId}/overview")
            ->assertOk();

        $vitalComparison = collect($overviewRes->json('data.vitalComparison'));
        $this->assertCount(11, $vitalComparison);
        $weightMetric = $vitalComparison->firstWhere('key', 'weightKg');
        $this->assertEquals(4.5, (float) $weightMetric['latest']);
        $this->assertEquals(4.0, (float) $weightMetric['previous']);
        $this->assertEquals(0.5, (float) $weightMetric['change']);

        $this->assertNotEmpty($overviewRes->json('data.clientContext.subAccounts'));
        $this->assertNotEmpty($overviewRes->json('data.pastBookings'));
        $this->assertNotEmpty($overviewRes->json('data.history'));
        $this->assertTrue((bool) $overviewRes->json('data.letters.0.is_signed'));
        $this->assertEquals('Operasi', $overviewRes->json('data.clinicalNotes.0.noteCategory'));
        $this->assertEquals('CAT_DORSAL', $overviewRes->json('data.clinicalNotes.0.anatomicalAnnotations.0.diagram'));

        // Switch patient if a sibling sub-account exists
        if ($subAccounts->count() > 1) {
            $otherSubId = $subAccounts->last()->id;
            $this->withHeader('Authorization', "Bearer {$ownerToken}")
                ->postJson("/api/v1/appointments/{$firstApptId}/switch-patient", [
                    'subAccountId' => $otherSubId,
                ])->assertOk()
                ->assertJsonPath('data.subAccountId', $otherSubId);
        }

        // 5. Queue transitions: CONVERT_INPATIENT_CASE -> RETURN_TO_RECEPTIONIST -> CONVERT_INPATIENT_CASE -> ASSIGN_TO_ME -> ADMIT_INPATIENT
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$firstApptId}/transition", [
                'action' => 'CONVERT_INPATIENT_CASE',
            ])->assertOk();
        $this->assertTrue((bool) DB::table('appointments')->where('id', $firstApptId)->value('is_pending_doctor_decision'));

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$firstApptId}/transition", [
                'action' => 'RETURN_TO_RECEPTIONIST',
            ])->assertOk();
        $this->assertFalse((bool) DB::table('appointments')->where('id', $firstApptId)->value('is_pending_doctor_decision'));

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$firstApptId}/transition", [
                'action' => 'CONVERT_INPATIENT_CASE',
            ])->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$firstApptId}/transition", [
                'action' => 'ASSIGN_TO_ME',
            ])->assertOk();

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/patient-queue/{$firstApptId}/transition", [
                'action' => 'ADMIT_INPATIENT',
                'inpatientDiagnosis' => 'Observasi pasca vaksin',
            ])->assertOk()
            ->assertJsonPath('data.queueStage', 'INPATIENT');
        $this->assertFalse((bool) DB::table('appointments')->where('id', $firstApptId)->value('is_pending_doctor_decision'));

        // 6. Group Product Auto-Generation of Child Variant SKUs
        $grpRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/products', [
                'sku' => 'KLR-KAO',
                'name' => 'Kaos Klinik Assya',
                'productType' => 'GROUP',
                'sellPrice' => 80000,
                'costPrice' => 40000,
                'variantOptions' => [
                    ['name' => 'Ukuran', 'options' => ['S', 'M']],
                ],
                'generateVariants' => true,
            ])->assertCreated();

        $groupId = $grpRes->json('data.id');
        $this->assertCount(2, $grpRes->json('data.generatedVariantIds'));

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson("/api/v1/products/{$groupId}")
            ->assertOk()
            ->assertJsonCount(2, 'data.childVariants');

        // 7. Location-specific Price Rule integrated into POS Sales Invoice
        $srcRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/products', [
                'sku' => 'F33-BOTOL-01',
                'name' => 'Obat Tetes Botol',
                'productType' => 'STANDARD',
                'pricingMode' => 'LOCATION',
                'sellPrice' => 90000,
                'costPrice' => 50000,
                'initialStock' => 10,
                'locationId' => $locId,
                'reminderDays' => 30,
                'reminderMessage' => 'Jadwal tetes ulang bulan depan',
            ])->assertCreated();
        $srcId = $srcRes->json('data.id');

        $dstRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/products', [
                'sku' => 'F33-ECER-01',
                'name' => 'Obat Tetes Sachet',
                'productType' => 'STANDARD',
                'sellPrice' => 10000,
                'costPrice' => 5000,
                'initialStock' => 0,
                'locationId' => $locId,
            ])->assertCreated();
        $dstId = $dstRes->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/products/{$srcId}/price-rules", [
                'ruleKind' => 'LOCATION',
                'locationId' => $locId,
                'price' => 65000,
            ])->assertCreated();

        $posInvRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $srcId, 'quantity' => 2]],
            ])->assertCreated();

        $this->assertEquals(130000.0, (float) DB::table('sales_invoices')->where('id', $posInvRes->json('data.id'))->value('subtotal'));

        // 8. Split Stock (Bagikan) & Bulk Update
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/products/{$srcId}/split-stock", [
                'locationId' => $locId,
                'targetProductId' => $dstId,
                'sourceQtyUsed' => 2,
                'targetQtyProduced' => 20,
                'notes' => 'Buka 2 botol menjadi 20 sachet',
            ])->assertOk()
            ->assertJsonPath('data.split', true);

        // Source stock: 10 init - 2 POS - 2 Split = 6; Target stock: 0 + 20 = 20
        $this->assertEquals(6.0, (float) DB::table('product_location_stocks')->where('location_id', $locId)->where('product_id', $srcId)->value('qty_on_hand'));
        $this->assertEquals(20.0, (float) DB::table('product_location_stocks')->where('location_id', $locId)->where('product_id', $dstId)->value('qty_on_hand'));

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/products/bulk-update', [
                'productIds' => [$srcId, $dstId],
                'priceAdjustPercent' => 10,
            ])->assertOk()
            ->assertJsonPath('data.updatedCount', 2);

        $this->assertEquals(99000.0, (float) DB::table('products')->where('id', $srcId)->value('sell_price'));
        $this->assertEquals(11000.0, (float) DB::table('products')->where('id', $dstId)->value('sell_price'));
    }

    public function test_fase34_restock_suggestions_budget_rounding_and_bundle_price_groups(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $locId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $custId = DB::table('customers')->value('id');

        // 1. Create inventory-tracked product (15 init, sell 50000, cost 25000 -> 50% margin)
        $prdRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/products', [
                'sku' => 'F34-RST-01',
                'name' => 'Vitamin Bulu F34',
                'productType' => 'STANDARD',
                'sellPrice' => 50000,
                'costPrice' => 25000,
                'initialStock' => 15,
                'locationId' => $locId,
                'reorderPoint' => 4,
            ])->assertCreated();
        $prdId = $prdRes->json('data.id');

        // Record a POS SALE of qty 6 -> ledger movement SALE (-6), leaving stockOnHand = 9
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $prdId, 'quantity' => 6]],
            ])->assertCreated();

        // 2. Verify Restock Suggestions returns soldLast30Days=6, avgDailySales=0.2, daysOfStockLeft=45, grossMarginPercent=50
        $sugRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson("/api/v1/restock-suggestions?locationId={$locId}")
            ->assertOk();

        $row = collect($sugRes->json('data'))->firstWhere('productId', $prdId);
        $this->assertNotNull($row);
        $this->assertEquals(9.0, (float) $row['stockOnHand']);
        $this->assertEquals(6.0, (float) $row['soldLast30Days']);
        $this->assertEquals(0.2, (float) $row['avgDailySales']);
        $this->assertEquals(45.0, (float) $row['daysOfStockLeft']);
        $this->assertEquals(50.0, (float) $row['grossMarginPercent']);

        // 3. Create Restock Order with applyRounding + roundingUnit=10 (qty 13 -> rounded to 20) + budgetLimit=600000
        $rstRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/restock-orders', [
                'locationId' => $locId,
                'reasonType' => 'SCHEDULED',
                'status' => 'ORDERED',
                'budgetLimit' => 600000,
                'roundingUnit' => 10,
                'applyRounding' => true,
                'items' => [['productId' => $prdId, 'orderedQty' => 13, 'unitCost' => 25000]],
            ])->assertCreated()
            ->assertJsonPath('data.totalCost', 500000);

        $rstId = $rstRes->json('data.id');
        $this->assertEquals(20.0, (float) DB::table('restock_order_items')->where('restock_order_id', $rstId)->value('ordered_qty'));
        $this->assertEquals(600000.0, (float) DB::table('restock_orders')->where('id', $rstId)->value('budget_limit'));
        $this->assertEquals(10, (int) DB::table('restock_orders')->where('id', $rstId)->value('rounding_unit'));

        // 4. Create Bundle with Additional Price Groups (Kelompok Harga Tambahan) & sell via POS
        $bndRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/product-bundles', [
                'name' => 'Paket Vitamin F34',
                'bundleType' => 'REGULAR',
                'locationId' => $locId,
                'bundlePrice' => 50000,
                'additionalPriceGroups' => [
                    ['groupName' => 'Grosir >= 3', 'minQty' => 3, 'price' => 42000],
                ],
                'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $prdId, 'quantity' => 1]],
            ])->assertCreated();
        $bndId = $bndRes->json('data.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/product-bundles')
            ->assertOk()
            ->assertJsonFragment(['groupName' => 'Grosir >= 3', 'price' => 42000]);

        // Selling qty 3 of Bundle hits additionalPriceGroups price 42000 * 3 = 126000 subtotal & deducts 3 units from prdId (9 - 3 = 6)
        $bndInvRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'BUNDLE', 'itemRefId' => $bndId, 'quantity' => 3]],
            ])->assertCreated();

        $this->assertEquals(126000.0, (float) DB::table('sales_invoices')->where('id', $bndInvRes->json('data.id'))->value('subtotal'));
        $this->assertEquals(6.0, (float) DB::table('product_location_stocks')->where('location_id', $locId)->where('product_id', $prdId)->value('qty_on_hand'));

        // 5. Real SQL Weekly salesComparison buckets (current week vs 32 days ago)
        $invTodayId = $bndInvRes->json('data.id');
        $todayAmount = (float) DB::table('sales_invoices')->where('id', $invTodayId)->value('total_amount');

        $prevInvRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/sales-invoices', [
                'locationId' => $locId,
                'customerId' => $custId,
                'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $prdId, 'quantity' => 1]],
            ])->assertCreated();
        $prevInvId = $prevInvRes->json('data.id');
        $prevAmount = (float) DB::table('sales_invoices')->where('id', $prevInvId)->value('total_amount');

        DB::table('sales_invoices')->where('id', $prevInvId)->update([
            'issue_date' => now()->subDays(32),
        ]);

        $dashRes = $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson("/api/v1/dashboard/overview?locationId={$locId}")
            ->assertOk();

        $weeks = $dashRes->json('data.salesComparison');
        $this->assertCount(4, $weeks);
        $this->assertGreaterThanOrEqual($todayAmount, (float) $weeks[3]['current']);
        $this->assertGreaterThanOrEqual($prevAmount, (float) $weeks[3]['previous']);
    }

    public function test_fase35_refresh_token_password_management_and_clinic_branding(): void
    {
        $this->seed(DatabaseSeeder::class);

        // 1. Login returns persistent refreshToken, refresh rotates token & invalidates old one
        $loginRes = $this->postJson('/api/v1/auth/login', [
            'tenantCode' => 'assya-clinic',
            'identifier' => 'admin@assya.id',
            'password' => 'AssyaDemo!2026',
        ])->assertOk();

        $access1 = $loginRes->json('data.accessToken');
        $refresh1 = $loginRes->json('data.refreshToken');
        $this->assertNotEmpty($refresh1);

        $refreshRes = $this->postJson('/api/v1/auth/refresh', [
            'refreshToken' => $refresh1,
        ])->assertOk();

        $access2 = $refreshRes->json('data.accessToken');
        $refresh2 = $refreshRes->json('data.refreshToken');
        $this->assertNotSame($refresh1, $refresh2);

        // Old refresh token cannot be replayed (rotation)
        $this->postJson('/api/v1/auth/refresh', ['refreshToken' => $refresh1])->assertStatus(401);

        // 2. Self-service Change Password rejects wrong current password, updates hash & revokes tokens
        $this->withHeader('Authorization', "Bearer {$access2}")
            ->postJson('/api/v1/auth/change-password', [
                'currentPassword' => 'WrongPassword!123',
                'newPassword' => 'NewAssyaPass!2026',
                'newPassword_confirmation' => 'NewAssyaPass!2026',
            ])->assertStatus(422);

        $this->withHeader('Authorization', "Bearer {$access2}")
            ->postJson('/api/v1/auth/change-password', [
                'currentPassword' => 'AssyaDemo!2026',
                'newPassword' => 'NewAssyaPass!2026',
                'newPassword_confirmation' => 'NewAssyaPass!2026',
            ])->assertOk()
            ->assertJsonPath('data.changed', true);

        // Refresh token from before password change is revoked
        $this->postJson('/api/v1/auth/refresh', ['refreshToken' => $refresh2])->assertStatus(401);

        // New password works cleanly & logout revokes new refresh token
        $reloginRes = $this->postJson('/api/v1/auth/login', [
            'tenantCode' => 'assya-clinic',
            'identifier' => 'admin@assya.id',
            'password' => 'NewAssyaPass!2026',
        ])->assertOk();
        $ownerToken = $reloginRes->json('data.accessToken');
        $refresh3 = $reloginRes->json('data.refreshToken');

        // 3. Admin Reset Staff Password unlocks & updates password for Dr. Rina
        $vetStaffId = DB::table('staff_profiles')
            ->join('users', 'users.id', '=', 'staff_profiles.user_id')
            ->where('users.email', 'rina@assya.id')
            ->value('staff_profiles.id');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson("/api/v1/staff/{$vetStaffId}/reset-password", [
                'newPassword' => 'VetResetPass!2026',
            ])->assertOk()
            ->assertJsonPath('data.reset', true);

        $this->postJson('/api/v1/auth/login', [
            'tenantCode' => 'assya-clinic',
            'identifier' => 'rina@assya.id',
            'password' => 'VetResetPass!2026',
        ])->assertOk();

        // 4. Clinic Branding & Letterhead CRUD
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->getJson('/api/v1/clinic-branding')
            ->assertOk()
            ->assertJsonPath('data.clinicName', 'AssyaVetClinic');

        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->putJson('/api/v1/clinic-branding', [
                'clinicName' => 'Assya Vet Clinic Kemang',
                'logoUrl' => '/storage/uploads/logo-assya.png',
                'tagline' => 'Rumah Sakit Hewan Modern',
                'phone' => '021-7190011',
                'email' => 'care@assyavetclinic.com',
                'addressLine' => 'Jl. Kemang Raya No. 45, Jakarta Selatan',
                'receiptFooter' => 'Lekas sembuh untuk sahabat berbulu Anda.',
            ])->assertOk()
            ->assertJsonPath('data.clinicName', 'Assya Vet Clinic Kemang')
            ->assertJsonPath('data.logoUrl', '/storage/uploads/logo-assya.png');

        // 5. Logout revokes refresh token
        $this->withHeader('Authorization', "Bearer {$ownerToken}")
            ->postJson('/api/v1/auth/logout', ['refreshToken' => $refresh3])
            ->assertOk();
        $this->postJson('/api/v1/auth/refresh', ['refreshToken' => $refresh3])->assertStatus(401);
    }

    public function test_fase36_outbound_dispatch_reminders_public_online_booking_and_satusehat(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $headers = ['Authorization' => "Bearer {$ownerToken}"];

        Mail::fake();
        Http::fake([
            'https://wa.assya.test/send' => Http::sequence()
                ->push(['id' => 'wa-msg-01'], 200)
                ->push(['id' => 'wa-msg-02'], 200)
                ->push(['id' => 'wa-msg-03'], 200)
                ->push(['id' => 'wa-msg-04'], 200)
                ->push(['error' => 'Gateway error'], 500),
            'https://satusehat.test/oauth2/v1/accesstoken*' => Http::response([
                'access_token' => 'ss-tok-999',
                'expires_in' => 3600,
            ], 200),
            'https://satusehat.test/fhir-r4/v1/Patient' => Http::response([
                'resourceType' => 'Patient',
                'id' => 'P123456789',
            ], 201),
        ]);

        // Setup customer + pet + location + service
        $locId = DB::table('locations')->where('status', 'ACTIVE')->value('id');
        $svcId = DB::table('services')->where('status', 'ACTIVE')->value('id');
        $custId = $this->withHeaders($headers)->postJson('/api/v1/customers', [
            'customerType' => 'INDIVIDUAL',
            'firstName' => 'Siti',
            'lastName' => 'Nurhaliza',
            'phone' => '081299988877',
            'email' => 'siti.test@assya.id',
        ])->assertStatus(201)->json('data.id');

        $subId = $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/sub-accounts", [
            'name' => 'Kiko',
            'subjectKind' => 'PET',
            'species' => 'Kucing',
        ])->assertStatus(201)->json('data.id');

        // 1. Real WhatsApp & Email dispatch via channel gateway
        $this->withHeaders($headers)->putJson('/api/v1/messaging-channels', [
            'channel' => 'WHATSAPP',
            'providerName' => 'Fonnte Webhook',
            'apiKeyOrConfig' => json_encode(['webhookUrl' => 'https://wa.assya.test/send', 'apiKey' => 'wa-secret']),
            'isActive' => true,
        ])->assertOk();

        $waRes = $this->withHeaders($headers)->postJson('/api/v1/messages/threads', [
            'category' => 'CUSTOMER',
            'customerId' => $custId,
            'channel' => 'WHATSAPP',
            'subject' => 'Halo Klinik',
            'bodyText' => 'Jadwal konsultasi Kiko dikonfirmasi.',
        ])->assertStatus(201);
        $this->assertSame('SENT', $waRes->json('data.deliveryStatus'));
        $this->assertSame('wa-msg-01', $waRes->json('data.externalMessageId'));

        $emailRes = $this->withHeaders($headers)->postJson('/api/v1/messages/threads', [
            'category' => 'CUSTOMER',
            'customerId' => $custId,
            'channel' => 'EMAIL',
            'subject' => 'Kwitansi Digital',
            'bodyText' => 'Terima kasih atas kunjungan Anda.',
        ])->assertStatus(201);
        $this->assertSame('SENT', $emailRes->json('data.deliveryStatus'));

        // 2. Automated reminders (Customer due + H-1 Booking + Product reminder_days) + daily idempotency
        $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/reminders", [
            'title' => 'Kontrol Luka Pasca Steril',
            'dueDate' => now()->toDateString(),
            'channel' => 'WHATSAPP',
        ])->assertStatus(201);

        $this->withHeaders($headers)->postJson('/api/v1/appointments', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $subId,
            'serviceId' => $svcId,
            'startAt' => now()->addDay()->setTime(10, 0)->toIso8601String(),
            'endAt' => now()->addDay()->setTime(10, 30)->toIso8601String(),
        ])->assertStatus(201);

        $prodId = $this->withHeaders($headers)->postJson('/api/v1/products', [
            'sku' => 'REM-PRD-' . strtoupper(Str::random(4)),
            'name' => 'Obat Tetes Kutu Bulanan',
            'productType' => 'STANDARD',
            'unitName' => 'Tube',
            'sellPrice' => 85000,
            'costPrice' => 45000,
            'createBookingReminder' => true,
            'reminderDays' => 7,
            'reminderMessage' => 'Waktunya tetes kutu ulang untuk anabul Anda.',
        ])->assertStatus(201)->json('data.id');

        $invId = (string) Str::uuid();
        $tenantId = DB::table('tenants')->where('code', 'assya-clinic')->value('id');
        DB::table('sales_invoices')->insert([
            'id' => $invId,
            'tenant_id' => $tenantId,
            'location_id' => $locId,
            'customer_id' => $custId,
            'sub_account_id' => $subId,
            'invoice_no' => 'INV-REM-' . strtoupper(Str::random(5)),
            'issue_date' => now()->subDays(7),
            'subtotal' => 85000,
            'total_amount' => 85000,
            'paid_amount' => 85000,
            'balance_due' => 0,
            'payment_status' => 'PAID',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('sales_invoice_items')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'invoice_id' => $invId,
            'item_kind' => 'PRODUCT',
            'item_ref_id' => $prodId,
            'description' => 'Obat Tetes Kutu Bulanan',
            'quantity' => 1,
            'unit_price' => 85000,
            'line_total' => 85000,
        ]);

        $run1 = $this->withHeaders($headers)->postJson('/api/v1/reminders/run-due')->assertOk();
        $this->assertGreaterThanOrEqual(3, $run1->json('data.processed'));
        $this->assertGreaterThanOrEqual(1, $run1->json('data.breakdown.CUSTOMER_REMINDER'));
        $this->assertGreaterThanOrEqual(1, $run1->json('data.breakdown.BOOKING_H1'));
        $this->assertGreaterThanOrEqual(1, $run1->json('data.breakdown.PRODUCT_REMINDER'));

        // Idempotent second run on the same day dispatches zero duplicates
        $run2 = $this->withHeaders($headers)->postJson('/api/v1/reminders/run-due')->assertOk();
        $this->assertSame(0, $run2->json('data.processed'));

        // Verify FAILED message captures error_message cleanly
        $failRes = $this->withHeaders($headers)->postJson('/api/v1/messages/threads', [
            'category' => 'CUSTOMER',
            'customerId' => $custId,
            'channel' => 'WHATSAPP',
            'subject' => 'Uji Gagal Gateway',
            'bodyText' => 'Harus tercatat FAILED.',
        ])->assertStatus(201);
        $this->assertSame('FAILED', $failRes->json('data.deliveryStatus'));
        $this->assertNotEmpty($failRes->json('data.errorMessage'));

        // 3. Public Online Booking Portal -> lands directly in ONLINE queue tab
        $portalMeta = $this->getJson('/api/v1/public/online-booking/assya-clinic')->assertOk();
        $this->assertNotEmpty($portalMeta->json('data.locations'));
        $this->assertNotEmpty($portalMeta->json('data.services'));

        $bookRes = $this->postJson('/api/v1/public/online-booking/assya-clinic', [
            'locationId' => $locId,
            'serviceId' => $svcId,
            'startAt' => now()->addDays(2)->setTime(11, 0)->toIso8601String(),
            'firstName' => 'Bambang',
            'lastName' => 'Online',
            'phone' => '081377766655',
            'email' => 'bambang.ol@assya.id',
            'petName' => 'MiloOnline',
            'species' => 'Kucing',
            'notes' => 'Booking dari website publik',
        ])->assertStatus(201);
        $this->assertSame('ONLINE', $bookRes->json('data.queueStage'));
        $this->assertFalse($bookRes->json('data.isConfirmed'));

        $onlineQueue = $this->withHeaders($headers)->getJson('/api/v1/patient-queue?tab=ONLINE')->assertOk();
        $names = collect($onlineQueue->json('data.items'))->pluck('patientName')->all();
        $this->assertContains('MiloOnline', $names);

        // 4. Configurable SATUSEHAT OAuth2 + FHIR Sync
        $this->withHeaders($headers)->putJson('/api/v1/integrations/satusehat/config', [
            'environment' => 'STAGING',
            'organizationId' => 'ORG-ASSYA-01',
            'authBaseUrl' => 'https://satusehat.test/oauth2/v1',
            'fhirBaseUrl' => 'https://satusehat.test/fhir-r4/v1',
            'clientId' => 'demo-client-id',
            'clientSecret' => 'demo-client-secret',
            'isActive' => true,
        ])->assertOk();

        $cfgGet = $this->withHeaders($headers)->getJson('/api/v1/integrations/satusehat/config')->assertOk();
        $this->assertTrue($cfgGet->json('data.hasCredentials'));
        $this->assertSame('STAGING', $cfgGet->json('data.environment'));

        $syncRes = $this->withHeaders($headers)->postJson('/api/v1/integrations/satusehat/sync', [
            'subAccountId' => $subId,
            'resourceType' => 'PATIENT',
        ])->assertStatus(201);
        $this->assertSame('P123456789', $syncRes->json('data.ihsResourceId'));
        $this->assertSame('STAGING', $syncRes->json('data.mode'));
        $this->assertSame('P123456789', DB::table('customer_sub_accounts')->where('id', $subId)->value('satusehat_ihs_id'));
    }

    public function test_fase37_security_hardening_rbac_idempotency_audit_and_backup(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $vetToken = $this->loginAs('rina@assya.id');
        $ownerHeaders = ['Authorization' => "Bearer {$ownerToken}"];
        $vetHeaders = ['Authorization' => "Bearer {$vetToken}"];

        // 1. Security HTTP Headers present on API response
        $meRes = $this->withHeaders($ownerHeaders)->getJson('/api/v1/auth/me')->assertOk();
        $meRes->assertHeader('X-Content-Type-Options', 'nosniff');
        $meRes->assertHeader('X-Frame-Options', 'SAMEORIGIN');
        $meRes->assertHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

        // 2. Strict Granular RBAC blocks non-owner Veterinarian on admin/finance/security endpoints
        $this->withHeaders($vetHeaders)->getJson('/api/v1/system/backup-export')->assertStatus(403);
        $this->withHeaders($vetHeaders)->getJson('/api/v1/audit-logs/export')->assertStatus(403);
        $this->withHeaders($vetHeaders)->putJson('/api/v1/integrations/satusehat/config', [
            'environment' => 'SIMULATION',
            'authBaseUrl' => 'https://example.test/auth',
            'fhirBaseUrl' => 'https://example.test/fhir',
            'isActive' => false,
        ])->assertStatus(403);
        $this->withHeaders($vetHeaders)->postJson('/api/v1/refunds', [])->assertStatus(403);

        // 3. Idempotency replay & payload mismatch protection on POS Invoice & Stock Adjust
        $locId = DB::table('locations')->where('status', 'ACTIVE')->value('id');
        $custId = DB::table('customers')->whereNull('deleted_at')->value('id');
        $svcId = DB::table('services')->where('status', 'ACTIVE')->value('id');
        $prodId = DB::table('products')->whereNull('deleted_at')->value('id');

        $invPayload = [
            'locationId' => $locId,
            'customerId' => $custId,
            'notes' => 'Idempotent POS Test',
            'items' => [['itemKind' => 'SERVICE', 'itemRefId' => $svcId, 'quantity' => 1]],
        ];

        $idemKey = 'idem-inv-' . Str::random(10);
        $firstInv = $this->withHeaders([...$ownerHeaders, 'X-Idempotency-Key' => $idemKey])
            ->postJson('/api/v1/sales-invoices', $invPayload)
            ->assertStatus(201);
        $firstId = $firstInv->json('data.id');

        $replayInv = $this->withHeaders([...$ownerHeaders, 'X-Idempotency-Key' => $idemKey])
            ->postJson('/api/v1/sales-invoices', $invPayload)
            ->assertStatus(201);
        $replayInv->assertHeader('X-Idempotent-Replay', 'true');
        $this->assertSame($firstId, $replayInv->json('data.id'));

        $mismatchPayload = $invPayload;
        $mismatchPayload['items'][0]['quantity'] = 2;
        $this->withHeaders([...$ownerHeaders, 'X-Idempotency-Key' => $idemKey])
            ->postJson('/api/v1/sales-invoices', $mismatchPayload)
            ->assertStatus(409);

        // Stock Adjust idempotency: applying +5 twice with same key changes stock only once
        $beforeStock = (float) DB::table('product_location_stocks')
            ->where('product_id', $prodId)
            ->where('location_id', $locId)
            ->sum('qty_on_hand');

        $adjKey = 'idem-stk-' . Str::random(10);
        $adjPayload = ['mode' => 'ADJUST', 'locationId' => $locId, 'qtyDelta' => 5, 'notes' => 'Idem Stock'];
        $this->withHeaders([...$ownerHeaders, 'Idempotency-Key' => $adjKey])
            ->postJson("/api/v1/products/{$prodId}/adjust-stock", $adjPayload)
            ->assertOk();
        $replayAdj = $this->withHeaders([...$ownerHeaders, 'Idempotency-Key' => $adjKey])
            ->postJson("/api/v1/products/{$prodId}/adjust-stock", $adjPayload)
            ->assertOk();
        $replayAdj->assertHeader('X-Idempotent-Replay', 'true');

        $afterStock = (float) DB::table('product_location_stocks')
            ->where('product_id', $prodId)
            ->where('location_id', $locId)
            ->sum('qty_on_hand');
        $this->assertEqualsWithDelta($beforeStock + 5, $afterStock, 0.01);

        // 4. Auth Login Rate Limiting (429 Too Many Requests)
        Config::set('app.auth_rate_limit', 2);
        $rateEmail = 'ratelimit-' . Str::random(6) . '@assya.id';
        $this->postJson('/api/v1/auth/login', ['tenantCode' => 'assya-clinic', 'identifier' => $rateEmail, 'password' => 'wrong'])->assertStatus(401);
        $this->postJson('/api/v1/auth/login', ['tenantCode' => 'assya-clinic', 'identifier' => $rateEmail, 'password' => 'wrong'])->assertStatus(401);
        $this->postJson('/api/v1/auth/login', ['tenantCode' => 'assya-clinic', 'identifier' => $rateEmail, 'password' => 'wrong'])->assertStatus(429);
        Config::set('app.auth_rate_limit', 300);

        // 5. Tenant JSON Backup Snapshot + Audit Log Filtering + CSV Export
        $backupRes = $this->withHeaders($ownerHeaders)->get('/api/v1/system/backup-export')->assertOk();
        $backupJson = json_decode((string) $backupRes->getContent(), true);
        $this->assertSame('assya-erp-backup-v1', $backupJson['schemaVersion']);
        $this->assertSame(64, strlen($backupJson['sha256Checksum']));
        $this->assertNotEmpty($backupJson['tables']['customers']);

        $auditFiltered = $this->withHeaders($ownerHeaders)->getJson('/api/v1/audit-logs?moduleKey=IAM&search=BACKUP_EXPORTED')->assertOk();
        $this->assertNotEmpty($auditFiltered->json('data'));
        $this->assertSame('BACKUP_EXPORTED', $auditFiltered->json('data.0.action'));
        $this->assertSame('admin', $auditFiltered->json('data.0.actor_username'));

        $csvRes = $this->withHeaders($ownerHeaders)->get('/api/v1/audit-logs/export?moduleKey=IAM')->assertOk();
        $this->assertStringContainsString('text/csv', (string) $csvRes->headers->get('Content-Type'));
        $this->assertStringContainsString('BACKUP_EXPORTED', (string) $csvRes->getContent());
    }

    public function test_fase38_notification_center_lifecycle(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $ownerHeaders = ['Authorization' => "Bearer {$ownerToken}"];

        $locId = DB::table('locations')->where('status', 'ACTIVE')->value('id');
        $svcId = DB::table('services')->where('status', 'ACTIVE')->value('id');

        // Public online booking triggers real notification row for clinic user
        $this->postJson('/api/v1/public/online-booking/assya-clinic', [
            'locationId' => $locId,
            'serviceId' => $svcId,
            'startAt' => now()->addDays(3)->setTime(14, 0)->toIso8601String(),
            'firstName' => 'Notif',
            'lastName' => 'Tester',
            'phone' => '081355544433',
            'petName' => 'CimoyNotif',
            'species' => 'Kucing',
        ])->assertStatus(201);

        $list1 = $this->withHeaders($ownerHeaders)->getJson('/api/v1/notifications')->assertOk();
        $this->assertGreaterThanOrEqual(1, $list1->json('data.unreadCount'));
        $notifId = $list1->json('data.items.0.id');
        $this->assertNotEmpty($notifId);

        $this->withHeaders($ownerHeaders)->postJson("/api/v1/notifications/{$notifId}/read")->assertOk();
        $this->withHeaders($ownerHeaders)->postJson('/api/v1/notifications/read-all')->assertOk();

        $list2 = $this->withHeaders($ownerHeaders)->getJson('/api/v1/notifications')->assertOk();
        $this->assertSame(0, $list2->json('data.unreadCount'));
    }

    public function test_fase39_jalur2_jalur3_and_jalur5_end_to_end(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $headers = ['Authorization' => "Bearer {$ownerToken}"];

        Http::fake([
            'https://r2.assya.test/*' => Http::response('', 200),
            'https://wa.assya.test/send' => Http::response(['id' => 'wa-reply-99'], 200),
        ]);

        $locPusatId = DB::table('locations')->where('status', 'ACTIVE')->value('id');
        $svcId = DB::table('services')->where('status', 'ACTIVE')->value('id');

        // Create second branch for inter-branch stock transfer
        $locCabang2Id = $this->withHeaders($headers)->postJson('/api/v1/locations', [
            'code' => 'CAB-SEL',
            'name' => 'Assya Vet Cabang Selatan',
            'locationType' => 'BRANCH',
            'city' => 'Jakarta Selatan',
        ])->assertStatus(201)->json('data.id');

        // Create customer + pet
        $custId = $this->withHeaders($headers)->postJson('/api/v1/customers', [
            'customerType' => 'INDIVIDUAL',
            'firstName' => 'Dewi',
            'lastName' => 'Lestari',
            'phone' => '081277788899',
            'email' => 'dewi.portal@assya.id',
        ])->assertStatus(201)->json('data.id');

        $subId = $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/sub-accounts", [
            'name' => 'Mochi',
            'subjectKind' => 'PET',
            'species' => 'Kucing',
            'breed' => 'Scottish Fold',
        ])->assertStatus(201)->json('data.id');

        // --- JALUR 5A: Configure Cloudflare R2 / S3 Object Storage & Upload Lab Attachment ---
        $this->withHeaders($headers)->putJson('/api/v1/integrations/media-storage/config', [
            'driver' => 'S3_COMPATIBLE',
            'endpointUrl' => 'https://r2.assya.test',
            'region' => 'auto',
            'bucketName' => 'assya-bucket',
            'publicBaseUrl' => 'https://cdn.assya.test',
            'pathPrefix' => 'vet-files',
            'accessKey' => 'R2ACCESSKEY123',
            'secretKey' => 'R2SECRETKEY456',
            'isActive' => true,
        ])->assertOk();

        $labFile = UploadedFile::fake()->create('hematologi-mochi.pdf', 120, 'application/pdf');
        $attRes = $this->withHeaders($headers)->post("/api/v1/patients/{$subId}/attachments", [
            'category' => 'LAB_RESULT',
            'title' => 'Hematologi Lengkap Mochi',
            'resultSummary' => 'Leukosit normal, trombosit stabil.',
            'isVisibleInPortal' => true,
            'file' => $labFile,
        ])->assertStatus(201);
        $this->assertSame('S3_COMPATIBLE', $attRes->json('data.storageDriver'));
        $this->assertStringStartsWith('https://cdn.assya.test/vet-files/medical-attachments/', (string) $attRes->json('data.fileUrl'));

        // --- JALUR 2: Vaccination Health Book, Inpatient Observation Sheet & Digital Canvas Signature ---
        $vacRes = $this->withHeaders($headers)->postJson("/api/v1/patients/{$subId}/vaccinations", [
            'recordKind' => 'VACCINE',
            'vaccineName' => 'Felocel 4 (FVRCP)',
            'batchNumber' => 'LOT-FVR-2026',
            'doseText' => '1 ml SC',
            'weightKg' => 3.8,
            'temperatureC' => 38.4,
            'administeredDate' => now()->toDateString(),
            'nextDueDate' => now()->addDays(2)->toDateString(),
            'reminderChannel' => 'WHATSAPP',
            'notes' => 'Kondisi sehat, nafsu makan baik.',
        ])->assertStatus(201);
        $this->assertStringStartsWith('VCERT-', (string) $vacRes->json('data.certificateNo'));
        $this->assertNotEmpty($vacRes->json('data.reminderId'));

        $inpatientApptId = $this->withHeaders($headers)->postJson('/api/v1/appointments', [
            'locationId' => $locPusatId,
            'customerId' => $custId,
            'subAccountId' => $subId,
            'serviceId' => $svcId,
            'startAt' => now()->toIso8601String(),
            'endAt' => now()->addHour()->toIso8601String(),
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$inpatientApptId}/transition", [
            'action' => 'ADMIT_INPATIENT',
            'inpatientDiagnosis' => 'Gastroenteritis Akut + Dehidrasi Ringan',
            'inpatientTreatment' => 'Terapi cairan RL & antiemetik',
        ])->assertOk();

        $obsId = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$inpatientApptId}/inpatient-logs", [
            'category' => 'FLUID_THERAPY',
            'instruction' => 'Infus Ringer Laktat 12 ml/jam',
            'temperatureC' => 38.6,
            'weightKg' => 3.85,
            'appetiteStatus' => 'NORMAL',
            'taskStatus' => 'PENDING',
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->patchJson("/api/v1/appointments/{$inpatientApptId}/inpatient-logs/{$obsId}", [
            'taskStatus' => 'DONE',
            'eliminationNotes' => 'Urin jernih, feses padat',
        ])->assertOk();

        $obsSheet = $this->withHeaders($headers)->getJson("/api/v1/appointments/{$inpatientApptId}/inpatient-logs")->assertOk();
        $this->assertSame(1, $obsSheet->json('data.summary.doneTasks'));
        $this->assertCount(1, $obsSheet->json('data.vitalsTrend'));

        // Digital Canvas Signature on Consent Letter
        $letterId = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$inpatientApptId}/letters", [
            'letterType' => 'CONSENT',
            'title' => 'Persetujuan Rawat Inap Intensif',
            'body' => 'Saya menyetujui tindakan terapi cairan dan observasi rawat inap untuk Mochi.',
        ])->assertStatus(201)->json('data.id');

        $samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        $this->withHeaders($headers)->postJson("/api/v1/appointments/{$inpatientApptId}/letters/{$letterId}/sign", [
            'signedByName' => 'Dewi Lestari',
            'signatureDataUrl' => $samplePng,
        ])->assertOk();

        $ov = $this->withHeaders($headers)->getJson("/api/v1/appointments/{$inpatientApptId}/overview")->assertOk();
        $this->assertSame($samplePng, $ov->json('data.letters.0.signature_data_url'));
        $this->assertCount(1, $ov->json('data.inpatientLogs'));

        // --- JALUR 3A: Pet Owner Self-Service Portal (PIN + Magic Token + Health Book + Inpatient Status) ---
        $portalAccess = $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/portal-access")->assertOk();
        $pin = $portalAccess->json('data.pin');
        $this->assertNotEmpty($pin);

        $portalAuth = $this->postJson('/api/v1/public/owner-portal/assya-clinic/auth', [
            'contact' => '081277788899',
            'secret' => $pin,
        ])->assertOk();
        $portalJwt = $portalAuth->json('data.portalToken');

        $portalDash = $this->withHeader('Authorization', "Bearer {$portalJwt}")
            ->getJson('/api/v1/public/owner-portal/assya-clinic/dashboard')
            ->assertOk();
        $this->assertSame('Dewi Lestari', $portalDash->json('data.owner.fullName'));
        $this->assertSame('Felocel 4 (FVRCP)', $portalDash->json('data.pets.0.vaccinations.0.vaccineName'));
        $this->assertSame('Hematologi Lengkap Mochi', $portalDash->json('data.pets.0.attachments.0.title'));
        $this->assertNotNull($portalDash->json('data.pets.0.activeInpatient'));

        // --- JALUR 3B: 2-Way WhatsApp Inbound Webhook + "YA" Auto-Confirmation + Thread Reply ---
        $this->withHeaders($headers)->putJson('/api/v1/messaging-channels', [
            'channel' => 'WHATSAPP',
            'providerName' => 'Fonnte 2-Way',
            'apiKeyOrConfig' => json_encode(['webhookUrl' => 'https://wa.assya.test/send', 'apiKey' => 'wa-tok']),
            'webhookSecret' => 'wh-secret-2026',
            'isActive' => true,
        ])->assertOk();

        $onlineApptId = $this->postJson('/api/v1/public/online-booking/assya-clinic', [
            'locationId' => $locPusatId,
            'serviceId' => $svcId,
            'startAt' => now()->addDay()->setTime(15, 0)->toIso8601String(),
            'firstName' => 'Dewi',
            'lastName' => 'Lestari',
            'phone' => '081277788899',
            'petName' => 'Mochi',
            'species' => 'Kucing',
        ])->assertStatus(201)->json('data.appointmentId');

        // Rejects invalid webhook secret
        $this->postJson('/api/v1/public/webhooks/whatsapp/assya-clinic', [
            'sender' => '6281277788899',
            'message' => 'YA',
        ])->assertStatus(401);

        // Accepts valid webhook secret, logs INBOX message & auto-confirms ONLINE booking -> SCHEDULED
        $whRes = $this->withHeader('X-Webhook-Secret', 'wh-secret-2026')
            ->postJson('/api/v1/public/webhooks/whatsapp/assya-clinic', [
                'sender' => '6281277788899',
                'message' => 'YA',
                'id' => 'wa-in-001',
            ])->assertStatus(201);
        $this->assertSame('APPOINTMENT_CONFIRMED', $whRes->json('data.autoAction'));
        $this->assertSame($onlineApptId, $whRes->json('data.appointmentId'));

        $confirmedRow = DB::table('appointments')->where('id', $onlineApptId)->first();
        $this->assertTrue((bool) $confirmedRow->is_confirmed);
        $this->assertSame('SCHEDULED', $confirmedRow->queue_stage);

        $inThreadId = $whRes->json('data.threadId');
        $replyRes = $this->withHeaders($headers)->postJson("/api/v1/messages/threads/{$inThreadId}/reply", [
            'channel' => 'WHATSAPP',
            'bodyText' => 'Terima kasih Ibu Dewi, jadwal Mochi besok pukul 15:00 sudah terkonfirmasi.',
        ])->assertStatus(201);
        $this->assertSame('SENT', $replyRes->json('data.deliveryStatus'));

        // --- JALUR 5B: Scheduled Stock Opname & Multi-Stage Inter-Branch Stock Transfer ---
        $prodId = $this->withHeaders($headers)->postJson('/api/v1/products', [
            'sku' => 'OPN-VAC-' . strtoupper(Str::random(4)),
            'name' => 'Vaksin Rabies Vet 1 Dosis',
            'productType' => 'STANDARD',
            'unitName' => 'Vial',
            'sellPrice' => 150000,
            'costPrice' => 80000,
            'trackInventory' => true,
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/products/{$prodId}/adjust-stock", [
            'mode' => 'ADJUST',
            'locationId' => $locPusatId,
            'qtyDelta' => 20,
            'batchNumber' => 'RAB-LOT-01',
        ])->assertOk();

        $opnameId = $this->withHeaders($headers)->postJson('/api/v1/stock-opnames', [
            'locationId' => $locPusatId,
            'title' => 'Opname Vaksin Desember',
            'scheduledDate' => now()->toDateString(),
            'productIds' => [$prodId],
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->putJson("/api/v1/stock-opnames/{$opnameId}/counts", [
            'items' => [
                ['productId' => $prodId, 'countedQty' => 18, 'reasonNotes' => '2 vial pecah saat handling'],
            ],
        ])->assertOk();

        $finRes = $this->withHeaders($headers)->postJson("/api/v1/stock-opnames/{$opnameId}/finalize")->assertOk();
        $this->assertSame('COMPLETED', $finRes->json('data.status'));
        $this->assertSame(1, $finRes->json('data.adjustedItems'));

        $pusatQtyAfterOpname = (float) DB::table('product_location_stocks')
            ->where('location_id', $locPusatId)
            ->where('product_id', $prodId)
            ->value('qty_on_hand');
        $this->assertEqualsWithDelta(18.0, $pusatQtyAfterOpname, 0.001);

        // Multi-stage transfer: REQUESTED -> SHIP (IN_TRANSIT) -> RECEIVE (RECEIVED)
        $trfId = $this->withHeaders($headers)->postJson('/api/v1/stock-transfers', [
            'sourceLocationId' => $locPusatId,
            'targetLocationId' => $locCabang2Id,
            'notes' => 'Stok awal cabang selatan',
            'items' => [
                ['productId' => $prodId, 'requestedQty' => 5, 'batchNumber' => 'RAB-LOT-01'],
            ],
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/stock-transfers/{$trfId}/transition", ['action' => 'SHIP'])
            ->assertOk()
            ->assertJsonPath('data.status', 'IN_TRANSIT');

        $pusatInTransitQty = (float) DB::table('product_location_stocks')
            ->where('location_id', $locPusatId)
            ->where('product_id', $prodId)
            ->value('qty_on_hand');
        $this->assertEqualsWithDelta(13.0, $pusatInTransitQty, 0.001);

        $this->withHeaders($headers)->postJson("/api/v1/stock-transfers/{$trfId}/transition", ['action' => 'RECEIVE'])
            ->assertOk()
            ->assertJsonPath('data.status', 'RECEIVED');

        $cabang2FinalQty = (float) DB::table('product_location_stocks')
            ->where('location_id', $locCabang2Id)
            ->where('product_id', $prodId)
            ->value('qty_on_hand');
        $this->assertEqualsWithDelta(5.0, $cabang2FinalQty, 0.001);
    }

    public function test_fase40_inpatient_ward_board_sterilization_transfer_and_autobilling(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $headers = ['Authorization' => "Bearer {$ownerToken}"];

        $locId = DB::table('locations')->where('status', 'ACTIVE')->value('id');
        $svcId = DB::table('services')->where('status', 'ACTIVE')->value('id');

        // 1. Create General Cage (Rp 100.000/day) & Isolation/ICU Cage (Rp 250.000/day)
        $genCageId = $this->withHeaders($headers)->postJson('/api/v1/facilities', [
            'locationId' => $locId,
            'name' => 'KDG-GEN-01',
            'facilityType' => 'INPATIENT_CAGE',
            'wardZone' => 'GENERAL',
            'dailyRate' => 100000,
            'capacity' => 1,
            'unitLabel' => 'Kandang',
        ])->assertStatus(201)->json('data.id');

        $icuCageId = $this->withHeaders($headers)->postJson('/api/v1/facilities', [
            'locationId' => $locId,
            'name' => 'KDG-ISO-PARVO-01',
            'facilityType' => 'INPATIENT_CAGE',
            'wardZone' => 'ISOLATION',
            'dailyRate' => 250000,
            'capacity' => 1,
            'unitLabel' => 'Isolasi',
        ])->assertStatus(201)->json('data.id');

        // Create patient + medication product with 10 vials in stock
        $custId = $this->withHeaders($headers)->postJson('/api/v1/customers', [
            'customerType' => 'INDIVIDUAL',
            'firstName' => 'Hendra',
            'lastName' => 'Kusuma',
            'phone' => '081266655544',
        ])->assertStatus(201)->json('data.id');

        $pet1Id = $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/sub-accounts", [
            'name' => 'Bruno',
            'subjectKind' => 'PET',
            'species' => 'Anjing',
        ])->assertStatus(201)->json('data.id');

        $pet2Id = $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/sub-accounts", [
            'name' => 'Lola',
            'subjectKind' => 'PET',
            'species' => 'Kucing',
        ])->assertStatus(201)->json('data.id');

        $medProdId = $this->withHeaders($headers)->postJson('/api/v1/products', [
            'sku' => 'INJ-CEF-' . strtoupper(Str::random(4)),
            'name' => 'Injeksi Cefotaxime Vet 500mg',
            'productType' => 'STANDARD',
            'unitName' => 'Vial',
            'sellPrice' => 75000,
            'costPrice' => 35000,
            'trackInventory' => true,
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/products/{$medProdId}/adjust-stock", [
            'mode' => 'ADJUST',
            'locationId' => $locId,
            'qtyDelta' => 10,
            'batchNumber' => 'CEF-BATCH-01',
        ])->assertOk();

        // 2. Admit Bruno into General Cage with Cost Ceiling Rp 300.000
        $appt1Id = $this->withHeaders($headers)->postJson('/api/v1/appointments', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $pet1Id,
            'serviceId' => $svcId,
            'startAt' => now()->toIso8601String(),
            'endAt' => now()->addHour()->toIso8601String(),
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$appt1Id}/transition", [
            'action' => 'ADMIT_INPATIENT',
            'facilityId' => $genCageId,
            'inpatientDiagnosis' => 'Suspek Parvovirus',
            'inpatientAlertFlags' => 'INFECTIOUS,CRITICAL',
            'estimatedCostCeiling' => 300000,
        ])->assertOk();

        // Day 1 General Cage charge (100.000) was accrued automatically
        $day1Charge = (float) DB::table('appointment_cart_items')
            ->where('appointment_id', $appt1Id)
            ->where('source_ref_type', 'DAILY_CAGE_RATE')
            ->value('unit_price');
        $this->assertEqualsWithDelta(100000.0, $day1Charge, 0.01);

        // 3. Transfer Bruno to Isolation Cage (Rp 250.000/day) & mark old General Cage STERILIZATION
        $trfRes = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$appt1Id}/transfer-cage", [
            'toFacilityId' => $icuCageId,
            'reason' => 'Positif Parvo — pindah ruang isolasi',
            'markPreviousSterilization' => true,
        ])->assertOk();
        $this->assertSame('KDG-ISO-PARVO-01', $trfRes->json('data.toFacilityName'));

        // Old cage is now STERILIZATION -> blocks admitting Lola until sterilized!
        $appt2Id = $this->withHeaders($headers)->postJson('/api/v1/appointments', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $pet2Id,
            'serviceId' => $svcId,
            'startAt' => now()->toIso8601String(),
            'endAt' => now()->addHour()->toIso8601String(),
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$appt2Id}/transition", [
            'action' => 'ADMIT_INPATIENT',
            'facilityId' => $genCageId,
        ])->assertStatus(409);

        // Sterilize General Cage -> returns to AVAILABLE
        $this->withHeaders($headers)->postJson("/api/v1/inpatient/cages/{$genCageId}/sterilize")
            ->assertOk()
            ->assertJsonPath('data.cageStatus', 'AVAILABLE');

        // Today's cage rate for Bruno upgraded to 250.000; backdate admission 1 day to test multi-day accrual + idempotency
        DB::table('appointments')->where('id', $appt1Id)->update([
            'inpatient_admitted_at' => now()->subDay(),
        ]);
        $acc1 = $this->withHeaders($headers)->postJson('/api/v1/inpatient/accrue-daily-charges')->assertOk();
        $this->assertSame(1, $acc1->json('data.daysAdded'));
        $acc2 = $this->withHeaders($headers)->postJson('/api/v1/inpatient/accrue-daily-charges')->assertOk();
        $this->assertSame(0, $acc2->json('data.daysAdded'));

        // 4. Treatment Sheet Medication linked to Product -> PENDING does not cut stock, DONE auto-bills & cuts FEFO stock!
        $obsId = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$appt1Id}/inpatient-logs", [
            'category' => 'MEDICATION',
            'instruction' => 'Injeksi Cefotaxime IV 2 Vial',
            'billableKind' => 'PRODUCT',
            'productId' => $medProdId,
            'billableQty' => 2,
            'autoBillOnDone' => true,
            'taskStatus' => 'PENDING',
        ])->assertStatus(201)->json('data.id');

        $stockWhilePending = (float) DB::table('product_location_stocks')
            ->where('location_id', $locId)
            ->where('product_id', $medProdId)
            ->value('qty_on_hand');
        $this->assertEqualsWithDelta(10.0, $stockWhilePending, 0.001);

        $doneRes = $this->withHeaders($headers)->patchJson("/api/v1/appointments/{$appt1Id}/inpatient-logs/{$obsId}", [
            'taskStatus' => 'DONE',
        ])->assertOk();
        $this->assertNotEmpty($doneRes->json('data.billedCartItemId'));

        $stockAfterDone = (float) DB::table('product_location_stocks')
            ->where('location_id', $locId)
            ->where('product_id', $medProdId)
            ->value('qty_on_hand');
        $this->assertEqualsWithDelta(8.0, $stockAfterDone, 0.001);

        // 5. Ward Board reflects Isolation Occupancy + OVER_CEILING financial alert
        $board = $this->withHeaders($headers)->getJson('/api/v1/inpatient/ward-board')->assertOk();
        $this->assertSame(1, $board->json('data.kpis.isolationOccupied'));
        $this->assertGreaterThanOrEqual(1, $board->json('data.kpis.billingAlertsCount'));

        $ov = $this->withHeaders($headers)->getJson("/api/v1/appointments/{$appt1Id}/overview")->assertOk();
        $this->assertSame('OVER_CEILING', $ov->json('data.depositAlert.alertLevel'));
        $this->assertCount(2, $ov->json('data.cageTransfers'));

        // 6. Discharge patient -> Isolation Cage becomes STERILIZATION, and POS Invoice does NOT double-deduct stock!
        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$appt1Id}/transition", [
            'action' => 'DISCHARGE_INPATIENT',
            'sendToPayment' => true,
        ])->assertOk();

        $this->assertSame('STERILIZATION', DB::table('facilities')->where('id', $icuCageId)->value('cage_status'));

        $invRes = $this->withHeaders($headers)->postJson('/api/v1/sales-invoices', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $pet1Id,
            'appointmentId' => $appt1Id,
        ])->assertStatus(201);

        // Total includes 2 days x 250.000 (500.000) + 2 vials x 75.000 (150.000) + base service (>= 650.000)
        $this->assertGreaterThanOrEqual(650000, (float) $invRes->json('data.totalAmount'));

        // Stock remains 8.0 (NOT double-deducted to 6.0!)
        $stockAfterPosInvoice = (float) DB::table('product_location_stocks')
            ->where('location_id', $locId)
            ->where('product_id', $medProdId)
            ->value('qty_on_hand');
        $this->assertEqualsWithDelta(8.0, $stockAfterPosInvoice, 0.001);
    }

    public function test_fase41_mar_nurse_station_sbar_daily_wa_and_discharge_package(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $headers = ['Authorization' => "Bearer {$ownerToken}"];

        $tenantId = DB::table('tenants')->value('id');
        $locId = DB::table('locations')->where('status', 'ACTIVE')->value('id');
        $svcId = DB::table('services')->where('status', 'ACTIVE')->value('id');

        Http::fake(['https://wa.fake.test/*' => Http::response(['id' => 'wa-msg-41'], 200)]);
        DB::table('messaging_channel_configs')->updateOrInsert(
            ['tenant_id' => $tenantId, 'channel' => 'WHATSAPP'],
            [
                'id' => (string) Str::uuid(),
                'provider_name' => 'CUSTOM_WEBHOOK',
                'is_active' => true,
                'config_encrypted' => encrypt('https://wa.fake.test/send'),
                'updated_at' => now(),
            ]
        );

        $cageId = $this->withHeaders($headers)->postJson('/api/v1/facilities', [
            'locationId' => $locId,
            'name' => 'KDG-MAR-01',
            'facilityType' => 'INPATIENT_CAGE',
            'wardZone' => 'ICU',
            'dailyRate' => 150000,
            'capacity' => 1,
            'unitLabel' => 'Kandang ICU',
        ])->assertStatus(201)->json('data.id');

        $custRes = $this->withHeaders($headers)->postJson('/api/v1/customers', [
            'customerType' => 'INDIVIDUAL',
            'firstName' => 'Sari',
            'lastName' => 'Wulandari',
            'phone' => '081299988877',
        ])->assertStatus(201);
        $custId = $custRes->json('data.id');
        $recordNumber = DB::table('customers')->where('id', $custId)->value('record_number');

        $petId = $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/sub-accounts", [
            'name' => 'Milo',
            'subjectKind' => 'PET',
            'species' => 'Kucing',
        ])->assertStatus(201)->json('data.id');

        $medProdId = $this->withHeaders($headers)->postJson('/api/v1/products', [
            'sku' => 'MAR-AMX-' . strtoupper(Str::random(4)),
            'name' => 'Amoxicillin Inj 50mg/ml',
            'productType' => 'STANDARD',
            'unitName' => 'Botol',
            'sellPrice' => 60000,
            'costPrice' => 30000,
            'trackInventory' => true,
        ])->assertStatus(201)->json('data.id');

        $takeHomeProdId = $this->withHeaders($headers)->postJson('/api/v1/products', [
            'sku' => 'TH-VIT-' . strtoupper(Str::random(4)),
            'name' => 'Vitamin Pemulihan Oral',
            'productType' => 'STANDARD',
            'unitName' => 'Botol',
            'sellPrice' => 85000,
            'costPrice' => 45000,
            'trackInventory' => true,
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/products/{$medProdId}/adjust-stock", [
            'mode' => 'ADJUST',
            'locationId' => $locId,
            'qtyDelta' => 10,
            'batchNumber' => 'AMX-B1',
        ])->assertOk();

        $this->withHeaders($headers)->postJson("/api/v1/products/{$takeHomeProdId}/adjust-stock", [
            'mode' => 'ADJUST',
            'locationId' => $locId,
            'qtyDelta' => 5,
            'batchNumber' => 'VIT-B1',
        ])->assertOk();

        $apptId = $this->withHeaders($headers)->postJson('/api/v1/appointments', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $petId,
            'serviceId' => $svcId,
            'startAt' => now()->toIso8601String(),
            'endAt' => now()->addHour()->toIso8601String(),
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptId}/transition", [
            'action' => 'ADMIT_INPATIENT',
            'facilityId' => $cageId,
            'inpatientDiagnosis' => 'Demam & Dehidrasi Ringan',
        ])->assertOk();

        // 1. Standing Order (Poin 3): 3 doses q8h starting 2 hours ago -> creates 3 MAR slots (1st is OVERDUE)
        $soRes = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/standing-orders", [
            'category' => 'MEDICATION',
            'instruction' => 'Amoxicillin Inj 50mg/ml',
            'dosageNotes' => '1.0 ml IV q8h',
            'intervalHours' => 8,
            'totalDoses' => 3,
            'startAt' => now()->subHours(2)->toIso8601String(),
            'billableKind' => 'PRODUCT',
            'productId' => $medProdId,
            'billableQty' => 1,
        ])->assertStatus(201);

        $orderId = $soRes->json('data.id');
        $this->assertSame(3, $soRes->json('data.generatedSlots'));

        // 2. Nurse Station (Poin 3): shows OVERDUE task & allows 1-click DONE with auto-billing + FEFO stock deduction
        $nsRes = $this->withHeaders($headers)->getJson('/api/v1/inpatient/nurse-station?status=ACTIONABLE')
            ->assertOk();
        $this->assertGreaterThanOrEqual(1, (int) $nsRes->json('data.kpis.overdueCount'));

        $overdueTask = collect($nsRes->json('data.tasks'))
            ->first(fn ($t) => $t['standingOrderId'] === $orderId && $t['urgency'] === 'OVERDUE');
        $this->assertNotNull($overdueTask);

        $this->withHeaders($headers)->patchJson("/api/v1/appointments/{$apptId}/inpatient-logs/{$overdueTask['id']}", [
            'taskStatus' => 'DONE',
            'temperatureC' => 38.2,
        ])->assertOk();

        $stockAfterMar = (float) DB::table('product_location_stocks')
            ->where('location_id', $locId)
            ->where('product_id', $medProdId)
            ->value('qty_on_hand');
        $this->assertEqualsWithDelta(9.0, $stockAfterMar, 0.001);

        // Stop remaining standing order doses -> removes remaining 2 PENDING slots
        $stopRes = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/standing-orders/{$orderId}/stop")
            ->assertOk();
        $this->assertSame(2, $stopRes->json('data.removedPendingSlots'));

        // 3. Shift Handover SBAR + Ack (Poin 5)
        $shId = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/shift-handovers", [
            'shiftName' => 'PAGI',
            'situation' => 'Milo sudah mau makan basah sedikit',
            'background' => 'Masuk ICU dengan demam 39.6C',
            'assessment' => 'Suhu turun ke 38.2C pasca cairan & antibiotik',
            'recommendation' => 'Pantau urin output pada shift siang',
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/shift-handovers/{$shId}/ack")
            ->assertOk()
            ->assertJsonPath('data.acknowledged', true);

        // 4. Daily Progress Report + 1-Click WA Dispatch + Pet Owner Portal visibility (Poin 5)
        $drRes = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/daily-reports", [
            'reportPeriod' => 'SORE',
            'moodStatus' => 'AKTIF',
            'appetiteStatus' => 'NORMAL',
            'temperatureC' => 38.2,
            'weightKg' => 3.6,
            'summaryText' => 'Kondisi Milo jauh lebih ceria dan sudah makan lahap.',
            'sendWhatsApp' => true,
            'includeRunningBill' => true,
        ])->assertStatus(201);
        $this->assertTrue((bool) $drRes->json('data.sentViaWhatsapp'));

        // Owner logs in to Pet Owner Portal and inspects activeInpatient.dailyReports
        $portalAuth = $this->postJson('/api/v1/public/owner-portal/assya-clinic/auth', [
            'contact' => '081299988877',
            'secret' => $recordNumber,
        ])->assertOk();
        $portalJwt = $portalAuth->json('data.portalToken');

        $portalDash1 = $this->withHeaders(['Authorization' => "Bearer {$portalJwt}"])
            ->getJson('/api/v1/public/owner-portal/assya-clinic/dashboard')
            ->assertOk();
        $miloPet1 = collect($portalDash1->json('data.pets'))->firstWhere('id', $petId);
        $this->assertNotEmpty($miloPet1['activeInpatient']['dailyReports']);
        $this->assertSame('AKTIF', $miloPet1['activeInpatient']['dailyReports'][0]['moodStatus']);

        // 5. Discharge Package (Poin 6): Resume + Take-Home Meds + Follow-up Reminder + Cage STERILIZATION + Queue transition
        $followUpDate = now()->addDays(5)->toDateString();
        $disRes = $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/discharge-package", [
            'dischargeCondition' => 'IMPROVED',
            'finalDiagnosis' => 'Demam Infeksius Teratasi',
            'hospitalCourse' => 'Rawat inap 1 hari di ICU, respons terapi baik.',
            'homeCareInstructions' => 'Minumkan vitamin 1x sehari dan istirahat cukup.',
            'dietRestrictions' => 'Berikan pakan basah lembut selama 3 hari.',
            'followUpDate' => $followUpDate,
            'reminderChannel' => 'WHATSAPP',
            'sendToPayment' => true,
            'takeHomeMeds' => [
                [
                    'productId' => $takeHomeProdId,
                    'quantity' => 1,
                    'dosageInstruction' => '1x1 ml pagi setelah makan',
                ],
            ],
        ])->assertStatus(201);

        $this->assertNotEmpty($disRes->json('data.summary.summaryNumber'));
        $this->assertSame('DISPENSE', $disRes->json('data.nextQueueStage'));
        $this->assertSame('STERILIZATION', DB::table('facilities')->where('id', $cageId)->value('cage_status'));

        // Follow-up reminder created & Take-Home Prescription created
        $this->assertSame(1, DB::table('customer_reminders')->where('customer_id', $custId)->count());
        $this->assertSame(1, DB::table('prescription_records')->where('appointment_id', $apptId)->count());

        // Owner Portal shows Discharge Summary after discharge
        $portalDash2 = $this->withHeaders(['Authorization' => "Bearer {$portalJwt}"])
            ->getJson('/api/v1/public/owner-portal/assya-clinic/dashboard')
            ->assertOk();
        $miloPet2 = collect($portalDash2->json('data.pets'))->firstWhere('id', $petId);
        $this->assertNull($miloPet2['activeInpatient']);
        $this->assertNotEmpty($miloPet2['dischargeSummaries']);
        $this->assertSame('IMPROVED', $miloPet2['dischargeSummaries'][0]['dischargeCondition']);

        // 6. Kreloses Parity Additions: Bulk Vital Entries + Cancel Discharge + Queue Visual Flags
        $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/vitals/bulk", [
            'entries' => [
                ['temperatureC' => 39.1, 'weightKg' => 3.5, 'heartRateBpm' => 132, 'recordedAt' => now()->subHours(4)->toIso8601String()],
                ['temperatureC' => 38.4, 'weightKg' => 3.6, 'heartRateBpm' => 118, 'recordedAt' => now()->toIso8601String()],
            ],
        ])->assertStatus(201)->assertJsonPath('data.savedCount', 2);

        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptId}/transition", [
            'action' => 'CANCEL_DISCHARGE',
        ])->assertOk()->assertJsonPath('data.queueStage', 'INPATIENT');
        $this->assertSame('OCCUPIED', DB::table('facilities')->where('id', $cageId)->value('cage_status'));

        $pqInpatient = $this->withHeaders($headers)->getJson('/api/v1/patient-queue?tab=INPATIENT&dateFilter=ALL')
            ->assertOk();
        $miloQueueRow = collect($pqInpatient->json('data.items'))->firstWhere('id', $apptId);
        $this->assertNotNull($miloQueueRow);
        $this->assertTrue((bool) $miloQueueRow['isNewCustomer']);

        // 7. Full Edit Booking + Queue Rollback Flows + Ubah Sub Akun
        $pet2Id = $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/sub-accounts", [
            'name' => 'Luna',
            'subjectKind' => 'PET',
            'species' => 'Kucing',
        ])->assertStatus(201)->json('data.id');

        $apptEditId = $this->withHeaders($headers)->postJson('/api/v1/appointments', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $petId,
            'serviceId' => $svcId,
            'startAt' => now()->toIso8601String(),
            'endAt' => now()->addMinutes(30)->toIso8601String(),
            'queueStage' => 'ARRIVED',
            'isWalkIn' => true,
        ])->assertStatus(201)->json('data.id');

        // Edit booking while in Kedatangan (ARRIVED): change sub-account, flags, multi-services & notes
        $this->withHeaders($headers)->putJson("/api/v1/appointments/{$apptEditId}", [
            'locationId' => $locId,
            'subAccountId' => $pet2Id,
            'serviceId' => $svcId,
            'startAt' => now()->addHour()->toIso8601String(),
            'endAt' => now()->addHours(2)->toIso8601String(),
            'queueStage' => 'ARRIVED',
            'isConfirmed' => true,
            'isWalkIn' => true,
            'isEmergency' => true,
            'isNoSaleRequired' => false,
            'visitReason' => 'Keluhan baru di meja kedatangan',
            'notes' => 'Diedit dari Antrean Kedatangan',
            'services' => [
                ['serviceId' => $svcId, 'durationMinutes' => 60, 'unitPrice' => 175000],
            ],
        ])->assertOk();

        $ovEdited = $this->withHeaders($headers)->getJson("/api/v1/appointments/{$apptEditId}/overview")->assertOk();
        $this->assertSame($pet2Id, $ovEdited->json('data.booking.subAccountId'));
        $this->assertTrue((bool) $ovEdited->json('data.booking.isEmergency'));
        $this->assertSame('Diedit dari Antrean Kedatangan', $ovEdited->json('data.booking.notes'));
        $this->assertEqualsWithDelta(175000.0, (float) $ovEdited->json('data.summary.servicesTotal'), 0.01);

        // Rollback sequence: ARRIVED -> SCHEDULED -> TENTATIVE -> CONFIRMED -> STARTED -> DISPENSE -> PAYMENT -> DISPENSE
        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptEditId}/transition", ['action' => 'RETURN_SCHEDULED'])
            ->assertOk()->assertJsonPath('data.queueStage', 'SCHEDULED');
        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptEditId}/transition", ['action' => 'SET_TENTATIVE'])
            ->assertOk()->assertJsonPath('data.isConfirmed', false);
        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptEditId}/transition", ['action' => 'START_CONSULT'])
            ->assertOk()->assertJsonPath('data.queueStage', 'STARTED');
        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptEditId}/transition", ['action' => 'SEND_DISPENSE'])
            ->assertOk()->assertJsonPath('data.queueStage', 'DISPENSE');
        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptEditId}/transition", ['action' => 'RETURN_STARTED'])
            ->assertOk()->assertJsonPath('data.queueStage', 'STARTED');
        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptEditId}/transition", ['action' => 'SEND_PAYMENT'])
            ->assertOk()->assertJsonPath('data.queueStage', 'PAYMENT');
        $this->withHeaders($headers)->postJson("/api/v1/patient-queue/{$apptEditId}/transition", ['action' => 'RETURN_DISPENSE'])
            ->assertOk()->assertJsonPath('data.queueStage', 'DISPENSE');

        // Switch sub-account back to Milo via Ubah Sub Akun endpoint
        $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptEditId}/switch-patient", [
            'subAccountId' => $petId,
        ])->assertOk()->assertJsonPath('data.subAccountId', $petId);
    }

    public function test_customer_scan_card_ocr_and_full_merge(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $headers = ['Authorization' => "Bearer {$ownerToken}"];

        // 1. Create an existing customer with phone + email + NIK so duplicate detection is also exercised
        $targetId = $this->withHeaders($headers)->postJson('/api/v1/customers', [
            'customerType' => 'INDIVIDUAL',
            'firstName' => 'Budi',
            'lastName' => 'Santoso',
            'idType' => 'KTP',
            'idNumber' => '3275011203900004',
            'phone' => '081277788899',
        ])->assertStatus(201)->json('data.id');

        $sourceId = $this->withHeaders($headers)->postJson('/api/v1/customers', [
            'customerType' => 'INDIVIDUAL',
            'firstName' => 'Budi',
            'lastName' => 'S.',
            'phone' => '081277700011',
            'email' => 'budi.dup@assya.test',
            'notes' => 'Akun ganda saat walk-in',
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/customers/{$sourceId}/sub-accounts", [
            'name' => 'Koko',
            'subjectKind' => 'PET',
            'species' => 'Anjing',
        ])->assertStatus(201);

        $this->withHeaders($headers)->postJson("/api/v1/customers/{$sourceId}/credit-topup", [
            'amount' => 150000,
            'notes' => 'Deposit akun duplikat',
        ])->assertStatus(201);

        $this->withHeaders($headers)->postJson("/api/v1/customers/{$sourceId}/reminders", [
            'title' => 'Vaksin Ulang Koko',
            'dueDate' => now()->addDays(14)->toDateString(),
            'channel' => 'WHATSAPP',
        ])->assertStatus(201);

        // 2. Scan Card OCR endpoint parses Indonesian e-KTP text & flags duplicate match
        $ktpRaw = "PROVINSI JAWA BARAT\nKABUPATEN BEKASI\nNIK : 3275011203900004\nNama : BUDI SANTOSO\nJenis Kelamin : LAKI-LAKI\nAlamat : JL MERDEKA NO 10\nRT/RW : 003/005\nKel/Desa : JATIASIH\nKecamatan : JATIASIH\nAgama : ISLAM\nPekerjaan : KARYAWAN SWASTA\nTelp: +62 812-7778-8899\n";
        $scanRes = $this->withHeaders($headers)->postJson('/api/v1/customers/scan-card', [
            'rawText' => $ktpRaw,
        ])->assertOk();

        $this->assertSame('KTP', $scanRes->json('data.parsed.idType'));
        $this->assertSame('3275011203900004', $scanRes->json('data.parsed.idNumber'));
        $this->assertSame('Budi', $scanRes->json('data.parsed.firstName'));
        $this->assertSame('Santoso', $scanRes->json('data.parsed.lastName'));
        $this->assertSame('MALE', $scanRes->json('data.parsed.gender'));
        $this->assertSame('081277788899', $scanRes->json('data.parsed.phone'));
        $this->assertSame('Provinsi Jawa Barat', 'Provinsi ' . $scanRes->json('data.parsed.province'));
        $this->assertNotEmpty($scanRes->json('data.duplicateCandidates'));
        $this->assertSame($targetId, $scanRes->json('data.duplicateCandidates.0.id'));

        // 3. Merge Preview returns counts before merge
        $prevRes = $this->withHeaders($headers)->getJson("/api/v1/customers/merge-preview?sourceId={$sourceId}&targetId={$targetId}")
            ->assertOk();
        $this->assertSame(1, $prevRes->json('data.source.subAccountsCount'));
        $this->assertEqualsWithDelta(150000.0, (float) $prevRes->json('data.source.creditBalance'), 0.01);

        // 4. Execute Full Merge (moves sub-accounts, reminders, contacts, credit balance)
        $mergeRes = $this->withHeaders($headers)->postJson('/api/v1/customers/merge', [
            'sourceCustomerId' => $sourceId,
            'targetCustomerId' => $targetId,
            'resolutionStrategy' => ['profile' => 'FILL_MISSING'],
        ])->assertOk();

        $this->assertTrue((bool) $mergeRes->json('data.merged'));
        $this->assertSame(1, $mergeRes->json('data.summary.movedSubAccounts'));
        $this->assertEqualsWithDelta(150000.0, (float) $mergeRes->json('data.summary.transferredCredit'), 0.01);

        $this->assertSame('MERGED', DB::table('customers')->where('id', $sourceId)->value('status'));
        $this->assertSame(1, DB::table('customer_sub_accounts')->where('customer_id', $targetId)->count());
        $this->assertSame(1, DB::table('customer_reminders')->where('customer_id', $targetId)->count());
        $this->assertEqualsWithDelta(150000.0, (float) DB::table('customer_credit_balances')->where('customer_id', $targetId)->value('balance_amount'), 0.01);

        // 5. Multi-Pet Booking Creation + Recurring Series Edit Scope (THIS_AND_FOLLOWING / ALL)
        $locId = DB::table('locations')->where('status', 'ACTIVE')->value('id');
        $svcId = DB::table('services')->where('status', 'ACTIVE')->value('id');
        $p1Id = DB::table('customer_sub_accounts')->where('customer_id', $targetId)->value('id');
        $p2Id = $this->withHeaders($headers)->postJson("/api/v1/customers/{$targetId}/sub-accounts", [
            'name' => 'Mimi',
            'subjectKind' => 'PET',
            'species' => 'Kucing',
        ])->assertStatus(201)->json('data.id');

        $multiRes = $this->withHeaders($headers)->postJson('/api/v1/appointments', [
            'locationId' => $locId,
            'customerId' => $targetId,
            'subAccountIds' => [$p1Id, $p2Id],
            'serviceId' => $svcId,
            'startAt' => now()->addDay()->toIso8601String(),
            'endAt' => now()->addDay()->addMinutes(30)->toIso8601String(),
            'repeatConfig' => ['period' => 'WEEKLY', 'occurrences' => 2],
            'notes' => 'Grooming berdua seri mingguan',
        ])->assertStatus(201);

        $this->assertSame(4, $multiRes->json('data.createdCount'));
        $firstApptId = $multiRes->json('data.id');
        $repeatGroupId = DB::table('appointments')->where('id', $firstApptId)->value('repeat_group_id');
        $this->assertNotEmpty($repeatGroupId);

        $editSeriesRes = $this->withHeaders($headers)->putJson("/api/v1/appointments/{$firstApptId}", [
            'startAt' => now()->addDay()->addHour()->toIso8601String(),
            'endAt' => now()->addDay()->addHours(2)->toIso8601String(),
            'notes' => 'Jadwal seri digeser 1 jam',
            'repeatScope' => 'ALL',
        ])->assertOk();

        $this->assertSame(4, $editSeriesRes->json('data.updatedCount'));
        $this->assertSame(
            4,
            DB::table('appointments')->where('repeat_group_id', $repeatGroupId)->where('notes', 'Jadwal seri digeser 1 jam')->count()
        );
    }

    public function test_product_0_stock_prevention_and_liter_to_ml_deduction_across_pos_cart_inpatient_and_rx(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $headers = ['Authorization' => "Bearer {$ownerToken}"];

        $locId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $custId = DB::table('customers')->value('id');
        $subId = DB::table('customer_sub_accounts')->value('id');
        $staffId = DB::table('staff_profiles')->value('id');
        $svcId = DB::table('services')->value('id');

        // 1. Create a 0-stock tracked product (allowBackorder=false) -> MUST be blocked everywhere
        $zeroProdId = $this->withHeaders($headers)->postJson('/api/v1/products', [
            'sku' => 'ZERO-STK-01',
            'name' => 'Obat Stok Kosong',
            'productType' => 'STANDARD',
            'unitName' => 'Botol',
            'sellPrice' => 50000,
            'costPrice' => 25000,
            'initialStock' => 0,
            'locationId' => $locId,
            'trackInventory' => true,
            'allowBackorder' => false,
            'checkStockOnCart' => true,
        ])->assertStatus(201)->json('data.id');

        // POS blocks 0-stock product
        $this->withHeaders($headers)->postJson('/api/v1/sales-invoices', [
            'locationId' => $locId,
            'customerId' => $custId,
            'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $zeroProdId, 'quantity' => 1]],
        ])->assertStatus(422)->assertJsonPath('error.code', 'OUT_OF_STOCK');

        // Booking Overview cart & Inpatient Observation block 0-stock product
        $apptId = $this->withHeaders($headers)->postJson('/api/v1/appointments', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $subId,
            'serviceId' => $svcId,
            'staffId' => $staffId,
            'startAt' => now()->addDays(6)->setTime(14, 0)->toIso8601String(),
            'endAt' => now()->addDays(6)->setTime(14, 30)->toIso8601String(),
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/cart-items", [
            'itemKind' => 'PRODUCT',
            'itemRefId' => $zeroProdId,
            'quantity' => 1,
        ])->assertStatus(422)->assertJsonPath('error.code', 'OUT_OF_STOCK');

        $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/inpatient-logs", [
            'category' => 'MEDICATION',
            'instruction' => 'Coba pakai stok 0',
            'billableKind' => 'PRODUCT',
            'productId' => $zeroProdId,
            'billableQty' => 1,
            'taskStatus' => 'DONE',
        ])->assertStatus(422)->assertJsonPath('error.code', 'OUT_OF_STOCK');

        // Prescription blocks 0-stock product
        $this->withHeaders($headers)->postJson('/api/v1/prescriptions', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $subId,
            'prescriberStaffId' => $staffId,
            'productId' => $zeroProdId,
            'quantity' => 1,
            'dosageInstruction' => '1x sehari',
        ])->assertStatus(422)->assertJsonPath('error.code', 'OUT_OF_STOCK');

        // 2. Create a 1 Liter product (Rp 100.000 / Liter) and deduct in ml (250 ml POS + 5 ml Inpatient)
        $literProdId = $this->withHeaders($headers)->postJson('/api/v1/products', [
            'sku' => 'INF-NACL-1L',
            'name' => 'Cairan Infus NaCl',
            'productType' => 'STANDARD',
            'unitName' => 'Liter',
            'sellPrice' => 100000,
            'costPrice' => 40000,
            'initialStock' => 1,
            'locationId' => $locId,
            'trackInventory' => true,
        ])->assertStatus(201)->json('data.id');

        // POS takes 250 ml -> bills 0.25 x 100.000 = 25.000 and leaves 0.75 Liter
        $posRes = $this->withHeaders($headers)->postJson('/api/v1/sales-invoices', [
            'locationId' => $locId,
            'customerId' => $custId,
            'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $literProdId, 'quantity' => 250, 'usageUnit' => 'ml']],
        ])->assertStatus(201);
        $this->assertEqualsWithDelta(25000.0, (float) DB::table('sales_invoices')->where('id', $posRes->json('data.id'))->value('subtotal'), 0.01);
        $this->assertEqualsWithDelta(0.75, (float) DB::table('product_location_stocks')->where('location_id', $locId)->where('product_id', $literProdId)->value('qty_on_hand'), 0.0001);

        // Inpatient Observation takes 5 ml (0.005 Liter) -> leaves 0.745 Liter (verifying 4-decimal precision!)
        $this->withHeaders($headers)->postJson("/api/v1/appointments/{$apptId}/inpatient-logs", [
            'category' => 'FLUID_THERAPY',
            'instruction' => 'Bolus NaCl 5 ml',
            'billableKind' => 'PRODUCT',
            'productId' => $literProdId,
            'billableQty' => 5,
            'usageUnit' => 'ml',
            'taskStatus' => 'DONE',
        ])->assertStatus(201);

        $this->assertEqualsWithDelta(0.745, (float) DB::table('product_location_stocks')->where('location_id', $locId)->where('product_id', $literProdId)->value('qty_on_hand'), 0.0001);

        // Trying to take 800 ml (0.8 L) when only 0.745 L remains -> blocked with INSUFFICIENT_STOCK
        $this->withHeaders($headers)->postJson('/api/v1/sales-invoices', [
            'locationId' => $locId,
            'customerId' => $custId,
            'items' => [['itemKind' => 'PRODUCT', 'itemRefId' => $literProdId, 'quantity' => 800, 'usageUnit' => 'ml']],
        ])->assertStatus(422)->assertJsonPath('error.code', 'INSUFFICIENT_STOCK');
    }

    public function test_paramedis_security_group_isolation_and_pwa_clinical_workflows(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $ownerHeaders = ['Authorization' => "Bearer {$ownerToken}"];

        $locId = DB::table('locations')->where('code', 'KLN-JKT01')->value('id');
        $paramedisGroupId = DB::table('security_groups')->where('name', 'Paramedis')->value('id');
        $this->assertNotEmpty($paramedisGroupId);

        // Owner creates a Paramedis staff + account linked to Paramedis security group
        $staffRes = $this->withHeaders($ownerHeaders)->postJson('/api/v1/staff', [
            'defaultLocationId' => $locId,
            'firstName' => 'Siti',
            'lastName' => 'Paramedis',
            'jobTitle' => 'Paramedis',
            'assignedLocationIds' => [$locId],
        ])->assertStatus(201);
        $nurseStaffId = $staffRes->json('data.id');

        $this->withHeaders($ownerHeaders)->postJson("/api/v1/staff/{$nurseStaffId}/account", [
            'username' => 'siti.paramedis',
            'email' => 'paramedis@assya.id',
            'password' => 'Paramedis!2026',
            'securityGroupId' => $paramedisGroupId,
        ])->assertStatus(201);

        $nurseToken = $this->loginAs('paramedis@assya.id', 'Paramedis!2026');
        $nurseHeaders = ['Authorization' => "Bearer {$nurseToken}"];

        // 1. Session identifies Paramedic role cleanly
        $this->withHeaders($nurseHeaders)->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('data.isParamedic', true)
            ->assertJsonPath('data.isTenantOwner', false);

        // 2. Finance POS, Dashboard Revenue, Reports, and Staff Management are strictly forbidden (403)
        $this->withHeaders($nurseHeaders)->getJson('/api/v1/sales-invoices')->assertStatus(403);
        $this->withHeaders($nurseHeaders)->getJson('/api/v1/dashboard/overview')->assertStatus(403);
        $this->withHeaders($nurseHeaders)->getJson('/api/v1/reports/catalog')->assertStatus(403);
        $this->withHeaders($nurseHeaders)->postJson('/api/v1/staff', ['firstName' => 'Illegal', 'lastName' => 'User', 'jobTitle' => 'Admin'])->assertStatus(403);

        // 3. Paramedis can read ward board, nurse station MAR, record vitals, nursing log, daily report & SBAR
        $custId = DB::table('customers')->value('id');
        $subId = DB::table('customer_sub_accounts')->value('id');
        $svcId = DB::table('services')->value('id');
        $vetId = DB::table('staff_profiles')->where('first_name', 'Dr. Rina')->value('id');

        $apptId = $this->withHeaders($ownerHeaders)->postJson('/api/v1/appointments', [
            'locationId' => $locId,
            'customerId' => $custId,
            'subAccountId' => $subId,
            'serviceId' => $svcId,
            'staffId' => $vetId,
            'startAt' => now()->addDays(7)->setTime(10, 0)->toIso8601String(),
            'endAt' => now()->addDays(7)->setTime(10, 30)->toIso8601String(),
            'queueStage' => 'ARRIVED',
        ])->assertStatus(201)->json('data.id');

        $this->withHeaders($ownerHeaders)->postJson("/api/v1/patient-queue/{$apptId}/transition", [
            'action' => 'ADMIT_INPATIENT',
            'inpatientDiagnosis' => 'Observasi rawat inap paramedis',
        ])->assertOk()->assertJsonPath('data.queueStage', 'INPATIENT');

        $this->withHeaders($nurseHeaders)->getJson('/api/v1/inpatient/ward-board')->assertOk();
        $this->withHeaders($nurseHeaders)->getJson('/api/v1/inpatient/nurse-station')->assertOk();

        $this->withHeaders($nurseHeaders)->postJson("/api/v1/appointments/{$apptId}/vitals", [
            'temperatureC' => 38.4,
            'weightKg' => 4.2,
            'behavior' => 'Aktif',
        ])->assertStatus(201);

        $this->withHeaders($nurseHeaders)->postJson("/api/v1/appointments/{$apptId}/inpatient-logs", [
            'category' => 'NURSING',
            'instruction' => 'Pembersihan kandang pagi',
            'taskStatus' => 'DONE',
        ])->assertStatus(201);

        $this->withHeaders($nurseHeaders)->postJson("/api/v1/appointments/{$apptId}/shift-handovers", [
            'shiftName' => 'PAGI',
            'situation' => 'Pasien makan lahap',
            'recommendation' => 'Pantau suhu sore hari',
        ])->assertStatus(201);
    }

    public function test_route_token_hashing_signed_media_and_whatsapp_webhook_hardening(): void
    {
        $this->seed(DatabaseSeeder::class);
        $ownerToken = $this->loginAs('admin@assya.id');
        $headers = ['Authorization' => "Bearer {$ownerToken}"];

        $custId = DB::table('customers')->value('id');
        $subId = DB::table('customer_sub_accounts')->value('id');

        // 1. WhatsApp webhook rejects unconfigured secret (403) and rejects ?secret= query fallback (401)
        $this->postJson('/api/v1/public/webhooks/whatsapp/assya-clinic', [
            'sender' => '628111222333',
            'message' => 'YA',
        ])->assertStatus(403);

        $this->withHeaders($headers)->putJson('/api/v1/messaging-channels', [
            'channel' => 'WHATSAPP',
            'providerName' => 'Fonnte',
            'apiKeyOrConfig' => json_encode(['webhookUrl' => 'https://wa.assya.test/send', 'apiKey' => 'wa-tok']),
            'webhookSecret' => 'strict-secret-2026',
            'isActive' => true,
        ])->assertOk();

        $this->postJson('/api/v1/public/webhooks/whatsapp/assya-clinic?secret=strict-secret-2026', [
            'sender' => '628111222333',
            'message' => 'YA',
        ])->assertStatus(401);

        // 2. Portal access token is stored hashed (SHA-256) and ?token= query dashboard fallback is blocked (401)
        $issued = $this->withHeaders($headers)->postJson("/api/v1/customers/{$custId}/portal-access")->assertOk();
        $plainToken = $issued->json('data.accessToken');
        $this->assertNotEmpty($plainToken);

        $storedToken = DB::table('customers')->where('id', $custId)->value('portal_access_token');
        $this->assertSame(hash('sha256', $plainToken), $storedToken);
        $this->assertNotSame($plainToken, $storedToken);

        $this->getJson('/api/v1/public/owner-portal/assya-clinic/dashboard?token=' . urlencode($plainToken))
            ->assertStatus(401);

        $portalJwt = $this->postJson('/api/v1/public/owner-portal/assya-clinic/auth', [
            'accessToken' => $plainToken,
        ])->assertOk()->json('data.portalToken');
        $this->withHeader('Authorization', "Bearer {$portalJwt}")
            ->getJson('/api/v1/public/owner-portal/assya-clinic/dashboard')
            ->assertOk();

        // 3. Sensitive clinical attachments return signed URLs and reject unsigned/tampered direct access
        Storage::fake('public');
        $labFile = UploadedFile::fake()->image('xray-thorax.jpg', 200, 200);
        $attRes = $this->withHeaders($headers)->post("/api/v1/patients/{$subId}/attachments", [
            'category' => 'RADIOLOGY',
            'title' => 'X-Ray Thorax',
            'file' => $labFile,
        ])->assertCreated();

        $signedUrl = (string) $attRes->json('data.fileUrl');
        $this->assertStringContainsString('/storage/medical-attachments/', $signedUrl);
        $this->assertStringContainsString('expires=', $signedUrl);
        $this->assertStringContainsString('signature=', $signedUrl);

        $unsignedPath = explode('?', $signedUrl, 2)[0];
        $this->get($unsignedPath)->assertStatus(403);
        $this->get($unsignedPath . '?expires=9999999999&signature=tampered')->assertStatus(403);
        $this->get($signedUrl)->assertOk();
    }
}
