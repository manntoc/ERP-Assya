<?php

namespace App\Domains\SVC\Controllers;

use App\Domains\IAM\Services\AuditLogger;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ServiceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');

        $rows = DB::table('services as s')
            ->leftJoin('service_categories as sc', 'sc.id', '=', 's.category_id')
            ->leftJoin('service_policies as sp', 'sp.id', '=', 's.policy_id')
            ->where('s.tenant_id', $ctx['tenantId'])
            ->whereNull('s.deleted_at')
            ->select('s.*', 'sc.name as category_name', 'sp.name as policy_name')
            ->orderBy('s.name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'code' => $r->code,
                'name' => $r->name,
                'categoryId' => $r->category_id,
                'categoryName' => $r->category_name ?? 'Umum',
                'policyId' => $r->policy_id,
                'policyName' => $r->policy_name,
                'serviceType' => $r->service_type,
                'colorHex' => $r->color_hex,
                'durationMinutes' => (int) $r->duration_minutes,
                'bufferBeforeMinutes' => (int) $r->buffer_before_minutes,
                'bufferAfterMinutes' => (int) $r->buffer_after_minutes,
                'maxCapacity' => (int) $r->max_capacity,
                'basePrice' => (float) $r->base_price,
                'status' => $r->status,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function store(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:50'],
            'name' => ['required', 'string', 'max:150'],
            'categoryId' => ['nullable', 'uuid'],
            'policyId' => ['nullable', 'uuid'],
            'serviceType' => ['required', 'in:SERVICE,CLASS'],
            'colorHex' => ['nullable', 'string', 'max:7'],
            'durationMinutes' => ['required', 'integer', 'min:5'],
            'bufferBeforeMinutes' => ['nullable', 'integer', 'min:0'],
            'bufferAfterMinutes' => ['nullable', 'integer', 'min:0'],
            'maxCapacity' => ['nullable', 'integer', 'min:1'],
            'basePrice' => ['required', 'numeric', 'min:0'],
            'status' => ['nullable', 'in:ACTIVE,INACTIVE'],
        ]);

        $id = (string) Str::uuid();
        DB::table('services')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'category_id' => $validated['categoryId'] ?? null,
            'policy_id' => $validated['policyId'] ?? null,
            'code' => $validated['code'] ?? ('SVC-' . strtoupper(Str::random(5))),
            'name' => $validated['name'],
            'service_type' => $validated['serviceType'],
            'color_hex' => $validated['colorHex'] ?? '#0F766E',
            'duration_minutes' => $validated['durationMinutes'],
            'buffer_before_minutes' => $validated['bufferBeforeMinutes'] ?? 0,
            'buffer_after_minutes' => $validated['bufferAfterMinutes'] ?? 0,
            'max_capacity' => $validated['maxCapacity'] ?? 1,
            'base_price' => $validated['basePrice'],
            'status' => $validated['status'] ?? 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function update(Request $request, string $serviceId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'categoryId' => ['nullable', 'uuid'],
            'policyId' => ['nullable', 'uuid'],
            'serviceType' => ['required', 'in:SERVICE,CLASS'],
            'colorHex' => ['nullable', 'string', 'max:7'],
            'durationMinutes' => ['required', 'integer', 'min:5'],
            'bufferBeforeMinutes' => ['nullable', 'integer', 'min:0'],
            'bufferAfterMinutes' => ['nullable', 'integer', 'min:0'],
            'basePrice' => ['required', 'numeric', 'min:0'],
            'status' => ['required', 'in:ACTIVE,INACTIVE'],
        ]);

        $updated = DB::table('services')
            ->where('id', $serviceId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->update([
                'name' => $validated['name'],
                'category_id' => $validated['categoryId'] ?? null,
                'policy_id' => $validated['policyId'] ?? null,
                'service_type' => $validated['serviceType'],
                'color_hex' => $validated['colorHex'] ?? '#0F766E',
                'duration_minutes' => $validated['durationMinutes'],
                'buffer_before_minutes' => $validated['bufferBeforeMinutes'] ?? 0,
                'buffer_after_minutes' => $validated['bufferAfterMinutes'] ?? 0,
                'base_price' => $validated['basePrice'],
                'status' => $validated['status'],
                'updated_at' => now(),
            ]);

        if (! $updated) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Servis tidak ditemukan']], 404);
        }

        return response()->json(['success' => true, 'data' => ['id' => $serviceId]]);
    }

    public function destroy(Request $request, string $serviceId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $deleted = DB::table('services')->where('id', $serviceId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->update(['deleted_at' => now(), 'updated_at' => now()]);
        if (! $deleted) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Servis tidak ditemukan']], 404);
        }
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- SERVICE CATEGORIES TREE ---
    public function categories(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('service_categories')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'parentId' => $r->parent_id,
                'name' => $r->name,
                'colorHex' => $r->color_hex,
                'isActive' => (bool) $r->is_active,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeCategory(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'parentId' => ['nullable', 'uuid'],
            'name' => ['required', 'string', 'max:120'],
            'colorHex' => ['nullable', 'string', 'max:7'],
        ]);
        $id = (string) Str::uuid();
        DB::table('service_categories')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'parent_id' => $validated['parentId'] ?? null,
            'name' => $validated['name'],
            'color_hex' => $validated['colorHex'] ?? '#3B82F6',
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyCategory(Request $request, string $categoryId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('service_categories')->where('id', $categoryId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- SERVICE POLICIES ---
    public function policies(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('service_policies')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderBy('name')->get()->map(fn ($r) => [
            'id' => $r->id,
            'name' => $r->name,
            'cancellationWindowHours' => (int) $r->cancellation_window_hours,
            'rescheduleWindowHours' => (int) $r->reschedule_window_hours,
            'refundPercentage' => (float) $r->refund_percentage,
            'consentRequired' => (bool) $r->consent_required,
            'consentText' => $r->consent_text,
            'status' => $r->status,
        ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storePolicy(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'cancellationWindowHours' => ['required', 'integer', 'min:0'],
            'rescheduleWindowHours' => ['required', 'integer', 'min:0'],
            'refundPercentage' => ['required', 'numeric', 'min:0', 'max:100'],
            'consentRequired' => ['nullable', 'boolean'],
            'consentText' => ['nullable', 'string'],
        ]);
        $id = (string) Str::uuid();
        DB::table('service_policies')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'cancellation_window_hours' => $validated['cancellationWindowHours'],
            'reschedule_window_hours' => $validated['rescheduleWindowHours'],
            'refund_percentage' => $validated['refundPercentage'],
            'consent_required' => $validated['consentRequired'] ?? false,
            'consent_text' => $validated['consentText'] ?? null,
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyPolicy(Request $request, string $policyId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('service_policies')->where('id', $policyId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- TREATMENT PLANS ---
    public function treatmentPlans(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('treatment_plans as tp')
            ->leftJoin('locations as l', 'l.id', '=', 'tp.location_id')
            ->where('tp.tenant_id', $ctx['tenantId'])
            ->whereNull('tp.deleted_at')
            ->select('tp.*', 'l.name as location_name')
            ->orderBy('tp.name')
            ->get();

        $planIds = $rows->pluck('id')->all();
        $itemsByPlan = empty($planIds)
            ? collect()
            : DB::table('treatment_plan_items as tpi')
                ->leftJoin('services as s', 's.id', '=', 'tpi.service_id')
                ->leftJoin('products as p', 'p.id', '=', 'tpi.product_id')
                ->whereIn('tpi.treatment_plan_id', $planIds)
                ->select('tpi.*', 's.name as service_name', 'p.name as product_name')
                ->get()
                ->groupBy('treatment_plan_id');

        $mapped = $rows->map(fn ($r) => [
            'id' => $r->id,
            'name' => $r->name,
            'diagnosis' => $r->diagnosis,
            'locationId' => $r->location_id,
            'locationName' => $r->location_name ?? 'Semua Lokasi',
            'durationDays' => (int) $r->duration_days,
            'totalPrice' => (float) $r->total_price,
            'status' => $r->status,
            'items' => collect($itemsByPlan->get($r->id, []))->map(fn ($it) => [
                'id' => $it->id,
                'itemKind' => $it->item_kind,
                'serviceId' => $it->service_id,
                'productId' => $it->product_id,
                'itemName' => $it->item_kind === 'SERVICE' ? ($it->service_name ?? 'Servis') : ($it->product_name ?? 'Produk'),
                'quantitySessions' => (float) $it->quantity_sessions,
            ])->values(),
        ]);
        return response()->json(['success' => true, 'data' => $mapped]);
    }

    public function storeTreatmentPlan(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'diagnosis' => ['nullable', 'string', 'max:255'],
            'locationId' => ['nullable', 'uuid'],
            'durationDays' => ['required', 'integer', 'min:1'],
            'totalPrice' => ['required', 'numeric', 'min:0'],
            'items' => ['nullable', 'array'],
            'items.*.itemKind' => ['required_with:items', 'in:SERVICE,PRODUCT'],
            'items.*.itemRefId' => ['required_with:items', 'uuid'],
            'items.*.quantitySessions' => ['required_with:items', 'numeric', 'gt:0'],
        ]);
        $id = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $validated, $id) {
            DB::table('treatment_plans')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $validated['locationId'] ?? null,
                'name' => $validated['name'],
                'diagnosis' => $validated['diagnosis'] ?? null,
                'duration_days' => $validated['durationDays'],
                'total_price' => $validated['totalPrice'],
                'status' => 'ACTIVE',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            foreach ($validated['items'] ?? [] as $it) {
                DB::table('treatment_plan_items')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'treatment_plan_id' => $id,
                    'item_kind' => $it['itemKind'],
                    'service_id' => $it['itemKind'] === 'SERVICE' ? $it['itemRefId'] : null,
                    'product_id' => $it['itemKind'] === 'PRODUCT' ? $it['itemRefId'] : null,
                    'quantity_sessions' => $it['quantitySessions'],
                ]);
            }
        });
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function addTreatmentPlanItem(Request $request, string $planId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('treatment_plans')->where('id', $planId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $validated = $request->validate([
            'itemKind' => ['required', 'in:SERVICE,PRODUCT'],
            'itemRefId' => ['required', 'uuid'],
            'quantitySessions' => ['required', 'numeric', 'gt:0'],
        ]);
        $itemId = (string) Str::uuid();
        DB::table('treatment_plan_items')->insert([
            'id' => $itemId,
            'tenant_id' => $ctx['tenantId'],
            'treatment_plan_id' => $planId,
            'item_kind' => $validated['itemKind'],
            'service_id' => $validated['itemKind'] === 'SERVICE' ? $validated['itemRefId'] : null,
            'product_id' => $validated['itemKind'] === 'PRODUCT' ? $validated['itemRefId'] : null,
            'quantity_sessions' => $validated['quantitySessions'],
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $itemId]], 201);
    }

    public function destroyTreatmentPlanItem(Request $request, string $planId, string $itemId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('treatment_plan_items')
            ->where('id', $itemId)
            ->where('treatment_plan_id', $planId)
            ->where('tenant_id', $ctx['tenantId'])
            ->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function destroyTreatmentPlan(Request $request, string $planId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('treatment_plans')->where('id', $planId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- SERVICE SETTINGS ---
    public function settings(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $row = DB::table('service_settings')->where('tenant_id', $ctx['tenantId'])->first();
        return response()->json(['success' => true, 'data' => $row]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'defaultBufferBeforeMin' => ['required', 'integer', 'min:0'],
            'defaultBufferAfterMin' => ['required', 'integer', 'min:0'],
            'enforceGapBetweenBookings' => ['required', 'boolean'],
            'defaultInitialStatus' => ['required', 'in:DRAFT,PENDING,CONFIRMED'],
        ]);
        DB::table('service_settings')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId']],
            [
                'id' => (string) Str::uuid(),
                'default_buffer_before_min' => $validated['defaultBufferBeforeMin'],
                'default_buffer_after_min' => $validated['defaultBufferAfterMin'],
                'enforce_gap_between_bookings' => $validated['enforceGapBetweenBookings'],
                'default_initial_status' => $validated['defaultInitialStatus'],
                'updated_by' => $ctx['userId'],
                'updated_at' => now(),
            ]
        );
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'SVC', 'service_settings', null, 'CONFIGURE', null, $validated, $request);
        return response()->json(['success' => true, 'data' => $validated]);
    }

    // --- SERVICE SUBSCRIPTIONS (LANGGANAN) ---
    public function subscriptions(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('service_subscriptions as ss')
            ->join('services as s', 's.id', '=', 'ss.service_id')
            ->where('ss.tenant_id', $ctx['tenantId'])
            ->whereNull('ss.deleted_at')
            ->select('ss.*', 's.name as service_name')
            ->orderBy('ss.name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'name' => $r->name,
                'serviceId' => $r->service_id,
                'serviceName' => $r->service_name,
                'billingCycle' => $r->billing_cycle,
                'cyclePrice' => (float) $r->cycle_price,
                'sessionsPerCycle' => $r->sessions_per_cycle !== null ? (int) $r->sessions_per_cycle : null,
                'status' => $r->status,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeSubscription(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'serviceId' => ['required', 'uuid'],
            'billingCycle' => ['required', 'in:WEEKLY,MONTHLY,QUARTERLY,YEARLY'],
            'cyclePrice' => ['required', 'numeric', 'min:0'],
            'sessionsPerCycle' => ['nullable', 'integer', 'min:1'],
        ]);
        $id = (string) Str::uuid();
        DB::table('service_subscriptions')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'service_id' => $validated['serviceId'],
            'name' => $validated['name'],
            'billing_cycle' => $validated['billingCycle'],
            'cycle_price' => $validated['cyclePrice'],
            'sessions_per_cycle' => $validated['sessionsPerCycle'] ?? null,
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroySubscription(Request $request, string $subscriptionId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('service_subscriptions')->where('id', $subscriptionId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- CUSTOMER SERVICE SUBSCRIPTIONS ---
    private function computeCycleEnd(\Illuminate\Support\Carbon $start, string $billingCycle): \Illuminate\Support\Carbon
    {
        return match ($billingCycle) {
            'WEEKLY' => $start->copy()->addWeek(),
            'QUARTERLY' => $start->copy()->addMonths(3),
            'YEARLY' => $start->copy()->addYear(),
            default => $start->copy()->addMonth(),
        };
    }

    public function customerSubscriptions(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('customer_service_subscriptions as css')
            ->join('service_subscriptions as ss', 'ss.id', '=', 'css.subscription_plan_id')
            ->join('customers as c', 'c.id', '=', 'css.customer_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'css.sub_account_id')
            ->where('css.tenant_id', $ctx['tenantId'])
            ->select('css.*', 'ss.name as plan_name', 'ss.billing_cycle', 'ss.cycle_price', 'c.first_name', 'c.last_name', 'sa.name as patient_name')
            ->orderByDesc('css.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'subscriptionPlanId' => $r->subscription_plan_id,
                'planName' => $r->plan_name,
                'billingCycle' => $r->billing_cycle,
                'cyclePrice' => (float) $r->cycle_price,
                'customerId' => $r->customer_id,
                'customerName' => trim("{$r->first_name} {$r->last_name}"),
                'patientName' => $r->patient_name,
                'currentPeriodStart' => $r->current_period_start,
                'currentPeriodEnd' => $r->current_period_end,
                'remainingSessions' => $r->remaining_sessions !== null ? (int) $r->remaining_sessions : null,
                'autoRenew' => (bool) $r->auto_renew,
                'status' => $r->status,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function enrollCustomerSubscription(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'subscriptionPlanId' => ['required', 'uuid'],
            'customerId' => ['required', 'uuid'],
            'subAccountId' => ['nullable', 'uuid'],
            'autoRenew' => ['nullable', 'boolean'],
        ]);
        $plan = DB::table('service_subscriptions')->where('id', $validated['subscriptionPlanId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        DB::table('customers')->where('id', $validated['customerId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $start = now();
        $end = $this->computeCycleEnd($start, $plan->billing_cycle);
        $id = (string) Str::uuid();
        DB::table('customer_service_subscriptions')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'subscription_plan_id' => $plan->id,
            'customer_id' => $validated['customerId'],
            'sub_account_id' => $validated['subAccountId'] ?? null,
            'current_period_start' => $start->toDateString(),
            'current_period_end' => $end->toDateString(),
            'remaining_sessions' => $plan->sessions_per_cycle,
            'auto_renew' => $validated['autoRenew'] ?? true,
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'SVC', 'customer_service_subscriptions', $id, 'ENROLL', null, ['plan' => $plan->name, 'customerId' => $validated['customerId']], $request);
        return response()->json(['success' => true, 'data' => ['id' => $id, 'status' => 'ACTIVE', 'remainingSessions' => $plan->sessions_per_cycle]], 201);
    }

    public function consumeCustomerSubscriptionSession(Request $request, string $subId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $row = DB::table('customer_service_subscriptions')->where('id', $subId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        if ($row->status !== 'ACTIVE') {
            return response()->json(['success' => false, 'error' => ['code' => 'SUBSCRIPTION_INACTIVE', 'message' => 'Langganan pelanggan tidak aktif']], 422);
        }
        if ($row->remaining_sessions !== null && (int) $row->remaining_sessions <= 0) {
            return response()->json(['success' => false, 'error' => ['code' => 'NO_REMAINING_SESSIONS', 'message' => 'Kuota sesi siklus langganan sudah habis']], 422);
        }
        $nextSessions = $row->remaining_sessions !== null ? ((int) $row->remaining_sessions - 1) : null;
        DB::table('customer_service_subscriptions')->where('id', $row->id)->update(['remaining_sessions' => $nextSessions, 'updated_at' => now()]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'SVC', 'customer_service_subscriptions', $row->id, 'CONSUME_SESSION', ['remaining' => $row->remaining_sessions], ['remaining' => $nextSessions], $request);
        return response()->json(['success' => true, 'data' => ['remainingSessions' => $nextSessions]]);
    }

    public function renewCustomerSubscription(Request $request, string $subId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $row = DB::table('customer_service_subscriptions')->where('id', $subId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        $plan = DB::table('service_subscriptions')->where('id', $row->subscription_plan_id)->firstOrFail();
        $start = \Illuminate\Support\Carbon::parse($row->current_period_end);
        $end = $this->computeCycleEnd($start, $plan->billing_cycle);
        DB::table('customer_service_subscriptions')->where('id', $row->id)->update([
            'current_period_start' => $start->toDateString(),
            'current_period_end' => $end->toDateString(),
            'remaining_sessions' => $plan->sessions_per_cycle,
            'status' => 'ACTIVE',
            'updated_at' => now(),
        ]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'SVC', 'customer_service_subscriptions', $row->id, 'RENEW', null, ['periodEnd' => $end->toDateString()], $request);
        return response()->json(['success' => true, 'data' => ['currentPeriodEnd' => $end->toDateString(), 'remainingSessions' => $plan->sessions_per_cycle, 'status' => 'ACTIVE']]);
    }

    public function cancelCustomerSubscription(Request $request, string $subId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('customer_service_subscriptions')->where('id', $subId)->where('tenant_id', $ctx['tenantId'])->update([
            'status' => 'CANCELLED',
            'auto_renew' => false,
            'updated_at' => now(),
        ]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'SVC', 'customer_service_subscriptions', $subId, 'CANCEL', null, ['status' => 'CANCELLED'], $request);
        return response()->json(['success' => true, 'data' => ['status' => 'CANCELLED']]);
    }

    // --- SERVICE LOCATION PRICE OVERRIDES ---
    public function serviceLocations(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('service_locations as sl')
            ->join('services as s', 's.id', '=', 'sl.service_id')
            ->join('locations as l', 'l.id', '=', 'sl.location_id')
            ->where('sl.tenant_id', $ctx['tenantId'])
            ->whereNull('s.deleted_at')
            ->whereNull('l.deleted_at')
            ->select('sl.*', 's.name as service_name', 's.base_price', 'l.name as location_name')
            ->orderBy('s.name')
            ->orderBy('l.name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'serviceId' => $r->service_id,
                'serviceName' => $r->service_name,
                'basePrice' => (float) $r->base_price,
                'locationId' => $r->location_id,
                'locationName' => $r->location_name,
                'priceOverride' => $r->price_override !== null ? (float) $r->price_override : null,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function upsertServiceLocation(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'serviceId' => ['required', 'uuid'],
            'locationId' => ['required', 'uuid'],
            'priceOverride' => ['required', 'numeric', 'min:0'],
        ]);
        DB::table('services')->where('id', $validated['serviceId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        DB::table('locations')->where('id', $validated['locationId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $existing = DB::table('service_locations')->where('service_id', $validated['serviceId'])->where('location_id', $validated['locationId'])->first();
        if ($existing) {
            DB::table('service_locations')->where('id', $existing->id)->update(['price_override' => $validated['priceOverride']]);
            $id = $existing->id;
        } else {
            $id = (string) Str::uuid();
            DB::table('service_locations')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'service_id' => $validated['serviceId'],
                'location_id' => $validated['locationId'],
                'price_override' => $validated['priceOverride'],
            ]);
        }
        return response()->json(['success' => true, 'data' => ['id' => $id, 'priceOverride' => (float) $validated['priceOverride']]]);
    }

    public function destroyServiceLocation(Request $request, string $id): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('service_locations')->where('id', $id)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- SERVICE TEMPLATES ---
    public function serviceTemplates(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('service_templates as st')
            ->leftJoin('services as s', 's.id', '=', 'st.service_id')
            ->leftJoin('service_categories as sc', 'sc.id', '=', 'st.category_id')
            ->where('st.tenant_id', $ctx['tenantId'])
            ->whereNull('st.deleted_at')
            ->select('st.*', 's.name as service_name', 'sc.name as category_name')
            ->orderBy('st.name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'name' => $r->name,
                'serviceId' => $r->service_id,
                'serviceName' => $r->service_name,
                'categoryId' => $r->category_id,
                'categoryName' => $r->category_name,
                'fieldsSchema' => json_decode($r->fields_schema ?? '[]', true),
                'isActive' => (bool) $r->is_active,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeServiceTemplate(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'serviceId' => ['nullable', 'uuid'],
            'categoryId' => ['nullable', 'uuid'],
            'fieldsSchema' => ['required', 'array', 'min:1'],
        ]);
        $id = (string) Str::uuid();
        DB::table('service_templates')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'service_id' => $validated['serviceId'] ?? null,
            'category_id' => $validated['categoryId'] ?? null,
            'fields_schema' => json_encode($validated['fieldsSchema']),
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyServiceTemplate(Request $request, string $templateId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('service_templates')->where('id', $templateId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }
}
