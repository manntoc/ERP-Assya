<?php

namespace App\Domains\PRM\Controllers;

use App\Domains\IAM\Services\AuditLogger;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class PromotionController extends Controller
{
    public function discounts(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $raw = DB::table('discounts')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderByDesc('created_at')->get();
        $ids = $raw->pluck('id')->all();
        $targets = empty($ids)
            ? collect()
            : DB::table('discount_targets as dt')
                ->leftJoin('services as s', function ($j) {
                    $j->on('s.id', '=', 'dt.target_id')->where('dt.target_kind', '=', 'SERVICE');
                })
                ->leftJoin('products as p', function ($j) {
                    $j->on('p.id', '=', 'dt.target_id')->where('dt.target_kind', '=', 'PRODUCT');
                })
                ->whereIn('dt.discount_id', $ids)
                ->select('dt.*', 's.name as service_name', 'p.name as product_name')
                ->get()
                ->groupBy('discount_id');

        $rows = $raw->map(fn ($r) => [
            'id' => $r->id,
            'code' => $r->code,
            'name' => $r->name,
            'scope' => $r->scope,
            'discountType' => $r->discount_type,
            'discountValue' => (float) $r->discount_value,
            'isStackable' => (bool) $r->is_stackable,
            'usedCount' => (int) $r->used_count,
            'maxUses' => $r->max_uses,
            'status' => $r->status,
            'targets' => collect($targets->get($r->id, []))->map(fn ($t) => [
                'id' => $t->id,
                'targetKind' => $t->target_kind,
                'targetId' => $t->target_id,
                'targetName' => $t->target_kind === 'SERVICE' ? ($t->service_name ?? 'Servis') : ($t->product_name ?? 'Produk'),
            ])->values(),
        ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeDiscount(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:50'],
            'name' => ['required', 'string', 'max:150'],
            'scope' => ['required', 'in:PER_ORDER,PER_ITEM'],
            'discountType' => ['required', 'in:PERCENTAGE,FIXED_AMOUNT'],
            'discountValue' => ['required', 'numeric', 'min:0'],
            'isStackable' => ['nullable', 'boolean'],
            'maxUses' => ['nullable', 'integer', 'min:1'],
            'targets' => ['nullable', 'array'],
            'targets.*.targetKind' => ['required_with:targets', 'in:SERVICE,PRODUCT'],
            'targets.*.targetId' => ['required_with:targets', 'uuid'],
        ]);
        $id = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $validated, $id) {
            DB::table('discounts')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'code' => $validated['code'] ?? null,
                'name' => $validated['name'],
                'scope' => $validated['scope'],
                'discount_type' => $validated['discountType'],
                'discount_value' => $validated['discountValue'],
                'is_stackable' => $validated['isStackable'] ?? false,
                'max_uses' => $validated['maxUses'] ?? null,
                'status' => 'ACTIVE',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            foreach ($validated['targets'] ?? [] as $t) {
                DB::table('discount_targets')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'discount_id' => $id,
                    'target_kind' => $t['targetKind'],
                    'target_id' => $t['targetId'],
                ]);
            }
        });
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyDiscount(Request $request, string $discountId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('discounts')->where('id', $discountId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function packages(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('promo_packages as pp')
            ->leftJoin('locations as l', 'l.id', '=', 'pp.location_id')
            ->leftJoin('package_policies as pol', 'pol.id', '=', 'pp.policy_id')
            ->where('pp.tenant_id', $ctx['tenantId'])
            ->whereNull('pp.deleted_at')
            ->select('pp.*', 'l.name as location_name', 'pol.name as policy_name')
            ->orderBy('pp.name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'name' => $r->name,
                'locationName' => $r->location_name ?? 'Semua Lokasi',
                'policyId' => $r->policy_id,
                'policyName' => $r->policy_name,
                'packagePrice' => (float) $r->package_price,
                'validityDays' => $r->validity_days,
                'status' => $r->status,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storePackage(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'locationId' => ['nullable', 'uuid'],
            'policyId' => ['nullable', 'uuid'],
            'packagePrice' => ['required', 'numeric', 'min:0'],
            'validityDays' => ['nullable', 'integer', 'min:1'],
            'itemKind' => ['required', 'in:SERVICE,PRODUCT'],
            'itemRefId' => ['required', 'uuid'],
            'quantity' => ['required', 'numeric', 'gt:0'],
        ]);
        $id = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $validated, $id) {
            DB::table('promo_packages')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $validated['locationId'] ?? null,
                'policy_id' => $validated['policyId'] ?? null,
                'name' => $validated['name'],
                'package_price' => $validated['packagePrice'],
                'validity_days' => $validated['validityDays'] ?? 90,
                'status' => 'ACTIVE',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('promo_package_items')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $ctx['tenantId'],
                'promo_package_id' => $id,
                'item_kind' => $validated['itemKind'],
                'service_id' => $validated['itemKind'] === 'SERVICE' ? $validated['itemRefId'] : null,
                'product_id' => $validated['itemKind'] === 'PRODUCT' ? $validated['itemRefId'] : null,
                'quantity' => $validated['quantity'],
            ]);
        });
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyPackage(Request $request, string $packageId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('promo_packages')->where('id', $packageId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function partners(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('partners')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderBy('name')->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storePartner(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'partnerType' => ['nullable', 'string', 'max:40'],
            'contactName' => ['nullable', 'string', 'max:120'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
        ]);
        $id = (string) Str::uuid();
        DB::table('partners')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'partner_type' => $validated['partnerType'] ?? 'CORPORATE',
            'contact_name' => $validated['contactName'] ?? null,
            'phone' => $validated['phone'] ?? null,
            'email' => $validated['email'] ?? null,
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyPartner(Request $request, string $partnerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('partners')->where('id', $partnerId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function articles(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('news_articles')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderByDesc('created_at')->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeArticle(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'title' => ['required', 'string', 'max:200'],
            'summary' => ['nullable', 'string'],
            'bodyMarkdown' => ['required', 'string'],
            'status' => ['nullable', 'in:DRAFT,PUBLISHED'],
        ]);
        $id = (string) Str::uuid();
        $status = $validated['status'] ?? 'PUBLISHED';
        DB::table('news_articles')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'title' => $validated['title'],
            'summary' => $validated['summary'] ?? null,
            'body_markdown' => $validated['bodyMarkdown'],
            'status' => $status,
            'published_at' => $status === 'PUBLISHED' ? now() : null,
            'author_id' => $ctx['userId'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    // --- CUSTOMER PACKAGES & REDEMPTION ---
    public function customerPackages(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('customer_packages as cp')
            ->join('customers as c', 'c.id', '=', 'cp.customer_id')
            ->join('promo_packages as pp', 'pp.id', '=', 'cp.promo_package_id')
            ->where('cp.tenant_id', $ctx['tenantId'])
            ->select('cp.*', 'c.first_name', 'c.last_name', 'pp.name as package_name')
            ->orderByDesc('cp.purchased_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'customerId' => $r->customer_id,
                'customerName' => trim("{$r->first_name} {$r->last_name}"),
                'packageName' => $r->package_name,
                'totalUnits' => (float) $r->total_units,
                'remainingUnits' => (float) $r->remaining_units,
                'expiresAt' => $r->expires_at,
                'status' => $r->status,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function enrollCustomerPackage(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'customerId' => ['required', 'uuid'],
            'promoPackageId' => ['required', 'uuid'],
        ]);

        DB::table('customers')->where('id', $validated['customerId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        $pkg = DB::table('promo_packages')->where('id', $validated['promoPackageId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        $totalUnits = (float) DB::table('promo_package_items')->where('promo_package_id', $pkg->id)->sum('quantity');
        if ($totalUnits <= 0) {
            $totalUnits = 1;
        }

        $id = (string) Str::uuid();
        DB::table('customer_packages')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'customer_id' => $validated['customerId'],
            'promo_package_id' => $pkg->id,
            'total_units' => $totalUnits,
            'remaining_units' => $totalUnits,
            'purchased_at' => now(),
            'expires_at' => $pkg->validity_days ? now()->addDays((int) $pkg->validity_days) : null,
            'status' => 'ACTIVE',
        ]);

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'PRM', 'customer_packages', $id, 'CREATE', null, ['customerId' => $validated['customerId'], 'units' => $totalUnits], $request);
        return response()->json(['success' => true, 'data' => ['id' => $id, 'totalUnits' => $totalUnits]], 201);
    }

    public function redeemCustomerPackage(Request $request, string $customerPackageId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $cp = DB::table('customer_packages')->where('id', $customerPackageId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();

        if ((float) $cp->remaining_units <= 0 || $cp->status !== 'ACTIVE') {
            return response()->json(['success' => false, 'error' => ['code' => 'PACKAGE_EXHAUSTED', 'message' => 'Sisa sesi paket sudah habis']], 422);
        }

        $remaining = max(0, (float) $cp->remaining_units - 1);
        $nextStatus = $remaining <= 0 ? 'EXHAUSTED' : 'ACTIVE';

        DB::table('customer_packages')->where('id', $cp->id)->update([
            'remaining_units' => $remaining,
            'status' => $nextStatus,
        ]);

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'PRM', 'customer_packages', $cp->id, 'REDEEM', ['remaining' => (float) $cp->remaining_units], ['remaining' => $remaining, 'status' => $nextStatus], $request);
        return response()->json(['success' => true, 'data' => ['remainingUnits' => $remaining, 'status' => $nextStatus]]);
    }

    // --- PROMOTION SETTINGS ---
    public function settings(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $row = DB::table('promotion_settings')->where('tenant_id', $ctx['tenantId'])->first();
        return response()->json([
            'success' => true,
            'data' => $row ? [
                'expiryReminderEnabled' => (bool) $row->expiry_reminder_enabled,
                'expiryReminderChannel' => $row->expiry_reminder_channel,
                'expiryReminderUnit' => $row->expiry_reminder_unit,
                'expiryReminderTiming' => (int) $row->expiry_reminder_timing,
            ] : [
                'expiryReminderEnabled' => true,
                'expiryReminderChannel' => 'WHATSAPP',
                'expiryReminderUnit' => 'DAYS',
                'expiryReminderTiming' => 7,
            ],
        ]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'expiryReminderEnabled' => ['required', 'boolean'],
            'expiryReminderChannel' => ['required', 'in:WHATSAPP,EMAIL,SMS,IN_APP'],
            'expiryReminderUnit' => ['required', 'in:HOURS,DAYS'],
            'expiryReminderTiming' => ['required', 'integer', 'min:1'],
        ]);

        DB::table('promotion_settings')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId']],
            [
                'id' => (string) Str::uuid(),
                'expiry_reminder_enabled' => $validated['expiryReminderEnabled'],
                'expiry_reminder_channel' => $validated['expiryReminderChannel'],
                'expiry_reminder_unit' => $validated['expiryReminderUnit'],
                'expiry_reminder_timing' => $validated['expiryReminderTiming'],
                'updated_by' => $ctx['userId'],
                'updated_at' => now(),
            ]
        );
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'PRM', 'promotion_settings', null, 'CONFIGURE', null, $validated, $request);
        return response()->json(['success' => true, 'data' => $validated]);
    }

    // --- PACKAGE POLICIES ---
    public function packagePolicies(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('package_policies')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->orderBy('name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'name' => $r->name,
                'termsText' => $r->terms_text,
                'allowTransfer' => (bool) $r->allow_transfer,
                'allowPartialRefund' => (bool) $r->allow_partial_refund,
                'status' => $r->status,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storePackagePolicy(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'termsText' => ['required', 'string'],
            'allowTransfer' => ['nullable', 'boolean'],
            'allowPartialRefund' => ['nullable', 'boolean'],
        ]);
        $id = (string) Str::uuid();
        DB::table('package_policies')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'terms_text' => $validated['termsText'],
            'allow_transfer' => $validated['allowTransfer'] ?? false,
            'allow_partial_refund' => $validated['allowPartialRefund'] ?? false,
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyPackagePolicy(Request $request, string $policyId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('package_policies')->where('id', $policyId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }
}
