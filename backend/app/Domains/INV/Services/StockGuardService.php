<?php

namespace App\Domains\INV\Services;

use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Shared inventory stock guard, metric unit conversion (e.g. ml <-> Liter, mg <-> g <-> kg),
 * and multi-batch FEFO deduction service.
 */
class StockGuardService
{
    /**
     * Normalized metric unit definitions grouped by compatible dimension family.
     * Factors are expressed relative to the smallest base unit in each family (ml / mg).
     *
     * @var array<string, array{family: string, factor: float}>
     */
    private const METRIC_UNITS = [
        'ml' => ['family' => 'VOLUME', 'factor' => 1.0],
        'mili' => ['family' => 'VOLUME', 'factor' => 1.0],
        'mililiter' => ['family' => 'VOLUME', 'factor' => 1.0],
        'milliliter' => ['family' => 'VOLUME', 'factor' => 1.0],
        'cc' => ['family' => 'VOLUME', 'factor' => 1.0],
        'l' => ['family' => 'VOLUME', 'factor' => 1000.0],
        'ltr' => ['family' => 'VOLUME', 'factor' => 1000.0],
        'liter' => ['family' => 'VOLUME', 'factor' => 1000.0],
        'litre' => ['family' => 'VOLUME', 'factor' => 1000.0],

        'mcg' => ['family' => 'WEIGHT', 'factor' => 0.001],
        'ug' => ['family' => 'WEIGHT', 'factor' => 0.001],
        'mg' => ['family' => 'WEIGHT', 'factor' => 1.0],
        'miligram' => ['family' => 'WEIGHT', 'factor' => 1.0],
        'g' => ['family' => 'WEIGHT', 'factor' => 1000.0],
        'gr' => ['family' => 'WEIGHT', 'factor' => 1000.0],
        'gram' => ['family' => 'WEIGHT', 'factor' => 1000.0],
        'kg' => ['family' => 'WEIGHT', 'factor' => 1000000.0],
        'kilogram' => ['family' => 'WEIGHT', 'factor' => 1000000.0],
    ];

    /**
     * Convert a requested usage quantity & unit (e.g. 250 ml) into the product's stored base unit (e.g. 0.25 Liter).
     */
    public static function resolveQuantityInBaseUnit(float $qty, ?string $usageUnit, ?string $productUnit): float
    {
        $cleanUsage = strtolower(trim((string) $usageUnit));
        $cleanProduct = strtolower(trim((string) $productUnit));

        if ($cleanUsage === '' || $cleanUsage === $cleanProduct) {
            return round($qty, 4);
        }

        $usageMeta = self::METRIC_UNITS[$cleanUsage] ?? null;
        $productMeta = self::METRIC_UNITS[$cleanProduct] ?? null;

        if (! $usageMeta || ! $productMeta || $usageMeta['family'] !== $productMeta['family']) {
            self::abortUnprocessable(
                'INCOMPATIBLE_UNIT',
                "Satuan pengambilan '{$usageUnit}' tidak cocok dengan satuan produk '{$productUnit}'."
            );
        }

        $converted = ($qty * $usageMeta['factor']) / $productMeta['factor'];

        return round($converted, 4);
    }

    /**
     * Assert that sufficient branch stock is available unless inventory tracking is disabled,
     * backorder is allowed on the product, or global negative stock is permitted.
     */
    public static function assertAvailable(
        string $tenantId,
        string $locationId,
        string $productId,
        float $requestedQty,
        ?object $product = null
    ): void {
        if ($requestedQty <= 0) {
            return;
        }

        $prd = $product ?? DB::table('products')
            ->where('id', $productId)
            ->where('tenant_id', $tenantId)
            ->whereNull('deleted_at')
            ->first();

        if (! $prd || ! (bool) $prd->track_inventory || (bool) ($prd->allow_backorder ?? false)) {
            return;
        }

        $settings = DB::table('product_settings')->where('tenant_id', $tenantId)->first();
        if ((bool) ($settings->allow_negative_stock ?? false)) {
            return;
        }

        $onHand = (float) (DB::table('product_location_stocks')
            ->where('location_id', $locationId)
            ->where('product_id', $productId)
            ->value('qty_on_hand') ?? 0);

        $unitLabel = $prd->unit_name ?: 'unit';

        if ($onHand <= 0.00001) {
            self::abortUnprocessable(
                'OUT_OF_STOCK',
                "Stok produk \"{$prd->name}\" habis (0 {$unitLabel}) di cabang ini dan tidak dapat diambil."
            );
        }

        if ($onHand + 0.00005 < $requestedQty) {
            $availStr = rtrim(rtrim(number_format($onHand, 4, '.', ''), '0'), '.');
            $reqStr = rtrim(rtrim(number_format($requestedQty, 4, '.', ''), '0'), '.');
            self::abortUnprocessable(
                'INSUFFICIENT_STOCK',
                "Stok produk \"{$prd->name}\" tidak mencukupi (tersedia: {$availStr} {$unitLabel}, diminta: {$reqStr} {$unitLabel})."
            );
        }
    }

    /**
     * Deduct stock across FEFO batches (supports decimal & multi-batch splits),
     * update branch qty_on_hand, and append a stock_ledger_entries record.
     */
    public static function deductFefoAndLedger(
        string $tenantId,
        string $locationId,
        string $productId,
        float $qty,
        string $movementType,
        string $referenceType,
        string $referenceId,
        ?string $actorUserId = null,
        ?string $notes = null,
        float $unitCost = 0.0
    ): ?string {
        $remainingToTake = round($qty, 4);
        $firstBatchId = null;

        if ($remainingToTake > 0) {
            $batches = DB::table('product_batches')
                ->where('tenant_id', $tenantId)
                ->where('location_id', $locationId)
                ->where('product_id', $productId)
                ->where('qty_remaining', '>', 0)
                ->orderByRaw('CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END ASC')
                ->orderBy('expiry_date')
                ->orderBy('received_at')
                ->get();

            foreach ($batches as $batch) {
                if ($remainingToTake <= 0.00001) {
                    break;
                }
                if ($firstBatchId === null) {
                    $firstBatchId = $batch->id;
                }
                $batchRem = (float) $batch->qty_remaining;
                $take = min($batchRem, $remainingToTake);
                $nextBatchRem = max(0.0, round($batchRem - $take, 4));
                DB::table('product_batches')->where('id', $batch->id)->update(['qty_remaining' => $nextBatchRem]);
                $remainingToTake = max(0.0, round($remainingToTake - $take, 4));
            }
        }

        $stockRow = DB::table('product_location_stocks')
            ->where('location_id', $locationId)
            ->where('product_id', $productId)
            ->first();

        $currentQty = (float) ($stockRow->qty_on_hand ?? 0);
        $newQty = max(0.0, round($currentQty - $qty, 4));

        DB::table('product_location_stocks')->updateOrInsert(
            ['location_id' => $locationId, 'product_id' => $productId],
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
            'location_id' => $locationId,
            'product_id' => $productId,
            'batch_id' => $firstBatchId,
            'movement_type' => $movementType,
            'qty_delta' => -round($qty, 4),
            'qty_after' => $newQty,
            'unit_cost' => $unitCost,
            'reference_type' => $referenceType,
            'reference_id' => $referenceId,
            'notes' => $notes,
            'created_by' => $actorUserId,
            'created_at' => now(),
        ]);

        return $firstBatchId;
    }

    private static function abortUnprocessable(string $code, string $message): never
    {
        throw new HttpResponseException(response()->json([
            'success' => false,
            'message' => $message,
            'error' => [
                'code' => $code,
                'message' => $message,
            ],
        ], 422));
    }
}
