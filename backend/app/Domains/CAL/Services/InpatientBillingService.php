<?php

namespace App\Domains\CAL\Services;

use App\Domains\INV\Controllers\ProductInventoryController;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Core hospitalization billing & stock correlation engine (Fase 40):
 * - Idempotent daily cage rate accrual into appointment_cart_items
 * - Treatment-sheet medication/BHP auto-billing + immediate FEFO stock deduction
 * - Running bill vs customer deposit & estimated cost ceiling alerts
 */
class InpatientBillingService
{
    /**
     * Accrue daily cage charges from inpatient_admitted_at through today (or discharge date) idempotently.
     *
     * @return array{daysAdded: int, amountAdded: float, totalBilledDays: int}
     */
    public function accrueDailyCageCharges(string $tenantId, string $appointmentId, bool $upgradeCurrentDayIfHigher = false): array
    {
        $appt = DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $tenantId)
            ->whereNull('deleted_at')
            ->first();

        if (! $appt || ($appt->is_no_sale_required ?? false) || empty($appt->facility_id)) {
            return ['daysAdded' => 0, 'amountAdded' => 0.0, 'totalBilledDays' => 0];
        }

        $cage = DB::table('facilities')
            ->where('id', $appt->facility_id)
            ->where('tenant_id', $tenantId)
            ->whereNull('deleted_at')
            ->first();

        if (! $cage || (float) ($cage->daily_rate ?? 0) <= 0) {
            return ['daysAdded' => 0, 'amountAdded' => 0.0, 'totalBilledDays' => 0];
        }

        $dailyRate = (float) $cage->daily_rate;
        $billingServiceId = $cage->billing_service_id ?: $this->resolveInpatientBillingServiceId($tenantId);

        $admittedDay = Carbon::parse($appt->inpatient_admitted_at ?: $appt->start_at)->startOfDay();
        $endDay = Carbon::parse($appt->inpatient_discharged_at ?: now())->startOfDay();
        if ($endDay->lt($admittedDay)) {
            $endDay = $admittedDay->copy();
        }

        $daysAdded = 0;
        $amountAdded = 0.0;
        $cursor = $admittedDay->copy();
        $lastDateStr = $endDay->toDateString();

        DB::transaction(function () use (
            $tenantId,
            $appt,
            $cage,
            $dailyRate,
            $billingServiceId,
            $cursor,
            $endDay,
            $lastDateStr,
            $upgradeCurrentDayIfHigher,
            &$daysAdded,
            &$amountAdded
        ) {
            while ($cursor->lte($endDay)) {
                $dateKey = $cursor->toDateString();
                $refId = "{$appt->id}:{$dateKey}";

                $existing = DB::table('appointment_cart_items')
                    ->where('tenant_id', $tenantId)
                    ->where('appointment_id', $appt->id)
                    ->where('source_ref_type', 'DAILY_CAGE_RATE')
                    ->where('source_ref_id', $refId)
                    ->first();

                $desc = "Sewa Kandang {$cage->name} ({$cage->ward_zone}) — {$dateKey}";

                if (! $existing) {
                    DB::table('appointment_cart_items')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $tenantId,
                        'appointment_id' => $appt->id,
                        'item_kind' => 'SERVICE',
                        'service_id' => $billingServiceId,
                        'product_id' => null,
                        'description' => $desc,
                        'quantity' => 1,
                        'unit_price' => $dailyRate,
                        'is_prescribed' => false,
                        'is_dispensed' => true,
                        'stock_deducted' => false,
                        'source_ref_type' => 'DAILY_CAGE_RATE',
                        'source_ref_id' => $refId,
                        'created_at' => now(),
                    ]);
                    $daysAdded++;
                    $amountAdded += $dailyRate;
                } elseif ($upgradeCurrentDayIfHigher && $dateKey === now()->toDateString() && $dailyRate > (float) $existing->unit_price) {
                    $diff = $dailyRate - (float) $existing->unit_price;
                    DB::table('appointment_cart_items')->where('id', $existing->id)->update([
                        'service_id' => $billingServiceId,
                        'description' => $desc . ' [Upgrade Kandang]',
                        'unit_price' => $dailyRate,
                    ]);
                    $amountAdded += $diff;
                }

                $cursor->addDay();
            }

            DB::table('appointments')->where('id', $appt->id)->update([
                'cage_billed_through_date' => $lastDateStr,
                'updated_at' => now(),
            ]);
        });

        $totalBilledDays = DB::table('appointment_cart_items')
            ->where('tenant_id', $tenantId)
            ->where('appointment_id', $appt->id)
            ->where('source_ref_type', 'DAILY_CAGE_RATE')
            ->count();

        return [
            'daysAdded' => $daysAdded,
            'amountAdded' => round($amountAdded, 2),
            'totalBilledDays' => $totalBilledDays,
        ];
    }

    /**
     * Accrue daily cage charges across all active INPATIENT appointments for one or all tenants.
     *
     * @return array{appointmentsProcessed: int, daysAdded: int, totalAmountAdded: float}
     */
    public function accrueAllActiveInpatients(?string $tenantId = null): array
    {
        $rows = DB::table('appointments')
            ->when($tenantId, fn ($q) => $q->where('tenant_id', $tenantId))
            ->whereNull('deleted_at')
            ->where('queue_stage', 'INPATIENT')
            ->whereNotNull('facility_id')
            ->get(['id', 'tenant_id']);

        $processed = 0;
        $daysAdded = 0;
        $totalAmount = 0.0;

        foreach ($rows as $r) {
            $res = $this->accrueDailyCageCharges($r->tenant_id, $r->id);
            $processed++;
            $daysAdded += $res['daysAdded'];
            $totalAmount += $res['amountAdded'];
        }

        return [
            'appointmentsProcessed' => $processed,
            'daysAdded' => $daysAdded,
            'totalAmountAdded' => round($totalAmount, 2),
        ];
    }

    /**
     * Auto-bill a DONE inpatient treatment log into appointment_cart_items and deduct FEFO inventory if PRODUCT.
     */
    public function billCompletedObservationLog(string $tenantId, object $appt, object $log, ?string $actorUserId): ?string
    {
        if (! (bool) ($log->auto_bill_on_done ?? true) || ! empty($log->billed_cart_item_id) || empty($log->billable_kind)) {
            return null;
        }

        $qty = max(0.01, (float) ($log->billable_qty ?? 1));
        $cartItemId = null;

        DB::transaction(function () use ($tenantId, $appt, $log, $qty, $actorUserId, &$cartItemId) {
            // Re-lock row to prevent concurrent duplicate billing
            $freshLog = DB::table('inpatient_observation_logs')->where('id', $log->id)->lockForUpdate()->first();
            if (! $freshLog || ! empty($freshLog->billed_cart_item_id)) {
                return;
            }

            if ($freshLog->billable_kind === 'PRODUCT' && ! empty($freshLog->product_id)) {
                $prd = DB::table('products')
                    ->where('id', $freshLog->product_id)
                    ->where('tenant_id', $tenantId)
                    ->whereNull('deleted_at')
                    ->first();

                if (! $prd) {
                    return;
                }

                $resolved = ProductInventoryController::resolveVolumePrice(
                    $tenantId,
                    $prd->id,
                    (float) $prd->sell_price,
                    $qty,
                    $appt->location_id,
                    $appt->customer_id,
                );
                $unitPrice = (float) $resolved['unitPrice'];
                $stockDeducted = false;

                if ((bool) $prd->track_inventory) {
                    $batch = DB::table('product_batches')
                        ->where('tenant_id', $tenantId)
                        ->where('location_id', $appt->location_id)
                        ->where('product_id', $prd->id)
                        ->where('qty_remaining', '>', 0)
                        ->orderBy('expiry_date')
                        ->first();

                    if ($batch) {
                        $newRem = max(0, (float) $batch->qty_remaining - $qty);
                        DB::table('product_batches')->where('id', $batch->id)->update(['qty_remaining' => $newRem]);
                    }

                    $stockRow = DB::table('product_location_stocks')
                        ->where('location_id', $appt->location_id)
                        ->where('product_id', $prd->id)
                        ->first();

                    $currentQty = (float) ($stockRow->qty_on_hand ?? 0);
                    $newQty = $currentQty - $qty;

                    DB::table('product_location_stocks')->updateOrInsert(
                        ['location_id' => $appt->location_id, 'product_id' => $prd->id],
                        [
                            'id' => $stockRow->id ?? (string) Str::uuid(),
                            'tenant_id' => $tenantId,
                            'qty_on_hand' => $newQty,
                            'qty_reserved' => $stockRow->qty_reserved ?? 0,
                            'version' => ($stockRow->version ?? 0) + 1,
                            'updated_at' => now(),
                        ]
                    );

                    DB::table('stock_ledger_entries')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $tenantId,
                        'location_id' => $appt->location_id,
                        'product_id' => $prd->id,
                        'batch_id' => $batch?->id,
                        'movement_type' => 'INPATIENT_CARE',
                        'qty_delta' => -$qty,
                        'qty_after' => $newQty,
                        'unit_cost' => (float) ($prd->cost_price ?? 0),
                        'reference_type' => 'INPATIENT_LOG',
                        'reference_id' => $freshLog->id,
                        'notes' => "Rawat Inap: {$freshLog->instruction}",
                        'created_by' => $actorUserId,
                        'created_at' => now(),
                    ]);

                    $stockDeducted = true;
                }

                $cartItemId = (string) Str::uuid();
                DB::table('appointment_cart_items')->insert([
                    'id' => $cartItemId,
                    'tenant_id' => $tenantId,
                    'appointment_id' => $appt->id,
                    'item_kind' => 'PRODUCT',
                    'service_id' => null,
                    'product_id' => $prd->id,
                    'description' => "{$prd->name} [Treatment Sheet]",
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'is_prescribed' => true,
                    'is_dispensed' => true,
                    'stock_deducted' => $stockDeducted,
                    'source_ref_type' => 'INPATIENT_LOG',
                    'source_ref_id' => $freshLog->id,
                    'created_at' => now(),
                ]);
            } elseif ($freshLog->billable_kind === 'SERVICE' && ! empty($freshLog->service_id)) {
                $svc = DB::table('services')
                    ->where('id', $freshLog->service_id)
                    ->where('tenant_id', $tenantId)
                    ->whereNull('deleted_at')
                    ->first();

                if (! $svc) {
                    return;
                }

                $locOverride = DB::table('service_locations')
                    ->where('tenant_id', $tenantId)
                    ->where('service_id', $svc->id)
                    ->where('location_id', $appt->location_id)
                    ->value('price_override');
                $unitPrice = $locOverride !== null ? (float) $locOverride : (float) $svc->base_price;

                $cartItemId = (string) Str::uuid();
                DB::table('appointment_cart_items')->insert([
                    'id' => $cartItemId,
                    'tenant_id' => $tenantId,
                    'appointment_id' => $appt->id,
                    'item_kind' => 'SERVICE',
                    'service_id' => $svc->id,
                    'product_id' => null,
                    'description' => "{$svc->name} [Treatment Sheet]",
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'is_prescribed' => false,
                    'is_dispensed' => true,
                    'stock_deducted' => false,
                    'source_ref_type' => 'INPATIENT_LOG',
                    'source_ref_id' => $freshLog->id,
                    'created_at' => now(),
                ]);
            }

            if ($cartItemId) {
                DB::table('inpatient_observation_logs')->where('id', $freshLog->id)->update([
                    'billed_cart_item_id' => $cartItemId,
                    'updated_at' => now(),
                ]);
            }
        });

        return $cartItemId;
    }

    /**
     * Evaluate Running Bill vs Customer Deposit & Estimated Cost Ceiling.
     *
     * @return array{runningBill: float, depositBalance: float, estimatedCostCeiling: ?float, uncoveredAmount: float, remainingDeposit: float, alertLevel: string}
     */
    public function evaluateDepositStatus(float $runningBill, float $depositBalance, ?float $costCeiling): array
    {
        $uncovered = max(0.0, round($runningBill - $depositBalance, 2));
        $remaining = max(0.0, round($depositBalance - $runningBill, 2));

        $alertLevel = 'SAFE';
        if ($costCeiling !== null && $costCeiling > 0 && $runningBill > $costCeiling) {
            $alertLevel = 'OVER_CEILING';
        } elseif ($runningBill > $depositBalance && $runningBill > 0) {
            $alertLevel = 'DEPOSIT_DEFICIT';
        } elseif ($depositBalance > 0 && $runningBill >= ($depositBalance * 0.8)) {
            $alertLevel = 'DEPOSIT_LOW';
        }

        return [
            'runningBill' => round($runningBill, 2),
            'depositBalance' => round($depositBalance, 2),
            'estimatedCostCeiling' => $costCeiling !== null ? round($costCeiling, 2) : null,
            'uncoveredAmount' => $uncovered,
            'remainingDeposit' => $remaining,
            'alertLevel' => $alertLevel,
        ];
    }

    private function resolveInpatientBillingServiceId(string $tenantId): ?string
    {
        $svcId = DB::table('services')
            ->where('tenant_id', $tenantId)
            ->whereNull('deleted_at')
            ->where('status', 'ACTIVE')
            ->where(function ($q) {
                $q->whereRaw("LOWER(name) LIKE '%rawat inap%'")
                    ->orWhereRaw("LOWER(name) LIKE '%kandang%'")
                    ->orWhereRaw("LOWER(name) LIKE '%inpatient%'");
            })
            ->value('id');

        if ($svcId) {
            return $svcId;
        }

        return DB::table('services')
            ->where('tenant_id', $tenantId)
            ->whereNull('deleted_at')
            ->where('status', 'ACTIVE')
            ->value('id');
    }
}
