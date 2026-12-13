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

    private function loginAs(string $identifier): string
    {
        $res = $this->postJson('/api/v1/auth/login', [
            'tenantCode' => 'assya-clinic',
            'identifier' => $identifier,
            'password' => 'AssyaDemo!2026',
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
        $locId = DB::table('locations')->value('id');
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
            ->assertJsonPath('data.clinicName', 'Assya Veterinary & Clinic Group');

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
}
