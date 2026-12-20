<?php

namespace Tests\Feature;

use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PublicSelfPortalTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_self_register_multi_pet_pet_hotel_anti_duplicate_and_returning_booking(): void
    {
        $this->seed(DatabaseSeeder::class);

        // 1. Fetch public self-registration portal metadata (works via tenant code fallback)
        $meta = $this->getJson('/api/v1/public/self-register/assya-clinic');
        $meta->assertOk()
            ->assertJsonPath('data.publicSlug', 'assya-clinic')
            ->assertJsonPath('data.portalPath', '#/Portal/assya-clinic')
            ->assertJsonPath('data.bookingPath', '#/Booking/assya-clinic');

        // 2. Register new owner with 2 pets + Pet Hotel intake + custom 6-digit PIN
        $regRes = $this->postJson('/api/v1/public/self-register/assya-clinic', [
            'firstName' => 'Nadia',
            'lastName' => 'Putri',
            'phone' => '081377788899',
            'email' => 'nadia.putri@example.test',
            'streetLine' => 'Jl. Kemang Selatan No. 88',
            'city' => 'Jakarta Selatan',
            'portalPin' => '654321',
            'isPetHotelIntake' => true,
            'emergencyContactName' => 'Pak Andi (Suami)',
            'emergencyContactPhone' => '081200011122',
            'pets' => [
                [
                    'name' => 'Milo',
                    'species' => 'Kucing',
                    'breed' => 'British Shorthair',
                    'gender' => 'MALE',
                    'vaccineStatus' => 'Vaksin Lengkap & Aktif',
                    'dewormedStatus' => 'Rutin < 3 Bulan Terakhir',
                    'dietHabit' => 'Royal Canin Indoor 2x sehari',
                    'temperament' => 'Jinak & Ramah',
                    'allergies' => 'Tidak ada',
                ],
                [
                    'name' => 'Luna',
                    'species' => 'Kucing',
                    'breed' => 'Scottish Fold',
                    'gender' => 'FEMALE',
                    'vaccineStatus' => 'Vaksin Lengkap & Aktif',
                ],
            ],
        ]);

        $regRes->assertCreated()
            ->assertJsonPath('data.status', 'APPROVED')
            ->assertJsonPath('data.portalPin', '654321')
            ->assertJsonCount(2, 'data.pets');

        $customerId = $regRes->json('data.customerId');
        $this->assertNotEmpty($customerId);

        $custRow = DB::table('customers')->where('id', $customerId)->first();
        $this->assertSame('Pak Andi (Suami)', $custRow->emergency_contact_name);

        // 3. Anti-duplicate phone check using +62 format
        $checkRes = $this->postJson('/api/v1/public/self-register/assya-clinic/check-phone', [
            'phone' => '+62 813-7778-8899',
        ]);
        $checkRes->assertOk()
            ->assertJsonPath('data.exists', true)
            ->assertJsonPath('data.petCount', 2);

        // 4. Duplicate submit with CHECK action returns 409 conflict
        $dupConflict = $this->postJson('/api/v1/public/self-register/assya-clinic', [
            'firstName' => 'Nadia',
            'phone' => '081377788899',
            'pets' => [['name' => 'Boba', 'species' => 'Kucing']],
        ]);
        $dupConflict->assertStatus(409)
            ->assertJsonPath('error.code', 'DUPLICATE_PHONE_FOUND');

        // 5. Link 3rd pet to existing owner using PIN verification (zero duplicate customer)
        $linkRes = $this->postJson('/api/v1/public/self-register/assya-clinic', [
            'firstName' => 'Nadia',
            'phone' => '081377788899',
            'pets' => [['name' => 'Boba', 'species' => 'Kucing']],
            'duplicateAction' => 'LINK_EXISTING',
            'verificationSecret' => '654321',
        ]);
        $linkRes->assertCreated()
            ->assertJsonPath('data.linkedToExisting', true)
            ->assertJsonPath('data.customerId', $customerId);

        $petCount = DB::table('customer_sub_accounts')->where('customer_id', $customerId)->count();
        $this->assertSame(3, $petCount);

        // 6. Owner Portal login with chosen 6-digit PIN
        $portalAuth = $this->postJson('/api/v1/public/owner-portal/assya-clinic/auth', [
            'contact' => '081377788899',
            'secret' => '654321',
        ]);
        $portalAuth->assertOk();
        $this->assertNotEmpty($portalAuth->json('data.portalToken'));

        // 7. Online Booking Returning Owner lookup + multi-pet booking
        $bookMeta = $this->getJson('/api/v1/public/online-booking/assya-clinic');
        $bookMeta->assertOk()
            ->assertJsonPath('data.registerPath', '#/Daftar/assya-clinic');

        $locationId = $bookMeta->json('data.locations.0.id');
        $serviceId = $bookMeta->json('data.services.0.id');

        $verifyOwner = $this->postJson('/api/v1/public/online-booking/assya-clinic/verify-owner', [
            'contact' => '+6281377788899',
            'secret' => '654321',
        ]);
        $verifyOwner->assertOk()
            ->assertJsonPath('data.customerId', $customerId)
            ->assertJsonCount(3, 'data.pets');

        $twoPetIds = [
            $verifyOwner->json('data.pets.0.id'),
            $verifyOwner->json('data.pets.1.id'),
        ];

        $bookRes = $this->postJson('/api/v1/public/online-booking/assya-clinic', [
            'locationId' => $locationId,
            'serviceId' => $serviceId,
            'startAt' => now()->addDay()->setTime(10, 0)->toIso8601String(),
            'existingCustomerId' => $customerId,
            'verificationSecret' => '654321',
            'selectedSubAccountIds' => $twoPetIds,
            'notes' => 'Vaksinasi + Check-in Pet Hotel',
        ]);

        $bookRes->assertCreated()
            ->assertJsonPath('data.customerId', $customerId)
            ->assertJsonCount(2, 'data.appointmentIds');

        $apptId = $bookRes->json('data.appointmentId');

        // 8. Staff Booking Overview returns export fields (shortName, createdAt) and export-email validates channel
        $login = $this->postJson('/api/v1/auth/login', [
            'tenantCode' => 'assya-clinic',
            'identifier' => 'admin@assya.id',
            'password' => 'AssyaDemo!2026',
        ]);
        $login->assertOk();
        $token = $login->json('data.accessToken');

        $ov = $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson("/api/v1/appointments/{$apptId}/overview");
        $ov->assertOk()
            ->assertJsonStructure([
                'data' => [
                    'booking' => ['id', 'createdAt', 'startAt'],
                    'services',
                    'cartItems',
                    'clinicalNotes',
                    'medicalAttachments',
                    'clientContext' => ['customerName', 'phone', 'email'],
                ],
            ]);

        $emailFail = $this->withHeader('Authorization', "Bearer {$token}")
            ->postJson("/api/v1/appointments/{$apptId}/export-email", [
                'toEmail' => 'owner@example.test',
                'textSummary' => 'Ringkasan booking test',
            ]);
        // Without EMAIL SMTP configured on fresh seed, returns clear 422 message (or 200 if HTTP gateway configured)
        $this->assertContains($emailFail->status(), [200, 422]);
    }
}
