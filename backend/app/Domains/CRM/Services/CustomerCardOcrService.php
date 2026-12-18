<?php

namespace App\Domains\CRM\Services;

use Illuminate\Support\Facades\DB;

/**
 * Parses Indonesian ID cards (KTP / SIM), passports, and clinic/business cards
 * from OCR text (client-side Tesseract or external OCR provider) and checks for
 * duplicate customers already registered in the tenant.
 */
class CustomerCardOcrService
{
    /**
     * Extract structured customer profile fields from raw OCR text.
     *
     * @return array<string, mixed>
     */
    public function parseCardText(string $rawText): array
    {
        $normalized = str_replace(["\r\n", "\r"], "\n", trim($rawText));
        $lines = array_values(array_filter(array_map('trim', explode("\n", $normalized)), fn ($l) => $l !== ''));
        $upper = strtoupper($normalized);

        $idType = 'KTP';
        if (str_contains($upper, 'SURAT IZIN MENGEMUDI') || preg_match('/\bSIM\b/', $upper)) {
            $idType = 'SIM';
        } elseif (str_contains($upper, 'PASPOR') || str_contains($upper, 'PASSPORT')) {
            $idType = 'PASPOR';
        } elseif (! str_contains($upper, 'NIK') && ! str_contains($upper, 'PROVINSI') && ! str_contains($upper, 'KARTU TANDA')) {
            $idType = 'CARD';
        }

        // Extract 16-digit Indonesian NIK or fallback 12-14 digit SIM number
        $idNumber = null;
        if (preg_match('/(?:NIK|NO\.?\s*KTP|NO\.?\s*SIM)?\s*[:.]?\s*([0-9][0-9\s\-]{13,20}[0-9])/i', $normalized, $m)) {
            $digits = preg_replace('/\D+/', '', $m[1]);
            if (strlen($digits) >= 12 && strlen($digits) <= 16) {
                $idNumber = $digits;
            }
        } elseif (preg_match('/\b(\d{16})\b/', $normalized, $m)) {
            $idNumber = $m[1];
        }

        // Extract Email & Indonesian Phone
        $email = null;
        if (preg_match('/[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i', $normalized, $m)) {
            $email = strtolower(trim($m[0]));
        }

        $phone = null;
        if (preg_match('/(?:\+?62|0)[\s\-]?(?:8[1-9][0-9]{1,2}|2[1-9]|3[1-9])[\s\-.]?[0-9]{3,4}[\s\-.]?[0-9]{3,5}/', $normalized, $m)) {
            $phone = preg_replace('/[\s\-.]+/', '', $m[0]);
            if (str_starts_with($phone, '+62')) {
                $phone = '0' . substr($phone, 3);
            } elseif (str_starts_with($phone, '62')) {
                $phone = '0' . substr($phone, 2);
            }
        }

        // Extract Gender
        $gender = 'UNSPECIFIED';
        if (preg_match('/LAKI[\s\-]*LAKI|PRIA|\bMALE\b/i', $normalized)) {
            $gender = 'MALE';
        } elseif (preg_match('/PEREMPUAN|WANITA|\bFEMALE\b/i', $normalized)) {
            $gender = 'FEMALE';
        }

        // Extract labeled KTP / SIM fields
        $fullName = $this->extractLabeledValue($lines, ['NAMA', 'NAME', 'NAMA LENGKAP']);
        $streetLine = $this->extractLabeledValue($lines, ['ALAMAT', 'ADDRESS', 'JL']);
        $rtRw = $this->extractLabeledValue($lines, ['RT/RW', 'RT / RW']);
        $kelDesa = $this->extractLabeledValue($lines, ['KEL/DESA', 'KELURAHAN', 'DESA']);
        $kecamatan = $this->extractLabeledValue($lines, ['KECAMATAN', 'KEC']);
        $religion = $this->extractLabeledValue($lines, ['AGAMA', 'RELIGION']);
        $maritalStatus = $this->extractLabeledValue($lines, ['STATUS PERKAWINAN', 'PERKAWINAN']);
        $occupation = $this->extractLabeledValue($lines, ['PEKERJAAN', 'OCCUPATION', 'JABATAN']);

        // Extract Province & City headers often present at top of e-KTP
        $province = null;
        $city = null;
        foreach ($lines as $line) {
            $u = strtoupper($line);
            if (! $province && preg_match('/^PROVINSI\s+(.+)/i', $line, $m)) {
                $province = ucwords(strtolower(trim($m[1])));
            } elseif (! $city && preg_match('/^(?:KABUPATEN|KOTA)\s+(.+)/i', $line, $m)) {
                $city = ucwords(strtolower(trim($line)));
            }
        }

        $postalCode = null;
        if (preg_match('/\b(\d{5})\b/', $normalized, $m)) {
            $postalCode = $m[1];
        }

        // Fallback name inference for Business Card / non-KTP when no "Nama:" label exists
        if (! $fullName && ! empty($lines)) {
            foreach ($lines as $candidate) {
                $cu = strtoupper($candidate);
                if (
                    str_contains($candidate, '@')
                    || preg_match('/^\+?[0-9\s\-()]{6,}$/', $candidate)
                    || preg_match('/^(?:PROVINSI|KABUPATEN|KOTA|NIK|PT\.|CV\.|KLINIK|WWW\.|HTTP)/i', $cu)
                ) {
                    continue;
                }
                if (preg_match('/^[A-Za-z.\'\s]{3,50}$/', $candidate)) {
                    $fullName = trim($candidate);
                    break;
                }
            }
        }

        $firstName = '';
        $lastName = '';
        if ($fullName) {
            $cleanName = ucwords(strtolower(preg_replace('/\s+/', ' ', trim($fullName))));
            $parts = explode(' ', $cleanName);
            $firstName = array_shift($parts) ?? '';
            $lastName = implode(' ', $parts);
        }

        // Compose complete street line if RT/RW / Kel / Kec were read
        $addressParts = array_filter([
            $streetLine ? ucwords(strtolower($streetLine)) : null,
            $rtRw ? "RT/RW {$rtRw}" : null,
            $kelDesa ? 'Kel. ' . ucwords(strtolower($kelDesa)) : null,
            $kecamatan ? 'Kec. ' . ucwords(strtolower($kecamatan)) : null,
        ]);
        $fullStreet = implode(', ', $addressParts);

        return [
            'idType' => $idType === 'CARD' ? 'KTP' : $idType,
            'detectedCardKind' => $idType,
            'idNumber' => $idNumber,
            'firstName' => $firstName,
            'lastName' => $lastName,
            'gender' => $gender,
            'phone' => $phone ?? '',
            'email' => $email ?? '',
            'occupation' => $occupation ? ucwords(strtolower($occupation)) : '',
            'religion' => $religion ? ucwords(strtolower($religion)) : '',
            'maritalStatus' => $maritalStatus ? ucwords(strtolower($maritalStatus)) : '',
            'streetLine' => $fullStreet,
            'city' => $city ?? '',
            'province' => $province ?? '',
            'postalCode' => $postalCode ?? '',
            'rawText' => $normalized,
        ];
    }

    /**
     * Search existing active tenant customers that match scanned phone, email, or NIK/ID number.
     *
     * @return array<int, array<string, mixed>>
     */
    public function findDuplicateCandidates(string $tenantId, ?string $idNumber, ?string $phone, ?string $email, ?string $firstName = null): array
    {
        $matchedIds = collect();

        if (! empty($idNumber)) {
            $matchedIds = $matchedIds->merge(
                DB::table('customers')
                    ->where('tenant_id', $tenantId)
                    ->whereNull('deleted_at')
                    ->where('status', '!=', 'MERGED')
                    ->where('id_number', $idNumber)
                    ->pluck('id')
            );
        }

        if (! empty($phone)) {
            $digits = preg_replace('/\D+/', '', $phone);
            $candidates = array_values(array_filter(array_unique([
                $phone,
                $digits,
                str_starts_with($digits, '0') ? ('62' . substr($digits, 1)) : null,
                str_starts_with($digits, '62') ? ('0' . substr($digits, 2)) : null,
            ])));
            if (! empty($candidates)) {
                $matchedIds = $matchedIds->merge(
                    DB::table('customer_contacts')
                        ->where('tenant_id', $tenantId)
                        ->whereIn('contact_value', $candidates)
                        ->pluck('customer_id')
                );
            }
        }

        if (! empty($email)) {
            $matchedIds = $matchedIds->merge(
                DB::table('customer_contacts')
                    ->where('tenant_id', $tenantId)
                    ->whereRaw('LOWER(contact_value) = ?', [strtolower(trim($email))])
                    ->pluck('customer_id')
            );
        }

        $ids = $matchedIds->unique()->values()->all();
        if (empty($ids) && ! empty($firstName) && strlen($firstName) >= 3) {
            $ids = DB::table('customers')
                ->where('tenant_id', $tenantId)
                ->whereNull('deleted_at')
                ->where('status', '!=', 'MERGED')
                ->whereRaw('LOWER(first_name) = ?', [strtolower(trim($firstName))])
                ->limit(3)
                ->pluck('id')
                ->all();
        }

        if (empty($ids)) {
            return [];
        }

        return DB::table('customers as c')
            ->where('c.tenant_id', $tenantId)
            ->whereNull('c.deleted_at')
            ->where('c.status', '!=', 'MERGED')
            ->whereIn('c.id', $ids)
            ->select('c.id', 'c.record_number', 'c.first_name', 'c.last_name', 'c.id_number')
            ->get()
            ->map(function ($c) {
                $phoneVal = DB::table('customer_contacts')->where('customer_id', $c->id)->where('contact_type', 'PHONE')->value('contact_value');
                return [
                    'id' => $c->id,
                    'recordNumber' => $c->record_number,
                    'fullName' => trim("{$c->first_name} {$c->last_name}"),
                    'idNumber' => $c->id_number,
                    'phone' => $phoneVal ?: '-',
                ];
            })
            ->values()
            ->all();
    }

    /**
     * @param array<int, string> $lines
     * @param array<int, string> $labels
     */
    private function extractLabeledValue(array $lines, array $labels): ?string
    {
        foreach ($lines as $idx => $line) {
            foreach ($labels as $label) {
                $pattern = '/^(?:.*?\b)?' . preg_quote($label, '/') . '\b\s*[:=\-]?\s*(.*)$/i';
                if (preg_match($pattern, $line, $m)) {
                    $val = trim($m[1], " \t:-.");
                    if ($val !== '') {
                        return $val;
                    }
                    if (isset($lines[$idx + 1]) && ! str_contains($lines[$idx + 1], ':')) {
                        return trim($lines[$idx + 1], " \t:-.");
                    }
                }
            }
        }
        return null;
    }
}
