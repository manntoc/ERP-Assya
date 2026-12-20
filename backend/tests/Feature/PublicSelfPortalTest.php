<?php

namespace Tests\Feature;

use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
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

        // 9. Daily report with multi-file upload saved on a non-INPATIENT booking accepts >= 10°C and shows on Owner Portal
        Storage::fake('public');
        $dailyRes = $this->withHeader('Authorization', "Bearer {$token}")
            ->post("/api/v1/appointments/{$apptId}/daily-reports", [
                'reportPeriod' => 'PAGI',
                'moodStatus' => 'STABIL',
                'appetiteStatus' => 'NORMAL',
                'temperatureC' => 10.2,
                'weightKg' => 3.5,
                'summaryText' => 'Kondisi stabil di ruang observasi.',
                'sendWhatsApp' => '0',
                'includeRunningBill' => '0',
                'photos' => [
                    UploadedFile::fake()->create('kamera-1.jpg', 64, 'image/jpeg'),
                    UploadedFile::fake()->create('hasil-lab.pdf', 32, 'application/pdf'),
                ],
            ]);
        $dailyRes->assertCreated()
            ->assertJsonCount(2, 'data.mediaItems');

        $portalJwt = $portalAuth->json('data.portalToken');
        $portalDash = $this->withHeader('Authorization', "Bearer {$portalJwt}")
            ->getJson('/api/v1/public/owner-portal/assya-clinic/dashboard');
        $portalDash->assertOk();
        $matchingReports = collect($portalDash->json('data.pets'))
            ->flatMap(fn ($p) => $p['dailyReports'] ?? []);
        $targetReport = $matchingReports->firstWhere('summaryText', 'Kondisi stabil di ruang observasi.');
        $this->assertNotNull($targetReport);
        $this->assertCount(2, $targetReport['mediaItems'] ?? []);

        // 10. Geraikita AI Formatter configuration, A/B test, vitals auto-extraction, and structured Portal output
        $aiStructuredJson = json_encode([
            'intro' => 'Update kondisi kucing Ming pemeriksaan grooming dan kontrol hari ini:',
            'sections' => [
                ['title' => 'Data Pemeriksaan', 'items' => ['Suhu tubuh: 38,5°C.', 'Berat badan: 6,5 kg.', 'Kantung kemih teraba kecil dan normal.']],
                ['title' => 'Pemeriksaan Fisik', 'items' => ['Mata normal.', 'Telinga sedikit kotor dan berminyak.']],
                ['title' => 'Kondisi Umum', 'items' => ['Secara keseluruhan kondisi Ming cukup baik.']],
            ],
        ]);

        Http::fake([
            'https://ai.geraikita.com/v1/models' => Http::response([
                'data' => [
                    ['id' => 'gemini-3.8-flash-token'],
                    ['id' => 'deepseek-v4-flash'],
                ],
            ], 200),
            'https://ai.geraikita.com/v1/chat/completions' => Http::response([
                'choices' => [
                    ['message' => ['content' => $aiStructuredJson]],
                ],
                'usage' => [
                    'prompt_tokens' => 480,
                    'completion_tokens' => 240,
                    'total_tokens' => 720,
                ],
            ], 200),
        ]);

        $saveAi = $this->withHeader('Authorization', "Bearer {$token}")
            ->putJson('/api/v1/integrations/ai-formatter/config', [
                'provider' => 'GERAIKITA',
                'baseUrl' => 'https://ai.geraikita.com/v1',
                'modelId' => 'gemini-3.8-flash-token',
                'apiKey' => 'gk-test-key-12345',
                'isActive' => true,
            ]);
        $saveAi->assertOk()
            ->assertJsonPath('data.hasApiKey', true)
            ->assertJsonPath('data.modelId', 'gemini-3.8-flash-token');

        $modelsRes = $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/v1/integrations/ai-formatter/models');
        $modelsRes->assertOk()
            ->assertJsonPath('data.0.id', 'gemini-3.8-flash-token')
            ->assertJsonPath('data.0.billingMode', 'PER_TOKEN');

        $abRes = $this->withHeader('Authorization', "Bearer {$token}")
            ->postJson('/api/v1/integrations/ai-formatter/test', [
                'modelId' => 'gemini-3.8-flash-token',
                'rawNote' => 'Pemeriksaan : Suhu 38.5, bb 6.5 kg, Kondisi mata normal, kondisi telinga kotor sedikit berminyak',
            ]);
        $abRes->assertOk()
            ->assertJsonPath('data.usedAi', true)
            ->assertJsonPath('data.billingMode', 'PER_TOKEN')
            ->assertJsonPath('data.totalTokens', 720)
            ->assertJsonPath('data.estimatedGp', 10);

        $aiDailyRes = $this->withHeader('Authorization', "Bearer {$token}")
            ->postJson("/api/v1/appointments/{$apptId}/daily-reports", [
                'reportPeriod' => 'SORE',
                'moodStatus' => 'AKTIF',
                'appetiteStatus' => 'NORMAL',
                'summaryText' => 'Pemeriksaan : Suhu 38.5, bb 6.5 kg, Kondisi mata normal, kondisi telinga kotor sedikit berminyak',
                'sendWhatsApp' => false,
                'includeRunningBill' => false,
            ]);
        $aiDailyRes->assertCreated()
            ->assertJsonPath('data.usedAi', true)
            ->assertJsonPath('data.aiModelUsed', 'gemini-3.8-flash-token')
            ->assertJsonCount(3, 'data.formattedSections');

        $portalDashAfterAi = $this->withHeader('Authorization', "Bearer {$portalJwt}")
            ->getJson('/api/v1/public/owner-portal/assya-clinic/dashboard');
        $portalDashAfterAi->assertOk();
        $aiReport = collect($portalDashAfterAi->json('data.pets'))
            ->flatMap(fn ($p) => $p['dailyReports'] ?? [])
            ->firstWhere('aiModelUsed', 'gemini-3.8-flash-token');
        $this->assertNotNull($aiReport);
        $this->assertSame(38.5, (float) $aiReport['temperatureC']);
        $this->assertSame(6.5, (float) $aiReport['weightKg']);
        $this->assertCount(3, $aiReport['formattedSections'] ?? []);
    }
}
