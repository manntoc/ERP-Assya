<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $now = now();
        $tenantId = (string) Str::uuid();
        $ownerUserId = (string) Str::uuid();
        $vetUserId = (string) Str::uuid();
        $locPusatId = (string) Str::uuid();
        $locBsdId = (string) Str::uuid();
        $facilityPoli1Id = (string) Str::uuid();
        $facilityBedahId = (string) Str::uuid();
        $ownerStaffId = (string) Str::uuid();
        $vetStaffId = (string) Str::uuid();

        DB::table('tenants')->insert([
            'id' => $tenantId,
            'code' => 'assya-clinic',
            'name' => 'AssyaVetClinic',
            'currency_code' => 'IDR',
            'timezone' => 'Asia/Jakarta',
            'locale' => 'id-ID',
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('access_control_policies')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'restrict_to_own_bookings' => false,
            'enforce_location_scope' => true,
            'session_timeout_minutes' => 480,
            'password_min_length' => 10,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('locations')->insert([
            [
                'id' => $locPusatId,
                'tenant_id' => $tenantId,
                'code' => 'KLN-JKT01',
                'name' => 'Klinik Assya Pusat (Kemang)',
                'location_type' => 'CLINIC',
                'address_line' => 'Jl. Kemang Raya No. 45',
                'city' => 'Jakarta Selatan',
                'phone' => '021-7190011',
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'id' => $locBsdId,
                'tenant_id' => $tenantId,
                'code' => 'KLN-BSD02',
                'name' => 'Cabang Assya BSD',
                'location_type' => 'BRANCH',
                'address_line' => 'BSD Green Office Park',
                'city' => 'Tangerang Selatan',
                'phone' => '021-5310022',
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        DB::table('facilities')->insert([
            [
                'id' => $facilityPoli1Id,
                'tenant_id' => $tenantId,
                'location_id' => $locPusatId,
                'name' => 'Poli Konsultasi 1',
                'facility_type' => 'ROOM',
                'capacity' => 1,
                'unit_label' => 'Ruang',
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'id' => $facilityBedahId,
                'tenant_id' => $tenantId,
                'location_id' => $locPusatId,
                'name' => 'Ruang Operasi Bedah',
                'facility_type' => 'OPERATING_THEATER',
                'capacity' => 1,
                'unit_label' => 'Ruang',
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        DB::table('queue_configs')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'location_id' => $locPusatId,
            'queue_prefix' => 'A',
            'service_lanes' => json_encode(['CONSULTATION', 'GROOMING', 'PAYMENT']),
            'sound_enabled' => true,
            'display_welcome_text' => 'Selamat datang di Klinik Assya Pusat',
            'auto_call_next' => false,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('users')->insert([
            [
                'id' => $ownerUserId,
                'tenant_id' => $tenantId,
                'username' => 'admin',
                'email' => 'admin@assya.id',
                'password_hash' => Hash::make('AssyaDemo!2026'),
                'is_active' => true,
                'is_tenant_owner' => true,
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'id' => $vetUserId,
                'tenant_id' => $tenantId,
                'username' => 'dr.rina',
                'email' => 'rina@assya.id',
                'password_hash' => Hash::make('AssyaDemo!2026'),
                'is_active' => true,
                'is_tenant_owner' => false,
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        $vetGroupId = (string) Str::uuid();
        DB::table('security_groups')->insert([
            'id' => $vetGroupId,
            'tenant_id' => $tenantId,
            'name' => 'Veterinarian',
            'description' => 'Dokter Hewan / Praktisi Klinis',
            'is_system_group' => true,
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $vetPerms = [
            ['CAL', 'appointment', 'READ', 'LOCATION'],
            ['CAL', 'appointment', 'CREATE', 'LOCATION'],
            ['CAL', 'appointment', 'UPDATE', 'LOCATION'],
            ['LOC', 'queue', 'READ', 'LOCATION'],
            ['LOC', 'queue', 'UPDATE', 'LOCATION'],
            ['CRM', 'customer', 'READ', 'ALL'],
            ['SVC', 'clinical_note', 'CREATE', 'ALL'],
            ['INV', 'product', 'READ', 'LOCATION'],
            ['INV', 'prescription', 'APPROVE', 'LOCATION'],
            ['INT', 'dashboard', 'READ', 'LOCATION'],
        ];
        foreach ($vetPerms as [$mod, $res, $act, $scope]) {
            DB::table('security_group_permissions')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $tenantId,
                'security_group_id' => $vetGroupId,
                'module_key' => $mod,
                'resource_key' => $res,
                'action' => $act,
                'scope' => $scope,
                'created_at' => $now,
            ]);
        }

        DB::table('user_security_groups')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'user_id' => $vetUserId,
            'security_group_id' => $vetGroupId,
            'assigned_at' => $now,
        ]);

        $paramedisGroupId = (string) Str::uuid();
        DB::table('security_groups')->insert([
            'id' => $paramedisGroupId,
            'tenant_id' => $tenantId,
            'name' => 'Paramedis',
            'description' => 'Paramedis / Perawat Rawat Inap (PWA Mobile: MAR, Kandang, Vital, SBAR, Laporan Pemilik)',
            'is_system_group' => true,
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        foreach ([
            ['CAL', 'appointment', 'READ', 'LOCATION'],
            ['CAL', 'appointment', 'UPDATE', 'LOCATION'],
            ['LOC', 'queue', 'READ', 'LOCATION'],
            ['CRM', 'customer', 'READ', 'ALL'],
            ['SVC', 'clinical_note', 'CREATE', 'ALL'],
        ] as [$mod, $res, $act, $scope]) {
            DB::table('security_group_permissions')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $tenantId,
                'security_group_id' => $paramedisGroupId,
                'module_key' => $mod,
                'resource_key' => $res,
                'action' => $act,
                'scope' => $scope,
                'created_at' => $now,
            ]);
        }

        DB::table('staff_profiles')->insert([
            [
                'id' => $ownerStaffId,
                'tenant_id' => $tenantId,
                'user_id' => $ownerUserId,
                'default_location_id' => $locPusatId,
                'first_name' => 'Assya',
                'last_name' => 'Admin',
                'job_title' => 'Clinic Director',
                'registration_number' => null,
                'daily_booking_limit' => null,
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'id' => $vetStaffId,
                'tenant_id' => $tenantId,
                'user_id' => $vetUserId,
                'default_location_id' => $locPusatId,
                'first_name' => 'Dr. Rina',
                'last_name' => 'Kusuma',
                'job_title' => 'Veterinarian',
                'registration_number' => 'STR-VET-2026-881',
                'daily_booking_limit' => 12,
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        DB::table('staff_locations')->insert([
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'staff_id' => $ownerStaffId, 'location_id' => $locPusatId, 'is_primary' => true, 'created_at' => $now],
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'staff_id' => $ownerStaffId, 'location_id' => $locBsdId, 'is_primary' => false, 'created_at' => $now],
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'staff_id' => $vetStaffId, 'location_id' => $locPusatId, 'is_primary' => true, 'created_at' => $now],
        ]);

        // Tax, Services, Customers, Products
        $taxId = (string) Str::uuid();
        DB::table('tax_rates')->insert([
            'id' => $taxId,
            'tenant_id' => $tenantId,
            'code' => 'PPN11',
            'name' => 'PPN 11%',
            'rate_percent' => 11.000,
            'is_inclusive' => false,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $catKonsulId = (string) Str::uuid();
        $catOperasiId = (string) Str::uuid();
        $catFrakturId = (string) Str::uuid();
        DB::table('service_categories')->insert([
            ['id' => $catKonsulId, 'tenant_id' => $tenantId, 'parent_id' => null, 'name' => 'Konsultasi', 'color_hex' => '#0F766E', 'created_at' => $now, 'updated_at' => $now],
            ['id' => $catOperasiId, 'tenant_id' => $tenantId, 'parent_id' => null, 'name' => 'Operasi', 'color_hex' => '#DC2626', 'created_at' => $now, 'updated_at' => $now],
            ['id' => $catFrakturId, 'tenant_id' => $tenantId, 'parent_id' => $catOperasiId, 'name' => 'FRAKTUR', 'color_hex' => '#B91C1C', 'created_at' => $now, 'updated_at' => $now],
        ]);

        $svcConsultId = (string) Str::uuid();
        DB::table('services')->insert([
            'id' => $svcConsultId,
            'tenant_id' => $tenantId,
            'category_id' => $catKonsulId,
            'tax_rate_id' => $taxId,
            'code' => 'SVC-KONSUL',
            'name' => 'Konsultasi Umum',
            'service_type' => 'SERVICE',
            'color_hex' => '#0F766E',
            'duration_minutes' => 30,
            'buffer_before_minutes' => 5,
            'buffer_after_minutes' => 10,
            'max_capacity' => 1,
            'base_price' => 150000,
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $vipGroupId = (string) Str::uuid();
        DB::table('customer_groups')->insert([
            'id' => $vipGroupId,
            'tenant_id' => $tenantId,
            'name' => 'VIP',
            'reporting_segment' => 'VIP',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $custId = (string) Str::uuid();
        $subId = (string) Str::uuid();
        DB::table('customers')->insert([
            'id' => $custId,
            'tenant_id' => $tenantId,
            'customer_group_id' => $vipGroupId,
            'branch_location_id' => $locPusatId,
            'record_number' => 'ASSYA-000142',
            'customer_type' => 'INDIVIDUAL',
            'first_name' => 'Andi',
            'last_name' => 'Wijaya',
            'gender' => 'MALE',
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('customer_contacts')->insert([
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'customer_id' => $custId, 'contact_type' => 'PHONE', 'label' => 'PRIMARY', 'contact_value' => '0812-8899-1122', 'is_primary' => true, 'created_at' => $now, 'updated_at' => $now],
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'customer_id' => $custId, 'contact_type' => 'EMAIL', 'label' => 'PRIMARY', 'contact_value' => 'andi.wijaya@example.id', 'is_primary' => true, 'created_at' => $now, 'updated_at' => $now],
        ]);
        DB::table('customer_credit_balances')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'customer_id' => $custId,
            'balance_amount' => 450000,
            'updated_at' => $now,
        ]);
        DB::table('customer_sub_accounts')->insert([
            'id' => $subId,
            'tenant_id' => $tenantId,
            'customer_id' => $custId,
            'sub_account_code' => 'PET-00142-A',
            'name' => 'Milo',
            'subject_kind' => 'PET',
            'species' => 'Kucing',
            'breed' => 'British Shorthair',
            'gender' => 'NEUTERED_MALE',
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        // Product Settings & Products + Batches
        DB::table('product_settings')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'require_click_to_view_cost' => true,
            'restrict_cost_to_security_groups' => true,
            'allowed_cost_group_ids' => json_encode([]),
            'require_staff_signature_on_rx' => true,
            'allow_negative_stock' => false,
            'updated_at' => $now,
        ]);

        $prodCatId = (string) Str::uuid();
        DB::table('product_categories')->insert([
            'id' => $prodCatId,
            'tenant_id' => $tenantId,
            'name' => 'Antibiotik & Farmasi',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $prod1Id = (string) Str::uuid();
        $prod2Id = (string) Str::uuid();
        DB::table('products')->insert([
            [
                'id' => $prod1Id,
                'tenant_id' => $tenantId,
                'category_id' => $prodCatId,
                'tax_rate_id' => $taxId,
                'sku' => 'OBT-AMX-250',
                'barcode' => '899123456001',
                'name' => 'Amoxicillin Veterinary 250mg',
                'product_type' => 'STANDARD',
                'unit_name' => 'Strip',
                'pricing_mode' => 'FIXED',
                'sell_price' => 100000,
                'cost_price' => 62000,
                'reorder_point' => 15,
                'is_prescription_required' => true,
                'is_psychotropic' => false,
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'id' => $prod2Id,
                'tenant_id' => $tenantId,
                'category_id' => $prodCatId,
                'tax_rate_id' => $taxId,
                'sku' => 'PSI-DIA-005',
                'barcode' => '899123456099',
                'name' => 'Diazepam Inj 5mg/ml (Terkendali)',
                'product_type' => 'STANDARD',
                'unit_name' => 'Ampul',
                'pricing_mode' => 'FIXED',
                'sell_price' => 175000,
                'cost_price' => 98000,
                'reorder_point' => 10,
                'is_prescription_required' => true,
                'is_psychotropic' => true,
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        DB::table('product_location_stocks')->insert([
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'location_id' => $locPusatId, 'product_id' => $prod1Id, 'qty_on_hand' => 48, 'qty_reserved' => 2, 'updated_at' => $now],
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'location_id' => $locPusatId, 'product_id' => $prod2Id, 'qty_on_hand' => 8, 'qty_reserved' => 0, 'updated_at' => $now],
        ]);

        DB::table('product_batches')->insert([
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'location_id' => $locPusatId, 'product_id' => $prod1Id, 'batch_number' => 'B-AMX-26A', 'expiry_date' => now()->addMonths(8)->toDateString(), 'unit_cost' => 62000, 'qty_received' => 50, 'qty_remaining' => 48, 'received_at' => $now],
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'location_id' => $locPusatId, 'product_id' => $prod2Id, 'batch_number' => 'B-DIA-26C', 'expiry_date' => now()->addMonths(14)->toDateString(), 'unit_cost' => 98000, 'qty_received' => 8, 'qty_remaining' => 8, 'received_at' => $now],
        ]);

        // Appointment + Queue Token + Invoice
        $apptId = (string) Str::uuid();
        DB::table('appointments')->insert([
            'id' => $apptId,
            'tenant_id' => $tenantId,
            'location_id' => $locPusatId,
            'facility_id' => $facilityPoli1Id,
            'customer_id' => $custId,
            'sub_account_id' => $subId,
            'service_id' => $svcConsultId,
            'staff_id' => $vetStaffId,
            'event_type' => 'APPOINTMENT',
            'status' => 'CONFIRMED',
            'start_at' => now()->addHour(),
            'end_at' => now()->addMinutes(90),
            'buffer_before_min' => 5,
            'buffer_after_min' => 10,
            'external_source' => 'INTERNAL',
            'notes' => 'Kontrol pasca vaksinasi',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('queue_tokens')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'location_id' => $locPusatId,
            'customer_id' => $custId,
            'sub_account_id' => $subId,
            'queue_date' => now()->toDateString(),
            'lane_name' => 'CONSULTATION',
            'token_prefix' => 'A',
            'sequence_no' => 1,
            'display_code' => 'A-001',
            'status' => 'WAITING',
            'checked_in_at' => $now,
        ]);

        $invId = (string) Str::uuid();
        DB::table('sales_invoices')->insert([
            'id' => $invId,
            'tenant_id' => $tenantId,
            'location_id' => $locPusatId,
            'customer_id' => $custId,
            'sub_account_id' => $subId,
            'appointment_id' => $apptId,
            'invoice_no' => 'INV-2026-0891',
            'issue_date' => $now,
            'subtotal' => 250000,
            'discount_total' => 0,
            'tax_total' => 27500,
            'total_amount' => 277500,
            'paid_amount' => 0,
            'credit_applied' => 0,
            'balance_due' => 277500,
            'payment_status' => 'UNPAID',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        // Extended Kreloses Submodule Demo Seeds
        DB::table('service_policies')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'name' => 'Kebijakan Standar Konsultasi',
            'cancellation_window_hours' => 24,
            'reschedule_window_hours' => 12,
            'refund_percentage' => 100.00,
            'consent_required' => true,
            'consent_text' => 'Pemilik menyetujui pemeriksaan fisik dan tindakan medis awal.',
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('service_settings')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'default_buffer_before_min' => 5,
            'default_buffer_after_min' => 10,
            'enforce_gap_between_bookings' => true,
            'default_initial_status' => 'CONFIRMED',
            'updated_at' => $now,
        ]);

        DB::table('treatment_plans')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'location_id' => $locPusatId,
            'name' => 'Paket Pemulihan Pasca Operasi 14 Hari',
            'diagnosis' => 'Post-Op Fracture Monitoring',
            'duration_days' => 14,
            'total_price' => 950000,
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $supId = (string) Str::uuid();
        DB::table('suppliers')->insert([
            'id' => $supId,
            'tenant_id' => $tenantId,
            'name' => 'PT Medika Satwa Nusantara',
            'contact_person' => 'Hendra Wijaya',
            'phone' => '021-5550199',
            'email' => 'order@medikasatwa.co.id',
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('discounts')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'code' => 'VIP10',
            'name' => 'Diskon Member VIP 10%',
            'scope' => 'PER_ORDER',
            'discount_type' => 'PERCENTAGE',
            'discount_value' => 10,
            'is_stackable' => false,
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('partners')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'name' => 'Komunitas Pecinta Kucing Kemang',
            'partner_type' => 'COMMUNITY',
            'contact_name' => 'Nadia',
            'phone' => '0812-4455-6677',
            'status' => 'ACTIVE',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('clinic_expenses')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'location_id' => $locPusatId,
            'expense_no' => 'EXP-2026-001',
            'supplier_id' => $supId,
            'submitter_staff_id' => $ownerStaffId,
            'reporting_date' => now()->toDateString(),
            'payment_due_date' => now()->addDays(7)->toDateString(),
            'amount' => 1850000,
            'status' => 'PENDING_APPROVAL',
            'description' => 'Pembelian cairan infus & spuit steril bulanan',
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('sweetpew_connections')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'location_id' => $locPusatId,
            'store_name' => 'Assya PetCare Kemang Storefront',
            'status' => 'CONNECTED',
            'progress_percent' => 100,
            'web_url' => 'https://sweetpew.example.id/assya-kemang',
            'last_synced_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('static_data_items')->insert([
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'module_key' => 'SERVICE', 'item_type' => 'CANCELLATION_REASON', 'name' => 'Jadwal Pemilik Bentrok', 'description' => 'Alasan pembatalan standar', 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'module_key' => 'PRODUCT', 'item_type' => 'RESTOCK_REASON', 'name' => 'Stok Menipis Mendadak', 'description' => 'Lonjakan pasien rawat inap', 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
        ]);
    }
}
