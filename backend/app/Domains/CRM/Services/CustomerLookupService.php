<?php

namespace App\Domains\CRM\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/**
 * Shared phone normalization, duplicate customer detection, and portal credential verification.
 */
class CustomerLookupService
{
    public static function normalizePhone(string $raw): string
    {
        $trimmed = trim($raw);
        $digits = preg_replace('/\D+/', '', $trimmed) ?? '';
        if ($digits === '') {
            return $trimmed;
        }
        if (str_starts_with($digits, '62')) {
            return '0' . substr($digits, 2);
        }

        return $digits;
    }

    /**
     * @return array<int, string>
     */
    public static function contactCandidates(string $raw): array
    {
        $trimmed = trim($raw);
        $digits = preg_replace('/\D+/', '', $trimmed) ?? '';

        return array_values(array_filter(array_unique([
            $trimmed,
            $digits !== '' ? $digits : null,
            ($digits !== '' && str_starts_with($digits, '62')) ? ('0' . substr($digits, 2)) : null,
            ($digits !== '' && str_starts_with($digits, '0')) ? ('62' . substr($digits, 1)) : null,
            ($digits !== '' && str_starts_with($digits, '0')) ? ('+62' . substr($digits, 1)) : null,
        ])));
    }

    public static function findActiveCustomerByPhone(string $tenantId, string $rawPhone): ?object
    {
        $candidates = self::contactCandidates($rawPhone);
        if (empty($candidates)) {
            return null;
        }

        $matchedIds = DB::table('customer_contacts as cc')
            ->join('customers as c', 'c.id', '=', 'cc.customer_id')
            ->where('cc.tenant_id', $tenantId)
            ->whereNull('c.deleted_at')
            ->where('cc.contact_type', 'PHONE')
            ->whereIn('cc.contact_value', $candidates)
            ->pluck('c.id')
            ->unique()
            ->all();

        if (empty($matchedIds)) {
            return null;
        }

        return DB::table('customers')
            ->where('tenant_id', $tenantId)
            ->whereNull('deleted_at')
            ->whereIn('id', $matchedIds)
            ->orderBy('created_at')
            ->first();
    }

    public static function verifyCustomerSecret(object $customer, string $secret): bool
    {
        $clean = trim($secret);
        if ($clean === '') {
            return false;
        }

        if (! empty($customer->portal_pin_hash) && Hash::check($clean, (string) $customer->portal_pin_hash)) {
            return true;
        }

        return strcasecmp($clean, (string) ($customer->record_number ?? '')) === 0;
    }

    public static function verifyCustomerByContactAndSecret(string $tenantId, string $contact, string $secret): ?object
    {
        $rawContact = trim($contact);
        if ($rawContact === '' || trim($secret) === '') {
            return null;
        }

        $candidates = self::contactCandidates($rawContact);
        $matchedIds = DB::table('customer_contacts')
            ->where('tenant_id', $tenantId)
            ->where(function ($q) use ($rawContact, $candidates) {
                $q->whereIn('contact_value', $candidates)
                    ->orWhereRaw('LOWER(contact_value) = ?', [strtolower($rawContact)]);
            })
            ->pluck('customer_id')
            ->unique()
            ->all();

        if (empty($matchedIds)) {
            return null;
        }

        $customers = DB::table('customers')
            ->where('tenant_id', $tenantId)
            ->whereNull('deleted_at')
            ->whereIn('id', $matchedIds)
            ->get();

        foreach ($customers as $cand) {
            if (self::verifyCustomerSecret($cand, $secret)) {
                return $cand;
            }
        }

        return null;
    }

    public static function maskName(string $first, ?string $last = null): string
    {
        $full = trim($first . ' ' . ($last ?? ''));
        $parts = preg_split('/\s+/', $full) ?: [];

        return implode(' ', array_map(static function (string $w): string {
            $len = mb_strlen($w);
            if ($len <= 2) {
                return mb_substr($w, 0, 1) . '*';
            }

            return mb_substr($w, 0, 2) . str_repeat('*', min(4, $len - 2));
        }, $parts));
    }
}
