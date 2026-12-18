<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ExampleTest extends TestCase
{
    /**
     * A basic test example.
     */
    public function test_the_application_returns_a_successful_response(): void
    {
        $response = $this->get('/');

        $response->assertStatus(200);
    }

    public function test_public_storage_fallback_route_serves_uploaded_file_and_blocks_traversal(): void
    {
        $relPath = 'uploads/test-suite/verify-logo.txt';
        Storage::disk('public')->put($relPath, 'logo-bytes');

        try {
            $ok = $this->get('/storage/' . $relPath);
            $ok->assertStatus(200);

            $traversal = $this->get('/storage/../.env');
            $traversal->assertStatus(404);
        } finally {
            Storage::disk('public')->delete($relPath);
            Storage::disk('public')->deleteDirectory('uploads/test-suite');
        }
    }
}
