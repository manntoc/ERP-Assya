<?php

namespace App\Domains\INV\Controllers;

use App\Domains\IAM\Services\AuditLogger;
use App\Domains\INV\Services\StockGuardService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ProductInventoryController extends Controller
{
    public static function resolveVolumePrice(string $tenantId, string $productId, float $baseSellPrice, float $qty, ?string $locationId = null, ?string $customerId = null): array
    {
        $prd = DB::table('products')->where('id', $productId)->where('tenant_id', $tenantId)->first();
        $mode = $prd->pricing_mode ?? 'FIXED';

        if ($mode === 'LOCATION' && $locationId) {
            $locPrice = DB::table('product_price_rules')
                ->where('tenant_id', $tenantId)
                ->where('product_id', $productId)
                ->where('rule_kind', 'LOCATION')
                ->where('location_id', $locationId)
                ->value('price');
            if ($locPrice !== null) {
                return ['matched' => true, 'unitPrice' => (float) $locPrice, 'ruleName' => 'Harga Lokasi'];
            }
        }

        if ($mode === 'CLIENT' && $customerId) {
            $groupId = DB::table('customers')->where('id', $customerId)->value('customer_group_id');
            if ($groupId) {
                $cliPrice = DB::table('product_price_rules')
                    ->where('tenant_id', $tenantId)
                    ->where('product_id', $productId)
                    ->where('rule_kind', 'CLIENT_GROUP')
                    ->where('customer_group_id', $groupId)
                    ->value('price');
                if ($cliPrice !== null) {
                    return ['matched' => true, 'unitPrice' => (float) $cliPrice, 'ruleName' => 'Harga Grup Klien'];
                }
            }
        }

        if ($mode === 'QUANTITY') {
            $qtyPrice = DB::table('product_price_rules')
                ->where('tenant_id', $tenantId)
                ->where('product_id', $productId)
                ->where('rule_kind', 'QUANTITY')
                ->where('min_qty', '<=', $qty)
                ->orderByDesc('min_qty')
                ->value('price');
            if ($qtyPrice !== null) {
                return ['matched' => true, 'unitPrice' => (float) $qtyPrice, 'ruleName' => 'Harga Kuantitas'];
            }
        }

        $rule = DB::table('volume_pricing_rules as vpr')
            ->where('vpr.tenant_id', $tenantId)
            ->whereNull('vpr.deleted_at')
            ->where('vpr.status', 'ACTIVE')
            ->where(function ($q) use ($productId) {
                $q->where('vpr.product_id', $productId)
                    ->orWhere('vpr.apply_to_all_products', true)
                    ->orWhereExists(function ($sub) use ($productId) {
                        $sub->select(DB::raw(1))
                            ->from('volume_pricing_rule_products as vrp')
                            ->whereColumn('vrp.rule_id', 'vpr.id')
                            ->where('vrp.product_id', $productId);
                    });
            })
            ->orderByDesc('vpr.updated_at')
            ->first();

        if (! $rule) {
            return ['matched' => false, 'unitPrice' => $baseSellPrice, 'ruleName' => null];
        }

        $tier = DB::table('volume_pricing_tiers')
            ->where('rule_id', $rule->id)
            ->where('min_qty', '<=', $qty)
            ->where(function ($q) use ($qty) {
                $q->whereNull('max_qty')->orWhere('max_qty', 0)->orWhere('max_qty', '>=', $qty);
            })
            ->orderByDesc('min_qty')
            ->first();

        if (! $tier) {
            return ['matched' => false, 'unitPrice' => $baseSellPrice, 'ruleName' => $rule->name];
        }

        $price = ($tier->discount_percent !== null && (float) $tier->discount_percent > 0)
            ? round($baseSellPrice * (1 - ((float) $tier->discount_percent / 100)), 2)
            : (float) $tier->unit_price;

        return ['matched' => true, 'unitPrice' => $price, 'ruleName' => $rule->name];
    }

    public static function resolveBundlePrice(string $tenantId, object $bundle, float $qty, ?string $locationId = null, ?string $customerId = null): array
    {
        $base = (float) $bundle->bundle_price;
        $groups = ! empty($bundle->additional_price_groups_json) ? json_decode($bundle->additional_price_groups_json, true) : [];
        if (! is_array($groups) || empty($groups)) {
            return ['matched' => false, 'unitPrice' => $base, 'groupName' => null];
        }

        $custGroupId = $customerId ? DB::table('customers')->where('id', $customerId)->where('tenant_id', $tenantId)->value('customer_group_id') : null;
        $matchedGroup = null;
        foreach ($groups as $grp) {
            if (! empty($grp['customerGroupId']) && $grp['customerGroupId'] !== $custGroupId) {
                continue;
            }
            if (! empty($grp['locationId']) && $grp['locationId'] !== $locationId) {
                continue;
            }
            $minQty = (float) ($grp['minQty'] ?? 1);
            if ($qty < $minQty) {
                continue;
            }
            if (! $matchedGroup || $minQty >= (float) ($matchedGroup['minQty'] ?? 1)) {
                $matchedGroup = $grp;
            }
        }

        if ($matchedGroup && isset($matchedGroup['price'])) {
            return ['matched' => true, 'unitPrice' => (float) $matchedGroup['price'], 'groupName' => $matchedGroup['groupName'] ?? 'Kelompok Harga'];
        }

        return ['matched' => false, 'unitPrice' => $base, 'groupName' => null];
    }

    public function index(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');
        $productType = $request->query('productType');
        $status = $request->query('status');
        $categoryId = $request->query('categoryId');
        $supplierId = $request->query('supplierId');
        $search = trim((string) $request->query('search', ''));
        $stockStatus = $request->query('stockStatus');

        $settings = DB::table('product_settings')->where('tenant_id', $ctx['tenantId'])->first();
        $canViewCostDirectly = $ctx['isTenantOwner']
            || collect($ctx['permissions'])->contains(fn (string $p) => str_starts_with($p, 'INV.cost_price:READ:'));
        $mustMaskCost = ($settings->restrict_cost_to_security_groups ?? true) && ! $canViewCostDirectly
            || ($settings->require_click_to_view_cost ?? true);

        $categoriesById = DB::table('product_categories')->where('tenant_id', $ctx['tenantId'])->pluck('name', 'id');
        $suppliersById = DB::table('suppliers')->where('tenant_id', $ctx['tenantId'])->pluck('name', 'id');
        $brandsById = DB::table('static_data_items')->where('tenant_id', $ctx['tenantId'])->pluck('name', 'id');

        $volumeProductIds = DB::table('volume_pricing_rules as vpr')
            ->where('vpr.tenant_id', $ctx['tenantId'])
            ->where('vpr.status', 'ACTIVE')
            ->whereNull('vpr.deleted_at')
            ->pluck('vpr.product_id')
            ->filter()
            ->merge(
                DB::table('volume_pricing_rule_products as vrp')
                    ->join('volume_pricing_rules as vpr', 'vpr.id', '=', 'vrp.rule_id')
                    ->where('vpr.tenant_id', $ctx['tenantId'])
                    ->where('vpr.status', 'ACTIVE')
                    ->whereNull('vpr.deleted_at')
                    ->pluck('vrp.product_id')
            )
            ->unique()
            ->flip();

        $allProductsVolume = DB::table('volume_pricing_rules')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('status', 'ACTIVE')
            ->where('apply_to_all_products', true)
            ->whereNull('deleted_at')
            ->exists();

        $stockAgg = DB::table('product_location_stocks')
            ->where('tenant_id', $ctx['tenantId'])
            ->when($locationId, fn ($q) => $q->where('location_id', $locationId))
            ->select(
                'product_id',
                DB::raw('COALESCE(SUM(qty_on_hand), 0) as qty_on_hand'),
                DB::raw('COALESCE(SUM(qty_on_hand - qty_reserved), 0) as qty_available')
            )
            ->groupBy('product_id')
            ->get()
            ->keyBy('product_id');

        $query = DB::table('products as p')
            ->where('p.tenant_id', $ctx['tenantId'])
            ->whereNull('p.deleted_at')
            ->when($productType, fn ($q) => $q->where('p.product_type', $productType))
            ->when($status, fn ($q) => $q->where('p.status', $status))
            ->when($categoryId, fn ($q) => $q->where('p.category_id', $categoryId))
            ->when($supplierId, fn ($q) => $q->where('p.default_supplier_id', $supplierId))
            ->when($search !== '', function ($q) use ($search) {
                $like = '%' . strtolower($search) . '%';
                $q->where(function ($sub) use ($like) {
                    $sub->whereRaw('LOWER(p.name) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(p.sku) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(p.short_name, \'\')) LIKE ?', [$like]);
                });
            })
            ->orderBy('p.name')
            ->get();

        $rows = $query->map(function ($r) use ($stockAgg, $categoriesById, $suppliersById, $brandsById, $volumeProductIds, $allProductsVolume, $mustMaskCost) {
            $stk = $stockAgg->get($r->id);
            $qtyOnHand = (float) ($stk->qty_on_hand ?? 0);
            $qtyAvailable = (float) ($stk->qty_available ?? 0);
            $hasVolume = $allProductsVolume || $volumeProductIds->has($r->id);
            $effectivePricing = $hasVolume ? 'TIERED' : $r->pricing_mode;

            return [
                'id' => $r->id,
                'sku' => $r->sku,
                'barcode' => $r->barcode,
                'supplierSku' => $r->supplier_sku,
                'name' => $r->name,
                'shortName' => $r->short_name,
                'description' => $r->description,
                'introText' => $r->intro_text,
                'highlights' => $r->highlights_json ? json_decode($r->highlights_json, true) : [],
                'images' => $r->images_json ? json_decode($r->images_json, true) : [],
                'videoUrl' => $r->video_url ?? null,
                'parentProductId' => $r->parent_product_id ?? null,
                'altSupplierIds' => $r->alt_supplier_ids_json ? json_decode($r->alt_supplier_ids_json, true) : [],
                'reminderDays' => $r->reminder_days !== null ? (int) $r->reminder_days : null,
                'reminderMessage' => $r->reminder_message ?? null,
                'categoryId' => $r->category_id,
                'categoryName' => $categoriesById->get($r->category_id) ?? 'Umum',
                'defaultSupplierId' => $r->default_supplier_id,
                'supplierName' => $suppliersById->get($r->default_supplier_id),
                'brandStaticId' => $r->brand_static_id,
                'brandName' => $brandsById->get($r->brand_static_id),
                'taxRateId' => $r->tax_rate_id,
                'productType' => $r->product_type,
                'productGroupName' => $r->product_group_name,
                'variantOptions' => $r->variant_options_json ? json_decode($r->variant_options_json, true) : [],
                'unitName' => $r->unit_name,
                'unitsPerPackage' => (float) ($r->units_per_package ?? 1),
                'concentration' => $r->concentration,
                'dosageRules' => $r->dosage_rules_json ? json_decode($r->dosage_rules_json, true) : [],
                'pricingMode' => $effectivePricing,
                'basePricingMode' => $r->pricing_mode,
                'hasVolumePricing' => $hasVolume,
                'sellPrice' => (float) $r->sell_price,
                'marketPrice' => $r->market_price !== null ? (float) $r->market_price : null,
                'costPrice' => $mustMaskCost ? null : (float) $r->cost_price,
                'costMasked' => $mustMaskCost,
                'trackInventory' => (bool) $r->track_inventory,
                'qtyOnHand' => $qtyOnHand,
                'qtyAvailable' => $qtyAvailable,
                'reorderPoint' => (float) $r->reorder_point,
                'prescriptionMode' => $r->prescription_mode ?? ($r->is_prescription_required ? 'BASIC' : 'NONE'),
                'isPrescriptionRequired' => (bool) $r->is_prescription_required,
                'isPsychotropic' => (bool) $r->is_psychotropic,
                'rxAutoAppear' => (bool) ($r->rx_auto_appear ?? true),
                'rxRoundWhole' => (bool) ($r->rx_round_whole ?? false),
                'rxExcludeFromBook' => (bool) ($r->rx_exclude_from_book ?? false),
                'rxNotesAsDosage' => (bool) ($r->rx_notes_as_dosage ?? false),
                'rxDefaultNote' => $r->rx_default_note,
                'isShippable' => (bool) ($r->is_shippable ?? true),
                'weightKg' => $r->weight_kg !== null ? (float) $r->weight_kg : null,
                'lengthCm' => $r->length_cm !== null ? (float) $r->length_cm : null,
                'widthCm' => $r->width_cm !== null ? (float) $r->width_cm : null,
                'heightCm' => $r->height_cm !== null ? (float) $r->height_cm : null,
                'allowClientBuy' => (bool) ($r->allow_client_buy ?? true),
                'allowOnlineBuy' => (bool) ($r->allow_online_buy ?? false),
                'allowBackorder' => (bool) ($r->allow_backorder ?? false),
                'checkStockOnCart' => (bool) ($r->check_stock_on_cart ?? true),
                'allowReviews' => (bool) ($r->allow_reviews ?? true),
                'isNoCharge' => (bool) ($r->is_no_charge ?? false),
                'createBookingReminder' => (bool) ($r->create_booking_reminder ?? false),
                'status' => $r->status,
            ];
        })->when($stockStatus === 'OUT', fn ($c) => $c->filter(fn ($p) => $p['qtyOnHand'] <= 0))
            ->when($stockStatus === 'LOW', fn ($c) => $c->filter(fn ($p) => $p['qtyOnHand'] > 0 && $p['qtyOnHand'] <= $p['reorderPoint']))
            ->values();

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function show(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $product = DB::table('products')->where('id', $productId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $product) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Produk tidak ditemukan']], 404);
        }

        $locationStocks = DB::table('product_location_stocks as pls')
            ->join('locations as l', 'l.id', '=', 'pls.location_id')
            ->where('pls.tenant_id', $ctx['tenantId'])
            ->where('pls.product_id', $productId)
            ->select('pls.*', 'l.name as location_name')
            ->orderBy('l.name')
            ->get();

        $batches = DB::table('product_batches as pb')
            ->join('locations as l', 'l.id', '=', 'pb.location_id')
            ->where('pb.tenant_id', $ctx['tenantId'])
            ->where('pb.product_id', $productId)
            ->select('pb.*', 'l.name as location_name')
            ->orderBy('pb.expiry_date')
            ->orderByDesc('pb.received_at')
            ->get();

        $ledger = DB::table('stock_ledger_entries as sle')
            ->join('locations as l', 'l.id', '=', 'sle.location_id')
            ->leftJoin('product_batches as pb', 'pb.id', '=', 'sle.batch_id')
            ->leftJoin('users as u', 'u.id', '=', 'sle.created_by')
            ->where('sle.tenant_id', $ctx['tenantId'])
            ->where('sle.product_id', $productId)
            ->select('sle.*', 'l.name as location_name', 'pb.batch_number', 'u.username as actor_name')
            ->orderByDesc('sle.created_at')
            ->limit(100)
            ->get();

        $volumeRules = DB::table('volume_pricing_rules as vpr')
            ->where('vpr.tenant_id', $ctx['tenantId'])
            ->whereNull('vpr.deleted_at')
            ->where(function ($q) use ($productId) {
                $q->where('vpr.product_id', $productId)
                    ->orWhere('vpr.apply_to_all_products', true)
                    ->orWhereExists(function ($sub) use ($productId) {
                        $sub->select(DB::raw(1))
                            ->from('volume_pricing_rule_products as vrp')
                            ->whereColumn('vrp.rule_id', 'vpr.id')
                            ->where('vrp.product_id', $productId);
                    });
            })
            ->get()
            ->map(function ($r) use ($product) {
                $tiers = DB::table('volume_pricing_tiers')->where('rule_id', $r->id)->orderBy('min_qty')->get()->map(function ($t) use ($product) {
                    $computed = ($t->discount_percent !== null && (float) $t->discount_percent > 0)
                        ? round((float) $product->sell_price * (1 - ((float) $t->discount_percent / 100)), 2)
                        : (float) $t->unit_price;
                    return [
                        'id' => $t->id,
                        'minQty' => (float) $t->min_qty,
                        'maxQty' => $t->max_qty !== null ? (float) $t->max_qty : null,
                        'discountPercent' => $t->discount_percent !== null ? (float) $t->discount_percent : null,
                        'unitPrice' => (float) $t->unit_price,
                        'computedUnitPrice' => $computed,
                    ];
                });
                return [
                    'id' => $r->id,
                    'name' => $r->name,
                    'status' => $r->status,
                    'tiers' => $tiers,
                ];
            });

        $notes = DB::table('product_notes as pn')
            ->leftJoin('users as u', 'u.id', '=', 'pn.created_by')
            ->where('pn.tenant_id', $ctx['tenantId'])
            ->where('pn.entity_type', 'PRODUCT')
            ->where('pn.entity_id', $productId)
            ->select('pn.*', 'u.username as author_name')
            ->orderByDesc('pn.created_at')
            ->get();

        $history = DB::table('audit_logs as al')
            ->leftJoin('users as u', 'u.id', '=', 'al.actor_user_id')
            ->where('al.tenant_id', $ctx['tenantId'])
            ->where('al.entity_id', $productId)
            ->select('al.id', 'al.action', 'al.entity_type', 'al.before_state', 'al.after_state', 'al.created_at', 'u.username as actor_name')
            ->orderByDesc('al.created_at')
            ->limit(50)
            ->get()
            ->map(fn ($h) => [
                'id' => $h->id,
                'action' => $h->action,
                'entityType' => $h->entity_type,
                'beforeState' => $h->before_state ? json_decode($h->before_state, true) : null,
                'afterState' => $h->after_state ? json_decode($h->after_state, true) : null,
                'actorName' => $h->actor_name ?? 'Sistem',
                'createdAt' => $h->created_at,
            ]);

        $childVariants = DB::table('products')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('parent_product_id', $productId)
            ->whereNull('deleted_at')
            ->select('id', 'sku', 'name', 'sell_price', 'cost_price', 'status')
            ->orderBy('sku')
            ->get();

        $priceRules = DB::table('product_price_rules as ppr')
            ->leftJoin('locations as l', 'l.id', '=', 'ppr.location_id')
            ->leftJoin('customer_groups as cg', 'cg.id', '=', 'ppr.customer_group_id')
            ->where('ppr.tenant_id', $ctx['tenantId'])
            ->where('ppr.product_id', $productId)
            ->select('ppr.*', 'l.name as location_name', 'cg.name as customer_group_name')
            ->orderBy('ppr.rule_kind')
            ->orderBy('ppr.min_qty')
            ->get();

        return response()->json([
            'success' => true,
            'data' => [
                'locationStocks' => $locationStocks,
                'batches' => $batches,
                'ledger' => $ledger,
                'volumeRules' => $volumeRules,
                'priceRules' => $priceRules,
                'childVariants' => $childVariants,
                'notes' => $notes,
                'history' => $history,
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'sku' => ['required', 'string', 'max:80'],
            'barcode' => ['nullable', 'string', 'max:80'],
            'supplierSku' => ['nullable', 'string', 'max:80'],
            'name' => ['required', 'string', 'max:180'],
            'shortName' => ['nullable', 'string', 'max:100'],
            'categoryId' => ['nullable', 'uuid'],
            'defaultSupplierId' => ['nullable', 'uuid'],
            'brandStaticId' => ['nullable', 'uuid'],
            'taxRateId' => ['nullable', 'uuid'],
            'description' => ['nullable', 'string'],
            'introText' => ['nullable', 'string'],
            'highlights' => ['nullable', 'array'],
            'productType' => ['required', 'in:STANDARD,GROUP'],
            'productGroupName' => ['nullable', 'string', 'max:100'],
            'variantOptions' => ['nullable', 'array'],
            'unitName' => ['nullable', 'string', 'max:40'],
            'unitsPerPackage' => ['nullable', 'numeric', 'min:0.0001'],
            'concentration' => ['nullable', 'string', 'max:80'],
            'dosageRules' => ['nullable', 'array'],
            'pricingMode' => ['nullable', 'in:FIXED,TIERED,MANUAL,CLIENT,LOCATION,QUANTITY'],
            'sellPrice' => ['required', 'numeric', 'min:0'],
            'costPrice' => ['nullable', 'numeric', 'min:0'],
            'marketPrice' => ['nullable', 'numeric', 'min:0'],
            'trackInventory' => ['nullable', 'boolean'],
            'reorderPoint' => ['nullable', 'numeric', 'min:0'],
            'initialStock' => ['nullable', 'numeric', 'min:0'],
            'locationId' => ['nullable', 'uuid'],
            'prescriptionMode' => ['nullable', 'in:NONE,BASIC,DOSAGE'],
            'isPrescriptionRequired' => ['nullable', 'boolean'],
            'isPsychotropic' => ['nullable', 'boolean'],
            'rxAutoAppear' => ['nullable', 'boolean'],
            'rxRoundWhole' => ['nullable', 'boolean'],
            'rxExcludeFromBook' => ['nullable', 'boolean'],
            'rxNotesAsDosage' => ['nullable', 'boolean'],
            'rxDefaultNote' => ['nullable', 'string'],
            'isShippable' => ['nullable', 'boolean'],
            'weightKg' => ['nullable', 'numeric', 'min:0'],
            'lengthCm' => ['nullable', 'numeric', 'min:0'],
            'widthCm' => ['nullable', 'numeric', 'min:0'],
            'heightCm' => ['nullable', 'numeric', 'min:0'],
            'allowClientBuy' => ['nullable', 'boolean'],
            'allowOnlineBuy' => ['nullable', 'boolean'],
            'allowBackorder' => ['nullable', 'boolean'],
            'checkStockOnCart' => ['nullable', 'boolean'],
            'allowReviews' => ['nullable', 'boolean'],
            'isNoCharge' => ['nullable', 'boolean'],
            'createBookingReminder' => ['nullable', 'boolean'],
            'reminderDays' => ['nullable', 'integer', 'min:1'],
            'reminderMessage' => ['nullable', 'string'],
            'images' => ['nullable', 'array'],
            'videoUrl' => ['nullable', 'string', 'max:500'],
            'altSupplierIds' => ['nullable', 'array'],
            'generateVariants' => ['nullable', 'boolean'],
            'status' => ['nullable', 'in:ACTIVE,INACTIVE'],
        ]);

        $rxMode = $validated['prescriptionMode'] ?? (($validated['isPrescriptionRequired'] ?? false) ? 'BASIC' : 'NONE');
        $isRxReq = $rxMode !== 'NONE' || ($validated['isPrescriptionRequired'] ?? false);

        $id = (string) Str::uuid();
        $generatedVariantIds = [];
        DB::transaction(function () use ($ctx, $validated, $id, $rxMode, $isRxReq, $request, &$generatedVariantIds) {
            DB::table('products')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'category_id' => $validated['categoryId'] ?? null,
                'default_supplier_id' => $validated['defaultSupplierId'] ?? null,
                'alt_supplier_ids_json' => isset($validated['altSupplierIds']) ? json_encode($validated['altSupplierIds']) : null,
                'brand_static_id' => $validated['brandStaticId'] ?? null,
                'tax_rate_id' => $validated['taxRateId'] ?? null,
                'sku' => $validated['sku'],
                'barcode' => $validated['barcode'] ?? null,
                'supplier_sku' => $validated['supplierSku'] ?? null,
                'name' => $validated['name'],
                'short_name' => $validated['shortName'] ?? null,
                'description' => $validated['description'] ?? null,
                'intro_text' => $validated['introText'] ?? null,
                'highlights_json' => isset($validated['highlights']) ? json_encode($validated['highlights']) : null,
                'images_json' => isset($validated['images']) ? json_encode($validated['images']) : null,
                'video_url' => $validated['videoUrl'] ?? null,
                'product_type' => $validated['productType'],
                'product_group_name' => $validated['productGroupName'] ?? null,
                'variant_options_json' => isset($validated['variantOptions']) ? json_encode($validated['variantOptions']) : null,
                'unit_name' => $validated['unitName'] ?? 'Pcs',
                'units_per_package' => $validated['unitsPerPackage'] ?? 1,
                'concentration' => $validated['concentration'] ?? null,
                'dosage_rules_json' => isset($validated['dosageRules']) ? json_encode($validated['dosageRules']) : null,
                'pricing_mode' => $validated['pricingMode'] ?? 'FIXED',
                'sell_price' => $validated['sellPrice'],
                'cost_price' => $validated['costPrice'] ?? 0,
                'market_price' => $validated['marketPrice'] ?? null,
                'track_inventory' => $validated['trackInventory'] ?? true,
                'reorder_point' => $validated['reorderPoint'] ?? 5,
                'prescription_mode' => $rxMode,
                'is_prescription_required' => $isRxReq,
                'is_psychotropic' => $validated['isPsychotropic'] ?? false,
                'rx_auto_appear' => $validated['rxAutoAppear'] ?? true,
                'rx_round_whole' => $validated['rxRoundWhole'] ?? false,
                'rx_exclude_from_book' => $validated['rxExcludeFromBook'] ?? false,
                'rx_notes_as_dosage' => $validated['rxNotesAsDosage'] ?? false,
                'rx_default_note' => $validated['rxDefaultNote'] ?? null,
                'is_shippable' => $validated['isShippable'] ?? true,
                'weight_kg' => $validated['weightKg'] ?? null,
                'length_cm' => $validated['lengthCm'] ?? null,
                'width_cm' => $validated['widthCm'] ?? null,
                'height_cm' => $validated['heightCm'] ?? null,
                'allow_client_buy' => $validated['allowClientBuy'] ?? true,
                'allow_online_buy' => $validated['allowOnlineBuy'] ?? false,
                'allow_backorder' => $validated['allowBackorder'] ?? false,
                'check_stock_on_cart' => $validated['checkStockOnCart'] ?? true,
                'allow_reviews' => $validated['allowReviews'] ?? true,
                'is_no_charge' => $validated['isNoCharge'] ?? false,
                'create_booking_reminder' => $validated['createBookingReminder'] ?? false,
                'reminder_days' => $validated['reminderDays'] ?? null,
                'reminder_message' => $validated['reminderMessage'] ?? null,
                'status' => $validated['status'] ?? 'ACTIVE',
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            if ($validated['productType'] === 'GROUP' && ($validated['generateVariants'] ?? true) && ! empty($validated['variantOptions'])) {
                $generatedVariantIds = $this->createChildVariantsFromGroup($ctx['tenantId'], $id);
            }

            $locId = $validated['locationId'] ?? DB::table('locations')->where('tenant_id', $ctx['tenantId'])->orderBy('created_at')->orderBy('code')->value('id');
            $initQty = (float) ($validated['initialStock'] ?? 0);
            if ($locId && $initQty > 0) {
                $batchId = (string) Str::uuid();
                DB::table('product_batches')->insert([
                    'id' => $batchId,
                    'tenant_id' => $ctx['tenantId'],
                    'location_id' => $locId,
                    'product_id' => $id,
                    'batch_number' => 'INIT-' . strtoupper(Str::random(5)),
                    'unit_cost' => $validated['costPrice'] ?? 0,
                    'qty_received' => $initQty,
                    'qty_remaining' => $initQty,
                    'received_at' => now(),
                ]);
                DB::table('product_location_stocks')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'location_id' => $locId,
                    'product_id' => $id,
                    'qty_on_hand' => $initQty,
                    'qty_reserved' => 0,
                    'updated_at' => now(),
                ]);
                DB::table('stock_ledger_entries')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'location_id' => $locId,
                    'product_id' => $id,
                    'batch_id' => $batchId,
                    'movement_type' => 'ADJUSTMENT',
                    'qty_delta' => $initQty,
                    'qty_after' => $initQty,
                    'unit_cost' => $validated['costPrice'] ?? 0,
                    'notes' => 'Stok awal produk baru',
                    'created_by' => $ctx['userId'],
                    'created_at' => now(),
                ]);
            }

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'products', $id, 'PRODUCT_CREATED', null, [
                'sku' => $validated['sku'],
                'name' => $validated['name'],
                'sellPrice' => (float) $validated['sellPrice'],
                'initialStock' => $initQty,
            ], $request);
        });

        $warnings = [];
        if (isset($validated['marketPrice']) && (float) $validated['marketPrice'] > 0 && (float) $validated['sellPrice'] > (float) $validated['marketPrice']) {
            $warnings[] = ['code' => 'PRICE_ABOVE_MARKET', 'message' => 'Bidang Harga lebih besar daripada Harga Pasar.'];
        }

        return response()->json(['success' => true, 'data' => ['id' => $id, 'generatedVariantIds' => $generatedVariantIds, 'warnings' => $warnings]], 201);
    }

    public function update(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $existing = DB::table('products')->where('id', $productId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $existing) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Produk tidak ditemukan']], 404);
        }

        $validated = $request->validate([
            'sku' => ['required', 'string', 'max:80'],
            'barcode' => ['nullable', 'string', 'max:80'],
            'supplierSku' => ['nullable', 'string', 'max:80'],
            'name' => ['required', 'string', 'max:180'],
            'shortName' => ['nullable', 'string', 'max:100'],
            'categoryId' => ['nullable', 'uuid'],
            'defaultSupplierId' => ['nullable', 'uuid'],
            'brandStaticId' => ['nullable', 'uuid'],
            'taxRateId' => ['nullable', 'uuid'],
            'description' => ['nullable', 'string'],
            'introText' => ['nullable', 'string'],
            'highlights' => ['nullable', 'array'],
            'unitName' => ['nullable', 'string', 'max:40'],
            'unitsPerPackage' => ['nullable', 'numeric', 'min:0.0001'],
            'concentration' => ['nullable', 'string', 'max:80'],
            'dosageRules' => ['nullable', 'array'],
            'pricingMode' => ['nullable', 'in:FIXED,TIERED,MANUAL,CLIENT,LOCATION,QUANTITY'],
            'sellPrice' => ['required', 'numeric', 'min:0'],
            'costPrice' => ['nullable', 'numeric', 'min:0'],
            'marketPrice' => ['nullable', 'numeric', 'min:0'],
            'reorderPoint' => ['nullable', 'numeric', 'min:0'],
            'prescriptionMode' => ['nullable', 'in:NONE,BASIC,DOSAGE'],
            'isPrescriptionRequired' => ['nullable', 'boolean'],
            'isPsychotropic' => ['nullable', 'boolean'],
            'rxAutoAppear' => ['nullable', 'boolean'],
            'rxRoundWhole' => ['nullable', 'boolean'],
            'rxExcludeFromBook' => ['nullable', 'boolean'],
            'rxNotesAsDosage' => ['nullable', 'boolean'],
            'rxDefaultNote' => ['nullable', 'string'],
            'isShippable' => ['nullable', 'boolean'],
            'weightKg' => ['nullable', 'numeric', 'min:0'],
            'lengthCm' => ['nullable', 'numeric', 'min:0'],
            'widthCm' => ['nullable', 'numeric', 'min:0'],
            'heightCm' => ['nullable', 'numeric', 'min:0'],
            'allowClientBuy' => ['nullable', 'boolean'],
            'allowOnlineBuy' => ['nullable', 'boolean'],
            'allowBackorder' => ['nullable', 'boolean'],
            'checkStockOnCart' => ['nullable', 'boolean'],
            'allowReviews' => ['nullable', 'boolean'],
            'isNoCharge' => ['nullable', 'boolean'],
            'createBookingReminder' => ['nullable', 'boolean'],
            'reminderDays' => ['nullable', 'integer', 'min:1'],
            'reminderMessage' => ['nullable', 'string'],
            'images' => ['nullable', 'array'],
            'videoUrl' => ['nullable', 'string', 'max:500'],
            'altSupplierIds' => ['nullable', 'array'],
            'variantOptions' => ['nullable', 'array'],
            'status' => ['required', 'in:ACTIVE,INACTIVE'],
        ]);

        $rxMode = $validated['prescriptionMode'] ?? (($validated['isPrescriptionRequired'] ?? $existing->is_prescription_required) ? 'BASIC' : 'NONE');
        $isRxReq = $rxMode !== 'NONE' || ($validated['isPrescriptionRequired'] ?? false);

        $before = [
            'sku' => $existing->sku,
            'name' => $existing->name,
            'sellPrice' => (float) $existing->sell_price,
            'marketPrice' => $existing->market_price !== null ? (float) $existing->market_price : null,
            'status' => $existing->status,
            'reorderPoint' => (float) $existing->reorder_point,
        ];

        $updateData = [
            'sku' => $validated['sku'],
            'barcode' => array_key_exists('barcode', $validated) ? $validated['barcode'] : $existing->barcode,
            'supplier_sku' => array_key_exists('supplierSku', $validated) ? $validated['supplierSku'] : $existing->supplier_sku,
            'name' => $validated['name'],
            'short_name' => array_key_exists('shortName', $validated) ? $validated['shortName'] : $existing->short_name,
            'category_id' => array_key_exists('categoryId', $validated) ? $validated['categoryId'] : $existing->category_id,
            'default_supplier_id' => array_key_exists('defaultSupplierId', $validated) ? $validated['defaultSupplierId'] : $existing->default_supplier_id,
            'alt_supplier_ids_json' => array_key_exists('altSupplierIds', $validated) ? json_encode($validated['altSupplierIds']) : $existing->alt_supplier_ids_json,
            'brand_static_id' => array_key_exists('brandStaticId', $validated) ? $validated['brandStaticId'] : $existing->brand_static_id,
            'tax_rate_id' => array_key_exists('taxRateId', $validated) ? $validated['taxRateId'] : $existing->tax_rate_id,
            'description' => array_key_exists('description', $validated) ? $validated['description'] : $existing->description,
            'intro_text' => array_key_exists('introText', $validated) ? $validated['introText'] : $existing->intro_text,
            'highlights_json' => array_key_exists('highlights', $validated) ? json_encode($validated['highlights']) : $existing->highlights_json,
            'images_json' => array_key_exists('images', $validated) ? json_encode($validated['images']) : $existing->images_json,
            'video_url' => array_key_exists('videoUrl', $validated) ? $validated['videoUrl'] : $existing->video_url,
            'variant_options_json' => array_key_exists('variantOptions', $validated) ? json_encode($validated['variantOptions']) : $existing->variant_options_json,
            'unit_name' => $validated['unitName'] ?? $existing->unit_name,
            'units_per_package' => $validated['unitsPerPackage'] ?? $existing->units_per_package ?? 1,
            'concentration' => array_key_exists('concentration', $validated) ? $validated['concentration'] : $existing->concentration,
            'dosage_rules_json' => array_key_exists('dosageRules', $validated) ? json_encode($validated['dosageRules']) : $existing->dosage_rules_json,
            'pricing_mode' => $validated['pricingMode'] ?? $existing->pricing_mode,
            'sell_price' => $validated['sellPrice'],
            'cost_price' => array_key_exists('costPrice', $validated) && $validated['costPrice'] !== null ? $validated['costPrice'] : $existing->cost_price,
            'market_price' => array_key_exists('marketPrice', $validated) ? $validated['marketPrice'] : $existing->market_price,
            'reorder_point' => $validated['reorderPoint'] ?? $existing->reorder_point,
            'prescription_mode' => $rxMode,
            'is_prescription_required' => $isRxReq,
            'is_psychotropic' => $validated['isPsychotropic'] ?? $existing->is_psychotropic,
            'rx_auto_appear' => $validated['rxAutoAppear'] ?? $existing->rx_auto_appear ?? true,
            'rx_round_whole' => $validated['rxRoundWhole'] ?? $existing->rx_round_whole ?? false,
            'rx_exclude_from_book' => $validated['rxExcludeFromBook'] ?? $existing->rx_exclude_from_book ?? false,
            'rx_notes_as_dosage' => $validated['rxNotesAsDosage'] ?? $existing->rx_notes_as_dosage ?? false,
            'rx_default_note' => array_key_exists('rxDefaultNote', $validated) ? $validated['rxDefaultNote'] : $existing->rx_default_note,
            'is_shippable' => $validated['isShippable'] ?? $existing->is_shippable ?? true,
            'weight_kg' => array_key_exists('weightKg', $validated) ? $validated['weightKg'] : $existing->weight_kg,
            'length_cm' => array_key_exists('lengthCm', $validated) ? $validated['lengthCm'] : $existing->length_cm,
            'width_cm' => array_key_exists('widthCm', $validated) ? $validated['widthCm'] : $existing->width_cm,
            'height_cm' => array_key_exists('heightCm', $validated) ? $validated['heightCm'] : $existing->height_cm,
            'allow_client_buy' => $validated['allowClientBuy'] ?? $existing->allow_client_buy ?? true,
            'allow_online_buy' => $validated['allowOnlineBuy'] ?? $existing->allow_online_buy ?? false,
            'allow_backorder' => $validated['allowBackorder'] ?? $existing->allow_backorder ?? false,
            'check_stock_on_cart' => $validated['checkStockOnCart'] ?? $existing->check_stock_on_cart ?? true,
            'allow_reviews' => $validated['allowReviews'] ?? $existing->allow_reviews ?? true,
            'is_no_charge' => $validated['isNoCharge'] ?? $existing->is_no_charge ?? false,
            'create_booking_reminder' => $validated['createBookingReminder'] ?? $existing->create_booking_reminder ?? false,
            'reminder_days' => array_key_exists('reminderDays', $validated) ? $validated['reminderDays'] : $existing->reminder_days,
            'reminder_message' => array_key_exists('reminderMessage', $validated) ? $validated['reminderMessage'] : $existing->reminder_message,
            'status' => $validated['status'],
            'updated_at' => now(),
        ];

        DB::table('products')->where('id', $productId)->update($updateData);

        $after = [
            'sku' => $updateData['sku'],
            'name' => $updateData['name'],
            'sellPrice' => (float) $updateData['sell_price'],
            'marketPrice' => $updateData['market_price'] !== null ? (float) $updateData['market_price'] : null,
            'status' => $updateData['status'],
            'reorderPoint' => (float) $updateData['reorder_point'],
        ];
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'products', $productId, 'PRODUCT_UPDATED', $before, $after, $request);

        return response()->json(['success' => true, 'data' => ['id' => $productId]]);
    }

    public function adjustStock(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $product = DB::table('products')->where('id', $productId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $product) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Produk tidak ditemukan']], 404);
        }

        $validated = $request->validate([
            'mode' => ['required', 'in:ADJUST,TRANSFER'],
            'locationId' => ['required', 'uuid'],
            'targetLocationId' => ['required_if:mode,TRANSFER', 'nullable', 'uuid', 'different:locationId'],
            'qtyDelta' => ['required', 'numeric'],
            'usageUnit' => ['nullable', 'string', 'max:20'],
            'batchNumber' => ['nullable', 'string', 'max:80'],
            'expiryDate' => ['nullable', 'date'],
            'unitCost' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        if ((float) $validated['qtyDelta'] === 0.0) {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_QTY', 'message' => 'Jumlah penyesuaian tidak boleh nol']], 422);
        }

        $rawDelta = (float) $validated['qtyDelta'];
        $convertedAbs = StockGuardService::resolveQuantityInBaseUnit(abs($rawDelta), $validated['usageUnit'] ?? null, $product->unit_name);
        $effectiveDelta = $rawDelta < 0 ? -$convertedAbs : $convertedAbs;

        $settings = DB::table('product_settings')->where('tenant_id', $ctx['tenantId'])->first();
        $allowNegative = (bool) ($settings->allow_negative_stock ?? false);

        DB::transaction(function () use ($ctx, $product, $validated, $allowNegative, $effectiveDelta, $request) {
            if ($validated['mode'] === 'ADJUST') {
                $delta = $effectiveDelta;
                $stockRow = DB::table('product_location_stocks')->where('location_id', $validated['locationId'])->where('product_id', $product->id)->first();
                $currentQty = (float) ($stockRow->qty_on_hand ?? 0);
                $newQty = round($currentQty + $delta, 4);
                if (! $allowNegative && $newQty < -0.00001) {
                    abort(422, 'Stok lokasi tidak mencukupi untuk pengurangan');
                }
                $newQty = max(0.0, $newQty);

                $batchId = null;
                if ($delta > 0) {
                    $batchNo = ! empty($validated['batchNumber']) ? $validated['batchNumber'] : ('ADJ-' . strtoupper(Str::random(5)));
                    $batchId = $this->upsertBatch($ctx['tenantId'], $validated['locationId'], $product->id, $batchNo, $validated['expiryDate'] ?? null, (float) ($validated['unitCost'] ?? $product->cost_price), $delta);
                } else {
                    $batchId = $this->deductBatchFefo($ctx['tenantId'], $validated['locationId'], $product->id, abs($delta));
                }

                $this->upsertLocationStock($ctx['tenantId'], $validated['locationId'], $product->id, $stockRow, $newQty);

                DB::table('stock_ledger_entries')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'location_id' => $validated['locationId'],
                    'product_id' => $product->id,
                    'batch_id' => $batchId,
                    'movement_type' => 'ADJUSTMENT',
                    'qty_delta' => $delta,
                    'qty_after' => $newQty,
                    'unit_cost' => (float) ($validated['unitCost'] ?? $product->cost_price),
                    'reference_type' => 'MANUAL_ADJUST',
                    'notes' => $validated['notes'] ?? 'Penyesuaian stok manual',
                    'created_by' => $ctx['userId'],
                    'created_at' => now(),
                ]);

                AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'products', $product->id, 'STOCK_ADJUSTED', ['qtyOnHand' => $currentQty], ['qtyOnHand' => $newQty, 'delta' => $delta], $request);
            } else {
                $qty = abs($effectiveDelta);
                $srcRow = DB::table('product_location_stocks')->where('location_id', $validated['locationId'])->where('product_id', $product->id)->first();
                $srcQty = (float) ($srcRow->qty_on_hand ?? 0);
                if (! $allowNegative && $srcQty + 0.00005 < $qty) {
                    abort(422, 'Stok lokasi asal tidak mencukupi untuk transfer');
                }
                $newSrcQty = max(0.0, round($srcQty - $qty, 4));
                $deductedBatchId = $this->deductBatchFefo($ctx['tenantId'], $validated['locationId'], $product->id, $qty);
                $this->upsertLocationStock($ctx['tenantId'], $validated['locationId'], $product->id, $srcRow, $newSrcQty);

                $dstRow = DB::table('product_location_stocks')->where('location_id', $validated['targetLocationId'])->where('product_id', $product->id)->first();
                $newDstQty = (float) ($dstRow->qty_on_hand ?? 0) + $qty;
                $dstBatchId = $this->upsertBatch($ctx['tenantId'], $validated['targetLocationId'], $product->id, 'TRF-' . strtoupper(Str::random(5)), $validated['expiryDate'] ?? null, (float) $product->cost_price, $qty);
                $this->upsertLocationStock($ctx['tenantId'], $validated['targetLocationId'], $product->id, $dstRow, $newDstQty);

                $transferId = (string) Str::uuid();
                DB::table('stock_ledger_entries')->insert([
                    [
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'location_id' => $validated['locationId'],
                        'product_id' => $product->id,
                        'batch_id' => $deductedBatchId,
                        'movement_type' => 'TRANSFER_OUT',
                        'qty_delta' => -$qty,
                        'qty_after' => $newSrcQty,
                        'unit_cost' => (float) $product->cost_price,
                        'reference_type' => 'STOCK_TRANSFER',
                        'reference_id' => $transferId,
                        'notes' => $validated['notes'] ?? 'Transfer antar cabang',
                        'created_by' => $ctx['userId'],
                        'created_at' => now(),
                    ],
                    [
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'location_id' => $validated['targetLocationId'],
                        'product_id' => $product->id,
                        'batch_id' => $dstBatchId,
                        'movement_type' => 'TRANSFER_IN',
                        'qty_delta' => $qty,
                        'qty_after' => $newDstQty,
                        'unit_cost' => (float) $product->cost_price,
                        'reference_type' => 'STOCK_TRANSFER',
                        'reference_id' => $transferId,
                        'notes' => $validated['notes'] ?? 'Transfer antar cabang',
                        'created_by' => $ctx['userId'],
                        'created_at' => now(),
                    ],
                ]);

                AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'products', $product->id, 'STOCK_TRANSFERRED', ['from' => $validated['locationId'], 'qty' => $srcQty], ['to' => $validated['targetLocationId'], 'qtyTransferred' => $qty], $request);
            }
        });

        return response()->json(['success' => true, 'data' => ['adjusted' => true]]);
    }

    public function bulkUpdate(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'productIds' => ['required', 'array', 'min:1'],
            'productIds.*' => ['uuid'],
            'status' => ['nullable', 'in:ACTIVE,INACTIVE'],
            'categoryId' => ['nullable', 'uuid'],
            'defaultSupplierId' => ['nullable', 'uuid'],
            'priceAdjustPercent' => ['nullable', 'numeric', 'min:-90', 'max:500'],
        ]);

        $count = 0;
        DB::transaction(function () use ($ctx, $validated, &$count, $request) {
            $rows = DB::table('products')->where('tenant_id', $ctx['tenantId'])->whereIn('id', $validated['productIds'])->whereNull('deleted_at')->get();
            foreach ($rows as $row) {
                $upd = ['updated_at' => now()];
                if (! empty($validated['status'])) {
                    $upd['status'] = $validated['status'];
                }
                if (! empty($validated['categoryId'])) {
                    $upd['category_id'] = $validated['categoryId'];
                }
                if (! empty($validated['defaultSupplierId'])) {
                    $upd['default_supplier_id'] = $validated['defaultSupplierId'];
                }
                if (isset($validated['priceAdjustPercent']) && (float) $validated['priceAdjustPercent'] !== 0.0) {
                    $upd['sell_price'] = round((float) $row->sell_price * (1 + ((float) $validated['priceAdjustPercent'] / 100)), 2);
                }
                DB::table('products')->where('id', $row->id)->update($upd);
                $count++;
            }
            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'products', null, 'BULK_UPDATE', null, ['count' => $count, 'changes' => $validated], $request);
        });

        return response()->json(['success' => true, 'data' => ['updatedCount' => $count]]);
    }

    public function generateVariants(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $ids = DB::transaction(fn () => $this->createChildVariantsFromGroup($ctx['tenantId'], $productId));
        return response()->json(['success' => true, 'data' => ['generatedVariantIds' => $ids]], 201);
    }

    public function splitStock(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $source = DB::table('products')->where('id', $productId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'targetProductId' => ['required', 'uuid', 'different:productId'],
            'sourceQtyUsed' => ['required', 'numeric', 'gt:0'],
            'targetQtyProduced' => ['required', 'numeric', 'gt:0'],
            'notes' => ['nullable', 'string', 'max:300'],
        ]);
        $target = DB::table('products')->where('id', $validated['targetProductId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        DB::transaction(function () use ($ctx, $source, $target, $validated, $request) {
            $srcRow = DB::table('product_location_stocks')->where('location_id', $validated['locationId'])->where('product_id', $source->id)->first();
            $srcQty = (float) ($srcRow->qty_on_hand ?? 0);
            if ($srcQty < (float) $validated['sourceQtyUsed']) {
                abort(422, 'Stok sumber tidak cukup untuk Bagikan / Split');
            }
            $newSrcQty = $srcQty - (float) $validated['sourceQtyUsed'];
            $srcBatchId = $this->deductBatchFefo($ctx['tenantId'], $validated['locationId'], $source->id, (float) $validated['sourceQtyUsed']);
            $this->upsertLocationStock($ctx['tenantId'], $validated['locationId'], $source->id, $srcRow, $newSrcQty);

            $dstRow = DB::table('product_location_stocks')->where('location_id', $validated['locationId'])->where('product_id', $target->id)->first();
            $newDstQty = (float) ($dstRow->qty_on_hand ?? 0) + (float) $validated['targetQtyProduced'];
            $unitCostSplit = ((float) $source->cost_price * (float) $validated['sourceQtyUsed']) / max(0.0001, (float) $validated['targetQtyProduced']);
            $dstBatchId = $this->upsertBatch($ctx['tenantId'], $validated['locationId'], $target->id, 'SPL-' . strtoupper(Str::random(5)), null, round($unitCostSplit, 2), (float) $validated['targetQtyProduced']);
            $this->upsertLocationStock($ctx['tenantId'], $validated['locationId'], $target->id, $dstRow, $newDstQty);

            $splitRefId = (string) Str::uuid();
            DB::table('stock_ledger_entries')->insert([
                [
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'location_id' => $validated['locationId'],
                    'product_id' => $source->id,
                    'batch_id' => $srcBatchId,
                    'movement_type' => 'SPLIT_OUT',
                    'qty_delta' => -(float) $validated['sourceQtyUsed'],
                    'qty_after' => $newSrcQty,
                    'unit_cost' => (float) $source->cost_price,
                    'reference_type' => 'STOCK_SPLIT',
                    'reference_id' => $splitRefId,
                    'notes' => $validated['notes'] ?? "Split ke {$target->name}",
                    'created_by' => $ctx['userId'],
                    'created_at' => now(),
                ],
                [
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'location_id' => $validated['locationId'],
                    'product_id' => $target->id,
                    'batch_id' => $dstBatchId,
                    'movement_type' => 'SPLIT_IN',
                    'qty_delta' => (float) $validated['targetQtyProduced'],
                    'qty_after' => $newDstQty,
                    'unit_cost' => round($unitCostSplit, 2),
                    'reference_type' => 'STOCK_SPLIT',
                    'reference_id' => $splitRefId,
                    'notes' => $validated['notes'] ?? "Split dari {$source->name}",
                    'created_by' => $ctx['userId'],
                    'created_at' => now(),
                ],
            ]);

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'products', $source->id, 'STOCK_SPLIT', null, [
                'targetProductId' => $target->id,
                'used' => (float) $validated['sourceQtyUsed'],
                'produced' => (float) $validated['targetQtyProduced'],
            ], $request);
        });

        return response()->json(['success' => true, 'data' => ['split' => true]]);
    }

    public function priceRules(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('product_price_rules as ppr')
            ->leftJoin('locations as l', 'l.id', '=', 'ppr.location_id')
            ->leftJoin('customer_groups as cg', 'cg.id', '=', 'ppr.customer_group_id')
            ->where('ppr.tenant_id', $ctx['tenantId'])
            ->where('ppr.product_id', $productId)
            ->select('ppr.*', 'l.name as location_name', 'cg.name as customer_group_name')
            ->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storePriceRule(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('products')->where('id', $productId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        $validated = $request->validate([
            'ruleKind' => ['required', 'in:LOCATION,CLIENT_GROUP,QUANTITY'],
            'locationId' => ['required_if:ruleKind,LOCATION', 'nullable', 'uuid'],
            'customerGroupId' => ['required_if:ruleKind,CLIENT_GROUP', 'nullable', 'uuid'],
            'minQty' => ['required_if:ruleKind,QUANTITY', 'nullable', 'numeric', 'min:1'],
            'price' => ['required', 'numeric', 'min:0'],
        ]);
        $id = (string) Str::uuid();
        DB::table('product_price_rules')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'product_id' => $productId,
            'rule_kind' => $validated['ruleKind'],
            'location_id' => $validated['locationId'] ?? null,
            'customer_group_id' => $validated['customerGroupId'] ?? null,
            'min_qty' => $validated['minQty'] ?? null,
            'price' => $validated['price'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyPriceRule(Request $request, string $productId, string $ruleId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('product_price_rules')->where('id', $ruleId)->where('product_id', $productId)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function destroy(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $deleted = DB::table('products')->where('id', $productId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->update(['deleted_at' => now(), 'status' => 'INACTIVE', 'updated_at' => now()]);
        if (! $deleted) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Produk tidak ditemukan']], 404);
        }
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function revealCost(Request $request, string $productId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $product = DB::table('products')->where('id', $productId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $product) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Produk tidak ditemukan']], 404);
        }

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'products.cost_price', $product->id, 'COST_REVEAL', null, ['sku' => $product->sku], $request);
        return response()->json(['success' => true, 'data' => ['productId' => $product->id, 'costPrice' => (float) $product->cost_price]]);
    }

    // --- SUPPLIERS ---
    public function suppliers(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('suppliers')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderBy('name')->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeSupplier(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'contactPerson' => ['nullable', 'string', 'max:120'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'address' => ['nullable', 'string'],
            'notes' => ['nullable', 'string'],
            'status' => ['nullable', 'in:ACTIVE,INACTIVE'],
        ]);
        $id = (string) Str::uuid();
        DB::table('suppliers')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'contact_person' => $validated['contactPerson'] ?? null,
            'phone' => $validated['phone'] ?? null,
            'email' => $validated['email'] ?? null,
            'address' => $validated['address'] ?? null,
            'notes' => $validated['notes'] ?? null,
            'status' => $validated['status'] ?? 'ACTIVE',
            'updated_by' => $ctx['userId'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'suppliers', $id, 'SUPPLIER_CREATED', null, ['name' => $validated['name']], $request);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function updateSupplier(Request $request, string $supplierId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $existing = DB::table('suppliers')->where('id', $supplierId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $existing) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Suplier tidak ditemukan']], 404);
        }
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'contactPerson' => ['nullable', 'string', 'max:120'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'address' => ['nullable', 'string'],
            'notes' => ['nullable', 'string'],
            'status' => ['nullable', 'in:ACTIVE,INACTIVE'],
        ]);
        DB::table('suppliers')->where('id', $supplierId)->update([
            'name' => $validated['name'],
            'contact_person' => $validated['contactPerson'] ?? null,
            'phone' => $validated['phone'] ?? null,
            'email' => $validated['email'] ?? null,
            'address' => $validated['address'] ?? null,
            'notes' => $validated['notes'] ?? null,
            'status' => $validated['status'] ?? $existing->status,
            'updated_by' => $ctx['userId'],
            'updated_at' => now(),
        ]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'suppliers', $supplierId, 'SUPPLIER_UPDATED', ['name' => $existing->name], ['name' => $validated['name']], $request);
        return response()->json(['success' => true, 'data' => ['id' => $supplierId]]);
    }

    public function destroySupplier(Request $request, string $supplierId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('suppliers')->where('id', $supplierId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- PRODUCT CATEGORIES ---
    public function categories(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('product_categories')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'parentId' => $r->parent_id,
                'name' => $r->name,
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
        ]);
        $id = (string) Str::uuid();
        DB::table('product_categories')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'parent_id' => $validated['parentId'] ?? null,
            'name' => $validated['name'],
            'sort_order' => 0,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyCategory(Request $request, string $categoryId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('product_categories')->where('id', $categoryId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- DELIVERY AGENTS ---
    public function deliveryAgents(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('delivery_agents')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->orderBy('name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'name' => $r->name,
                'contactPhone' => $r->contact_phone,
                'trackingUrlTpl' => $r->tracking_url_tpl,
                'isActive' => (bool) $r->is_active,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeDeliveryAgent(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'contactPhone' => ['nullable', 'string', 'max:40'],
            'trackingUrlTpl' => ['nullable', 'string'],
        ]);
        $id = (string) Str::uuid();
        DB::table('delivery_agents')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'contact_phone' => $validated['contactPhone'] ?? null,
            'tracking_url_tpl' => $validated['trackingUrlTpl'] ?? null,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyDeliveryAgent(Request $request, string $agentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('delivery_agents')->where('id', $agentId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- BUNDLES & OBAT RACIK ---
    public function bundles(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locations = DB::table('locations')->where('tenant_id', $ctx['tenantId'])->pluck('name', 'id');
        $categories = DB::table('product_categories')->where('tenant_id', $ctx['tenantId'])->pluck('name', 'id');
        $rows = DB::table('product_bundles')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderBy('name')->get()->map(function ($b) use ($locations, $categories) {
            $items = DB::table('product_bundle_items as pbi')
                ->leftJoin('products as p', 'p.id', '=', 'pbi.product_id')
                ->leftJoin('services as s', 's.id', '=', 'pbi.service_id')
                ->where('pbi.bundle_id', $b->id)
                ->select('pbi.*', 'p.name as product_name', 'p.sell_price as product_price', 's.name as service_name', 's.base_price as service_price')
                ->get();
            return [
                'id' => $b->id,
                'name' => $b->name,
                'bundleType' => $b->bundle_type,
                'categoryId' => $b->category_id,
                'categoryName' => $categories->get($b->category_id),
                'locationId' => $b->location_id,
                'locationName' => $locations->get($b->location_id),
                'pricingMode' => $b->pricing_mode,
                'bundlePrice' => (float) $b->bundle_price,
                'additionalPriceGroups' => ! empty($b->additional_price_groups_json) ? json_decode($b->additional_price_groups_json, true) : [],
                'status' => $b->status,
                'items' => $items,
            ];
        });
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeBundle(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'bundleType' => ['required', 'in:REGULAR,COMPOUND_MED,SERVICE_BUNDLE'],
            'categoryId' => ['nullable', 'uuid'],
            'locationId' => ['nullable', 'uuid'],
            'bundlePrice' => ['required', 'numeric', 'min:0'],
            'additionalPriceGroups' => ['nullable', 'array'],
            'additionalPriceGroups.*.groupName' => ['required_with:additionalPriceGroups', 'string', 'max:80'],
            'additionalPriceGroups.*.customerGroupId' => ['nullable', 'uuid'],
            'additionalPriceGroups.*.locationId' => ['nullable', 'uuid'],
            'additionalPriceGroups.*.minQty' => ['nullable', 'numeric', 'min:1'],
            'additionalPriceGroups.*.price' => ['required_with:additionalPriceGroups', 'numeric', 'min:0'],
            'status' => ['nullable', 'in:DRAFT,ACTIVE,INACTIVE'],
            'items' => ['required', 'array', 'min:1'],
        ]);

        $id = (string) Str::uuid();
        $extraGroups = array_values($validated['additionalPriceGroups'] ?? []);
        DB::transaction(function () use ($ctx, $validated, $extraGroups, $id, $request) {
            DB::table('product_bundles')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'category_id' => $validated['categoryId'] ?? null,
                'location_id' => $validated['locationId'] ?? null,
                'name' => $validated['name'],
                'bundle_type' => $validated['bundleType'],
                'pricing_mode' => count($extraGroups) > 0 ? 'GROUPED' : 'FIXED',
                'bundle_price' => $validated['bundlePrice'],
                'additional_price_groups_json' => count($extraGroups) > 0 ? json_encode($extraGroups) : null,
                'status' => $validated['status'] ?? 'ACTIVE',
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach ($validated['items'] as $it) {
                DB::table('product_bundle_items')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'bundle_id' => $id,
                    'item_kind' => $it['itemKind'],
                    'product_id' => $it['itemKind'] === 'PRODUCT' ? $it['itemRefId'] : null,
                    'service_id' => $it['itemKind'] === 'SERVICE' ? $it['itemRefId'] : null,
                    'quantity' => $it['quantity'] ?? 1,
                ]);
            }

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'product_bundles', $id, 'BUNDLE_CREATED', null, [
                'name' => $validated['name'],
                'bundlePrice' => (float) $validated['bundlePrice'],
                'additionalPriceGroupsCount' => count($extraGroups),
            ], $request);
        });

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function updateBundle(Request $request, string $bundleId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $existing = DB::table('product_bundles')->where('id', $bundleId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $existing) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Bundel tidak ditemukan']], 404);
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'categoryId' => ['nullable', 'uuid'],
            'locationId' => ['nullable', 'uuid'],
            'bundlePrice' => ['required', 'numeric', 'min:0'],
            'additionalPriceGroups' => ['nullable', 'array'],
            'additionalPriceGroups.*.groupName' => ['required_with:additionalPriceGroups', 'string', 'max:80'],
            'additionalPriceGroups.*.customerGroupId' => ['nullable', 'uuid'],
            'additionalPriceGroups.*.locationId' => ['nullable', 'uuid'],
            'additionalPriceGroups.*.minQty' => ['nullable', 'numeric', 'min:1'],
            'additionalPriceGroups.*.price' => ['required_with:additionalPriceGroups', 'numeric', 'min:0'],
            'status' => ['required', 'in:DRAFT,ACTIVE,INACTIVE'],
            'items' => ['nullable', 'array', 'min:1'],
        ]);

        $hasGroupsField = array_key_exists('additionalPriceGroups', $validated);
        $extraGroups = $hasGroupsField ? array_values($validated['additionalPriceGroups'] ?? []) : null;

        DB::transaction(function () use ($ctx, $existing, $bundleId, $validated, $hasGroupsField, $extraGroups, $request) {
            DB::table('product_bundles')->where('id', $bundleId)->update([
                'name' => $validated['name'],
                'category_id' => array_key_exists('categoryId', $validated) ? $validated['categoryId'] : $existing->category_id,
                'location_id' => array_key_exists('locationId', $validated) ? $validated['locationId'] : $existing->location_id,
                'pricing_mode' => $hasGroupsField ? (count($extraGroups) > 0 ? 'GROUPED' : 'FIXED') : $existing->pricing_mode,
                'bundle_price' => $validated['bundlePrice'],
                'additional_price_groups_json' => $hasGroupsField ? (count($extraGroups) > 0 ? json_encode($extraGroups) : null) : $existing->additional_price_groups_json,
                'status' => $validated['status'],
                'updated_at' => now(),
            ]);

            if (! empty($validated['items'])) {
                DB::table('product_bundle_items')->where('bundle_id', $bundleId)->delete();
                foreach ($validated['items'] as $it) {
                    DB::table('product_bundle_items')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'bundle_id' => $bundleId,
                        'item_kind' => $it['itemKind'],
                        'product_id' => $it['itemKind'] === 'PRODUCT' ? $it['itemRefId'] : null,
                        'service_id' => $it['itemKind'] === 'SERVICE' ? $it['itemRefId'] : null,
                        'quantity' => $it['quantity'] ?? 1,
                    ]);
                }
            }

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'product_bundles', $bundleId, 'BUNDLE_UPDATED', [
                'name' => $existing->name,
                'bundlePrice' => (float) $existing->bundle_price,
                'status' => $existing->status,
            ], [
                'name' => $validated['name'],
                'bundlePrice' => (float) $validated['bundlePrice'],
                'status' => $validated['status'],
            ], $request);
        });

        return response()->json(['success' => true, 'data' => ['id' => $bundleId]]);
    }

    public function destroyBundle(Request $request, string $bundleId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('product_bundles')->where('id', $bundleId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- VOLUME PRICING ---
    public function volumePricing(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('volume_pricing_rules as vpr')
            ->leftJoin('products as p', 'p.id', '=', 'vpr.product_id')
            ->leftJoin('customer_groups as cg', 'cg.id', '=', 'vpr.customer_group_id')
            ->where('vpr.tenant_id', $ctx['tenantId'])
            ->whereNull('vpr.deleted_at')
            ->select('vpr.*', 'p.name as product_name', 'p.sell_price as base_sell_price', 'cg.name as customer_group_name')
            ->orderBy('vpr.name')
            ->get()
            ->map(function ($r) {
                $tiers = DB::table('volume_pricing_tiers')->where('rule_id', $r->id)->orderBy('min_qty')->get();
                $linkedProducts = DB::table('volume_pricing_rule_products as vrp')
                    ->join('products as p', 'p.id', '=', 'vrp.product_id')
                    ->where('vrp.rule_id', $r->id)
                    ->select('p.id', 'p.name', 'p.sell_price')
                    ->get();
                $productIds = $linkedProducts->pluck('id')->values();
                if ($r->product_id && ! $productIds->contains($r->product_id)) {
                    $productIds->prepend($r->product_id);
                }
                $productNames = $linkedProducts->pluck('name')->filter()->values();
                if ($r->product_name && ! $productNames->contains($r->product_name)) {
                    $productNames->prepend($r->product_name);
                }

                return [
                    'id' => $r->id,
                    'name' => $r->name,
                    'productId' => $r->product_id,
                    'productIds' => $productIds,
                    'productName' => $r->apply_to_all_products ? 'Semua Produk' : ($productNames->implode(', ') ?: ($r->product_group_name ?? '-')),
                    'applyToAllProducts' => (bool) ($r->apply_to_all_products ?? false),
                    'roundingMode' => $r->rounding_mode ?? 'NONE',
                    'customerGroupId' => $r->customer_group_id,
                    'customerGroupName' => $r->customer_group_name ?? 'Semua Grup',
                    'status' => $r->status,
                    'tiers' => $tiers,
                ];
            });
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeVolumePricing(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'productId' => ['nullable', 'uuid'],
            'productIds' => ['nullable', 'array'],
            'productIds.*' => ['uuid'],
            'applyToAllProducts' => ['nullable', 'boolean'],
            'roundingMode' => ['nullable', 'string', 'max:25'],
            'customerGroupId' => ['nullable', 'uuid'],
            'status' => ['nullable', 'in:ACTIVE,INACTIVE'],
            'minQty' => ['nullable', 'numeric', 'min:0'],
            'unitPrice' => ['nullable', 'numeric', 'min:0'],
            'tiers' => ['nullable', 'array', 'min:1'],
            'tiers.*.minQty' => ['required_with:tiers', 'numeric', 'min:0'],
            'tiers.*.maxQty' => ['nullable', 'numeric', 'min:0'],
            'tiers.*.discountPercent' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'tiers.*.unitPrice' => ['nullable', 'numeric', 'min:0'],
        ]);

        $tiers = $validated['tiers'] ?? [
            [
                'minQty' => $validated['minQty'] ?? 1,
                'maxQty' => null,
                'discountPercent' => null,
                'unitPrice' => $validated['unitPrice'] ?? 0,
            ],
        ];
        $productIds = collect($validated['productIds'] ?? [])
            ->when(! empty($validated['productId']), fn ($c) => $c->prepend($validated['productId']))
            ->unique()
            ->values();
        $primaryProductId = $productIds->first();

        $id = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $validated, $id, $tiers, $productIds, $primaryProductId, $request) {
            DB::table('volume_pricing_rules')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'name' => $validated['name'],
                'product_id' => ($validated['applyToAllProducts'] ?? false) ? null : $primaryProductId,
                'customer_group_id' => $validated['customerGroupId'] ?? null,
                'rounding_mode' => $validated['roundingMode'] ?? 'NONE',
                'apply_to_all_products' => $validated['applyToAllProducts'] ?? false,
                'status' => $validated['status'] ?? 'ACTIVE',
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            if (! ($validated['applyToAllProducts'] ?? false)) {
                foreach ($productIds as $pid) {
                    DB::table('volume_pricing_rule_products')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'rule_id' => $id,
                        'product_id' => $pid,
                    ]);
                }
            }

            foreach ($tiers as $t) {
                DB::table('volume_pricing_tiers')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'rule_id' => $id,
                    'min_qty' => $t['minQty'],
                    'max_qty' => $t['maxQty'] ?? null,
                    'discount_percent' => $t['discountPercent'] ?? null,
                    'unit_price' => $t['unitPrice'] ?? 0,
                ]);
            }

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'volume_pricing_rules', $id, 'VOLUME_RULE_CREATED', null, ['name' => $validated['name']], $request);
        });
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function updateVolumePricing(Request $request, string $ruleId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $existing = DB::table('volume_pricing_rules')->where('id', $ruleId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $existing) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Aturan harga bertingkat tidak ditemukan']], 404);
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'productId' => ['nullable', 'uuid'],
            'productIds' => ['nullable', 'array'],
            'productIds.*' => ['uuid'],
            'applyToAllProducts' => ['nullable', 'boolean'],
            'roundingMode' => ['nullable', 'string', 'max:25'],
            'customerGroupId' => ['nullable', 'uuid'],
            'status' => ['required', 'in:ACTIVE,INACTIVE'],
            'tiers' => ['required', 'array', 'min:1'],
            'tiers.*.minQty' => ['required', 'numeric', 'min:0'],
            'tiers.*.maxQty' => ['nullable', 'numeric', 'min:0'],
            'tiers.*.discountPercent' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'tiers.*.unitPrice' => ['nullable', 'numeric', 'min:0'],
        ]);

        $productIds = collect($validated['productIds'] ?? [])
            ->when(! empty($validated['productId']), fn ($c) => $c->prepend($validated['productId']))
            ->unique()
            ->values();
        $applyAll = (bool) ($validated['applyToAllProducts'] ?? false);

        DB::transaction(function () use ($ctx, $existing, $ruleId, $validated, $productIds, $applyAll, $request) {
            DB::table('volume_pricing_rules')->where('id', $ruleId)->update([
                'name' => $validated['name'],
                'product_id' => $applyAll ? null : $productIds->first(),
                'customer_group_id' => $validated['customerGroupId'] ?? null,
                'rounding_mode' => $validated['roundingMode'] ?? 'NONE',
                'apply_to_all_products' => $applyAll,
                'status' => $validated['status'],
                'updated_at' => now(),
            ]);

            DB::table('volume_pricing_rule_products')->where('rule_id', $ruleId)->delete();
            if (! $applyAll) {
                foreach ($productIds as $pid) {
                    DB::table('volume_pricing_rule_products')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'rule_id' => $ruleId,
                        'product_id' => $pid,
                    ]);
                }
            }

            DB::table('volume_pricing_tiers')->where('rule_id', $ruleId)->delete();
            foreach ($validated['tiers'] as $t) {
                DB::table('volume_pricing_tiers')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'rule_id' => $ruleId,
                    'min_qty' => $t['minQty'],
                    'max_qty' => $t['maxQty'] ?? null,
                    'discount_percent' => $t['discountPercent'] ?? null,
                    'unit_price' => $t['unitPrice'] ?? 0,
                ]);
            }

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'volume_pricing_rules', $ruleId, 'VOLUME_RULE_UPDATED', ['name' => $existing->name], ['name' => $validated['name']], $request);
        });

        return response()->json(['success' => true, 'data' => ['id' => $ruleId]]);
    }

    public function destroyVolumePricing(Request $request, string $ruleId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('volume_pricing_rules')->where('id', $ruleId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- RESTOCK & BATCHES ---
    public function restockOrders(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('restock_orders as ro')
            ->join('locations as l', 'l.id', '=', 'ro.location_id')
            ->leftJoin('suppliers as s', 's.id', '=', 'ro.supplier_id')
            ->leftJoin('delivery_agents as da', 'da.id', '=', 'ro.delivery_agent_id')
            ->where('ro.tenant_id', $ctx['tenantId'])
            ->select('ro.*', 'l.name as location_name', 's.name as supplier_name', 'da.name as delivery_agent_name')
            ->orderByDesc('ro.created_at')
            ->get()
            ->map(function ($r) {
                $items = DB::table('restock_order_items as roi')
                    ->join('products as p', 'p.id', '=', 'roi.product_id')
                    ->where('roi.restock_order_id', $r->id)
                    ->select('roi.*', 'p.name as product_name', 'p.sku as product_sku', 'p.cost_price as current_cost_price')
                    ->get();
                return [
                    'id' => $r->id,
                    'restockNumber' => $r->restock_number,
                    'locationId' => $r->location_id,
                    'locationName' => $r->location_name,
                    'supplierId' => $r->supplier_id,
                    'supplierName' => $r->supplier_name ?? '-',
                    'deliveryAgentId' => $r->delivery_agent_id,
                    'deliveryAgentName' => $r->delivery_agent_name,
                    'trackingNumber' => $r->tracking_number,
                    'reasonType' => $r->reason_type,
                    'estimatedArrivalAt' => $r->estimated_arrival_at,
                    'totalCost' => (float) ($r->total_cost ?? 0),
                    'budgetLimit' => $r->budget_limit !== null ? (float) $r->budget_limit : null,
                    'roundingUnit' => (int) ($r->rounding_unit ?? 1),
                    'status' => $r->status,
                    'notes' => $r->notes,
                    'receivedAt' => $r->received_at,
                    'items' => $items,
                ];
            });
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function restockSuggestions(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');
        $since = now()->subDays(30);

        $products = DB::table('products')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->where('track_inventory', true)
            ->orderBy('name')
            ->get();

        $stockMap = DB::table('product_location_stocks')
            ->where('tenant_id', $ctx['tenantId'])
            ->when($locationId, fn ($q) => $q->where('location_id', $locationId))
            ->select('product_id', DB::raw('SUM(qty_on_hand) as total_qty'))
            ->groupBy('product_id')
            ->pluck('total_qty', 'product_id');

        $out30Map = DB::table('stock_ledger_entries')
            ->where('tenant_id', $ctx['tenantId'])
            ->when($locationId, fn ($q) => $q->where('location_id', $locationId))
            ->where('created_at', '>=', $since)
            ->where('qty_delta', '<', 0)
            ->whereIn('movement_type', ['SALE', 'POS_SALE', 'DISPENSE', 'SPLIT_OUT', 'ADJUSTMENT'])
            ->select('product_id', DB::raw('SUM(ABS(qty_delta)) as out_qty'))
            ->groupBy('product_id')
            ->pluck('out_qty', 'product_id');

        $rows = $products->map(function ($p) use ($stockMap, $out30Map) {
            $stockOnHand = (float) ($stockMap->get($p->id) ?? 0);
            $out30 = (float) ($out30Map->get($p->id) ?? 0);
            $avgDaily = round($out30 / 30, 2);
            $daysLeft = $avgDaily > 0 ? round($stockOnHand / $avgDaily, 1) : null;
            $sell = (float) $p->sell_price;
            $cost = (float) $p->cost_price;
            $grossMargin = $sell > 0 ? round((($sell - $cost) / $sell) * 100, 1) : 0.0;
            $reorderPt = (float) ($p->reorder_point ?? 5);
            $suggested = max(0, (int) ceil(($avgDaily > 0 ? $avgDaily * 14 : $reorderPt * 2) - $stockOnHand));

            return [
                'productId' => $p->id,
                'sku' => $p->sku,
                'name' => $p->name,
                'supplierId' => $p->default_supplier_id,
                'stockOnHand' => $stockOnHand,
                'reorderPoint' => $reorderPt,
                'soldLast30Days' => $out30,
                'avgDailySales' => $avgDaily,
                'daysOfStockLeft' => $daysLeft,
                'costPrice' => $cost,
                'sellPrice' => $sell,
                'grossMarginPercent' => $grossMargin,
                'suggestedOrderQty' => $suggested,
            ];
        })->values();

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function showRestockOrder(Request $request, string $restockId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $order = DB::table('restock_orders as ro')
            ->join('locations as l', 'l.id', '=', 'ro.location_id')
            ->leftJoin('suppliers as s', 's.id', '=', 'ro.supplier_id')
            ->leftJoin('delivery_agents as da', 'da.id', '=', 'ro.delivery_agent_id')
            ->where('ro.id', $restockId)
            ->where('ro.tenant_id', $ctx['tenantId'])
            ->select('ro.*', 'l.name as location_name', 's.name as supplier_name', 'da.name as delivery_agent_name')
            ->first();
        if (! $order) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Restock tidak ditemukan']], 404);
        }

        $items = DB::table('restock_order_items as roi')
            ->join('products as p', 'p.id', '=', 'roi.product_id')
            ->where('roi.restock_order_id', $order->id)
            ->select('roi.*', 'p.name as product_name', 'p.sku as product_sku', 'p.cost_price as current_cost_price')
            ->get();

        $notes = DB::table('product_notes as pn')
            ->leftJoin('users as u', 'u.id', '=', 'pn.created_by')
            ->where('pn.tenant_id', $ctx['tenantId'])
            ->where('pn.entity_type', 'RESTOCK')
            ->where('pn.entity_id', $order->id)
            ->select('pn.*', 'u.username as author_name')
            ->orderByDesc('pn.created_at')
            ->get();

        $history = DB::table('audit_logs as al')
            ->leftJoin('users as u', 'u.id', '=', 'al.actor_user_id')
            ->where('al.tenant_id', $ctx['tenantId'])
            ->where('al.entity_id', $order->id)
            ->select('al.id', 'al.action', 'al.before_state', 'al.after_state', 'al.created_at', 'u.username as actor_name')
            ->orderByDesc('al.created_at')
            ->get()
            ->map(fn ($h) => [
                'id' => $h->id,
                'action' => $h->action,
                'beforeState' => $h->before_state ? json_decode($h->before_state, true) : null,
                'afterState' => $h->after_state ? json_decode($h->after_state, true) : null,
                'actorName' => $h->actor_name ?? 'Sistem',
                'createdAt' => $h->created_at,
            ]);

        return response()->json([
            'success' => true,
            'data' => [
                'order' => $order,
                'items' => $items,
                'notes' => $notes,
                'history' => $history,
            ],
        ]);
    }

    public function storeRestockOrder(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'supplierId' => ['nullable', 'uuid'],
            'deliveryAgentId' => ['nullable', 'uuid'],
            'trackingNumber' => ['nullable', 'string', 'max:100'],
            'reasonType' => ['required', 'in:SCHEDULED,UNEXPECTED_LOW_STOCK,OTHER'],
            'status' => ['nullable', 'in:DRAFT,ORDERED'],
            'notes' => ['nullable', 'string'],
            'budgetLimit' => ['nullable', 'numeric', 'min:0'],
            'roundingUnit' => ['nullable', 'integer', 'in:1,5,10,12,20,24,50,100'],
            'applyRounding' => ['nullable', 'boolean'],
            'productId' => ['nullable', 'uuid'],
            'orderedQty' => ['nullable', 'numeric', 'gt:0'],
            'unitCost' => ['nullable', 'numeric', 'min:0'],
            'items' => ['nullable', 'array', 'min:1'],
            'items.*.productId' => ['required_with:items', 'uuid'],
            'items.*.orderedQty' => ['required_with:items', 'numeric', 'gt:0'],
            'items.*.unitCost' => ['required_with:items', 'numeric', 'min:0'],
        ]);

        $roundingUnit = max(1, (int) ($validated['roundingUnit'] ?? 1));
        $applyRounding = (bool) ($validated['applyRounding'] ?? false);
        $rawItems = $validated['items'] ?? [
            [
                'productId' => $validated['productId'],
                'orderedQty' => $validated['orderedQty'],
                'unitCost' => $validated['unitCost'] ?? 0,
            ],
        ];
        $items = collect($rawItems)->map(function ($it) use ($roundingUnit, $applyRounding) {
            $qty = (float) $it['orderedQty'];
            if ($applyRounding && $roundingUnit > 1) {
                $qty = ceil($qty / $roundingUnit) * $roundingUnit;
            }
            return [
                'productId' => $it['productId'],
                'orderedQty' => $qty,
                'unitCost' => (float) $it['unitCost'],
            ];
        })->all();

        $totalCost = collect($items)->sum(fn ($it) => (float) $it['orderedQty'] * (float) $it['unitCost']);
        $id = (string) Str::uuid();
        $no = 'RST-' . strtoupper(Str::random(6));
        $status = $validated['status'] ?? 'ORDERED';

        DB::transaction(function () use ($ctx, $validated, $id, $no, $items, $totalCost, $roundingUnit, $status, $request) {
            DB::table('restock_orders')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'restock_number' => $no,
                'location_id' => $validated['locationId'],
                'supplier_id' => $validated['supplierId'] ?? null,
                'delivery_agent_id' => $validated['deliveryAgentId'] ?? null,
                'tracking_number' => $validated['trackingNumber'] ?? null,
                'reason_type' => $validated['reasonType'],
                'estimated_arrival_at' => now()->addDays(2),
                'total_cost' => $totalCost,
                'budget_limit' => $validated['budgetLimit'] ?? null,
                'rounding_unit' => $roundingUnit,
                'status' => $status,
                'notes' => $validated['notes'] ?? null,
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            foreach ($items as $it) {
                DB::table('restock_order_items')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'restock_order_id' => $id,
                    'product_id' => $it['productId'],
                    'ordered_qty' => $it['orderedQty'],
                    'received_qty' => 0,
                    'unit_cost' => $it['unitCost'],
                ]);
            }

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'restock_orders', $id, 'RESTOCK_CREATED', null, [
                'restockNumber' => $no,
                'status' => $status,
                'totalCost' => $totalCost,
                'budgetLimit' => $validated['budgetLimit'] ?? null,
                'roundingUnit' => $roundingUnit,
            ], $request);
        });
        return response()->json(['success' => true, 'data' => ['id' => $id, 'restockNumber' => $no, 'status' => $status, 'totalCost' => $totalCost]], 201);
    }

    public function updateRestockOrder(Request $request, string $restockId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $order = DB::table('restock_orders')->where('id', $restockId)->where('tenant_id', $ctx['tenantId'])->first();
        if (! $order) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Restock tidak ditemukan']], 404);
        }

        $validated = $request->validate([
            'supplierId' => ['nullable', 'uuid'],
            'deliveryAgentId' => ['nullable', 'uuid'],
            'trackingNumber' => ['nullable', 'string', 'max:100'],
            'reasonType' => ['nullable', 'in:SCHEDULED,UNEXPECTED_LOW_STOCK,OTHER'],
            'status' => ['nullable', 'in:DRAFT,ORDERED,CANCELLED,RECEIVED'],
            'notes' => ['nullable', 'string'],
            'items' => ['nullable', 'array', 'min:1'],
            'items.*.productId' => ['required_with:items', 'uuid'],
            'items.*.orderedQty' => ['required_with:items', 'numeric', 'gt:0'],
            'items.*.unitCost' => ['required_with:items', 'numeric', 'min:0'],
        ]);

        DB::transaction(function () use ($ctx, $order, $validated, $request) {
            $totalCost = $order->total_cost;
            if (! empty($validated['items']) && in_array($order->status, ['DRAFT', 'ORDERED'], true)) {
                DB::table('restock_order_items')->where('restock_order_id', $order->id)->delete();
                $totalCost = 0;
                foreach ($validated['items'] as $it) {
                    $totalCost += (float) $it['orderedQty'] * (float) $it['unitCost'];
                    DB::table('restock_order_items')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'restock_order_id' => $order->id,
                        'product_id' => $it['productId'],
                        'ordered_qty' => $it['orderedQty'],
                        'received_qty' => 0,
                        'unit_cost' => $it['unitCost'],
                    ]);
                }
            }

            $nextStatus = $validated['status'] ?? $order->status;
            DB::table('restock_orders')->where('id', $order->id)->update([
                'supplier_id' => array_key_exists('supplierId', $validated) ? $validated['supplierId'] : $order->supplier_id,
                'delivery_agent_id' => array_key_exists('deliveryAgentId', $validated) ? $validated['deliveryAgentId'] : $order->delivery_agent_id,
                'tracking_number' => array_key_exists('trackingNumber', $validated) ? $validated['trackingNumber'] : $order->tracking_number,
                'reason_type' => $validated['reasonType'] ?? $order->reason_type,
                'status' => $nextStatus,
                'notes' => array_key_exists('notes', $validated) ? $validated['notes'] : $order->notes,
                'total_cost' => $totalCost,
                'updated_at' => now(),
            ]);

            if ($nextStatus !== $order->status) {
                AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'restock_orders', $order->id, 'STATUS_CHANGED', ['status' => $order->status], ['status' => $nextStatus], $request);
            }
        });

        return response()->json(['success' => true, 'data' => ['id' => $restockId]]);
    }

    public function receiveRestock(Request $request, string $restockId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'markCompleted' => ['nullable', 'boolean'],
            'receivedItems' => ['required', 'array', 'min:1'],
            'receivedItems.*.restockItemId' => ['required', 'uuid'],
            'receivedItems.*.receivedQty' => ['required', 'numeric', 'min:0'],
            'receivedItems.*.rejectedQty' => ['nullable', 'numeric', 'min:0'],
            'receivedItems.*.cancelledQty' => ['nullable', 'numeric', 'min:0'],
            'receivedItems.*.batchNumber' => ['nullable', 'string', 'max:80'],
            'receivedItems.*.expiryDate' => ['nullable', 'date'],
            'receivedItems.*.unitCost' => ['nullable', 'numeric', 'min:0'],
            'receivedItems.*.updateCostPrice' => ['nullable', 'boolean'],
        ]);

        $finalStatus = 'RECEIVED';

        DB::transaction(function () use ($ctx, $restockId, $validated, $request, &$finalStatus) {
            $order = DB::table('restock_orders')->where('id', $restockId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();

            foreach ($validated['receivedItems'] as $itemInput) {
                $line = DB::table('restock_order_items')->where('id', $itemInput['restockItemId'])->where('restock_order_id', $order->id)->firstOrFail();
                $recQty = (float) $itemInput['receivedQty'];
                $rejQty = (float) ($itemInput['rejectedQty'] ?? 0);
                $canQty = (float) ($itemInput['cancelledQty'] ?? 0);
                $effectiveCost = isset($itemInput['unitCost']) ? (float) $itemInput['unitCost'] : (float) $line->unit_cost;
                $updateCost = (bool) ($itemInput['updateCostPrice'] ?? true);

                if ($recQty > 0) {
                    $batchNo = ! empty($itemInput['batchNumber']) ? $itemInput['batchNumber'] : ('RST-' . strtoupper(Str::random(5)));
                    $batchId = $this->upsertBatch($ctx['tenantId'], $order->location_id, $line->product_id, $batchNo, $itemInput['expiryDate'] ?? null, $effectiveCost, $recQty);

                    $stockRow = DB::table('product_location_stocks')->where('location_id', $order->location_id)->where('product_id', $line->product_id)->first();
                    $newQty = (float) ($stockRow->qty_on_hand ?? 0) + $recQty;
                    $this->upsertLocationStock($ctx['tenantId'], $order->location_id, $line->product_id, $stockRow, $newQty);

                    if ($updateCost) {
                        DB::table('products')->where('id', $line->product_id)->where('tenant_id', $ctx['tenantId'])->update([
                            'cost_price' => $effectiveCost,
                            'updated_at' => now(),
                        ]);
                    }

                    DB::table('stock_ledger_entries')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'location_id' => $order->location_id,
                        'product_id' => $line->product_id,
                        'batch_id' => $batchId,
                        'movement_type' => 'RESTOCK',
                        'qty_delta' => $recQty,
                        'qty_after' => $newQty,
                        'unit_cost' => $effectiveCost,
                        'reference_type' => 'RESTOCK_ORDER',
                        'reference_id' => $order->id,
                        'notes' => "Pengisian Stok {$order->restock_number}",
                        'created_by' => $ctx['userId'],
                        'created_at' => now(),
                    ]);

                    AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'products', $line->product_id, 'STOCK_LEVEL_RESTOCK', null, [
                        'restockNumber' => $order->restock_number,
                        'delta' => $recQty,
                        'costPrice' => $effectiveCost,
                        'batchNumber' => $batchNo,
                    ], $request);
                }

                DB::table('restock_order_items')->where('id', $line->id)->update([
                    'received_qty' => (float) $line->received_qty + $recQty,
                    'rejected_qty' => (float) ($line->rejected_qty ?? 0) + $rejQty,
                    'cancelled_qty' => (float) ($line->cancelled_qty ?? 0) + $canQty,
                    'unit_cost' => $effectiveCost,
                    'update_cost_price' => $updateCost,
                    'batch_number' => $itemInput['batchNumber'] ?? $line->batch_number,
                    'expiry_date' => $itemInput['expiryDate'] ?? $line->expiry_date,
                ]);
            }

            $allLines = DB::table('restock_order_items')->where('restock_order_id', $order->id)->get();
            $hasRemaining = $allLines->contains(fn ($l) => ((float) $l->received_qty + (float) ($l->rejected_qty ?? 0) + (float) ($l->cancelled_qty ?? 0)) < (float) $l->ordered_qty);
            $finalStatus = (! ($validated['markCompleted'] ?? false) && $hasRemaining) ? 'PARTIAL' : 'RECEIVED';

            DB::table('restock_orders')->where('id', $order->id)->update([
                'status' => $finalStatus,
                'received_by' => $ctx['userId'],
                'received_at' => now(),
                'updated_at' => now(),
            ]);

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'restock_orders', $order->id, 'STOCK_PROCESSED', ['status' => $order->status], ['status' => $finalStatus], $request);
        });

        return response()->json(['success' => true, 'data' => ['restockId' => $restockId, 'status' => $finalStatus]]);
    }

    public function batches(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('product_batches as pb')
            ->join('products as p', 'p.id', '=', 'pb.product_id')
            ->join('locations as l', 'l.id', '=', 'pb.location_id')
            ->where('pb.tenant_id', $ctx['tenantId'])
            ->select('pb.*', 'p.name as product_name', 'p.sku', 'l.name as location_name')
            ->orderBy('pb.expiry_date')
            ->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function stockLedger(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('stock_ledger_entries as sle')
            ->join('products as p', 'p.id', '=', 'sle.product_id')
            ->join('locations as l', 'l.id', '=', 'sle.location_id')
            ->leftJoin('product_batches as pb', 'pb.id', '=', 'sle.batch_id')
            ->where('sle.tenant_id', $ctx['tenantId'])
            ->select('sle.*', 'p.sku', 'p.name as product_name', 'l.name as location_name', 'pb.batch_number')
            ->orderByDesc('sle.created_at')
            ->limit(100)
            ->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    // --- PRODUCT NOTES & SETTINGS ---
    public function notes(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $entityType = $request->query('entityType');
        $entityId = $request->query('entityId');
        $rows = DB::table('product_notes as pn')
            ->leftJoin('users as u', 'u.id', '=', 'pn.created_by')
            ->where('pn.tenant_id', $ctx['tenantId'])
            ->when($entityType, fn ($q) => $q->where('pn.entity_type', $entityType))
            ->when($entityId, fn ($q) => $q->where('pn.entity_id', $entityId))
            ->select('pn.*', 'u.username as author_name')
            ->orderByDesc('pn.created_at')
            ->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeNote(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'entityType' => ['required', 'in:PRODUCT,RESTOCK,SUPPLIER'],
            'entityId' => ['required', 'uuid'],
            'category' => ['nullable', 'string', 'max:60'],
            'content' => ['required', 'string', 'max:2000'],
        ]);
        $id = (string) Str::uuid();
        DB::table('product_notes')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'entity_type' => $validated['entityType'],
            'entity_id' => $validated['entityId'],
            'category' => $validated['category'] ?? 'Umum',
            'content' => $validated['content'],
            'created_by' => $ctx['userId'],
            'created_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function productSettings(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $settings = DB::table('product_settings')->where('tenant_id', $ctx['tenantId'])->first();
        return response()->json([
            'success' => true,
            'data' => [
                'requireClickToViewCost' => (bool) ($settings->require_click_to_view_cost ?? true),
                'restrictCostToSecurityGroups' => (bool) ($settings->restrict_cost_to_security_groups ?? true),
                'requireStaffSignatureOnRx' => (bool) ($settings->require_staff_signature_on_rx ?? true),
                'allowNegativeStock' => (bool) ($settings->allow_negative_stock ?? false),
            ],
        ]);
    }

    public function updateProductSettings(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'requireClickToViewCost' => ['required', 'boolean'],
            'restrictCostToSecurityGroups' => ['required', 'boolean'],
            'requireStaffSignatureOnRx' => ['required', 'boolean'],
            'allowNegativeStock' => ['required', 'boolean'],
        ]);

        DB::table('product_settings')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId']],
            [
                'id' => DB::table('product_settings')->where('tenant_id', $ctx['tenantId'])->value('id') ?? (string) Str::uuid(),
                'require_click_to_view_cost' => $validated['requireClickToViewCost'],
                'restrict_cost_to_security_groups' => $validated['restrictCostToSecurityGroups'],
                'require_staff_signature_on_rx' => $validated['requireStaffSignatureOnRx'],
                'allow_negative_stock' => $validated['allowNegativeStock'],
                'updated_by' => $ctx['userId'],
                'updated_at' => now(),
            ]
        );
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'product_settings', $ctx['tenantId'], 'SETTINGS_UPDATED', null, $validated, $request);
        return response()->json(['success' => true, 'data' => $validated]);
    }

    // --- PRESCRIPTIONS & PSYCHOTROPIC SIGNING ---
    public function prescriptions(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('prescription_records as pr')
            ->join('customers as c', 'c.id', '=', 'pr.customer_id')
            ->join('customer_sub_accounts as sa', 'sa.id', '=', 'pr.sub_account_id')
            ->join('staff_profiles as sp', 'sp.id', '=', 'pr.prescriber_staff_id')
            ->where('pr.tenant_id', $ctx['tenantId'])
            ->select('pr.*', 'c.first_name', 'c.last_name', 'sa.name as patient_name', 'sp.first_name as doc_first', 'sp.last_name as doc_last')
            ->orderByDesc('pr.created_at')
            ->get()
            ->map(function ($r) {
                $items = DB::table('prescription_items as pi')
                    ->join('products as p', 'p.id', '=', 'pi.product_id')
                    ->where('pi.prescription_id', $r->id)
                    ->select('pi.*', 'p.name as product_name')
                    ->get();
                return [
                    'id' => $r->id,
                    'rxNumber' => $r->rx_number,
                    'customerName' => trim("{$r->first_name} {$r->last_name}"),
                    'patientName' => $r->patient_name,
                    'prescriberName' => trim("{$r->doc_first} {$r->doc_last}"),
                    'signedAt' => $r->signed_at,
                    'status' => $r->status,
                    'items' => $items,
                ];
            });
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storePrescription(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'customerId' => ['required', 'uuid'],
            'subAccountId' => ['required', 'uuid'],
            'prescriberStaffId' => ['required', 'uuid'],
            'productId' => ['required', 'uuid'],
            'quantity' => ['required', 'numeric', 'gt:0'],
            'usageUnit' => ['nullable', 'string', 'max:20'],
            'dosageInstruction' => ['required', 'string'],
        ]);

        $id = (string) Str::uuid();
        $rxNo = 'RX-' . now()->format('Y') . '-' . strtoupper(Str::random(5));
        $product = DB::table('products')->where('id', $validated['productId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $effectiveQty = StockGuardService::resolveQuantityInBaseUnit((float) $validated['quantity'], $validated['usageUnit'] ?? null, $product->unit_name);
        if ((bool) ($product->check_stock_on_cart ?? true)) {
            StockGuardService::assertAvailable($ctx['tenantId'], $validated['locationId'], $product->id, $effectiveQty, $product);
        }

        DB::transaction(function () use ($ctx, $validated, $id, $rxNo, $product, $effectiveQty) {
            DB::table('prescription_records')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $validated['locationId'],
                'rx_number' => $rxNo,
                'customer_id' => $validated['customerId'],
                'sub_account_id' => $validated['subAccountId'],
                'prescriber_staff_id' => $validated['prescriberStaffId'],
                'status' => 'DRAFT',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('prescription_items')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $ctx['tenantId'],
                'prescription_id' => $id,
                'product_id' => $product->id,
                'quantity' => $effectiveQty,
                'dosage_instruction' => $validated['dosageInstruction'],
                'is_psychotropic' => (bool) $product->is_psychotropic,
            ]);
        });
        return response()->json(['success' => true, 'data' => ['id' => $id, 'rxNumber' => $rxNo]], 201);
    }

    public function signAndDispensePrescription(Request $request, string $prescriptionId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        if (! $ctx['staffId']) {
            return response()->json(['success' => false, 'error' => ['code' => 'NO_STAFF', 'message' => 'Penandatangan harus terhubung ke profil staf dokter']], 422);
        }

        DB::transaction(function () use ($ctx, $prescriptionId, $request) {
            $rx = DB::table('prescription_records')->where('id', $prescriptionId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();
            $items = DB::table('prescription_items')->where('prescription_id', $rx->id)->get();

            foreach ($items as $it) {
                $prd = DB::table('products')->where('id', $it->product_id)->where('tenant_id', $ctx['tenantId'])->first();
                if ($prd && (bool) $prd->track_inventory) {
                    StockGuardService::assertAvailable($ctx['tenantId'], $rx->location_id, $prd->id, (float) $it->quantity, $prd);
                    $batchId = StockGuardService::deductFefoAndLedger(
                        $ctx['tenantId'],
                        $rx->location_id,
                        $prd->id,
                        (float) $it->quantity,
                        'SALE',
                        'PRESCRIPTION',
                        $rx->id,
                        $ctx['userId'],
                        "Penyerahan resep {$rx->rx_number}",
                        (float) ($prd->cost_price ?? 0)
                    );
                    if ($batchId) {
                        DB::table('prescription_items')->where('id', $it->id)->update(['batch_id' => $batchId]);
                    }
                }
            }

            DB::table('prescription_records')->where('id', $rx->id)->update([
                'signed_by_staff_id' => $ctx['staffId'],
                'signed_at' => now(),
                'status' => 'DISPENSED',
                'updated_at' => now(),
            ]);

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'prescription_records', $rx->id, 'SIGN_AND_DISPENSE', null, ['rxNumber' => $rx->rx_number], $request);
        });

        return response()->json(['success' => true, 'data' => ['status' => 'DISPENSED']]);
    }

    private function upsertBatch(string $tenantId, string $locationId, string $productId, string $batchNumber, ?string $expiryDate, float $unitCost, float $qty): string
    {
        $existing = DB::table('product_batches')
            ->where('location_id', $locationId)
            ->where('product_id', $productId)
            ->where('batch_number', $batchNumber)
            ->first();
        if ($existing) {
            DB::table('product_batches')->where('id', $existing->id)->update([
                'unit_cost' => $unitCost,
                'expiry_date' => $expiryDate ?? $existing->expiry_date,
                'qty_received' => (float) $existing->qty_received + $qty,
                'qty_remaining' => (float) $existing->qty_remaining + $qty,
            ]);
            return $existing->id;
        }
        $batchId = (string) Str::uuid();
        DB::table('product_batches')->insert([
            'id' => $batchId,
            'tenant_id' => $tenantId,
            'location_id' => $locationId,
            'product_id' => $productId,
            'batch_number' => $batchNumber,
            'expiry_date' => $expiryDate,
            'unit_cost' => $unitCost,
            'qty_received' => $qty,
            'qty_remaining' => $qty,
            'received_at' => now(),
        ]);
        return $batchId;
    }

    private function deductBatchFefo(string $tenantId, string $locationId, string $productId, float $qty): ?string
    {
        $batch = DB::table('product_batches')
            ->where('tenant_id', $tenantId)
            ->where('location_id', $locationId)
            ->where('product_id', $productId)
            ->where('qty_remaining', '>=', $qty)
            ->orderBy('expiry_date')
            ->first();
        if (! $batch) {
            return null;
        }
        DB::table('product_batches')->where('id', $batch->id)->update(['qty_remaining' => (float) $batch->qty_remaining - $qty]);
        return $batch->id;
    }

    private function upsertLocationStock(string $tenantId, string $locationId, string $productId, ?object $stockRow, float $newQty): void
    {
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
    }

    private function createChildVariantsFromGroup(string $tenantId, string $groupId): array
    {
        $group = DB::table('products')->where('id', $groupId)->where('tenant_id', $tenantId)->firstOrFail();
        $axes = $group->variant_options_json ? json_decode($group->variant_options_json, true) : [];
        if (empty($axes)) {
            return [];
        }

        // Compute Cartesian product of option lists
        $combos = [[]];
        foreach ($axes as $axis) {
            $opts = $axis['options'] ?? [];
            if (empty($opts)) {
                continue;
            }
            $next = [];
            foreach ($combos as $c) {
                foreach ($opts as $opt) {
                    $next[] = array_merge($c, [trim((string) $opt)]);
                }
            }
            $combos = $next;
        }

        $created = [];
        foreach ($combos as $combo) {
            if (empty($combo)) {
                continue;
            }
            $suffix = strtoupper(Str::slug(implode('-', $combo), '-'));
            $sku = "{$group->sku}-{$suffix}";
            $exists = DB::table('products')->where('tenant_id', $tenantId)->where('sku', $sku)->whereNull('deleted_at')->exists();
            if ($exists) {
                continue;
            }
            $vid = (string) Str::uuid();
            DB::table('products')->insert([
                'id' => $vid,
                'tenant_id' => $tenantId,
                'category_id' => $group->category_id,
                'default_supplier_id' => $group->default_supplier_id,
                'tax_rate_id' => $group->tax_rate_id,
                'sku' => $sku,
                'name' => $group->name . ' - ' . implode(' / ', $combo),
                'short_name' => $group->short_name,
                'product_type' => 'STANDARD',
                'product_group_name' => $group->name,
                'parent_product_id' => $group->id,
                'unit_name' => $group->unit_name,
                'pricing_mode' => $group->pricing_mode,
                'sell_price' => $group->sell_price,
                'cost_price' => $group->cost_price,
                'track_inventory' => $group->track_inventory,
                'reorder_point' => $group->reorder_point,
                'is_shippable' => $group->is_shippable ?? true,
                'allow_client_buy' => $group->allow_client_buy ?? true,
                'check_stock_on_cart' => $group->check_stock_on_cart ?? true,
                'status' => $group->status,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $created[] = $vid;
        }
        return $created;
    }

    // --- JALUR 5: SCHEDULED STOCK OPNAME SESSIONS ---
    public function stockOpnames(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');

        $sessions = DB::table('stock_opname_sessions as so')
            ->join('locations as l', 'l.id', '=', 'so.location_id')
            ->where('so.tenant_id', $ctx['tenantId'])
            ->when($locationId, fn ($q) => $q->where('so.location_id', $locationId))
            ->select('so.*', 'l.name as location_name')
            ->orderByDesc('so.created_at')
            ->limit(40)
            ->get();

        $sessionIds = $sessions->pluck('id')->all();
        $itemsBySession = empty($sessionIds)
            ? collect()
            : DB::table('stock_opname_items as soi')
                ->join('products as p', 'p.id', '=', 'soi.product_id')
                ->whereIn('soi.opname_id', $sessionIds)
                ->select('soi.*', 'p.name as product_name', 'p.sku', 'p.unit_name')
                ->orderBy('p.name')
                ->get()
                ->groupBy('opname_id');

        $data = $sessions->map(function ($s) use ($itemsBySession) {
            $items = $itemsBySession->get($s->id, collect())->map(fn ($it) => [
                'id' => $it->id,
                'productId' => $it->product_id,
                'productName' => $it->product_name,
                'sku' => $it->sku,
                'unitName' => $it->unit_name,
                'systemQty' => (float) $it->system_qty,
                'countedQty' => $it->counted_qty !== null ? (float) $it->counted_qty : null,
                'varianceQty' => (float) $it->variance_qty,
                'unitCost' => (float) $it->unit_cost,
                'reasonNotes' => $it->reason_notes,
            ])->values();

            return [
                'id' => $s->id,
                'opnameNumber' => $s->opname_number,
                'locationId' => $s->location_id,
                'locationName' => $s->location_name,
                'title' => $s->title,
                'scheduledDate' => $s->scheduled_date,
                'status' => $s->status,
                'notes' => $s->notes,
                'finalizedAt' => $s->finalized_at,
                'itemsCount' => $items->count(),
                'varianceItemsCount' => $items->filter(fn ($i) => abs($i['varianceQty']) > 0.0001)->count(),
                'items' => $items,
            ];
        });

        return response()->json(['success' => true, 'data' => $data]);
    }

    public function storeStockOpname(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'title' => ['required', 'string', 'max:160'],
            'scheduledDate' => ['required', 'date'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'productIds' => ['nullable', 'array'],
            'productIds.*' => ['uuid'],
        ]);

        DB::table('locations')
            ->where('id', $validated['locationId'])
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $products = DB::table('products')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->where('product_type', 'STANDARD')
            ->where('track_inventory', true)
            ->when(! empty($validated['productIds']), fn ($q) => $q->whereIn('id', $validated['productIds']))
            ->orderBy('name')
            ->get(['id', 'cost_price']);

        if ($products->isEmpty()) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'NO_PRODUCTS', 'message' => 'Tidak ada produk berinventori untuk dimasukkan ke sesi Stock Opname.'],
            ], 422);
        }

        $stocks = DB::table('product_location_stocks')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('location_id', $validated['locationId'])
            ->whereIn('product_id', $products->pluck('id')->all())
            ->pluck('qty_on_hand', 'product_id');

        $opnameId = (string) Str::uuid();
        $opnameNo = 'OPN-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4));

        DB::transaction(function () use ($ctx, $validated, $products, $stocks, $opnameId, $opnameNo) {
            DB::table('stock_opname_sessions')->insert([
                'id' => $opnameId,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $validated['locationId'],
                'opname_number' => $opnameNo,
                'title' => $validated['title'],
                'scheduled_date' => $validated['scheduledDate'],
                'status' => 'IN_PROGRESS',
                'notes' => $validated['notes'] ?? null,
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach ($products as $p) {
                $sysQty = (float) ($stocks[$p->id] ?? 0);
                DB::table('stock_opname_items')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'opname_id' => $opnameId,
                    'product_id' => $p->id,
                    'system_qty' => $sysQty,
                    'counted_qty' => $sysQty,
                    'variance_qty' => 0,
                    'unit_cost' => (float) ($p->cost_price ?? 0),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'stock_opname_sessions', $opnameId, 'OPNAME_CREATED', null, ['opnameNumber' => $opnameNo, 'items' => $products->count()], $request);

        return response()->json(['success' => true, 'data' => ['id' => $opnameId, 'opnameNumber' => $opnameNo]], 201);
    }

    public function updateStockOpnameCounts(Request $request, string $opnameId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $session = DB::table('stock_opname_sessions')
            ->where('id', $opnameId)
            ->where('tenant_id', $ctx['tenantId'])
            ->firstOrFail();

        if ($session->status !== 'IN_PROGRESS') {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'OPNAME_CLOSED', 'message' => 'Sesi Stock Opname sudah ditutup dan tidak dapat diubah.'],
            ], 422);
        }

        $validated = $request->validate([
            'items' => ['required', 'array', 'min:1'],
            'items.*.productId' => ['required', 'uuid'],
            'items.*.countedQty' => ['required', 'numeric', 'min:0'],
            'items.*.reasonNotes' => ['nullable', 'string', 'max:255'],
        ]);

        DB::transaction(function () use ($ctx, $session, $validated) {
            foreach ($validated['items'] as $entry) {
                $row = DB::table('stock_opname_items')
                    ->where('opname_id', $session->id)
                    ->where('tenant_id', $ctx['tenantId'])
                    ->where('product_id', $entry['productId'])
                    ->first();
                if (! $row) {
                    continue;
                }
                $counted = (float) $entry['countedQty'];
                $variance = round($counted - (float) $row->system_qty, 4);
                DB::table('stock_opname_items')->where('id', $row->id)->update([
                    'counted_qty' => $counted,
                    'variance_qty' => $variance,
                    'reason_notes' => $entry['reasonNotes'] ?? $row->reason_notes,
                    'updated_at' => now(),
                ]);
            }
        });

        return response()->json(['success' => true, 'data' => ['updated' => true]]);
    }

    public function finalizeStockOpname(Request $request, string $opnameId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $session = DB::table('stock_opname_sessions')
            ->where('id', $opnameId)
            ->where('tenant_id', $ctx['tenantId'])
            ->firstOrFail();

        if ($session->status !== 'IN_PROGRESS') {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'OPNAME_CLOSED', 'message' => 'Sesi Stock Opname sudah diposting sebelumnya.'],
            ], 422);
        }

        $adjustedCount = 0;
        DB::transaction(function () use ($ctx, $session, &$adjustedCount) {
            $items = DB::table('stock_opname_items')
                ->where('opname_id', $session->id)
                ->where('tenant_id', $ctx['tenantId'])
                ->get();

            foreach ($items as $item) {
                if ($item->counted_qty === null) {
                    continue;
                }
                $counted = (float) $item->counted_qty;
                $stockRow = DB::table('product_location_stocks')
                    ->where('location_id', $session->location_id)
                    ->where('product_id', $item->product_id)
                    ->first();
                $currentQty = (float) ($stockRow->qty_on_hand ?? 0);
                $delta = round($counted - $currentQty, 4);

                DB::table('stock_opname_items')->where('id', $item->id)->update([
                    'system_qty' => $currentQty,
                    'variance_qty' => $delta,
                    'updated_at' => now(),
                ]);

                if (abs($delta) < 0.0001) {
                    continue;
                }

                $batchId = $delta > 0
                    ? $this->upsertBatch($ctx['tenantId'], $session->location_id, $item->product_id, $session->opname_number, null, (float) $item->unit_cost, $delta)
                    : $this->deductBatchFefo($ctx['tenantId'], $session->location_id, $item->product_id, abs($delta));

                $this->upsertLocationStock($ctx['tenantId'], $session->location_id, $item->product_id, $stockRow, $counted);

                DB::table('stock_ledger_entries')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'location_id' => $session->location_id,
                    'product_id' => $item->product_id,
                    'batch_id' => $batchId,
                    'movement_type' => 'STOCK_OPNAME',
                    'qty_delta' => $delta,
                    'qty_after' => $counted,
                    'unit_cost' => (float) $item->unit_cost,
                    'reference_type' => 'STOCK_OPNAME',
                    'reference_id' => $session->id,
                    'notes' => trim($session->opname_number . ($item->reason_notes ? ": {$item->reason_notes}" : '')),
                    'created_by' => $ctx['userId'],
                    'created_at' => now(),
                ]);

                $adjustedCount++;
            }

            DB::table('stock_opname_sessions')->where('id', $session->id)->update([
                'status' => 'COMPLETED',
                'finalized_by' => $ctx['userId'],
                'finalized_at' => now(),
                'updated_at' => now(),
            ]);
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'stock_opname_sessions', $session->id, 'OPNAME_FINALIZED', null, ['adjustedItems' => $adjustedCount], $request);

        return response()->json(['success' => true, 'data' => ['status' => 'COMPLETED', 'adjustedItems' => $adjustedCount]]);
    }

    // --- JALUR 5: MULTI-STAGE INTER-BRANCH STOCK TRANSFERS ---
    public function stockTransfers(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $orders = DB::table('stock_transfer_orders as sto')
            ->join('locations as src', 'src.id', '=', 'sto.source_location_id')
            ->join('locations as dst', 'dst.id', '=', 'sto.target_location_id')
            ->where('sto.tenant_id', $ctx['tenantId'])
            ->select('sto.*', 'src.name as source_location_name', 'dst.name as target_location_name')
            ->orderByDesc('sto.created_at')
            ->limit(40)
            ->get();

        $orderIds = $orders->pluck('id')->all();
        $itemsByOrder = empty($orderIds)
            ? collect()
            : DB::table('stock_transfer_items as sti')
                ->join('products as p', 'p.id', '=', 'sti.product_id')
                ->whereIn('sti.transfer_id', $orderIds)
                ->select('sti.*', 'p.name as product_name', 'p.sku', 'p.unit_name')
                ->get()
                ->groupBy('transfer_id');

        $data = $orders->map(fn ($o) => [
            'id' => $o->id,
            'transferNumber' => $o->transfer_number,
            'sourceLocationId' => $o->source_location_id,
            'sourceLocationName' => $o->source_location_name,
            'targetLocationId' => $o->target_location_id,
            'targetLocationName' => $o->target_location_name,
            'status' => $o->status,
            'notes' => $o->notes,
            'shippedAt' => $o->shipped_at,
            'receivedAt' => $o->received_at,
            'createdAt' => (string) $o->created_at,
            'items' => $itemsByOrder->get($o->id, collect())->map(fn ($it) => [
                'id' => $it->id,
                'productId' => $it->product_id,
                'productName' => $it->product_name,
                'sku' => $it->sku,
                'unitName' => $it->unit_name,
                'requestedQty' => (float) $it->requested_qty,
                'shippedQty' => (float) $it->shipped_qty,
                'receivedQty' => (float) $it->received_qty,
                'unitCost' => (float) $it->unit_cost,
                'batchNumber' => $it->batch_number,
                'expiryDate' => $it->expiry_date,
            ])->values(),
        ]);

        return response()->json(['success' => true, 'data' => $data]);
    }

    public function storeStockTransfer(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'sourceLocationId' => ['required', 'uuid'],
            'targetLocationId' => ['required', 'uuid', 'different:sourceLocationId'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.productId' => ['required', 'uuid'],
            'items.*.requestedQty' => ['required', 'numeric', 'gt:0'],
            'items.*.batchNumber' => ['nullable', 'string', 'max:80'],
            'items.*.expiryDate' => ['nullable', 'date'],
        ]);

        DB::table('locations')->where('id', $validated['sourceLocationId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        DB::table('locations')->where('id', $validated['targetLocationId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $transferId = (string) Str::uuid();
        $transferNo = 'TRF-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4));

        DB::transaction(function () use ($ctx, $validated, $transferId, $transferNo) {
            DB::table('stock_transfer_orders')->insert([
                'id' => $transferId,
                'tenant_id' => $ctx['tenantId'],
                'transfer_number' => $transferNo,
                'source_location_id' => $validated['sourceLocationId'],
                'target_location_id' => $validated['targetLocationId'],
                'status' => 'REQUESTED',
                'notes' => $validated['notes'] ?? null,
                'requested_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach ($validated['items'] as $it) {
                $prod = DB::table('products')
                    ->where('id', $it['productId'])
                    ->where('tenant_id', $ctx['tenantId'])
                    ->whereNull('deleted_at')
                    ->firstOrFail();

                DB::table('stock_transfer_items')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'transfer_id' => $transferId,
                    'product_id' => $prod->id,
                    'requested_qty' => (float) $it['requestedQty'],
                    'shipped_qty' => 0,
                    'received_qty' => 0,
                    'unit_cost' => (float) ($prod->cost_price ?? 0),
                    'batch_number' => $it['batchNumber'] ?? null,
                    'expiry_date' => $it['expiryDate'] ?? null,
                ]);
            }
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'stock_transfer_orders', $transferId, 'TRANSFER_REQUESTED', null, ['transferNumber' => $transferNo], $request);

        return response()->json(['success' => true, 'data' => ['id' => $transferId, 'transferNumber' => $transferNo, 'status' => 'REQUESTED']], 201);
    }

    public function transitionStockTransfer(Request $request, string $transferId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'action' => ['required', 'in:SHIP,RECEIVE,REJECT'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $order = DB::table('stock_transfer_orders')
            ->where('id', $transferId)
            ->where('tenant_id', $ctx['tenantId'])
            ->firstOrFail();

        $action = $validated['action'];
        if ($action === 'SHIP' && $order->status !== 'REQUESTED') {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_STAGE', 'message' => 'Hanya permintaan berstatus REQUESTED yang dapat dikirim.']], 422);
        }
        if ($action === 'REJECT' && $order->status !== 'REQUESTED') {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_STAGE', 'message' => 'Hanya permintaan berstatus REQUESTED yang dapat ditolak.']], 422);
        }
        if ($action === 'RECEIVE' && $order->status !== 'IN_TRANSIT') {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_STAGE', 'message' => 'Hanya pengiriman berstatus IN_TRANSIT yang dapat diterima.']], 422);
        }

        $settings = DB::table('product_settings')->where('tenant_id', $ctx['tenantId'])->first();
        $allowNegative = (bool) ($settings->allow_negative_stock ?? false);
        $nextStatus = match ($action) {
            'SHIP' => 'IN_TRANSIT',
            'RECEIVE' => 'RECEIVED',
            default => 'REJECTED',
        };

        try {
            DB::transaction(function () use ($ctx, $order, $action, $nextStatus, $allowNegative) {
                $items = DB::table('stock_transfer_items')
                    ->where('transfer_id', $order->id)
                    ->where('tenant_id', $ctx['tenantId'])
                    ->get();

                if ($action === 'SHIP') {
                    foreach ($items as $item) {
                        $shipQty = (float) $item->requested_qty;
                        $srcRow = DB::table('product_location_stocks')
                            ->where('location_id', $order->source_location_id)
                            ->where('product_id', $item->product_id)
                            ->first();
                        $srcQty = (float) ($srcRow->qty_on_hand ?? 0);
                        if (! $allowNegative && ($srcQty - $shipQty) < 0) {
                            throw new \DomainException('Stok cabang asal tidak mencukupi untuk pengiriman transfer.');
                        }
                        $newSrcQty = $srcQty - $shipQty;
                        $batchId = $this->deductBatchFefo($ctx['tenantId'], $order->source_location_id, $item->product_id, $shipQty);
                        $this->upsertLocationStock($ctx['tenantId'], $order->source_location_id, $item->product_id, $srcRow, $newSrcQty);

                        DB::table('stock_transfer_items')->where('id', $item->id)->update(['shipped_qty' => $shipQty]);
                        DB::table('stock_ledger_entries')->insert([
                            'id' => (string) Str::uuid(),
                            'tenant_id' => $ctx['tenantId'],
                            'location_id' => $order->source_location_id,
                            'product_id' => $item->product_id,
                            'batch_id' => $batchId,
                            'movement_type' => 'TRANSFER_OUT',
                            'qty_delta' => -$shipQty,
                            'qty_after' => $newSrcQty,
                            'unit_cost' => (float) $item->unit_cost,
                            'reference_type' => 'STOCK_TRANSFER',
                            'reference_id' => $order->id,
                            'notes' => "Kirim Transfer {$order->transfer_number}",
                            'created_by' => $ctx['userId'],
                            'created_at' => now(),
                        ]);
                    }

                    DB::table('stock_transfer_orders')->where('id', $order->id)->update([
                        'status' => 'IN_TRANSIT',
                        'shipped_by' => $ctx['userId'],
                        'shipped_at' => now(),
                        'updated_at' => now(),
                    ]);
                } elseif ($action === 'RECEIVE') {
                    foreach ($items as $item) {
                        $recvQty = (float) ($item->shipped_qty > 0 ? $item->shipped_qty : $item->requested_qty);
                        $dstRow = DB::table('product_location_stocks')
                            ->where('location_id', $order->target_location_id)
                            ->where('product_id', $item->product_id)
                            ->first();
                        $newDstQty = (float) ($dstRow->qty_on_hand ?? 0) + $recvQty;
                        $batchNo = $item->batch_number ?: ($order->transfer_number . '-RCV');
                        $batchId = $this->upsertBatch($ctx['tenantId'], $order->target_location_id, $item->product_id, $batchNo, $item->expiry_date, (float) $item->unit_cost, $recvQty);
                        $this->upsertLocationStock($ctx['tenantId'], $order->target_location_id, $item->product_id, $dstRow, $newDstQty);

                        DB::table('stock_transfer_items')->where('id', $item->id)->update(['received_qty' => $recvQty]);
                        DB::table('stock_ledger_entries')->insert([
                            'id' => (string) Str::uuid(),
                            'tenant_id' => $ctx['tenantId'],
                            'location_id' => $order->target_location_id,
                            'product_id' => $item->product_id,
                            'batch_id' => $batchId,
                            'movement_type' => 'TRANSFER_IN',
                            'qty_delta' => $recvQty,
                            'qty_after' => $newDstQty,
                            'unit_cost' => (float) $item->unit_cost,
                            'reference_type' => 'STOCK_TRANSFER',
                            'reference_id' => $order->id,
                            'notes' => "Terima Transfer {$order->transfer_number}",
                            'created_by' => $ctx['userId'],
                            'created_at' => now(),
                        ]);
                    }

                    DB::table('stock_transfer_orders')->where('id', $order->id)->update([
                        'status' => 'RECEIVED',
                        'received_by' => $ctx['userId'],
                        'received_at' => now(),
                        'updated_at' => now(),
                    ]);
                } else {
                    DB::table('stock_transfer_orders')->where('id', $order->id)->update([
                        'status' => 'REJECTED',
                        'updated_at' => now(),
                    ]);
                }
            });
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'INSUFFICIENT_SOURCE_STOCK', 'message' => $e->getMessage()],
            ], 422);
        }

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INV', 'stock_transfer_orders', $order->id, "TRANSFER_{$action}", ['status' => $order->status], ['status' => $nextStatus], $request);

        return response()->json(['success' => true, 'data' => ['id' => $order->id, 'status' => $nextStatus]]);
    }
}
