<?php

namespace App\Domains\INT\Controllers;

use App\Domains\CAL\Services\ReminderAutomationService;
use App\Domains\IAM\Services\AuditLogger;
use App\Domains\INT\Services\AiReportFormatterService;
use App\Domains\INT\Services\MediaStorageService;
use App\Http\Controllers\Controller;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

class DashboardReportController extends Controller
{
    public function overview(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');

        $bookingsCount = DB::table('appointments')
            ->where('tenant_id', $ctx['tenantId'])
            ->when($locationId, fn ($q) => $q->where('location_id', $locationId))
            ->whereNull('deleted_at')
            ->count();

        $salesTotal = (float) DB::table('sales_invoices')
            ->where('tenant_id', $ctx['tenantId'])
            ->when($locationId, fn ($q) => $q->where('location_id', $locationId))
            ->whereNull('deleted_at')
            ->sum('total_amount');

        $invoiceCount = max(1, DB::table('sales_invoices')
            ->where('tenant_id', $ctx['tenantId'])
            ->when($locationId, fn ($q) => $q->where('location_id', $locationId))
            ->whereNull('deleted_at')
            ->count());

        $newClientsCount = DB::table('customers')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->count();

        $canReadSales = $ctx['isTenantOwner']
            || collect($ctx['permissions'])->contains(fn (string $p) => str_starts_with($p, 'FIN.sale:READ:'));

        $curStart = now()->subDays(30);
        $prevStart = now()->subDays(60);

        $curBookings = DB::table('appointments')->where('tenant_id', $ctx['tenantId'])->when($locationId, fn ($q) => $q->where('location_id', $locationId))->whereNull('deleted_at')->where('start_at', '>=', $curStart)->count();
        $prevBookings = DB::table('appointments')->where('tenant_id', $ctx['tenantId'])->when($locationId, fn ($q) => $q->where('location_id', $locationId))->whereNull('deleted_at')->where('start_at', '>=', $prevStart)->where('start_at', '<', $curStart)->count();

        $curSales = (float) DB::table('sales_invoices')->where('tenant_id', $ctx['tenantId'])->when($locationId, fn ($q) => $q->where('location_id', $locationId))->whereNull('deleted_at')->where('issue_date', '>=', $curStart)->sum('total_amount');
        $prevSales = (float) DB::table('sales_invoices')->where('tenant_id', $ctx['tenantId'])->when($locationId, fn ($q) => $q->where('location_id', $locationId))->whereNull('deleted_at')->where('issue_date', '>=', $prevStart)->where('issue_date', '<', $curStart)->sum('total_amount');

        $curClients = DB::table('customers')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->where('created_at', '>=', $curStart)->count();
        $prevClients = DB::table('customers')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->where('created_at', '>=', $prevStart)->where('created_at', '<', $curStart)->count();

        $apptPerClient = DB::table('appointments')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->when($locationId, fn ($q) => $q->where('location_id', $locationId))
            ->select('customer_id', DB::raw('COUNT(*) as cnt'))
            ->groupBy('customer_id')
            ->get();
        $totalApptClients = $apptPerClient->count();
        $repeatApptClients = $apptPerClient->filter(fn ($r) => (int) $r->cnt >= 2)->count();
        $rebookRate = $totalApptClients > 0 ? round(($repeatApptClients / $totalApptClients) * 100, 1) : 0.0;

        $engagedCustomerIds = DB::table('appointments')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->distinct()
            ->pluck('customer_id')
            ->merge(
                DB::table('sales_invoices')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->distinct()->pluck('customer_id')
            )
            ->unique()
            ->count();
        $retentionRate = $newClientsCount > 0 ? min(100.0, round(($engagedCustomerIds / $newClientsCount) * 100, 1)) : 0.0;

        $calcDelta = static function (float $cur, float $prev): array {
            if ($cur === 0.0 && $prev === 0.0) {
                return [0.0, 'FLAT'];
            }
            $pct = $prev > 0 ? round((($cur - $prev) / $prev) * 100, 1) : ($cur > 0 ? 100.0 : 0.0);
            return [$pct, $pct > 0 ? 'UP' : ($pct < 0 ? 'DOWN' : 'FLAT')];
        };

        [$bkDelta, $bkTrend] = $calcDelta((float) $curBookings, (float) $prevBookings);
        [$slDelta, $slTrend] = $calcDelta($curSales, $prevSales);
        [$clDelta, $clTrend] = $calcDelta((float) $curClients, (float) $prevClients);

        $avgSaleVal = $canReadSales ? round($salesTotal / $invoiceCount) : 0;

        $kpis = [
            ['key' => 'bookings', 'label' => 'Booking', 'value' => $bookingsCount, 'formattedValue' => number_format($bookingsCount, 0, ',', '.'), 'deltaPercent' => $bkDelta, 'trend' => $bkTrend, 'comparisonLabel' => '30 hari terakhir vs sebelumnya'],
            ['key' => 'total_sales', 'label' => 'Total Nilai Penjualan', 'value' => $canReadSales ? $salesTotal : 0, 'formattedValue' => $canReadSales ? 'Rp ' . number_format($salesTotal, 0, ',', '.') : 'Terkunci (RBAC)', 'deltaPercent' => $slDelta, 'trend' => $slTrend, 'comparisonLabel' => '30 hari terakhir vs sebelumnya', 'restricted' => ! $canReadSales],
            ['key' => 'new_clients', 'label' => 'Klien Terdaftar', 'value' => $newClientsCount, 'formattedValue' => number_format($newClientsCount, 0, ',', '.'), 'deltaPercent' => $clDelta, 'trend' => $clTrend, 'comparisonLabel' => '30 hari terakhir vs sebelumnya'],
            ['key' => 'rebook_rate', 'label' => 'Tingkat Booking Ulang', 'value' => $rebookRate, 'formattedValue' => number_format($rebookRate, 1, ',', '.') . '%', 'deltaPercent' => $rebookRate, 'trend' => $rebookRate >= 50 ? 'UP' : 'FLAT', 'comparisonLabel' => 'Klien dengan >= 2 kunjungan'],
            ['key' => 'retention', 'label' => 'Retensi & Keterlibatan Klien', 'value' => $retentionRate, 'formattedValue' => number_format($retentionRate, 1, ',', '.') . '%', 'deltaPercent' => $retentionRate, 'trend' => $retentionRate >= 50 ? 'UP' : 'FLAT', 'comparisonLabel' => 'Klien aktif bertransaksi/booking'],
            ['key' => 'avg_sale', 'label' => 'Rata-rata Nilai Penjualan', 'value' => $avgSaleVal, 'formattedValue' => $canReadSales ? 'Rp ' . number_format($avgSaleVal, 0, ',', '.') : 'Terkunci (RBAC)', 'deltaPercent' => $slDelta, 'trend' => $slTrend, 'comparisonLabel' => 'Per invoice terbit', 'restricted' => ! $canReadSales],
        ];

        $catColors = ['#0F766E', '#2563EB', '#D97706', '#DC2626', '#7C3AED'];
        $catRows = DB::table('appointments as a')
            ->join('services as s', 's.id', '=', 'a.service_id')
            ->leftJoin('service_categories as sc', 'sc.id', '=', 's.category_id')
            ->where('a.tenant_id', $ctx['tenantId'])
            ->whereNull('a.deleted_at')
            ->when($locationId, fn ($q) => $q->where('a.location_id', $locationId))
            ->select(DB::raw('COALESCE(sc.name, s.name) as category'), DB::raw('COUNT(*) as count'))
            ->groupBy(DB::raw('COALESCE(sc.name, s.name)'))
            ->orderByDesc('count')
            ->limit(5)
            ->get()
            ->values()
            ->map(fn ($r, $idx) => [
                'category' => $r->category,
                'count' => (int) $r->count,
                'color' => $catColors[$idx % count($catColors)],
            ]);

        $segColors = ['#0F766E', '#2563EB', '#64748B', '#CBD5E1'];
        $segRows = $canReadSales
            ? DB::table('sales_invoices as si')
                ->join('customers as c', 'c.id', '=', 'si.customer_id')
                ->leftJoin('customer_groups as cg', 'cg.id', '=', 'c.customer_group_id')
                ->where('si.tenant_id', $ctx['tenantId'])
                ->whereNull('si.deleted_at')
                ->when($locationId, fn ($q) => $q->where('si.location_id', $locationId))
                ->select(DB::raw('COALESCE(cg.reporting_segment, \'STANDARD\') as segment'), DB::raw('SUM(si.total_amount) as amount'))
                ->groupBy(DB::raw('COALESCE(cg.reporting_segment, \'STANDARD\')'))
                ->orderByDesc('amount')
                ->get()
                ->values()
                ->map(fn ($r, $idx) => [
                    'segment' => $r->segment,
                    'amount' => (float) $r->amount,
                    'color' => $segColors[$idx % count($segColors)],
                ])
            : collect([['segment' => 'Terkunci (RBAC)', 'amount' => 0, 'color' => '#CBD5E1']]);

        $upcomingBookings = DB::table('appointments as a')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->join('services as s', 's.id', '=', 'a.service_id')
            ->leftJoin('customer_sub_accounts as csa', 'csa.id', '=', 'a.sub_account_id')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'a.staff_id')
            ->where('a.tenant_id', $ctx['tenantId'])
            ->whereNull('a.deleted_at')
            ->whereNotIn('a.status', ['CANCELLED', 'REJECTED'])
            ->when($locationId, fn ($q) => $q->where('a.location_id', $locationId))
            ->select('a.id', 'a.start_at', 'a.status', 'c.first_name', 'c.last_name', 'csa.name as patient_name', 's.name as service_name', 'sp.first_name as staff_first', 'sp.last_name as staff_last')
            ->orderBy('a.start_at')
            ->limit(8)
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'startAt' => $r->start_at,
                'status' => $r->status,
                'clientLabel' => $r->patient_name ? "{$r->first_name} {$r->last_name} ({$r->patient_name})" : trim("{$r->first_name} {$r->last_name}"),
                'serviceName' => $r->service_name,
                'staffName' => $r->staff_first ? trim("{$r->staff_first} {$r->staff_last}") : '-',
            ]);

        $recentActivities = DB::table('audit_logs as al')
            ->leftJoin('users as u', 'u.id', '=', 'al.actor_user_id')
            ->leftJoin('staff_profiles as sp', 'sp.user_id', '=', 'u.id')
            ->where('al.tenant_id', $ctx['tenantId'])
            ->select('al.id', 'al.module_key', 'al.entity_type', 'al.action', 'al.created_at', 'u.username', 'u.email', 'sp.first_name', 'sp.last_name')
            ->orderByDesc('al.created_at')
            ->limit(10)
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'actorName' => $r->first_name ? trim("{$r->first_name} {$r->last_name}") : ($r->username ?: ($r->email ?: 'System')),
                'moduleKey' => $r->module_key,
                'entityType' => $r->entity_type,
                'action' => $r->action,
                'createdAt' => $r->created_at,
            ]);

        $curWeeks = [0.0, 0.0, 0.0, 0.0];
        $prevWeeks = [0.0, 0.0, 0.0, 0.0];
        if ($canReadSales) {
            $nowRef = now();
            $weekRows = DB::table('sales_invoices')
                ->where('tenant_id', $ctx['tenantId'])
                ->when($locationId, fn ($q) => $q->where('location_id', $locationId))
                ->whereNull('deleted_at')
                ->where('issue_date', '>=', $nowRef->copy()->subDays(56))
                ->select('issue_date', 'total_amount')
                ->get();
            foreach ($weekRows as $wr) {
                $secAgo = max(0, $nowRef->timestamp - Carbon::parse($wr->issue_date)->timestamp);
                $weekIdx = (int) floor($secAgo / (7 * 86400));
                if ($weekIdx < 4) {
                    $curWeeks[3 - $weekIdx] += (float) $wr->total_amount;
                } elseif ($weekIdx < 8) {
                    $prevWeeks[7 - $weekIdx] += (float) $wr->total_amount;
                }
            }
        }

        return response()->json([
            'success' => true,
            'data' => [
                'kpis' => $kpis,
                'salesComparison' => [
                    ['label' => 'Mgg 1', 'previous' => round($prevWeeks[0], 2), 'current' => round($curWeeks[0], 2)],
                    ['label' => 'Mgg 2', 'previous' => round($prevWeeks[1], 2), 'current' => round($curWeeks[1], 2)],
                    ['label' => 'Mgg 3', 'previous' => round($prevWeeks[2], 2), 'current' => round($curWeeks[2], 2)],
                    ['label' => 'Mgg 4', 'previous' => round($prevWeeks[3], 2), 'current' => round($curWeeks[3], 2)],
                ],
                'bookingsByCategory' => $catRows->isNotEmpty() ? $catRows : [['category' => 'Belum ada booking', 'count' => 0, 'color' => '#CBD5E1']],
                'salesByReportingGroup' => $segRows->isNotEmpty() ? $segRows : [['segment' => 'Belum ada transaksi', 'amount' => 0, 'color' => '#CBD5E1']],
                'upcomingBookings' => $upcomingBookings,
                'recentActivities' => $recentActivities,
            ],
        ]);
    }

    public function reportCatalog(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => [
                'Frequently Used' => ['Customers - Total', 'Products - Ledger', 'Products - Low stock', 'Sales - Dashboard', 'Service - Dashboard'],
                'Bookings' => ['By location', 'By status', 'By cancellation reason', 'By diagnosis, species & gender'],
                'Customers' => ['Dashboard', 'Growth', 'Credit balances', 'Satusehat integration list'],
                'Deposit' => ['Summary', 'List'],
                'Expenses' => ['Summary', 'List'],
                'Products' => ['Stock count', 'Low stock', 'Batches', 'Expiry', 'Cost', 'Prescription book', 'Psychotropic substances'],
                'Sales' => ['Dashboard', 'Net income', 'Unpaid', 'Daily reconciliation', 'Daily audit', 'SST filing'],
                'Service' => ['Dashboard', 'Subscription summary'],
                'Staff' => ['Staff list', 'Staff utilization', 'Staff leave summary'],
            ],
        ]);
    }

    public function runReport(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $reportKey = $request->query('reportKey', 'Products - Low stock');
        $locationId = $request->query('locationId');

        $rows = match ($reportKey) {
            'Products - Low stock' => DB::table('products as p')
                ->leftJoin('product_location_stocks as pls', 'pls.product_id', '=', 'p.id')
                ->where('p.tenant_id', $ctx['tenantId'])
                ->whereNull('p.deleted_at')
                ->when($locationId, fn ($q) => $q->where('pls.location_id', $locationId))
                ->select('p.sku', 'p.name', 'p.reorder_point', DB::raw('COALESCE(SUM(pls.qty_on_hand), 0) as qty_on_hand'))
                ->groupBy('p.id', 'p.sku', 'p.name', 'p.reorder_point')
                ->havingRaw('COALESCE(SUM(pls.qty_on_hand), 0) <= p.reorder_point')
                ->get(),
            'Products - Stock count', 'Products - Ledger' => DB::table('products as p')
                ->leftJoin('product_location_stocks as pls', 'pls.product_id', '=', 'p.id')
                ->where('p.tenant_id', $ctx['tenantId'])
                ->whereNull('p.deleted_at')
                ->when($locationId, fn ($q) => $q->where('pls.location_id', $locationId))
                ->select('p.sku', 'p.name', 'p.unit_name', 'p.sell_price', DB::raw('COALESCE(SUM(pls.qty_on_hand), 0) as qty_on_hand'))
                ->groupBy('p.id', 'p.sku', 'p.name', 'p.unit_name', 'p.sell_price')
                ->orderBy('p.name')
                ->get(),
            'Products - Batches', 'Products - Expiry' => DB::table('product_batches as pb')
                ->join('products as p', 'p.id', '=', 'pb.product_id')
                ->join('locations as l', 'l.id', '=', 'pb.location_id')
                ->where('pb.tenant_id', $ctx['tenantId'])
                ->when($locationId, fn ($q) => $q->where('pb.location_id', $locationId))
                ->select('p.sku', 'p.name as product_name', 'l.name as location_name', 'pb.batch_number', 'pb.expiry_date', 'pb.qty_remaining')
                ->orderBy('pb.expiry_date')
                ->get(),
            'Products - Prescription book', 'Products - Psychotropic substances' => DB::table('prescription_items as pi')
                ->join('prescription_records as pr', 'pr.id', '=', 'pi.prescription_id')
                ->join('products as p', 'p.id', '=', 'pi.product_id')
                ->where('pr.tenant_id', $ctx['tenantId'])
                ->when($locationId, fn ($q) => $q->where('pr.location_id', $locationId))
                ->when($reportKey === 'Products - Psychotropic substances', fn ($q) => $q->where('pi.is_psychotropic', true))
                ->select('pr.rx_number', 'p.name as product_name', 'pi.quantity', 'pi.is_psychotropic', 'pr.status', 'pr.signed_at')
                ->get(),
            'Sales - Unpaid' => DB::table('sales_invoices as si')
                ->join('customers as c', 'c.id', '=', 'si.customer_id')
                ->where('si.tenant_id', $ctx['tenantId'])
                ->whereNull('si.deleted_at')
                ->when($locationId, fn ($q) => $q->where('si.location_id', $locationId))
                ->whereIn('si.payment_status', ['UNPAID', 'PARTIALLY_PAID'])
                ->select('si.invoice_no', 'c.first_name', 'c.last_name', 'si.total_amount', 'si.balance_due', 'si.payment_status')
                ->get()
                ->map(fn ($r) => [
                    'invoice_no' => $r->invoice_no,
                    'customer_name' => trim("{$r->first_name} {$r->last_name}"),
                    'total_amount' => $r->total_amount,
                    'balance_due' => $r->balance_due,
                    'payment_status' => $r->payment_status,
                ]),
            'Sales - Dashboard', 'Sales - Net income', 'Sales - Daily reconciliation', 'Sales - Daily audit', 'Sales - SST filing' => DB::table('sales_invoices as si')
                ->join('locations as l', 'l.id', '=', 'si.location_id')
                ->where('si.tenant_id', $ctx['tenantId'])
                ->whereNull('si.deleted_at')
                ->when($locationId, fn ($q) => $q->where('si.location_id', $locationId))
                ->select('l.name as location_name', 'si.payment_status', DB::raw('COUNT(*) as invoice_count'), DB::raw('SUM(si.total_amount) as total_sales'), DB::raw('SUM(si.paid_amount) as total_paid'))
                ->groupBy('l.name', 'si.payment_status')
                ->get(),
            'Customers - Total', 'Customers - Dashboard', 'Customers - Growth' => DB::table('customers as c')
                ->leftJoin('customer_groups as cg', 'cg.id', '=', 'c.customer_group_id')
                ->where('c.tenant_id', $ctx['tenantId'])
                ->whereNull('c.deleted_at')
                ->when($locationId, fn ($q) => $q->where('c.branch_location_id', $locationId))
                ->select('c.record_number', 'c.first_name', 'c.last_name', 'cg.name as group_name', 'c.status', 'c.joined_at')
                ->get()
                ->map(fn ($r) => [
                    'record_number' => $r->record_number,
                    'customer_name' => trim("{$r->first_name} {$r->last_name}"),
                    'group_name' => $r->group_name ?? 'Standard',
                    'status' => $r->status,
                    'joined_at' => $r->joined_at,
                ]),
            'Customers - Satusehat integration list' => DB::table('customer_sub_accounts as csa')
                ->join('customers as c', 'c.id', '=', 'csa.customer_id')
                ->where('csa.tenant_id', $ctx['tenantId'])
                ->whereNull('csa.deleted_at')
                ->select('csa.sub_account_code', 'csa.name as patient_name', 'c.first_name', 'c.last_name', 'csa.satusehat_ihs_id')
                ->get()
                ->map(fn ($r) => [
                    'sub_account_code' => $r->sub_account_code,
                    'patient_name' => $r->patient_name,
                    'owner_name' => trim("{$r->first_name} {$r->last_name}"),
                    'satusehat_ihs_id' => $r->satusehat_ihs_id ?: 'BELUM SYNC',
                ]),
            'Customers - Credit balances', 'Deposit - Summary', 'Deposit - List' => DB::table('customer_credit_balances as ccb')
                ->join('customers as c', 'c.id', '=', 'ccb.customer_id')
                ->where('ccb.tenant_id', $ctx['tenantId'])
                ->select('c.record_number', 'c.first_name', 'c.last_name', 'ccb.balance_amount')
                ->get()
                ->map(fn ($r) => [
                    'record_number' => $r->record_number,
                    'customer_name' => trim("{$r->first_name} {$r->last_name}"),
                    'balance_amount' => $r->balance_amount,
                ]),
            'Expenses - Summary', 'Expenses - List' => DB::table('clinic_expenses as ce')
                ->join('locations as l', 'l.id', '=', 'ce.location_id')
                ->where('ce.tenant_id', $ctx['tenantId'])
                ->whereNull('ce.deleted_at')
                ->when($locationId, fn ($q) => $q->where('ce.location_id', $locationId))
                ->select('ce.expense_no', 'l.name as location_name', 'ce.reporting_date', 'ce.description', 'ce.amount', 'ce.status')
                ->orderByDesc('ce.reporting_date')
                ->get(),
            'Staff - Staff list', 'Staff - Staff utilization' => DB::table('staff_profiles as sp')
                ->leftJoin('locations as l', 'l.id', '=', 'sp.default_location_id')
                ->where('sp.tenant_id', $ctx['tenantId'])
                ->whereNull('sp.deleted_at')
                ->when($locationId, fn ($q) => $q->where('sp.default_location_id', $locationId))
                ->select('sp.first_name', 'sp.last_name', 'sp.job_title', 'l.name as location_name', 'sp.daily_booking_limit', 'sp.status')
                ->get()
                ->map(fn ($r) => [
                    'staff_name' => trim("{$r->first_name} {$r->last_name}"),
                    'job_title' => $r->job_title,
                    'location_name' => $r->location_name ?? '-',
                    'daily_booking_limit' => $r->daily_booking_limit,
                    'status' => $r->status,
                ]),
            'Staff - Staff leave summary' => DB::table('staff_leave_requests as lr')
                ->join('staff_profiles as sp', 'sp.id', '=', 'lr.staff_id')
                ->where('lr.tenant_id', $ctx['tenantId'])
                ->select('sp.first_name', 'sp.last_name', 'lr.leave_type', 'lr.start_date', 'lr.end_date', 'lr.total_days', 'lr.status')
                ->get()
                ->map(fn ($r) => [
                    'staff_name' => trim("{$r->first_name} {$r->last_name}"),
                    'leave_type' => $r->leave_type,
                    'start_date' => $r->start_date,
                    'end_date' => $r->end_date,
                    'total_days' => $r->total_days,
                    'status' => $r->status,
                ]),
            default => DB::table('appointments as a')
                ->join('services as s', 's.id', '=', 'a.service_id')
                ->join('locations as l', 'l.id', '=', 'a.location_id')
                ->where('a.tenant_id', $ctx['tenantId'])
                ->whereNull('a.deleted_at')
                ->when($locationId, fn ($q) => $q->where('a.location_id', $locationId))
                ->select('l.name as location_name', 's.name as service_name', 'a.status', DB::raw('COUNT(*) as total'))
                ->groupBy('l.name', 's.name', 'a.status')
                ->get(),
        };

        if (! $request->boolean('silent')) {
            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INT', 'reports', null, 'RUN_REPORT', null, ['reportKey' => $reportKey], $request);
        }
        return response()->json(['success' => true, 'data' => ['reportKey' => $reportKey, 'rows' => $rows]]);
    }

    public function sweetpewConnections(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('sweetpew_connections as sc')
            ->leftJoin('locations as l', 'l.id', '=', 'sc.location_id')
            ->where('sc.tenant_id', $ctx['tenantId'])
            ->select('sc.*', 'l.name as location_name')
            ->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeSweetpew(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'storeName' => ['required', 'string', 'max:150'],
            'locationId' => ['nullable', 'uuid'],
            'webUrl' => ['nullable', 'url'],
        ]);
        $id = (string) Str::uuid();
        DB::table('sweetpew_connections')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'location_id' => $validated['locationId'] ?? null,
            'store_name' => $validated['storeName'],
            'status' => 'CONNECTED',
            'progress_percent' => 100,
            'web_url' => $validated['webUrl'] ?? 'https://sweetpew.example.id/store',
            'last_synced_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroySweetpew(Request $request, string $connectionId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('sweetpew_connections')->where('id', $connectionId)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function bulkImports(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('bulk_import_jobs')->where('tenant_id', $ctx['tenantId'])->orderByDesc('submitted_at')->get()->map(function ($job) {
            $errors = DB::table('bulk_import_errors')->where('job_id', $job->id)->orderBy('row_number')->limit(20)->get();
            return [
                'id' => $job->id,
                'moduleKey' => $job->module_key,
                'sourceFilename' => $job->source_filename,
                'fileFormat' => $job->file_format,
                'totalRows' => (int) $job->total_rows,
                'importedCount' => (int) $job->imported_count,
                'rejectedCount' => (int) $job->rejected_count,
                'status' => $job->status,
                'submittedAt' => $job->submitted_at,
                'errors' => $errors,
            ];
        });
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeBulkImport(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'moduleKey' => ['required', 'in:SERVICE,PRODUCT,CUSTOMER'],
            'file' => ['required', 'file', 'max:5120'],
        ]);

        $file = $request->file('file');
        $filename = $file->getClientOriginalName();
        $handle = fopen($file->getRealPath(), 'r');
        $header = $handle ? fgetcsv($handle) : false;
        if (! $header) {
            return response()->json(['success' => false, 'error' => ['code' => 'EMPTY_CSV', 'message' => 'File CSV kosong atau tidak terbaca']], 422);
        }

        $header = array_map(fn ($h) => strtolower(trim((string) $h)), $header);
        $jobId = (string) Str::uuid();
        $total = 0;
        $imported = 0;
        $rejected = 0;
        $errorRows = [];

        while (($row = fgetcsv($handle)) !== false) {
            $total++;
            $assoc = [];
            foreach ($header as $idx => $colName) {
                $assoc[$colName] = isset($row[$idx]) ? trim((string) $row[$idx]) : '';
            }

            try {
                if ($validated['moduleKey'] === 'SERVICE') {
                    if (empty($assoc['name'])) throw new \RuntimeException('Kolom name wajib diisi');
                    DB::table('services')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'code' => $assoc['code'] ?: ('SVC-' . strtoupper(Str::random(5))),
                        'name' => $assoc['name'],
                        'service_type' => strtoupper($assoc['service_type'] ?: 'SERVICE'),
                        'duration_minutes' => (int) ($assoc['duration_minutes'] ?: 30),
                        'base_price' => (float) ($assoc['base_price'] ?: 0),
                        'status' => 'ACTIVE',
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                } elseif ($validated['moduleKey'] === 'PRODUCT') {
                    if (empty($assoc['sku']) || empty($assoc['name'])) throw new \RuntimeException('Kolom sku dan name wajib diisi');
                    DB::table('products')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'sku' => $assoc['sku'],
                        'name' => $assoc['name'],
                        'product_type' => 'STANDARD',
                        'unit_name' => $assoc['unit_name'] ?: 'Pcs',
                        'sell_price' => (float) ($assoc['sell_price'] ?: 0),
                        'cost_price' => (float) ($assoc['cost_price'] ?: 0),
                        'status' => 'ACTIVE',
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                } else {
                    if (empty($assoc['first_name']) || empty($assoc['last_name'])) throw new \RuntimeException('Kolom first_name dan last_name wajib diisi');
                    DB::table('customers')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'record_number' => 'ASSYA-' . strtoupper(Str::random(6)),
                        'customer_type' => 'INDIVIDUAL',
                        'first_name' => $assoc['first_name'],
                        'last_name' => $assoc['last_name'],
                        'status' => 'ACTIVE',
                        'created_by' => $ctx['userId'],
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
                $imported++;
            } catch (\Throwable $e) {
                $rejected++;
                $errorRows[] = [
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'job_id' => $jobId,
                    'row_number' => $total + 1,
                    'error_message' => $e->getMessage(),
                    'raw_row_json' => json_encode($assoc),
                ];
            }
        }
        fclose($handle);

        $status = $rejected === 0 ? 'COMPLETED' : ($imported > 0 ? 'COMPLETED_WITH_ERRORS' : 'FAILED');
        DB::table('bulk_import_jobs')->insert([
            'id' => $jobId,
            'tenant_id' => $ctx['tenantId'],
            'module_key' => $validated['moduleKey'],
            'source_filename' => $filename,
            'file_format' => 'CSV',
            'total_rows' => $total,
            'imported_count' => $imported,
            'rejected_count' => $rejected,
            'status' => $status,
            'submitted_by' => $ctx['userId'],
            'submitted_at' => now(),
            'completed_at' => now(),
        ]);
        if (! empty($errorRows)) {
            DB::table('bulk_import_errors')->insert($errorRows);
        }

        return response()->json([
            'success' => true,
            'data' => ['jobId' => $jobId, 'totalRows' => $total, 'importedCount' => $imported, 'rejectedCount' => $rejected, 'status' => $status],
        ], 201);
    }

    public function runDueReminders(Request $request, ReminderAutomationService $automation): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $summary = $automation->runDue($ctx['tenantId']);

        return response()->json(['success' => true, 'data' => $summary]);
    }

    public function satusehatConfig(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $cfg = DB::table('satusehat_configs')->where('tenant_id', $ctx['tenantId'])->first();

        return response()->json([
            'success' => true,
            'data' => [
                'environment' => $cfg->environment ?? 'SIMULATION',
                'organizationId' => $cfg->organization_id ?? '',
                'authBaseUrl' => $cfg->auth_base_url ?? 'https://api-satusehat-stg.dto.kemkes.go.id/oauth2/v1',
                'fhirBaseUrl' => $cfg->fhir_base_url ?? 'https://api-satusehat-stg.dto.kemkes.go.id/fhir-r4/v1',
                'isActive' => (bool) ($cfg->is_active ?? false),
                'hasCredentials' => ! empty($cfg?->client_id_encrypted) && ! empty($cfg?->client_secret_encrypted),
                'tokenExpiresAt' => $cfg?->token_expires_at,
            ],
        ]);
    }

    public function updateSatusehatConfig(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'environment' => ['required', 'in:SIMULATION,STAGING,PRODUCTION'],
            'organizationId' => ['nullable', 'string', 'max:120'],
            'authBaseUrl' => ['required', 'url', 'max:255'],
            'fhirBaseUrl' => ['required', 'url', 'max:255'],
            'clientId' => ['nullable', 'string', 'max:255'],
            'clientSecret' => ['nullable', 'string', 'max:255'],
            'isActive' => ['required', 'boolean'],
        ]);

        $existing = DB::table('satusehat_configs')->where('tenant_id', $ctx['tenantId'])->first();
        $clientIdEnc = ! empty($validated['clientId'])
            ? encrypt($validated['clientId'])
            : ($existing?->client_id_encrypted);
        $clientSecretEnc = ! empty($validated['clientSecret'])
            ? encrypt($validated['clientSecret'])
            : ($existing?->client_secret_encrypted);

        DB::table('satusehat_configs')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId']],
            [
                'id' => $existing->id ?? (string) Str::uuid(),
                'environment' => $validated['environment'],
                'organization_id' => $validated['organizationId'] ?: null,
                'auth_base_url' => rtrim($validated['authBaseUrl'], '/'),
                'fhir_base_url' => rtrim($validated['fhirBaseUrl'], '/'),
                'client_id_encrypted' => $clientIdEnc,
                'client_secret_encrypted' => $clientSecretEnc,
                'access_token_encrypted' => ! empty($validated['clientId']) ? null : ($existing?->access_token_encrypted),
                'token_expires_at' => ! empty($validated['clientId']) ? null : ($existing?->token_expires_at),
                'is_active' => $validated['isActive'],
                'created_at' => $existing->created_at ?? now(),
                'updated_at' => now(),
            ]
        );

        return response()->json([
            'success' => true,
            'data' => [
                'environment' => $validated['environment'],
                'isActive' => $validated['isActive'],
                'hasCredentials' => ! empty($clientIdEnc) && ! empty($clientSecretEnc),
            ],
        ]);
    }

    public function satusehatLogs(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('satusehat_sync_logs')->where('tenant_id', $ctx['tenantId'])->orderByDesc('created_at')->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function syncSatusehat(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'subAccountId' => ['required', 'uuid'],
            'resourceType' => ['required', 'in:PATIENT,PRACTITIONER,ENCOUNTER,CONDITION'],
        ]);

        $sub = DB::table('customer_sub_accounts as sa')
            ->join('customers as c', 'c.id', '=', 'sa.customer_id')
            ->where('sa.id', $validated['subAccountId'])
            ->where('sa.tenant_id', $ctx['tenantId'])
            ->select('sa.*', 'c.first_name as owner_first', 'c.last_name as owner_last')
            ->firstOrFail();

        $cfg = DB::table('satusehat_configs')->where('tenant_id', $ctx['tenantId'])->first();
        $useLiveFhir = $cfg && $cfg->is_active && $cfg->environment !== 'SIMULATION'
            && ! empty($cfg->client_id_encrypted) && ! empty($cfg->client_secret_encrypted);

        $logId = (string) Str::uuid();
        if (! $useLiveFhir) {
            $ihsId = $sub->satusehat_ihs_id ?: ('IHS-' . random_int(1000000, 9999999));
            DB::table('customer_sub_accounts')->where('id', $sub->id)->update(['satusehat_ihs_id' => $ihsId, 'updated_at' => now()]);
            DB::table('satusehat_sync_logs')->insert([
                'id' => $logId,
                'tenant_id' => $ctx['tenantId'],
                'resource_type' => $validated['resourceType'],
                'local_entity_id' => $sub->id,
                'ihs_resource_id' => $ihsId,
                'status' => 'SYNCED',
                'error_detail' => 'MODE_SIMULASI',
                'synced_at' => now(),
                'created_at' => now(),
            ]);

            return response()->json(['success' => true, 'data' => ['id' => $logId, 'ihsResourceId' => $ihsId, 'status' => 'SYNCED', 'mode' => 'SIMULATION']], 201);
        }

        try {
            $token = $this->resolveSatusehatToken($cfg);
            $fhirMap = [
                'PATIENT' => 'Patient',
                'PRACTITIONER' => 'Practitioner',
                'ENCOUNTER' => 'Encounter',
                'CONDITION' => 'Condition',
            ];
            $resourcePath = $fhirMap[$validated['resourceType']] ?? 'Patient';
            $fhirBody = [
                'resourceType' => $resourcePath,
                'meta' => ['profile' => ["https://fhir.kemkes.go.id/r4/StructureDefinition/{$resourcePath}"]],
                'active' => true,
                'identifier' => [
                    [
                        'use' => 'official',
                        'system' => 'https://fhir.kemkes.go.id/id/pasien-veteriner',
                        'value' => $sub->sub_account_code,
                    ],
                ],
                'name' => [['text' => $sub->name . ' (' . trim("{$sub->owner_first} {$sub->owner_last}") . ')']],
                'managingOrganization' => $cfg->organization_id ? ['reference' => 'Organization/' . $cfg->organization_id] : null,
            ];

            $fhirRes = Http::timeout(15)->withToken($token)->post(rtrim($cfg->fhir_base_url, '/') . '/' . $resourcePath, array_filter($fhirBody));
            if (! $fhirRes->successful()) {
                $detail = "FHIR HTTP {$fhirRes->status()}: " . mb_substr($fhirRes->body(), 0, 240);
                DB::table('satusehat_sync_logs')->insert([
                    'id' => $logId,
                    'tenant_id' => $ctx['tenantId'],
                    'resource_type' => $validated['resourceType'],
                    'local_entity_id' => $sub->id,
                    'ihs_resource_id' => $sub->satusehat_ihs_id,
                    'status' => 'FAILED',
                    'error_detail' => $detail,
                    'created_at' => now(),
                ]);

                return response()->json(['success' => false, 'error' => ['code' => 'SATUSEHAT_FHIR_ERROR', 'message' => $detail], 'data' => ['id' => $logId, 'status' => 'FAILED']], 502);
            }

            $ihsId = (string) ($fhirRes->json('id') ?: ($sub->satusehat_ihs_id ?: ('IHS-' . random_int(1000000, 9999999))));
            DB::table('customer_sub_accounts')->where('id', $sub->id)->update(['satusehat_ihs_id' => $ihsId, 'updated_at' => now()]);
            DB::table('satusehat_sync_logs')->insert([
                'id' => $logId,
                'tenant_id' => $ctx['tenantId'],
                'resource_type' => $validated['resourceType'],
                'local_entity_id' => $sub->id,
                'ihs_resource_id' => $ihsId,
                'status' => 'SYNCED',
                'synced_at' => now(),
                'created_at' => now(),
            ]);

            return response()->json(['success' => true, 'data' => ['id' => $logId, 'ihsResourceId' => $ihsId, 'status' => 'SYNCED', 'mode' => $cfg->environment]], 201);
        } catch (\Throwable $e) {
            DB::table('satusehat_sync_logs')->insert([
                'id' => $logId,
                'tenant_id' => $ctx['tenantId'],
                'resource_type' => $validated['resourceType'],
                'local_entity_id' => $sub->id,
                'ihs_resource_id' => $sub->satusehat_ihs_id,
                'status' => 'FAILED',
                'error_detail' => $e->getMessage(),
                'created_at' => now(),
            ]);

            return response()->json(['success' => false, 'error' => ['code' => 'SATUSEHAT_AUTH_ERROR', 'message' => $e->getMessage()], 'data' => ['id' => $logId, 'status' => 'FAILED']], 502);
        }
    }

    /**
     * Obtain or reuse a cached SATUSEHAT OAuth2 access token via client_credentials grant.
     */
    private function resolveSatusehatToken(object $cfg): string
    {
        if (! empty($cfg->access_token_encrypted) && ! empty($cfg->token_expires_at) && Carbon::parse($cfg->token_expires_at)->gt(now()->addMinutes(2))) {
            return (string) decrypt($cfg->access_token_encrypted);
        }

        $clientId = (string) decrypt($cfg->client_id_encrypted);
        $clientSecret = (string) decrypt($cfg->client_secret_encrypted);
        $tokenUrl = rtrim($cfg->auth_base_url, '/') . '/accesstoken?grant_type=client_credentials';

        $res = Http::asForm()->timeout(15)->post($tokenUrl, [
            'client_id' => $clientId,
            'client_secret' => $clientSecret,
        ]);

        if (! $res->successful() || empty($res->json('access_token'))) {
            throw new \RuntimeException("OAuth2 SATUSEHAT gagal (HTTP {$res->status()}): " . mb_substr($res->body(), 0, 200));
        }

        $token = (string) $res->json('access_token');
        $expiresIn = max(60, (int) ($res->json('expires_in') ?? 3600));
        DB::table('satusehat_configs')->where('id', $cfg->id)->update([
            'access_token_encrypted' => encrypt($token),
            'token_expires_at' => now()->addSeconds($expiresIn),
            'updated_at' => now(),
        ]);

        return $token;
    }

    public function mediaStorageConfig(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $cfg = DB::table('media_storage_configs')->where('tenant_id', $ctx['tenantId'])->first();

        return response()->json([
            'success' => true,
            'data' => [
                'driver' => $cfg->driver ?? 'PUBLIC_LOCAL',
                'endpointUrl' => $cfg->endpoint_url ?? '',
                'region' => $cfg->region ?? 'auto',
                'bucketName' => $cfg->bucket_name ?? '',
                'publicBaseUrl' => $cfg->public_base_url ?? '',
                'pathPrefix' => $cfg->path_prefix ?? 'assya-media',
                'isActive' => (bool) ($cfg->is_active ?? false),
                'hasCredentials' => ! empty($cfg?->access_key_encrypted) && ! empty($cfg?->secret_key_encrypted),
            ],
        ]);
    }

    public function updateMediaStorageConfig(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'driver' => ['required', 'in:PUBLIC_LOCAL,S3_COMPATIBLE'],
            'endpointUrl' => ['nullable', 'url', 'max:255'],
            'region' => ['nullable', 'string', 'max:60'],
            'bucketName' => ['nullable', 'string', 'max:120'],
            'publicBaseUrl' => ['nullable', 'url', 'max:255'],
            'pathPrefix' => ['nullable', 'string', 'max:100'],
            'accessKey' => ['nullable', 'string', 'max:255'],
            'secretKey' => ['nullable', 'string', 'max:255'],
            'isActive' => ['required', 'boolean'],
        ]);

        $existing = DB::table('media_storage_configs')->where('tenant_id', $ctx['tenantId'])->first();
        $accessEnc = ! empty($validated['accessKey'])
            ? encrypt($validated['accessKey'])
            : ($existing?->access_key_encrypted);
        $secretEnc = ! empty($validated['secretKey'])
            ? encrypt($validated['secretKey'])
            : ($existing?->secret_key_encrypted);

        DB::table('media_storage_configs')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId']],
            [
                'id' => $existing->id ?? (string) Str::uuid(),
                'driver' => $validated['driver'],
                'endpoint_url' => ! empty($validated['endpointUrl']) ? rtrim($validated['endpointUrl'], '/') : null,
                'region' => $validated['region'] ?: 'auto',
                'bucket_name' => $validated['bucketName'] ?: null,
                'public_base_url' => ! empty($validated['publicBaseUrl']) ? rtrim($validated['publicBaseUrl'], '/') : null,
                'path_prefix' => trim((string) ($validated['pathPrefix'] ?? 'assya-media'), '/') ?: 'assya-media',
                'access_key_encrypted' => $accessEnc,
                'secret_key_encrypted' => $secretEnc,
                'is_active' => $validated['isActive'],
                'created_at' => $existing->created_at ?? now(),
                'updated_at' => now(),
            ]
        );

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INT', 'media_storage_configs', $ctx['tenantId'], 'STORAGE_CONFIGURED', null, [
            'driver' => $validated['driver'],
            'bucketName' => $validated['bucketName'] ?? null,
            'isActive' => $validated['isActive'],
        ], $request);

        return response()->json([
            'success' => true,
            'data' => [
                'driver' => $validated['driver'],
                'isActive' => $validated['isActive'],
                'hasCredentials' => ! empty($accessEnc) && ! empty($secretEnc),
            ],
        ]);
    }

    public function aiFormatterConfig(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $cfg = DB::table('ai_provider_configs')->where('tenant_id', $ctx['tenantId'])->first();

        return response()->json([
            'success' => true,
            'data' => [
                'provider' => $cfg->provider ?? 'GERAIKITA',
                'baseUrl' => $cfg->base_url ?? 'https://ai.geraikita.com/v1',
                'modelId' => $cfg->model_id ?? 'gemini-3.8-flash-token',
                'greetingText' => $cfg->greeting_text ?? AiReportFormatterService::DEFAULT_GREETING,
                'closingText' => $cfg->closing_text ?? AiReportFormatterService::DEFAULT_CLOSING,
                'isActive' => (bool) ($cfg->is_active ?? false),
                'hasApiKey' => ! empty($cfg?->api_key_encrypted),
            ],
        ]);
    }

    public function updateAiFormatterConfig(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'provider' => ['required', 'in:GERAIKITA,OPENAI_COMPATIBLE'],
            'baseUrl' => ['required', 'url', 'max:255'],
            'modelId' => ['required', 'string', 'max:100'],
            'apiKey' => ['nullable', 'string', 'max:500'],
            'greetingText' => ['nullable', 'string', 'max:255'],
            'closingText' => ['nullable', 'string', 'max:255'],
            'isActive' => ['required', 'boolean'],
        ]);

        $existing = DB::table('ai_provider_configs')->where('tenant_id', $ctx['tenantId'])->first();
        $apiKeyEnc = ! empty($validated['apiKey'])
            ? encrypt(trim($validated['apiKey']))
            : ($existing?->api_key_encrypted);

        DB::table('ai_provider_configs')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId']],
            [
                'id' => $existing->id ?? (string) Str::uuid(),
                'provider' => $validated['provider'],
                'base_url' => rtrim($validated['baseUrl'], '/'),
                'api_key_encrypted' => $apiKeyEnc,
                'model_id' => trim($validated['modelId']),
                'greeting_text' => trim((string) ($validated['greetingText'] ?? '')) ?: AiReportFormatterService::DEFAULT_GREETING,
                'closing_text' => trim((string) ($validated['closingText'] ?? '')) ?: AiReportFormatterService::DEFAULT_CLOSING,
                'is_active' => $validated['isActive'],
                'created_at' => $existing->created_at ?? now(),
                'updated_at' => now(),
            ]
        );

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'INT', 'ai_provider_configs', $ctx['tenantId'], 'AI_FORMATTER_CONFIGURED', null, [
            'provider' => $validated['provider'],
            'modelId' => trim($validated['modelId']),
            'isActive' => $validated['isActive'],
        ], $request);

        return response()->json([
            'success' => true,
            'data' => [
                'provider' => $validated['provider'],
                'baseUrl' => rtrim($validated['baseUrl'], '/'),
                'modelId' => trim($validated['modelId']),
                'greetingText' => trim((string) ($validated['greetingText'] ?? '')) ?: AiReportFormatterService::DEFAULT_GREETING,
                'closingText' => trim((string) ($validated['closingText'] ?? '')) ?: AiReportFormatterService::DEFAULT_CLOSING,
                'isActive' => $validated['isActive'],
                'hasApiKey' => ! empty($apiKeyEnc),
            ],
        ]);
    }

    public function aiFormatterModels(Request $request, AiReportFormatterService $ai): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $cfg = DB::table('ai_provider_configs')->where('tenant_id', $ctx['tenantId'])->first();
        if (! $cfg || empty($cfg->api_key_encrypted)) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'AI_KEY_MISSING', 'message' => 'Simpan API Key Geraikita terlebih dahulu sebelum memuat daftar model aktif.'],
            ], 422);
        }

        try {
            $models = $ai->fetchAvailableModels((string) ($cfg->base_url ?: 'https://ai.geraikita.com/v1'), (string) decrypt($cfg->api_key_encrypted));
            return response()->json(['success' => true, 'data' => $models]);
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'AI_MODELS_FETCH_FAILED', 'message' => $e->getMessage()],
            ], 502);
        }
    }

    public function testAiFormatter(Request $request, AiReportFormatterService $ai): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'modelId' => ['nullable', 'string', 'max:100'],
            'petName' => ['nullable', 'string', 'max:80'],
            'species' => ['nullable', 'string', 'max:60'],
            'serviceName' => ['nullable', 'string', 'max:120'],
            'rawNote' => ['required', 'string', 'max:3000'],
        ]);

        $vitals = $ai->extractVitalsFromText($validated['rawNote']);

        try {
            $result = $ai->formatReport($ctx['tenantId'], [
                'petName' => ($validated['petName'] ?? null) ?: 'Ming',
                'species' => ($validated['species'] ?? null) ?: 'kucing',
                'serviceName' => ($validated['serviceName'] ?? null) ?: 'pemeriksaan grooming dan kontrol',
                'temperatureC' => $vitals['temperatureC'],
                'weightKg' => $vitals['weightKg'],
                'rawNote' => $validated['rawNote'],
            ], ($validated['modelId'] ?? null) ?: null, true);

            return response()->json(['success' => true, 'data' => $result]);
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'AI_TEST_FAILED', 'message' => $e->getMessage()],
            ], 502);
        }
    }

    public function uploadMedia(Request $request, MediaStorageService $storage): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'file' => ['required', 'file', 'max:10240'],
            'entityType' => ['nullable', 'string', 'max:60'],
            'entityId' => ['nullable', 'uuid'],
        ]);

        try {
            $stored = $storage->storeUploadedFile($request->file('file'), $ctx['tenantId'], 'uploads');
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'MEDIA_UPLOAD_FAILED', 'message' => $e->getMessage()],
            ], 502);
        }

        $url = $stored['url'];
        $path = $stored['path'];

        if (($validated['entityType'] ?? '') === 'customer_sub_account' && ! empty($validated['entityId'])) {
            DB::table('customer_sub_accounts')->where('id', $validated['entityId'])->where('tenant_id', $ctx['tenantId'])->update(['photo_url' => $url, 'updated_at' => now()]);
        } elseif (($validated['entityType'] ?? '') === 'clinic_expense' && ! empty($validated['entityId'])) {
            DB::table('clinic_expenses')->where('id', $validated['entityId'])->where('tenant_id', $ctx['tenantId'])->update(['receipt_url' => $url, 'updated_at' => now()]);
        }

        return response()->json([
            'success' => true,
            'data' => [
                'url' => $url,
                'path' => $path,
                'driver' => $stored['driver'],
                'mimeType' => $stored['mimeType'],
                'sizeBytes' => $stored['sizeBytes'],
            ],
        ], 201);
    }

    // --- SYSTEM ANNOUNCEMENTS & QUICK LEARNING ---
    public function announcements(): JsonResponse
    {
        $rows = DB::table('system_announcements')
            ->where('is_active', true)
            ->orderByDesc('published_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'category' => $r->category,
                'title' => $r->title,
                'summary' => $r->summary,
                'articleUrl' => $r->article_url,
                'publishedAt' => (string) $r->published_at,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeAnnouncement(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'category' => ['required', 'in:NEW_FEATURE,IMPROVEMENT,MAINTENANCE,NOTICE'],
            'title' => ['required', 'string', 'max:200'],
            'summary' => ['required', 'string'],
            'articleUrl' => ['nullable', 'string', 'max:255'],
        ]);
        $id = (string) Str::uuid();
        DB::table('system_announcements')->insert([
            'id' => $id,
            'category' => $validated['category'],
            'title' => $validated['title'],
            'summary' => $validated['summary'],
            'article_url' => $validated['articleUrl'] ?? null,
            'published_at' => now(),
            'is_active' => true,
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyAnnouncement(string $announcementId): JsonResponse
    {
        DB::table('system_announcements')->where('id', $announcementId)->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function quickLearning(): JsonResponse
    {
        $rows = DB::table('quick_learning_items')
            ->where('is_active', true)
            ->orderBy('sort_order')
            ->orderBy('title')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'categoryName' => $r->category_name,
                'title' => $r->title,
                'summary' => $r->summary,
                'mediaType' => $r->media_type,
                'contentUrl' => $r->content_url,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeQuickLearning(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'categoryName' => ['required', 'string', 'max:100'],
            'title' => ['required', 'string', 'max:200'],
            'summary' => ['nullable', 'string'],
            'mediaType' => ['required', 'in:GUIDE,VIDEO,ARTICLE,LIVE_MODULE'],
            'contentUrl' => ['required', 'string', 'max:255'],
        ]);
        $id = (string) Str::uuid();
        DB::table('quick_learning_items')->insert([
            'id' => $id,
            'category_name' => $validated['categoryName'],
            'title' => $validated['title'],
            'summary' => $validated['summary'] ?? null,
            'media_type' => $validated['mediaType'],
            'content_url' => $validated['contentUrl'],
            'sort_order' => 0,
            'is_active' => true,
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyQuickLearning(string $itemId): JsonResponse
    {
        DB::table('quick_learning_items')->where('id', $itemId)->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    /**
     * Export a sanitized, checksummed JSON backup bundle scoped to the current tenant.
     */
    public function exportTenantBackup(Request $request)
    {
        $ctx = $request->attributes->get('authContext');
        $tenantId = $ctx['tenantId'];

        $tables = [
            'tenant' => DB::table('tenants')->where('id', $tenantId)->get(),
            'locations' => DB::table('locations')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'facilities' => DB::table('facilities')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'services' => DB::table('services')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'staff_profiles' => DB::table('staff_profiles')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'customers' => DB::table('customers')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'customer_sub_accounts' => DB::table('customer_sub_accounts')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'products' => DB::table('products')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'product_batches' => DB::table('product_batches')->where('tenant_id', $tenantId)->get(),
            'appointments' => DB::table('appointments')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'sales_invoices' => DB::table('sales_invoices')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
            'payments' => DB::table('payments')->where('tenant_id', $tenantId)->get(),
            'message_templates' => DB::table('message_templates')->where('tenant_id', $tenantId)->whereNull('deleted_at')->get(),
        ];

        $counts = [];
        foreach ($tables as $name => $collection) {
            $counts[$name] = $collection->count();
        }

        $dataJson = json_encode($tables, JSON_UNESCAPED_UNICODE);
        $checksum = hash('sha256', (string) $dataJson);

        AuditLogger::record($tenantId, $ctx['userId'], 'IAM', 'system_backups', $tenantId, 'BACKUP_EXPORTED', null, ['counts' => $counts, 'sha256' => $checksum], $request);

        $bundle = [
            'schemaVersion' => 'assya-erp-backup-v1',
            'tenantId' => $tenantId,
            'generatedAt' => now()->toIso8601String(),
            'sha256Checksum' => $checksum,
            'recordCounts' => $counts,
            'tables' => $tables,
        ];

        return response(json_encode($bundle, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), 200, [
            'Content-Type' => 'application/json; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="assya-backup-' . now()->format('Ymd-His') . '.json"',
        ]);
    }

    public function notifications(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('notifications')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('recipient_user_id', $ctx['userId'])
            ->orderByDesc('created_at')
            ->limit(25)
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'title' => $r->title,
                'body' => $r->body,
                'linkPath' => $r->link_path,
                'isRead' => (bool) $r->is_read,
                'createdAt' => (string) $r->created_at,
            ]);

        $unreadCount = DB::table('notifications')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('recipient_user_id', $ctx['userId'])
            ->where('is_read', false)
            ->count();

        return response()->json([
            'success' => true,
            'data' => [
                'unreadCount' => $unreadCount,
                'items' => $rows,
            ],
        ]);
    }

    public function markNotificationRead(Request $request, string $notificationId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('notifications')
            ->where('id', $notificationId)
            ->where('tenant_id', $ctx['tenantId'])
            ->where('recipient_user_id', $ctx['userId'])
            ->update(['is_read' => true]);

        return response()->json(['success' => true, 'data' => ['isRead' => true]]);
    }

    public function markAllNotificationsRead(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('notifications')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('recipient_user_id', $ctx['userId'])
            ->where('is_read', false)
            ->update(['is_read' => true]);

        return response()->json(['success' => true, 'data' => ['cleared' => true]]);
    }
}
