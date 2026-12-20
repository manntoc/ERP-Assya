<?php

namespace App\Domains\FIN\Controllers;

use App\Domains\IAM\Services\AuditLogger;
use App\Domains\INV\Controllers\ProductInventoryController;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class FinanceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');

        $query = DB::table('sales_invoices as si')
            ->join('customers as c', 'c.id', '=', 'si.customer_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'si.sub_account_id')
            ->leftJoin('locations as l', 'l.id', '=', 'si.location_id')
            ->where('si.tenant_id', $ctx['tenantId'])
            ->whereNull('si.deleted_at');

        if ($locationId) {
            $query->where('si.location_id', $locationId);
        }

        $invoices = $query
            ->select(
                'si.*',
                'c.first_name',
                'c.last_name',
                'c.record_number as customer_record_number',
                'sa.name as patient_name',
                'l.name as location_name'
            )
            ->orderByDesc('si.issue_date')
            ->get();

        $invoiceIds = $invoices->pluck('id')->all();
        $itemsByInv = empty($invoiceIds)
            ? collect()
            : DB::table('sales_invoice_items')
                ->where('tenant_id', $ctx['tenantId'])
                ->whereIn('invoice_id', $invoiceIds)
                ->get()
                ->groupBy('invoice_id');

        $paymentsByInv = empty($invoiceIds)
            ? collect()
            : DB::table('payments')
                ->where('tenant_id', $ctx['tenantId'])
                ->whereIn('invoice_id', $invoiceIds)
                ->orderBy('paid_at')
                ->get()
                ->groupBy('invoice_id');

        $rows = $invoices->map(fn ($r) => [
            'id' => $r->id,
            'invoiceNo' => $r->invoice_no,
            'customerId' => $r->customer_id,
            'customerRecordNumber' => $r->customer_record_number,
            'customerName' => trim("{$r->first_name} {$r->last_name}"),
            'patientName' => $r->patient_name,
            'locationName' => $r->location_name,
            'issueDate' => $r->issue_date,
            'subtotal' => (float) $r->subtotal,
            'discountTotal' => (float) $r->discount_total,
            'taxTotal' => (float) $r->tax_total,
            'totalAmount' => (float) $r->total_amount,
            'paidAmount' => (float) $r->paid_amount,
            'creditApplied' => (float) $r->credit_applied,
            'balanceDue' => (float) $r->balance_due,
            'paymentStatus' => $r->payment_status,
            'notes' => $r->notes,
            'items' => $itemsByInv->get($r->id, collect())->map(fn ($it) => [
                'id' => $it->id,
                'itemKind' => $it->item_kind,
                'description' => $it->description,
                'quantity' => (float) $it->quantity,
                'unitPrice' => (float) $it->unit_price,
                'discountAmount' => (float) $it->discount_amount,
                'taxRatePercent' => (float) $it->tax_rate_percent,
                'taxAmount' => (float) $it->tax_amount,
                'lineTotal' => (float) $it->line_total,
            ])->values(),
            'payments' => $paymentsByInv->get($r->id, collect())->map(fn ($pm) => [
                'id' => $pm->id,
                'paymentNo' => $pm->payment_no,
                'paymentMethod' => $pm->payment_method,
                'amount' => (float) $pm->amount,
                'paidAt' => $pm->paid_at,
                'referenceNo' => $pm->reference_no,
            ])->values(),
        ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function store(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'customerId' => ['required', 'uuid'],
            'subAccountId' => ['nullable', 'uuid'],
            'appointmentId' => ['nullable', 'uuid'],
            'discountId' => ['nullable', 'uuid'],
            'taxRateId' => ['nullable', 'uuid'],
            'staffId' => ['nullable', 'uuid'],
            'notes' => ['nullable', 'string'],
            'items' => ['nullable', 'array'],
            'items.*.itemKind' => ['required_with:items', 'in:SERVICE,PRODUCT,BUNDLE'],
            'items.*.itemRefId' => ['required_with:items', 'uuid'],
            'items.*.quantity' => ['required_with:items', 'numeric', 'gt:0'],
        ]);

        if (empty($validated['items']) && ! empty($validated['appointmentId'])) {
            $autoItems = [];
            $svcRows = DB::table('appointment_services')->where('appointment_id', $validated['appointmentId'])->where('tenant_id', $ctx['tenantId'])->get();
            foreach ($svcRows as $sr) {
                $autoItems[] = ['itemKind' => 'SERVICE', 'itemRefId' => $sr->service_id, 'quantity' => 1];
            }
            $cartRows = DB::table('appointment_cart_items')->where('appointment_id', $validated['appointmentId'])->where('tenant_id', $ctx['tenantId'])->get();
            foreach ($cartRows as $cr) {
                $refId = $cr->item_kind === 'SERVICE' ? $cr->service_id : $cr->product_id;
                if ($refId) {
                    $autoItems[] = [
                        'itemKind' => $cr->item_kind,
                        'itemRefId' => $refId,
                        'quantity' => (float) $cr->quantity,
                        'stockDeducted' => (bool) ($cr->stock_deducted ?? false),
                        'hasCustomPrice' => ($cr->source_ref_type ?? null) === 'DAILY_CAGE_RATE',
                        'customUnitPrice' => (float) $cr->unit_price,
                        'customDescription' => $cr->description,
                    ];
                }
            }
            $validated['items'] = $autoItems;
        }

        if (empty($validated['items'])) {
            return response()->json(['success' => false, 'error' => ['code' => 'EMPTY_ITEMS', 'message' => 'Minimal harus ada 1 item pada invoice']], 422);
        }

        $created = DB::transaction(function () use ($ctx, $validated) {
            $subtotal = 0.0;
            $taxTotal = 0.0;
            $linesToInsert = [];
            $commissionCandidates = [];
            $invoiceId = (string) Str::uuid();
            $overrideTaxPct = ! empty($validated['taxRateId'])
                ? (float) (DB::table('tax_rates')->where('id', $validated['taxRateId'])->where('tenant_id', $ctx['tenantId'])->value('rate_percent') ?? 0)
                : null;

            foreach ($validated['items'] as $item) {
                $qty = (float) $item['quantity'];
                if ($item['itemKind'] === 'SERVICE') {
                    $svc = DB::table('services')->where('id', $item['itemRefId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
                    $locOverride = DB::table('service_locations')
                        ->where('tenant_id', $ctx['tenantId'])
                        ->where('service_id', $svc->id)
                        ->where('location_id', $validated['locationId'])
                        ->value('price_override');
                    $unitPrice = ! empty($item['hasCustomPrice'])
                        ? (float) $item['customUnitPrice']
                        : ($locOverride !== null ? (float) $locOverride : (float) $svc->base_price);
                    $desc = ! empty($item['hasCustomPrice']) && ! empty($item['customDescription'])
                        ? (string) $item['customDescription']
                        : $svc->name;
                    $taxRateId = $svc->tax_rate_id;
                } elseif ($item['itemKind'] === 'BUNDLE') {
                    $bnd = DB::table('product_bundles')->where('id', $item['itemRefId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
                    $resolvedBnd = ProductInventoryController::resolveBundlePrice(
                        $ctx['tenantId'],
                        $bnd,
                        $qty,
                        $validated['locationId'] ?? null,
                        $validated['customerId'] ?? null
                    );
                    $unitPrice = (float) $resolvedBnd['unitPrice'];
                    $desc = $resolvedBnd['matched'] ? "{$bnd->name} ({$resolvedBnd['groupName']})" : $bnd->name;
                    $taxRateId = null;
                } else {
                    $prd = DB::table('products')->where('id', $item['itemRefId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
                    $resolved = ProductInventoryController::resolveVolumePrice(
                        $ctx['tenantId'],
                        $prd->id,
                        (float) $prd->sell_price,
                        $qty,
                        $validated['locationId'] ?? null,
                        $validated['customerId'] ?? null
                    );
                    $unitPrice = (float) $resolved['unitPrice'];
                    $desc = $resolved['matched'] ? "{$prd->name} ({$resolved['ruleName']})" : $prd->name;
                    $taxRateId = $prd->tax_rate_id;
                }

                if ($overrideTaxPct === null) {
                    $mappedTaxId = DB::table('tax_mappings')
                        ->where('tenant_id', $ctx['tenantId'])
                        ->where(fn ($q) => $q->whereNull('location_id')->orWhere('location_id', $validated['locationId']))
                        ->where(fn ($q) => $q->where('target_kind', 'ALL')->orWhere(function ($q2) use ($item) {
                            $q2->where('target_kind', $item['itemKind'])->where(fn ($q3) => $q3->whereNull('target_id')->orWhere('target_id', $item['itemRefId']));
                        }))
                        ->orderBy('priority')
                        ->value('tax_rate_id');
                    if ($mappedTaxId) {
                        $taxRateId = $mappedTaxId;
                    }
                }

                $taxPct = $overrideTaxPct !== null
                    ? $overrideTaxPct
                    : ($taxRateId ? (float) (DB::table('tax_rates')->where('id', $taxRateId)->value('rate_percent') ?? 0) : 0.0);
                $lineNet = round($unitPrice * $qty, 2);
                $lineTax = round($lineNet * ($taxPct / 100), 2);
                $subtotal += $lineNet;
                $taxTotal += $lineTax;

                $lineId = (string) Str::uuid();
                $linesToInsert[] = [
                    'id' => $lineId,
                    'tenant_id' => $ctx['tenantId'],
                    'invoice_id' => $invoiceId,
                    'item_kind' => $item['itemKind'],
                    'item_ref_id' => $item['itemRefId'],
                    'description' => $desc,
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'discount_amount' => 0,
                    'tax_rate_percent' => $taxPct,
                    'tax_amount' => $lineTax,
                    'line_total' => $lineNet + $lineTax,
                ];
                $commissionCandidates[] = [
                    'invoiceItemId' => $lineId,
                    'itemKind' => $item['itemKind'],
                    'itemRefId' => $item['itemRefId'],
                    'quantity' => $qty,
                    'lineNet' => $lineNet,
                ];
            }

            $discountTotal = 0.0;
            if (! empty($validated['discountId'])) {
                $disc = DB::table('discounts')
                    ->where('id', $validated['discountId'])
                    ->where('tenant_id', $ctx['tenantId'])
                    ->whereNull('deleted_at')
                    ->where('status', 'ACTIVE')
                    ->first();
                if ($disc) {
                    $targets = DB::table('discount_targets')->where('discount_id', $disc->id)->get();
                    $eligibleBase = $subtotal;
                    if ($targets->isNotEmpty()) {
                        $eligibleBase = 0.0;
                        foreach ($commissionCandidates as $cand) {
                            $matched = $targets->contains(fn ($t) => $t->target_kind === $cand['itemKind'] && $t->target_id === $cand['itemRefId']);
                            if ($matched) {
                                $eligibleBase += $cand['lineNet'];
                            }
                        }
                    }
                    $discountTotal = $disc->discount_type === 'PERCENTAGE'
                        ? round($eligibleBase * ((float) $disc->discount_value / 100), 2)
                        : min($eligibleBase, (float) $disc->discount_value);
                    if ($discountTotal > 0) {
                        DB::table('discounts')->where('id', $disc->id)->increment('used_count');
                    }
                }
            }

            $total = max(0, $subtotal - $discountTotal + $taxTotal);
            $invoiceNo = 'INV-' . now()->format('Y') . '-' . strtoupper(Str::random(5));

            DB::table('sales_invoices')->insert([
                'id' => $invoiceId,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $validated['locationId'],
                'customer_id' => $validated['customerId'],
                'sub_account_id' => $validated['subAccountId'] ?? null,
                'appointment_id' => $validated['appointmentId'] ?? null,
                'invoice_no' => $invoiceNo,
                'issue_date' => now(),
                'subtotal' => $subtotal,
                'discount_total' => $discountTotal,
                'tax_total' => $taxTotal,
                'total_amount' => $total,
                'paid_amount' => 0,
                'credit_applied' => 0,
                'balance_due' => $total,
                'payment_status' => 'UNPAID',
                'notes' => $validated['notes'] ?? null,
                'cashier_staff_id' => $ctx['staffId'],
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('sales_invoice_items')->insert($linesToInsert);

            // Auto-accrue staff commissions from active commission_rules
            $commissionStaffId = $validated['staffId'] ?? $ctx['staffId'];
            if ($commissionStaffId) {
                $activeRules = DB::table('commission_rules')
                    ->where('tenant_id', $ctx['tenantId'])
                    ->where('is_active', true)
                    ->get();
                foreach ($commissionCandidates as $cand) {
                    foreach ($activeRules as $rule) {
                        if ($rule->staff_id && $rule->staff_id !== $commissionStaffId) {
                            continue;
                        }
                        $matchesTarget = $cand['itemKind'] === 'SERVICE'
                            ? ($rule->service_id === $cand['itemRefId'])
                            : ($rule->product_id === $cand['itemRefId']);
                        $matchesGeneralStaff = $rule->service_id === null
                            && $rule->product_id === null
                            && $rule->staff_id === $commissionStaffId;
                        if (! $matchesTarget && ! $matchesGeneralStaff) {
                            continue;
                        }
                        $commAmount = $rule->calc_mode === 'PERCENTAGE'
                            ? round($cand['lineNet'] * ((float) $rule->rate_value / 100), 2)
                            : round((float) $rule->rate_value * $cand['quantity'], 2);
                        if ($commAmount > 0) {
                            DB::table('commission_ledger')->insert([
                                'id' => (string) Str::uuid(),
                                'tenant_id' => $ctx['tenantId'],
                                'commission_type' => $rule->commission_type,
                                'staff_id' => $commissionStaffId,
                                'invoice_id' => $invoiceId,
                                'invoice_item_id' => $cand['invoiceItemId'],
                                'amount' => $commAmount,
                                'status' => 'ACCRUED',
                                'created_at' => now(),
                            ]);
                        }
                    }
                }
            }

            // Expand PRODUCT and BUNDLE product components for FEFO batch & ledger deduction
            $productDeductions = [];
            foreach ($validated['items'] as $item) {
                if (! empty($item['stockDeducted'])) {
                    continue;
                }
                $qty = (float) $item['quantity'];
                if ($item['itemKind'] === 'PRODUCT') {
                    $productDeductions[] = ['productId' => $item['itemRefId'], 'qty' => $qty];
                } elseif ($item['itemKind'] === 'BUNDLE') {
                    $bndItems = DB::table('product_bundle_items')->where('bundle_id', $item['itemRefId'])->where('item_kind', 'PRODUCT')->get();
                    foreach ($bndItems as $bi) {
                        if ($bi->product_id) {
                            $productDeductions[] = ['productId' => $bi->product_id, 'qty' => $qty * (float) $bi->quantity];
                        }
                    }
                }
            }

            foreach ($productDeductions as $ded) {
                $qty = $ded['qty'];
                $batch = DB::table('product_batches')
                    ->where('tenant_id', $ctx['tenantId'])
                    ->where('location_id', $validated['locationId'])
                    ->where('product_id', $ded['productId'])
                    ->where('qty_remaining', '>=', $qty)
                    ->orderBy('expiry_date')
                    ->first();
                if ($batch) {
                    DB::table('product_batches')->where('id', $batch->id)->update(['qty_remaining' => $batch->qty_remaining - $qty]);
                }

                $stockRow = DB::table('product_location_stocks')
                    ->where('location_id', $validated['locationId'])
                    ->where('product_id', $ded['productId'])
                    ->first();
                if ($stockRow) {
                    $newQty = max(0, (float) $stockRow->qty_on_hand - $qty);
                    DB::table('product_location_stocks')->where('id', $stockRow->id)->update(['qty_on_hand' => $newQty, 'updated_at' => now()]);
                    DB::table('stock_ledger_entries')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'location_id' => $validated['locationId'],
                        'product_id' => $ded['productId'],
                        'batch_id' => $batch?->id,
                        'movement_type' => 'SALE',
                        'qty_delta' => -$qty,
                        'qty_after' => $newQty,
                        'reference_type' => 'SALES_INVOICE',
                        'reference_id' => $invoiceId,
                        'created_by' => $ctx['userId'],
                        'created_at' => now(),
                    ]);
                }
            }

            return ['id' => $invoiceId, 'invoiceNo' => $invoiceNo, 'totalAmount' => $total];
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'FIN', 'sales_invoices', $created['id'], 'CREATE', null, $created, $request);
        return response()->json(['success' => true, 'data' => $created], 201);
    }

    public function destroy(Request $request, string $invoiceId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $inv = DB::table('sales_invoices')->where('id', $invoiceId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $inv) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Invoice tidak ditemukan']], 404);
        }
        if ((float) $inv->paid_amount > 0 || (float) $inv->credit_applied > 0) {
            return response()->json(['success' => false, 'error' => ['code' => 'INVOICE_HAS_PAYMENTS', 'message' => 'Invoice yang sudah memiliki pembayaran atau kredit harus disesuaikan via Nota Kredit']], 422);
        }

        DB::transaction(function () use ($ctx, $inv, $request) {
            $deductions = DB::table('stock_ledger_entries')
                ->where('tenant_id', $ctx['tenantId'])
                ->where('reference_type', 'SALES_INVOICE')
                ->where('reference_id', $inv->id)
                ->where('movement_type', 'SALE')
                ->get();

            foreach ($deductions as $entry) {
                $restoreQty = abs((float) $entry->qty_delta);
                if ($restoreQty <= 0) {
                    continue;
                }
                if ($entry->batch_id) {
                    $batch = DB::table('product_batches')->where('id', $entry->batch_id)->first();
                    if ($batch) {
                        DB::table('product_batches')->where('id', $batch->id)->update(['qty_remaining' => (float) $batch->qty_remaining + $restoreQty]);
                    }
                }
                $stockRow = DB::table('product_location_stocks')
                    ->where('location_id', $entry->location_id)
                    ->where('product_id', $entry->product_id)
                    ->first();
                if ($stockRow) {
                    $newQty = (float) $stockRow->qty_on_hand + $restoreQty;
                    DB::table('product_location_stocks')->where('id', $stockRow->id)->update(['qty_on_hand' => $newQty, 'updated_at' => now()]);
                    DB::table('stock_ledger_entries')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'location_id' => $entry->location_id,
                        'product_id' => $entry->product_id,
                        'batch_id' => $entry->batch_id,
                        'movement_type' => 'VOID_REVERSAL',
                        'qty_delta' => $restoreQty,
                        'qty_after' => $newQty,
                        'reference_type' => 'SALES_INVOICE_VOID',
                        'reference_id' => $inv->id,
                        'created_by' => $ctx['userId'],
                        'created_at' => now(),
                    ]);
                }
            }

            DB::table('sales_invoices')->where('id', $inv->id)->update(['payment_status' => 'VOID', 'deleted_at' => now(), 'updated_at' => now()]);
            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'FIN', 'sales_invoices', $inv->id, 'VOID', ['paymentStatus' => $inv->payment_status], ['paymentStatus' => 'VOID'], $request);
        });

        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function recordPayment(Request $request, string $invoiceId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'paymentMethod' => ['required', 'in:CASH,CARD,BANK_TRANSFER,QRIS,EWALLET,DEPOSIT_CREDIT'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'referenceNo' => ['nullable', 'string', 'max:100'],
        ]);

        $updated = DB::transaction(function () use ($ctx, $invoiceId, $validated) {
            $inv = DB::table('sales_invoices')->where('id', $invoiceId)->where('tenant_id', $ctx['tenantId'])->lockForUpdate()->firstOrFail();
            $amount = (float) $validated['amount'];
            $isCredit = $validated['paymentMethod'] === 'DEPOSIT_CREDIT';

            if ($isCredit) {
                $balRow = DB::table('customer_credit_balances')->where('customer_id', $inv->customer_id)->lockForUpdate()->first();
                $currentBal = (float) ($balRow->balance_amount ?? 0);
                if ($currentBal < $amount) {
                    abort(422, 'Saldo deposit klien tidak mencukupi');
                }
                $newBal = $currentBal - $amount;
                DB::table('customer_credit_balances')->where('customer_id', $inv->customer_id)->update(['balance_amount' => $newBal, 'updated_at' => now()]);
                DB::table('customer_credit_ledger')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'customer_id' => $inv->customer_id,
                    'entry_type' => 'INVOICE_APPLIED',
                    'amount_delta' => -$amount,
                    'balance_after' => $newBal,
                    'reference_type' => 'SALES_INVOICE',
                    'reference_id' => $inv->id,
                    'created_by' => $ctx['userId'],
                    'created_at' => now(),
                ]);
            }

            DB::table('payments')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $inv->location_id,
                'invoice_id' => $inv->id,
                'customer_id' => $inv->customer_id,
                'payment_no' => 'PAY-' . strtoupper(Str::random(8)),
                'payment_method' => $validated['paymentMethod'],
                'amount' => $amount,
                'reference_no' => $validated['referenceNo'] ?? null,
                'collected_by_staff_id' => $ctx['staffId'],
                'paid_at' => now(),
                'status' => 'POSTED',
                'created_at' => now(),
            ]);

            $paid = (float) $inv->paid_amount + ($isCredit ? 0 : $amount);
            $creditApplied = (float) $inv->credit_applied + ($isCredit ? $amount : 0);
            $balance = max(0, (float) $inv->total_amount - $paid - $creditApplied);
            $status = $balance == 0.0 ? (($paid + $creditApplied) > (float) $inv->total_amount ? 'OVERPAID' : 'PAID') : 'PARTIALLY_PAID';

            DB::table('sales_invoices')->where('id', $inv->id)->update([
                'paid_amount' => $paid,
                'credit_applied' => $creditApplied,
                'balance_due' => $balance,
                'payment_status' => $status,
                'updated_at' => now(),
            ]);

            if (in_array($status, ['PAID', 'OVERPAID'], true) && ! empty($inv->appointment_id)) {
                DB::table('appointments')->where('id', $inv->appointment_id)->update([
                    'queue_stage' => 'DONE',
                    'completed_at' => now(),
                    'status' => 'COMPLETED',
                    'updated_at' => now(),
                ]);
            }

            return DB::table('sales_invoices')->where('id', $inv->id)->first();
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'FIN', 'sales_invoices', $updated->id, 'PAYMENT', null, ['amount' => $validated['amount'], 'method' => $validated['paymentMethod'], 'status' => $updated->payment_status], $request);
        return response()->json([
            'success' => true,
            'data' => [
                'id' => $updated->id,
                'invoiceNo' => $updated->invoice_no,
                'paidAmount' => (float) $updated->paid_amount,
                'creditApplied' => (float) $updated->credit_applied,
                'balanceDue' => (float) $updated->balance_due,
                'paymentStatus' => $updated->payment_status,
            ],
        ]);
    }

    // --- QUOTATIONS ---
    public function quotations(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('quotations as q')
            ->join('customers as c', 'c.id', '=', 'q.customer_id')
            ->where('q.tenant_id', $ctx['tenantId'])
            ->select('q.*', 'c.first_name', 'c.last_name')
            ->orderByDesc('q.issue_date')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'quotationNo' => $r->quotation_no,
                'customerName' => trim("{$r->first_name} {$r->last_name}"),
                'issueDate' => $r->issue_date,
                'validUntil' => $r->valid_until,
                'totalAmount' => (float) $r->total_amount,
                'status' => $r->status,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeQuotation(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'customerId' => ['required', 'uuid'],
            'items' => ['required', 'array', 'min:1'],
        ]);

        $id = (string) Str::uuid();
        $no = 'QT-' . now()->format('Y') . '-' . strtoupper(Str::random(5));

        DB::transaction(function () use ($ctx, $validated, $id, $no) {
            $subtotal = 0.0;
            $lines = [];
            foreach ($validated['items'] as $it) {
                $qty = (float) ($it['quantity'] ?? 1);
                if ($it['itemKind'] === 'SERVICE') {
                    $svc = DB::table('services')->where('id', $it['itemRefId'])->firstOrFail();
                    $unitPrice = (float) $svc->base_price;
                    $desc = $svc->name;
                } else {
                    $prd = DB::table('products')->where('id', $it['itemRefId'])->firstOrFail();
                    $unitPrice = (float) $prd->sell_price;
                    $desc = $prd->name;
                }
                $lineTotal = $unitPrice * $qty;
                $subtotal += $lineTotal;
                $lines[] = [
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'quotation_id' => $id,
                    'item_kind' => $it['itemKind'],
                    'item_ref_id' => $it['itemRefId'],
                    'description' => $desc,
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'discount_amount' => 0,
                    'tax_rate_percent' => 0,
                    'line_total' => $lineTotal,
                ];
            }

            DB::table('quotations')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $validated['locationId'],
                'customer_id' => $validated['customerId'],
                'quotation_no' => $no,
                'issue_date' => now()->toDateString(),
                'valid_until' => now()->addDays(14)->toDateString(),
                'subtotal' => $subtotal,
                'total_amount' => $subtotal,
                'status' => 'SENT',
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('quotation_items')->insert($lines);
        });

        return response()->json(['success' => true, 'data' => ['id' => $id, 'quotationNo' => $no]], 201);
    }

    public function convertQuotation(Request $request, string $quotationId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $invId = DB::transaction(function () use ($ctx, $quotationId) {
            $q = DB::table('quotations')->where('id', $quotationId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();
            $qItems = DB::table('quotation_items')->where('quotation_id', $q->id)->get();

            $newInvId = (string) Str::uuid();
            DB::table('sales_invoices')->insert([
                'id' => $newInvId,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $q->location_id,
                'customer_id' => $q->customer_id,
                'quotation_id' => $q->id,
                'invoice_no' => 'INV-' . now()->format('Y') . '-' . strtoupper(Str::random(5)),
                'issue_date' => now(),
                'subtotal' => $q->subtotal,
                'discount_total' => $q->discount_total,
                'tax_total' => $q->tax_total,
                'total_amount' => $q->total_amount,
                'paid_amount' => 0,
                'credit_applied' => 0,
                'balance_due' => $q->total_amount,
                'payment_status' => 'UNPAID',
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach ($qItems as $qi) {
                DB::table('sales_invoice_items')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'invoice_id' => $newInvId,
                    'item_kind' => $qi->item_kind,
                    'item_ref_id' => $qi->item_ref_id,
                    'description' => $qi->description,
                    'quantity' => $qi->quantity,
                    'unit_price' => $qi->unit_price,
                    'discount_amount' => $qi->discount_amount,
                    'tax_rate_percent' => $qi->tax_rate_percent,
                    'tax_amount' => 0,
                    'line_total' => $qi->line_total,
                ]);
            }

            DB::table('quotations')->where('id', $q->id)->update(['status' => 'CONVERTED', 'updated_at' => now()]);
            return $newInvId;
        });

        return response()->json(['success' => true, 'data' => ['invoiceId' => $invId]], 201);
    }

    // --- CREDIT NOTES ---
    public function creditNotes(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('credit_notes as cn')
            ->join('sales_invoices as si', 'si.id', '=', 'cn.invoice_id')
            ->join('customers as c', 'c.id', '=', 'cn.customer_id')
            ->where('cn.tenant_id', $ctx['tenantId'])
            ->select('cn.*', 'si.invoice_no', 'c.first_name', 'c.last_name')
            ->orderByDesc('cn.issue_date')
            ->get();

        $cnIds = $rows->pluck('id')->all();
        $itemsByCn = empty($cnIds)
            ? collect()
            : DB::table('credit_note_items')
                ->whereIn('credit_note_id', $cnIds)
                ->get()
                ->groupBy('credit_note_id');

        $mapped = $rows->map(function ($r) use ($itemsByCn) {
            $arr = (array) $r;
            $arr['items'] = collect($itemsByCn->get($r->id, []))->map(fn ($it) => [
                'id' => $it->id,
                'description' => $it->description,
                'quantity' => (float) $it->quantity,
                'amount' => (float) $it->amount,
                'restockProduct' => (bool) $it->restock_product,
            ])->values()->all();
            return $arr;
        });

        return response()->json(['success' => true, 'data' => $mapped]);
    }

    public function issueCreditNote(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'invoiceId' => ['required', 'uuid'],
            'reason' => ['required', 'string'],
            'disposition' => ['required', 'in:APPLY_TO_INVOICE,CUSTOMER_CREDIT,REFUND'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'items' => ['nullable', 'array'],
            'items.*.invoiceItemId' => ['nullable', 'uuid'],
            'items.*.description' => ['required_with:items', 'string', 'max:255'],
            'items.*.quantity' => ['required_with:items', 'numeric', 'gt:0'],
            'items.*.amount' => ['required_with:items', 'numeric', 'gt:0'],
            'items.*.restockProduct' => ['nullable', 'boolean'],
        ]);

        $cnId = DB::transaction(function () use ($ctx, $validated, $request) {
            $inv = DB::table('sales_invoices')->where('id', $validated['invoiceId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
            $existingCnTotal = (float) DB::table('credit_notes')->where('invoice_id', $inv->id)->where('status', 'APPROVED')->sum('total_amount');
            if ($existingCnTotal + $validated['amount'] > (float) $inv->total_amount) {
                abort(422, 'Total nota kredit melebihi nilai total invoice');
            }

            $id = (string) Str::uuid();
            DB::table('credit_notes')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $inv->location_id,
                'invoice_id' => $inv->id,
                'customer_id' => $inv->customer_id,
                'credit_note_no' => 'CN-' . strtoupper(Str::random(8)),
                'issue_date' => now(),
                'reason' => $validated['reason'],
                'total_amount' => $validated['amount'],
                'disposition' => $validated['disposition'],
                'status' => 'APPROVED',
                'approved_by' => $ctx['userId'],
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach ($validated['items'] ?? [] as $it) {
                $restock = (bool) ($it['restockProduct'] ?? false);
                DB::table('credit_note_items')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'credit_note_id' => $id,
                    'invoice_item_id' => $it['invoiceItemId'] ?? null,
                    'description' => $it['description'],
                    'quantity' => $it['quantity'],
                    'amount' => $it['amount'],
                    'restock_product' => $restock,
                ]);

                if ($restock && ! empty($it['invoiceItemId'])) {
                    $invItem = DB::table('sales_invoice_items')->where('id', $it['invoiceItemId'])->where('invoice_id', $inv->id)->first();
                    if ($invItem && $invItem->item_kind === 'PRODUCT') {
                        $stockRow = DB::table('product_location_stocks')->where('location_id', $inv->location_id)->where('product_id', $invItem->item_ref_id)->first();
                        if ($stockRow) {
                            $newQty = (float) $stockRow->qty_on_hand + (float) $it['quantity'];
                            DB::table('product_location_stocks')->where('id', $stockRow->id)->update(['qty_on_hand' => $newQty, 'updated_at' => now()]);
                            DB::table('stock_ledger_entries')->insert([
                                'id' => (string) Str::uuid(),
                                'tenant_id' => $ctx['tenantId'],
                                'location_id' => $inv->location_id,
                                'product_id' => $invItem->item_ref_id,
                                'movement_type' => 'CREDIT_NOTE_RESTOCK',
                                'qty_delta' => (float) $it['quantity'],
                                'qty_after' => $newQty,
                                'reference_type' => 'CREDIT_NOTE',
                                'reference_id' => $id,
                                'created_by' => $ctx['userId'],
                                'created_at' => now(),
                            ]);
                        }
                    }
                }
            }

            if ($validated['disposition'] === 'CUSTOMER_CREDIT') {
                $bal = (float) (DB::table('customer_credit_balances')->where('customer_id', $inv->customer_id)->value('balance_amount') ?? 0);
                $newBal = $bal + $validated['amount'];
                DB::table('customer_credit_balances')->updateOrInsert(
                    ['customer_id' => $inv->customer_id],
                    ['id' => (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'balance_amount' => $newBal, 'updated_at' => now()]
                );
            }

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'FIN', 'credit_notes', $id, 'APPROVE', null, ['invoiceId' => $inv->id, 'amount' => $validated['amount']], $request);
            return $id;
        });

        return response()->json(['success' => true, 'data' => ['id' => $cnId, 'status' => 'APPROVED']], 201);
    }

    // --- CLINIC EXPENSES (5 STATUS TABS) ---
    public function expenses(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $status = $request->query('status');
        $rows = DB::table('clinic_expenses as ce')
            ->join('locations as l', 'l.id', '=', 'ce.location_id')
            ->where('ce.tenant_id', $ctx['tenantId'])
            ->whereNull('ce.deleted_at')
            ->when($status, fn ($q) => $q->where('ce.status', $status))
            ->select('ce.*', 'l.name as location_name')
            ->orderByDesc('ce.reporting_date')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'expenseNo' => $r->expense_no,
                'locationName' => $r->location_name,
                'reportingDate' => $r->reporting_date,
                'paymentDueDate' => $r->payment_due_date,
                'amount' => (float) $r->amount,
                'status' => $r->status,
                'description' => $r->description,
                'receiptUrl' => $r->receipt_url,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeExpense(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'reportingDate' => ['required', 'date'],
            'paymentDueDate' => ['nullable', 'date'],
            'amount' => ['required', 'numeric', 'min:0'],
            'status' => ['nullable', 'in:CURRENT,PENDING_APPROVAL,PENDING_PAYMENT,COMPLETED,RECURRING'],
            'description' => ['required', 'string'],
        ]);
        $id = (string) Str::uuid();
        $no = 'EXP-' . strtoupper(Str::random(6));
        DB::table('clinic_expenses')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'location_id' => $validated['locationId'],
            'expense_no' => $no,
            'submitter_staff_id' => $ctx['staffId'],
            'reporting_date' => $validated['reportingDate'],
            'payment_due_date' => $validated['paymentDueDate'] ?? null,
            'amount' => $validated['amount'],
            'status' => $validated['status'] ?? 'CURRENT',
            'description' => $validated['description'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id, 'expenseNo' => $no]], 201);
    }

    public function transitionExpense(Request $request, string $expenseId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate(['status' => ['required', 'in:CURRENT,PENDING_APPROVAL,PENDING_PAYMENT,COMPLETED,RECURRING']]);
        DB::table('clinic_expenses')->where('id', $expenseId)->where('tenant_id', $ctx['tenantId'])->update([
            'status' => $validated['status'],
            'paid_at' => $validated['status'] === 'COMPLETED' ? now() : null,
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['status' => $validated['status']]]);
    }

    // --- TAX RATES ---
    public function taxRates(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('tax_rates')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderBy('code')->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeTaxRate(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:30'],
            'name' => ['required', 'string', 'max:100'],
            'ratePercent' => ['required', 'numeric', 'min:0', 'max:100'],
            'isInclusive' => ['nullable', 'boolean'],
        ]);
        $id = (string) Str::uuid();
        DB::table('tax_rates')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'code' => strtoupper($validated['code']),
            'name' => $validated['name'],
            'rate_percent' => $validated['ratePercent'],
            'is_inclusive' => $validated['isInclusive'] ?? false,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    // --- COMMISSIONS (RULES & LEDGER) ---
    public function commissionRules(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('commission_rules as cr')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'cr.staff_id')
            ->leftJoin('services as s', 's.id', '=', 'cr.service_id')
            ->leftJoin('products as p', 'p.id', '=', 'cr.product_id')
            ->where('cr.tenant_id', $ctx['tenantId'])
            ->select('cr.*', 'sp.first_name as staff_first_name', 'sp.last_name as staff_last_name', 's.name as service_name', 'p.name as product_name')
            ->orderByDesc('cr.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'commissionType' => $r->commission_type,
                'staffId' => $r->staff_id,
                'staffName' => $r->staff_first_name ? trim("{$r->staff_first_name} {$r->staff_last_name}") : null,
                'serviceId' => $r->service_id,
                'serviceName' => $r->service_name,
                'productId' => $r->product_id,
                'productName' => $r->product_name,
                'calcMode' => $r->calc_mode,
                'rateValue' => (float) $r->rate_value,
                'isActive' => (bool) $r->is_active,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeCommissionRule(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'commissionType' => ['required', 'in:STAFF_SALES,SERVICE_FEE,REFERRAL'],
            'staffId' => ['nullable', 'uuid'],
            'serviceId' => ['nullable', 'uuid'],
            'productId' => ['nullable', 'uuid'],
            'calcMode' => ['required', 'in:PERCENTAGE,FIXED'],
            'rateValue' => ['required', 'numeric', 'gt:0'],
        ]);
        $id = (string) Str::uuid();
        DB::table('commission_rules')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'commission_type' => $validated['commissionType'],
            'staff_id' => $validated['staffId'] ?? null,
            'service_id' => $validated['serviceId'] ?? null,
            'product_id' => $validated['productId'] ?? null,
            'calc_mode' => $validated['calcMode'],
            'rate_value' => $validated['rateValue'],
            'is_active' => true,
            'created_at' => now(),
        ]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'FIN', 'commission_rules', $id, 'CREATE', null, $validated, $request);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyCommissionRule(Request $request, string $ruleId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('commission_rules')->where('id', $ruleId)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function commissionLedger(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('commission_ledger as cl')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'cl.staff_id')
            ->join('sales_invoices as si', 'si.id', '=', 'cl.invoice_id')
            ->where('cl.tenant_id', $ctx['tenantId'])
            ->select('cl.*', 'sp.first_name as staff_first_name', 'sp.last_name as staff_last_name', 'si.invoice_no', 'si.issue_date')
            ->orderByDesc('cl.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'commissionType' => $r->commission_type,
                'staffId' => $r->staff_id,
                'staffName' => $r->staff_first_name ? trim("{$r->staff_first_name} {$r->staff_last_name}") : 'Staf Kasir',
                'invoiceId' => $r->invoice_id,
                'invoiceNo' => $r->invoice_no,
                'amount' => (float) $r->amount,
                'status' => $r->status,
                'createdAt' => (string) $r->created_at,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function settleCommission(Request $request, string $ledgerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $row = DB::table('commission_ledger')->where('id', $ledgerId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        DB::table('commission_ledger')->where('id', $row->id)->update(['status' => 'PAID']);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'FIN', 'commission_ledger', $row->id, 'PAYOUT', ['status' => $row->status], ['status' => 'PAID'], $request);
        return response()->json(['success' => true, 'data' => ['id' => $row->id, 'status' => 'PAID']]);
    }

    // --- REFUNDS ---
    public function refunds(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('refunds as r')
            ->join('customers as c', 'c.id', '=', 'r.customer_id')
            ->join('locations as l', 'l.id', '=', 'r.location_id')
            ->leftJoin('credit_notes as cn', 'cn.id', '=', 'r.credit_note_id')
            ->where('r.tenant_id', $ctx['tenantId'])
            ->select('r.*', 'c.first_name', 'c.last_name', 'l.name as location_name', 'cn.credit_note_no')
            ->orderByDesc('r.refunded_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'refundNo' => $r->refund_no,
                'customerName' => trim("{$r->first_name} {$r->last_name}"),
                'locationName' => $r->location_name,
                'creditNoteNo' => $r->credit_note_no,
                'refundType' => $r->refund_type,
                'refundMethod' => $r->refund_method,
                'amount' => (float) $r->amount,
                'refundedAt' => (string) $r->refunded_at,
                'notes' => $r->notes,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeRefund(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'customerId' => ['required', 'uuid'],
            'creditNoteId' => ['nullable', 'uuid'],
            'refundType' => ['required', 'in:CREDIT_NOTE_REFUND,PAYMENT_REFUND'],
            'refundMethod' => ['required', 'in:CASH,BANK_TRANSFER,QRIS,CARD'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'notes' => ['nullable', 'string'],
        ]);

        DB::table('customers')->where('id', $validated['customerId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();

        if (! empty($validated['creditNoteId'])) {
            $cn = DB::table('credit_notes')->where('id', $validated['creditNoteId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
            $alreadyRefunded = (float) DB::table('refunds')->where('credit_note_id', $cn->id)->sum('amount');
            if ($alreadyRefunded + (float) $validated['amount'] > (float) $cn->total_amount) {
                return response()->json(['success' => false, 'error' => ['code' => 'REFUND_EXCEEDS_CN', 'message' => 'Nominal refund melebihi nilai Nota Kredit']], 422);
            }
        }

        $id = (string) Str::uuid();
        $refundNo = 'RFD-' . strtoupper(Str::random(7));
        DB::table('refunds')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'location_id' => $validated['locationId'],
            'customer_id' => $validated['customerId'],
            'credit_note_id' => $validated['creditNoteId'] ?? null,
            'refund_no' => $refundNo,
            'refund_type' => $validated['refundType'],
            'refund_method' => $validated['refundMethod'],
            'amount' => $validated['amount'],
            'refunded_at' => now(),
            'processed_by' => $ctx['userId'],
            'notes' => $validated['notes'] ?? null,
        ]);

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'FIN', 'refunds', $id, 'CREATE', null, ['refundNo' => $refundNo, 'amount' => $validated['amount']], $request);
        return response()->json(['success' => true, 'data' => ['id' => $id, 'refundNo' => $refundNo]], 201);
    }

    // --- ACCOUNTING COMPANIES & EXPORTS ---
    public function accountingCompanies(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('accounting_companies')
            ->where('tenant_id', $ctx['tenantId'])
            ->orderBy('company_name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'companyName' => $r->company_name,
                'taxIdNpwp' => $r->tax_id_npwp,
                'provider' => $r->provider,
                'isActive' => (bool) $r->is_active,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeAccountingCompany(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'companyName' => ['required', 'string', 'max:150'],
            'taxIdNpwp' => ['nullable', 'string', 'max:50'],
            'provider' => ['required', 'in:CSV_EXPORT,ACCURATE,JURNAL_ID,XERO'],
        ]);
        $id = (string) Str::uuid();
        DB::table('accounting_companies')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'company_name' => $validated['companyName'],
            'tax_id_npwp' => $validated['taxIdNpwp'] ?? null,
            'provider' => $validated['provider'],
            'is_active' => true,
            'created_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyAccountingCompany(Request $request, string $companyId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('accounting_companies')->where('id', $companyId)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function accountingExports(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('accounting_exports as ae')
            ->join('accounting_companies as ac', 'ac.id', '=', 'ae.company_id')
            ->where('ae.tenant_id', $ctx['tenantId'])
            ->select('ae.*', 'ac.company_name', 'ac.provider')
            ->orderByDesc('ae.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'companyId' => $r->company_id,
                'companyName' => $r->company_name,
                'provider' => $r->provider,
                'periodStart' => $r->period_start,
                'periodEnd' => $r->period_end,
                'fileUrl' => $r->file_url,
                'status' => $r->status,
                'createdAt' => (string) $r->created_at,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function generateAccountingExport(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'companyId' => ['required', 'uuid'],
            'periodStart' => ['required', 'date'],
            'periodEnd' => ['required', 'date', 'after_or_equal:periodStart'],
        ]);

        $company = DB::table('accounting_companies')->where('id', $validated['companyId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();

        $invoices = DB::table('sales_invoices')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->whereDate('issue_date', '>=', $validated['periodStart'])
            ->whereDate('issue_date', '<=', $validated['periodEnd'])
            ->get();
        $expenses = DB::table('clinic_expenses')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->whereDate('reporting_date', '>=', $validated['periodStart'])
            ->whereDate('reporting_date', '<=', $validated['periodEnd'])
            ->get();

        $lines = ['Date,AccountCode,RefNo,Description,Debit,Credit'];
        foreach ($invoices as $inv) {
            $dt = substr((string) $inv->issue_date, 0, 10);
            $lines[] = "{$dt},1100-AR,{$inv->invoice_no},Piutang Penjualan {$inv->invoice_no},{$inv->total_amount},0";
            $lines[] = "{$dt},4000-REV,{$inv->invoice_no},Pendapatan Klinik {$inv->invoice_no},0,{$inv->subtotal}";
            if ((float) $inv->tax_total > 0) {
                $lines[] = "{$dt},2200-TAX,{$inv->invoice_no},PPN Keluaran {$inv->invoice_no},0,{$inv->tax_total}";
            }
        }
        foreach ($expenses as $exp) {
            $dt = substr((string) $exp->reporting_date, 0, 10);
            $desc = str_replace([',', "\n", "\r"], ' ', $exp->description);
            $lines[] = "{$dt},5100-EXP,{$exp->expense_no},{$desc},{$exp->amount},0";
            $lines[] = "{$dt},1010-CASH,{$exp->expense_no},Pembayaran {$exp->expense_no},0,{$exp->amount}";
        }

        $exportId = (string) Str::uuid();
        $path = "accounting-exports/journal-{$exportId}.csv";
        Storage::disk('public')->put($path, implode("\n", $lines));
        $fileUrl = '/storage/' . $path;

        DB::table('accounting_exports')->insert([
            'id' => $exportId,
            'tenant_id' => $ctx['tenantId'],
            'company_id' => $company->id,
            'period_start' => $validated['periodStart'],
            'period_end' => $validated['periodEnd'],
            'file_url' => $fileUrl,
            'status' => 'COMPLETED',
            'created_by' => $ctx['userId'],
            'created_at' => now(),
        ]);

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'FIN', 'accounting_exports', $exportId, 'EXPORT', null, ['company' => $company->company_name, 'rows' => count($lines) - 1], $request);
        return response()->json(['success' => true, 'data' => ['id' => $exportId, 'fileUrl' => $fileUrl, 'status' => 'COMPLETED', 'rowCount' => count($lines) - 1]], 201);
    }

    // --- TAX MAPPINGS ---
    public function taxMappings(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('tax_mappings as tm')
            ->join('tax_rates as tr', 'tr.id', '=', 'tm.tax_rate_id')
            ->leftJoin('locations as l', 'l.id', '=', 'tm.location_id')
            ->where('tm.tenant_id', $ctx['tenantId'])
            ->select('tm.*', 'tr.code as tax_code', 'tr.name as tax_name', 'tr.rate_percent', 'l.name as location_name')
            ->orderBy('tm.priority')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'locationId' => $r->location_id,
                'locationName' => $r->location_name ?? 'Semua Cabang',
                'targetKind' => $r->target_kind,
                'targetId' => $r->target_id,
                'taxRateId' => $r->tax_rate_id,
                'taxCode' => $r->tax_code,
                'taxName' => $r->tax_name,
                'ratePercent' => (float) $r->rate_percent,
                'priority' => (int) $r->priority,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeTaxMapping(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['nullable', 'uuid'],
            'targetKind' => ['required', 'in:ALL,SERVICE,PRODUCT'],
            'targetId' => ['nullable', 'uuid'],
            'taxRateId' => ['required', 'uuid'],
            'priority' => ['nullable', 'integer', 'min:1'],
        ]);
        DB::table('tax_rates')->where('id', $validated['taxRateId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();

        $id = (string) Str::uuid();
        DB::table('tax_mappings')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'location_id' => $validated['locationId'] ?? null,
            'target_kind' => $validated['targetKind'],
            'target_id' => $validated['targetId'] ?? null,
            'tax_rate_id' => $validated['taxRateId'],
            'priority' => $validated['priority'] ?? 100,
            'created_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyTaxMapping(Request $request, string $mappingId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('tax_mappings')->where('id', $mappingId)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }
}
