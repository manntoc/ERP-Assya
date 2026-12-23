import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, Award, Building2, CreditCard, Download, ExternalLink, FileBadge, FileCheck2, Percent, Plus, Printer, ReceiptText, RotateCcw, Trash2, Upload, WalletCards, X } from 'lucide-react';
import type { ClinicBranding, CustomerItem, LocationItem, ProductItem, SalesInvoiceItem, ServiceItem } from '../types/erp';
import { ClinicLetterhead } from '../components/ClinicLetterhead';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';
import { convertToProductBaseQty, formatProductOptionLabel, formatStockQty, getCompatibleUnits, isProductOutOfStock } from '../utils/unitConversion';

interface FinancePosViewProps {
  invoices: SalesInvoiceItem[];
  customers: CustomerItem[];
  services: ServiceItem[];
  products: ProductItem[];
  locations: LocationItem[];
  liveConnected: boolean;
  clinicBranding?: ClinicBranding;
  quickAction?: 'CREATE_INVOICE' | null;
  onClearQuickAction?: () => void;
  onRefresh: () => Promise<void>;
  onCreateInvoice: (payload: { customerId: string; subAccountId?: string | null; discountId?: string | null; taxRateId?: string | null; staffId?: string | null; notes?: string; items: Array<{ itemKind: 'SERVICE' | 'PRODUCT'; itemRefId: string; quantity: number; usageUnit?: string }> }) => Promise<void>;
  onDeleteInvoice: (invoiceId: string) => Promise<void>;
  onPayInvoice: (invoiceId: string, method: string, amount: number) => void;
}

type FinTab = 'invoices' | 'quotations' | 'creditNotes' | 'refunds' | 'expenses' | 'commissions' | 'accounting' | 'taxes';
type ExpenseStatus = 'CURRENT' | 'PENDING_APPROVAL' | 'PENDING_PAYMENT' | 'COMPLETED' | 'RECURRING';

interface QuoteRow { id: string; quotationNo: string; customerName: string; issueDate: string; totalAmount: number; status: string; }
interface CnItemRow { id: string; description: string; quantity: number; amount: number; restockProduct: boolean; }
interface CnRow { id: string; credit_note_no: string; invoice_no: string; first_name: string; last_name: string; reason: string; total_amount: number; disposition: string; status: string; items?: CnItemRow[]; }
interface AccountingCompanyRow { id: string; companyName: string; taxIdNpwp: string | null; provider: string; isActive: boolean; }
interface AccountingExportRow { id: string; companyName: string; provider: string; periodStart: string; periodEnd: string; fileUrl: string | null; status: string; createdAt: string; }
interface ExpenseRow { id: string; expenseNo: string; locationName: string; reportingDate: string; amount: number; status: ExpenseStatus; description: string; receiptUrl?: string | null; }
interface TaxRow { id: string; code: string; name: string; rate_percent: number; is_inclusive: boolean; }
interface TaxMappingRow { id: string; locationName: string; targetKind: string; taxCode: string; taxName: string; ratePercent: number; priority: number; }
interface DiscountOption { id: string; code: string | null; name: string; discountType: string; discountValue: number; status: string; }
interface StaffOption { id: string; fullName: string; jobTitle?: string; }
interface CommissionRuleRow { id: string; commissionType: string; staffId: string | null; staffName: string | null; serviceId: string | null; serviceName: string | null; productId: string | null; productName: string | null; calcMode: string; rateValue: number; isActive: boolean; }
interface CommissionLedgerRow { id: string; commissionType: string; staffName: string; invoiceNo: string; amount: number; status: string; createdAt: string; }
interface RefundRow { id: string; refundNo: string; customerName: string; locationName: string; creditNoteNo: string | null; refundType: string; refundMethod: string; amount: number; refundedAt: string; notes: string | null; }

export const FinancePosView: React.FC<FinancePosViewProps> = ({
  invoices, customers, services, products, locations, liveConnected, clinicBranding, quickAction, onClearQuickAction, onRefresh, onCreateInvoice, onDeleteInvoice, onPayInvoice,
}) => {
  const [tab, setTab] = useState<FinTab>('invoices');
  const [selectedId, setSelectedId] = useState<string | null>(invoices[0]?.id ?? null);
  const [method, setMethod] = useState<'QRIS' | 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'DEPOSIT_CREDIT'>('QRIS');
  const [amountInput, setAmountInput] = useState<string>(invoices[0] ? String(invoices[0].balanceDue) : '0');

  const [modalOpen, setModalOpen] = useState(false);
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? '');
  const [itemKind, setItemKind] = useState<'SERVICE' | 'PRODUCT'>('SERVICE');
  const [itemRefId, setItemRefId] = useState(services[0]?.id ?? '');
  const [qty, setQty] = useState('1');
  const [usageUnit, setUsageUnit] = useState('');
  const [posFormError, setPosFormError] = useState<string | null>(null);
  const [cartItems, setCartItems] = useState<Array<{ itemKind: 'SERVICE' | 'PRODUCT'; itemRefId: string; name: string; unitPrice: number; quantity: number; usageUnit?: string }>>([]);
  const [discountId, setDiscountId] = useState('');
  const [taxRateId, setTaxRateId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [notes, setNotes] = useState('');
  const [discounts, setDiscounts] = useState<DiscountOption[]>([]);
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);

  const [quotations, setQuotations] = useState<QuoteRow[]>([]);
  const [creditNotes, setCreditNotes] = useState<CnRow[]>([]);
  const [cnForm, setCnForm] = useState({ invoiceId: invoices[0]?.id ?? '', reason: 'Penyesuaian tagihan', disposition: 'CUSTOMER_CREDIT', amount: 50000 });
  const [cnLineForm, setCnLineForm] = useState({ description: '', quantity: 1, amount: 50000, restockProduct: false });
  const [cnDraftItems, setCnDraftItems] = useState<Array<{ description: string; quantity: number; amount: number; restockProduct: boolean }>>([]);
  const [accountingCompanies, setAccountingCompanies] = useState<AccountingCompanyRow[]>([]);
  const [accountingExports, setAccountingExports] = useState<AccountingExportRow[]>([]);
  const [compForm, setCompForm] = useState({ companyName: '', taxIdNpwp: '', provider: 'CSV_EXPORT' });
  const [exportForm, setExportForm] = useState({ companyId: '', periodStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10), periodEnd: new Date().toISOString().slice(0, 10) });
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [refundForm, setRefundForm] = useState({ customerId: customers[0]?.id ?? '', creditNoteId: '', refundType: 'CREDIT_NOTE_REFUND', refundMethod: 'BANK_TRANSFER', amount: 50000, notes: '' });
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [expenseTab, setExpenseTab] = useState<ExpenseStatus>('CURRENT');
  const [expForm, setExpForm] = useState({ locationId: locations[0]?.id ?? '', reportingDate: new Date().toISOString().slice(0, 10), amount: 250000, status: 'CURRENT' as ExpenseStatus, description: '' });
  const [commissionRules, setCommissionRules] = useState<CommissionRuleRow[]>([]);
  const [commissionLedger, setCommissionLedger] = useState<CommissionLedgerRow[]>([]);
  const [ruleForm, setRuleForm] = useState({ commissionType: 'SERVICE_FEE', staffId: '', targetType: 'SERVICE' as 'ALL' | 'SERVICE' | 'PRODUCT', serviceId: services[0]?.id ?? '', productId: products[0]?.id ?? '', calcMode: 'PERCENTAGE', rateValue: 10 });
  const [taxes, setTaxes] = useState<TaxRow[]>([]);
  const [taxForm, setTaxForm] = useState({ code: '', name: '', ratePercent: 11 });
  const [taxMappings, setTaxMappings] = useState<TaxMappingRow[]>([]);
  const [mapForm, setMapForm] = useState({ locationId: '', targetKind: 'ALL', taxRateId: '', priority: 100 });
  const [receiptOpen, setReceiptOpen] = useState(false);

  const loadSubmodules = async () => {
    if (!liveConnected) return;
    const [qs, cns, rfds, exps, txs, tmaps, discs, stfs, crules, cledg, acomps, aexps] = await Promise.all([
      api.get<QuoteRow[]>('/quotations'),
      api.get<CnRow[]>('/credit-notes'),
      api.get<RefundRow[]>('/refunds'),
      api.get<ExpenseRow[]>('/expenses'),
      api.get<TaxRow[]>('/tax-rates'),
      api.get<TaxMappingRow[]>('/tax-mappings'),
      api.get<DiscountOption[]>('/promotions/discounts'),
      api.get<StaffOption[]>('/staff'),
      api.get<CommissionRuleRow[]>('/commissions/rules'),
      api.get<CommissionLedgerRow[]>('/commissions/ledger'),
      api.get<AccountingCompanyRow[]>('/accounting/companies'),
      api.get<AccountingExportRow[]>('/accounting/exports'),
    ]);
    setQuotations(qs);
    setCreditNotes(cns);
    setRefunds(rfds);
    setExpenses(exps);
    setTaxes(txs);
    setTaxMappings(tmaps);
    setDiscounts(discs.filter((d) => d.status === 'ACTIVE'));
    setStaffOptions(stfs);
    setCommissionRules(crules);
    setCommissionLedger(cledg);
    setAccountingCompanies(acomps);
    setAccountingExports(aexps);
  };

  useEffect(() => {
    void loadSubmodules();
  }, [liveConnected]);

  const refreshActiveFinanceSlice = async () => {
    if (!liveConnected) return;
    switch (tab) {
      case 'quotations':
        setQuotations(await api.get<QuoteRow[]>('/quotations'));
        break;
      case 'creditNotes':
        setCreditNotes(await api.get<CnRow[]>('/credit-notes'));
        break;
      case 'refunds':
        setRefunds(await api.get<RefundRow[]>('/refunds'));
        break;
      case 'expenses':
        setExpenses(await api.get<ExpenseRow[]>('/expenses'));
        break;
      case 'commissions': {
        const [crules, cledg] = await Promise.all([
          api.get<CommissionRuleRow[]>('/commissions/rules'),
          api.get<CommissionLedgerRow[]>('/commissions/ledger'),
        ]);
        setCommissionRules(crules);
        setCommissionLedger(cledg);
        break;
      }
      case 'accounting': {
        const [acomps, aexps] = await Promise.all([
          api.get<AccountingCompanyRow[]>('/accounting/companies'),
          api.get<AccountingExportRow[]>('/accounting/exports'),
        ]);
        setAccountingCompanies(acomps);
        setAccountingExports(aexps);
        break;
      }
      case 'taxes': {
        const [txs, tmaps] = await Promise.all([
          api.get<TaxRow[]>('/tax-rates'),
          api.get<TaxMappingRow[]>('/tax-mappings'),
        ]);
        setTaxes(txs);
        setTaxMappings(tmaps);
        break;
      }
      default:
        break;
    }
  };

  useRealtimePoll(() => refreshActiveFinanceSlice(), 15000, liveConnected && tab !== 'invoices');

  useEffect(() => {
    if (quickAction === 'CREATE_INVOICE') {
      setTab('invoices');
      setModalOpen(true);
      onClearQuickAction?.();
    }
  }, [quickAction]);

  const selected = invoices.find((i) => i.id === selectedId) ?? invoices[0] ?? null;

  const addCartLine = () => {
    setPosFormError(null);
    const q = Math.max(0.0001, Number(qty) || 1);
    if (itemKind === 'SERVICE') {
      const s = services.find((x) => x.id === itemRefId) ?? services[0];
      if (!s) return;
      setCartItems((prev) => [...prev, { itemKind: 'SERVICE', itemRefId: s.id, name: s.name, unitPrice: s.basePrice, quantity: q }]);
    } else {
      const p = products.find((x) => x.id === itemRefId) ?? products.find((x) => !isProductOutOfStock(x));
      if (!p) return;
      const chosenUnit = usageUnit || p.unitName;
      const effectiveQty = convertToProductBaseQty(q, chosenUnit, p.unitName);
      if (isProductOutOfStock(p)) {
        setPosFormError(`Stok produk "${p.name}" habis (0 ${p.unitName}) dan tidak dapat diambil.`);
        return;
      }
      if (p.trackInventory !== false && !p.allowBackorder && effectiveQty > p.qtyOnHand) {
        setPosFormError(`Stok "${p.name}" tidak mencukupi (tersedia: ${formatStockQty(p.qtyOnHand)} ${p.unitName}, diminta: ${formatStockQty(effectiveQty)} ${p.unitName}).`);
        return;
      }
      const displayName = chosenUnit.toLowerCase() !== p.unitName.toLowerCase() ? `${p.name} (${q} ${chosenUnit})` : p.name;
      setCartItems((prev) => [...prev, { itemKind: 'PRODUCT', itemRefId: p.id, name: displayName, unitPrice: p.sellPrice, quantity: q, usageUnit: chosenUnit }]);
    }
    setQty('1');
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPosFormError(null);
    const cust = customers.find((c) => c.id === customerId);
    const itemsToSend =
      cartItems.length > 0
        ? cartItems.map((c) => ({ itemKind: c.itemKind, itemRefId: c.itemRefId, quantity: c.quantity, ...(c.usageUnit ? { usageUnit: c.usageUnit } : {}) }))
        : [{ itemKind, itemRefId, quantity: Math.max(0.0001, Number(qty) || 1), ...(itemKind === 'PRODUCT' && usageUnit ? { usageUnit } : {}) }];
    try {
      await onCreateInvoice({ customerId, subAccountId: cust?.subAccounts[0]?.id ?? null, discountId: discountId || null, taxRateId: taxRateId || null, staffId: staffId || null, notes, items: itemsToSend });
      setCartItems([]);
      setDiscountId('');
      setTaxRateId('');
      setStaffId('');
      setModalOpen(false);
      void loadSubmodules();
    } catch (err) {
      setPosFormError(err instanceof Error ? err.message : 'Gagal menerbitkan invoice.');
    }
  };

  const filteredExpenses = expenses.filter((e) => e.status === expenseTab);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Keuangan, Penawaran, Nota Kredit &amp; Pengeluaran</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Siklus lengkap keuangan Kreloses: Penjualan/POS, Penawaran, Nota Kredit, Pengeluaran 5 Tab, &amp; Pajak.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
          {([
            ['invoices', 'Penjualan / POS', <ReceiptText className="h-3.5 w-3.5" />],
            ['quotations', 'Penawaran', <FileCheck2 className="h-3.5 w-3.5" />],
            ['creditNotes', 'Nota Kredit', <FileBadge className="h-3.5 w-3.5" />],
            ['refunds', 'Refund', <RotateCcw className="h-3.5 w-3.5" />],
            ['expenses', 'Pengeluaran', <WalletCards className="h-3.5 w-3.5" />],
            ['commissions', 'Komisi Staf', <Award className="h-3.5 w-3.5" />],
            ['accounting', 'Akuntansi', <Building2 className="h-3.5 w-3.5" />],
            ['taxes', 'Tarif Pajak', <Percent className="h-3.5 w-3.5" />],
          ] as Array<[FinTab, string, React.ReactNode]>).map(([k, lbl, icon]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={tab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              {icon} {lbl}
            </button>
          ))}
        </div>
      </div>

      {tab === 'invoices' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => { setCustomerId(customers[0]?.id ?? ''); setItemKind('SERVICE'); setItemRefId(services[0]?.id ?? ''); setModalOpen(true); }} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"><Plus className="h-4 w-4" /> Buat Invoice</button>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-7" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">No. Invoice</th><th className="px-4 py-3">Klien</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3 text-right">Sisa</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {invoices.map((inv) => (
                    <tr key={inv.id} onClick={() => { setSelectedId(inv.id); setAmountInput(String(inv.balanceDue)); }} className="cursor-pointer hover:bg-slate-50" style={selected?.id === inv.id ? { backgroundColor: 'var(--brand-primary-soft)' } : undefined}>
                      <td className="px-4 py-3 font-semibold tabular-nums text-teal-700">{inv.invoiceNo}</td>
                      <td className="px-4 py-3"><div className="font-medium">{inv.customerName}</div>{inv.patientName && <div className="text-xs text-slate-500">{inv.patientName}</div>}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs">Rp {inv.totalAmount.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs font-bold">Rp {inv.balanceDue.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-3"><StatusPill status={inv.paymentStatus} /></td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>{inv.paidAmount === 0 && <button type="button" onClick={() => void onDeleteInvoice(inv.id)} className="rounded-lg border p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="lg:col-span-5">
              {selected && (
                <div className="rounded-2xl border bg-white p-5 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
                  <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-default)' }}>
                    <span className="font-bold tabular-nums">{selected.invoiceNo}</span>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => setReceiptOpen(true)} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Printer className="h-3.5 w-3.5" /> Kwitansi</button>
                      <StatusPill status={selected.paymentStatus} />
                    </div>
                  </div>
                  <div className="flex justify-between rounded-xl bg-slate-50 p-3 text-base font-bold text-teal-800"><span>Sisa Tagihan</span><span className="tabular-nums">Rp {selected.balanceDue.toLocaleString('id-ID')}</span></div>
                  {selected.items && selected.items.length > 0 && (
                    <div className="rounded-xl border bg-slate-50/70 p-3 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-600 uppercase text-[10px]">Rincian Item ({selected.items.length})</div>
                      {selected.items.map((it) => (
                        <div key={it.id} className="flex items-center justify-between gap-2">
                          <span className="truncate text-slate-700">{it.description} &times;{it.quantity}</span>
                          <span className="shrink-0 font-semibold tabular-nums">Rp {(it.quantity * it.unitPrice).toLocaleString('id-ID')}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {selected.balanceDue > 0 && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {(['QRIS', 'CASH', 'CARD', 'BANK_TRANSFER', 'DEPOSIT_CREDIT'] as const).map((m) => (
                          <button key={m} type="button" onClick={() => setMethod(m)} className="rounded-lg border px-2 py-1.5 text-xs font-semibold" style={method === m ? { backgroundColor: 'var(--brand-primary)', color: '#FFF', borderColor: 'var(--brand-primary)' } : { borderColor: 'var(--border-default)' }}>{m === 'DEPOSIT_CREDIT' ? 'Deposit' : m.replace('_', ' ')}</button>
                        ))}
                      </div>
                      <input type="number" min={1} value={amountInput} onChange={(e) => setAmountInput(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm font-semibold tabular-nums" />
                      <button type="button" onClick={() => { const amt = Number(amountInput); if (amt > 0) onPayInvoice(selected.id, method, amt); }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white"><CreditCard className="h-4 w-4" /> Posting Pembayaran</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'quotations' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">No. Penawaran</th><th className="px-4 py-3">Klien</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {quotations.map((q) => (
                  <tr key={q.id}>
                    <td className="px-4 py-3 tabular-nums font-semibold text-teal-700">{q.quotationNo}</td>
                    <td className="px-4 py-3">{q.customerName}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs">Rp {q.totalAmount.toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3"><StatusPill status={q.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {q.status !== 'CONVERTED' && (
                        <button type="button" onClick={async () => { if (liveConnected) { await api.post(`/quotations/${q.id}/convert`); await loadSubmodules(); await onRefresh(); } }} className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white"><ArrowRightLeft className="h-3 w-3" /> Konversi ke Invoice</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/quotations', { locationId: locations[0]?.id, customerId: customerId || customers[0]?.id, items: [{ itemKind: 'SERVICE', itemRefId: services[0]?.id, quantity: 1 }] }); await loadSubmodules(); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Buat Penawaran Baru</h2>
            <select value={customerId || customers[0]?.id} onChange={(e) => setCustomerId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm">{customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}</select>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Terbitkan Penawaran</button>
          </form>
        </div>
      )}

      {tab === 'creditNotes' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">No. Nota Kredit</th><th className="px-4 py-3">Invoice</th><th className="px-4 py-3">Alasan</th><th className="px-4 py-3 text-right">Nilai</th><th className="px-4 py-3">Status</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {creditNotes.map((cn) => (
                  <tr key={cn.id}>
                    <td className="px-4 py-3 tabular-nums font-semibold text-teal-700">{cn.credit_note_no}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{cn.invoice_no}</td>
                    <td className="px-4 py-3 text-xs">
                      <div>{cn.reason}</div>
                      {cn.items && cn.items.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {cn.items.map((it) => (
                            <span key={it.id} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                              {it.description} &times;{it.quantity}{it.restockProduct ? ' [Restock]' : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs">Rp {Number(cn.total_amount).toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3"><StatusPill status={cn.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/credit-notes', { ...cnForm, invoiceId: cnForm.invoiceId || invoices[0]?.id, items: cnDraftItems }); setCnDraftItems([]); await loadSubmodules(); await onRefresh(); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Terbitkan Nota Kredit</h2>
            <select value={cnForm.invoiceId || invoices[0]?.id} onChange={(e) => setCnForm({ ...cnForm, invoiceId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">{invoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNo} ({i.customerName})</option>)}</select>
            <select value={cnForm.disposition} onChange={(e) => setCnForm({ ...cnForm, disposition: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm"><option value="CUSTOMER_CREDIT">Tambah Saldo Kredit Klien</option><option value="APPLY_TO_INVOICE">Potong Saldo Invoice</option><option value="REFUND">Refund Tunai/Transfer</option></select>
            <input type="number" min={1} value={cnForm.amount} onChange={(e) => setCnForm({ ...cnForm, amount: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input required placeholder="Alasan Penyesuaian" value={cnForm.reason} onChange={(e) => setCnForm({ ...cnForm, reason: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="rounded-xl border bg-slate-50 p-2.5 space-y-2 text-xs" style={{ borderColor: 'var(--border-default)' }}>
              <div className="font-semibold text-slate-700">Rincian Item Nota Kredit (Opsional)</div>
              <input placeholder="Deskripsi item" value={cnLineForm.description} onChange={(e) => setCnLineForm({ ...cnLineForm, description: e.target.value })} className="w-full rounded-lg border bg-white px-2 py-1.5" />
              <div className="grid grid-cols-2 gap-1.5">
                <input type="number" min={1} placeholder="Qty" value={cnLineForm.quantity} onChange={(e) => setCnLineForm({ ...cnLineForm, quantity: Number(e.target.value) })} className="rounded-lg border bg-white px-2 py-1.5" />
                <input type="number" min={1} placeholder="Nominal" value={cnLineForm.amount} onChange={(e) => setCnLineForm({ ...cnLineForm, amount: Number(e.target.value) })} className="rounded-lg border bg-white px-2 py-1.5" />
              </div>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={cnLineForm.restockProduct} onChange={(e) => setCnLineForm({ ...cnLineForm, restockProduct: e.target.checked })} /> Kembalikan ke stok gudang</label>
              <button type="button" onClick={() => { if (!cnLineForm.description) return; setCnDraftItems((p) => [...p, cnLineForm]); setCnLineForm({ ...cnLineForm, description: '' }); }} className="w-full rounded-lg border bg-white py-1 font-semibold text-teal-700 hover:bg-teal-50">+ Tambah Baris CN</button>
              {cnDraftItems.map((it, idx) => <div key={idx} className="flex justify-between rounded bg-white px-2 py-1"><span>{it.description} &times;{it.quantity}</span><button type="button" onClick={() => setCnDraftItems((p) => p.filter((_, i) => i !== idx))} className="text-rose-600">&times;</button></div>)}
            </div>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Setujui Nota Kredit</button>
          </form>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {([['CURRENT', 'Saat Ini'], ['PENDING_APPROVAL', 'Menunggu Persetujuan'], ['PENDING_PAYMENT', 'Menunggu Pembayaran'], ['COMPLETED', 'Selesai'], ['RECURRING', 'Perulangan']] as Array<[ExpenseStatus, string]>).map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => setExpenseTab(k)} className="rounded-xl border px-3 py-1.5 text-xs font-semibold" style={expenseTab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFF', borderColor: 'var(--brand-primary)' } : { backgroundColor: '#FFF', borderColor: 'var(--border-default)' }}>{lbl}</button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">No. Pengeluaran</th><th className="px-4 py-3">Keterangan</th><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3 text-right">Nominal</th><th className="px-4 py-3 text-right">Aksi</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {filteredExpenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="px-4 py-3 tabular-nums font-semibold text-teal-700">{ex.expenseNo}</td>
                      <td className="px-4 py-3 text-xs">
                        <div>{ex.description}</div>
                        {ex.receiptUrl && (
                          <a href={ex.receiptUrl} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline">
                            <ExternalLink className="h-3 w-3" /> Lihat Struk
                          </a>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs">{ex.reportingDate}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold">Rp {ex.amount.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <label className="cursor-pointer rounded-lg border px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50" title="Unggah Bukti Struk">
                            <Upload className="inline h-3 w-3 mr-1" /> Struk
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file || !liveConnected) return;
                                const fd = new FormData();
                                fd.append('file', file);
                                fd.append('entityType', 'clinic_expense');
                                fd.append('entityId', ex.id);
                                await api.upload('/uploads', fd);
                                await loadSubmodules();
                              }}
                            />
                          </label>
                          {ex.status !== 'COMPLETED' && (
                            <button type="button" onClick={async () => { if (liveConnected) { await api.patch(`/expenses/${ex.id}/status`, { status: ex.status === 'PENDING_APPROVAL' ? 'PENDING_PAYMENT' : 'COMPLETED' }); await loadSubmodules(); } }} className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white">Proses Lanjut</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredExpenses.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">Tidak ada pengeluaran pada tab ini.</td></tr>}
                </tbody>
              </table>
            </div>
            <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/expenses', { ...expForm, locationId: expForm.locationId || locations[0]?.id }); await loadSubmodules(); setExpForm({ ...expForm, description: '' }); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
              <h2 className="font-bold text-sm">Catat Pengeluaran Klinik</h2>
              <input required placeholder="Deskripsi Pengeluaran" value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <input type="number" min={0} value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <select value={expForm.status} onChange={(e) => setExpForm({ ...expForm, status: e.target.value as ExpenseStatus })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="CURRENT">Saat Ini</option><option value="PENDING_APPROVAL">Menunggu Persetujuan</option><option value="RECURRING">Perulangan</option>
              </select>
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Pengeluaran</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'refunds' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">No. Refund</th><th className="px-4 py-3">Klien</th><th className="px-4 py-3">Nota Kredit</th><th className="px-4 py-3">Metode</th><th className="px-4 py-3 text-right">Nominal</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {refunds.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 tabular-nums font-semibold text-teal-700">{r.refundNo}</td>
                    <td className="px-4 py-3 text-xs font-medium">{r.customerName}</td>
                    <td className="px-4 py-3 tabular-nums text-xs text-slate-500">{r.creditNoteNo ?? '-'}</td>
                    <td className="px-4 py-3 text-xs">{r.refundMethod}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-rose-700">Rp {r.amount.toLocaleString('id-ID')}</td>
                  </tr>
                ))}
                {refunds.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada catatan pengembalian dana (refund).</td></tr>}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; await api.post('/refunds', { locationId: locations[0]?.id, customerId: refundForm.customerId || customers[0]?.id, creditNoteId: refundForm.creditNoteId || null, refundType: refundForm.creditNoteId ? 'CREDIT_NOTE_REFUND' : 'PAYMENT_REFUND', refundMethod: refundForm.refundMethod, amount: refundForm.amount, notes: refundForm.notes }); await loadSubmodules(); setRefundForm({ ...refundForm, notes: '' }); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Terbitkan Pengembalian Dana</h2>
            <select value={refundForm.customerId || customers[0]?.id} onChange={(e) => setRefundForm({ ...refundForm, customerId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
            </select>
            <select value={refundForm.creditNoteId} onChange={(e) => setRefundForm({ ...refundForm, creditNoteId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="">-- Refund Pembayaran Langsung --</option>
              {creditNotes.map((cn) => <option key={cn.id} value={cn.id}>{cn.credit_note_no} (Rp {Number(cn.total_amount).toLocaleString('id-ID')})</option>)}
            </select>
            <select value={refundForm.refundMethod} onChange={(e) => setRefundForm({ ...refundForm, refundMethod: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="BANK_TRANSFER">Transfer Bank</option>
              <option value="CASH">Tunai (Cash)</option>
              <option value="QRIS">QRIS</option>
              <option value="CARD">Kartu Debit/Kredit</option>
            </select>
            <input type="number" min={1} value={refundForm.amount} onChange={(e) => setRefundForm({ ...refundForm, amount: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input placeholder="Catatan Refund" value={refundForm.notes} onChange={(e) => setRefundForm({ ...refundForm, notes: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Refund</button>
          </form>
        </div>
      )}

      {tab === 'commissions' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
              <div className="border-b px-4 py-3 text-xs font-bold uppercase text-slate-500">Aturan Komisi Staf &amp; Layanan</div>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">Tipe</th><th className="px-4 py-3">Staf</th><th className="px-4 py-3">Target Item</th><th className="px-4 py-3 text-right">Tarif</th><th className="px-4 py-3 text-right">Aksi</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {commissionRules.map((cr) => (
                    <tr key={cr.id}>
                      <td className="px-4 py-3 text-xs font-semibold text-teal-700">{cr.commissionType}</td>
                      <td className="px-4 py-3 text-xs">{cr.staffName ?? 'Semua Staf'}</td>
                      <td className="px-4 py-3 text-xs">{cr.serviceName ?? cr.productName ?? 'Semua Item Staf'}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs font-bold">{cr.calcMode === 'PERCENTAGE' ? `${cr.rateValue}%` : `Rp ${cr.rateValue.toLocaleString('id-ID')}`}</td>
                      <td className="px-4 py-3 text-right">
                        <button type="button" onClick={async () => { if (!liveConnected) return; await api.delete(`/commissions/rules/${cr.id}`); await loadSubmodules(); }} className="rounded-lg border p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                      </td>
                    </tr>
                  ))}
                  {commissionRules.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-400">Belum ada aturan komisi aktif.</td></tr>}
                </tbody>
              </table>
            </div>
            <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; await api.post('/commissions/rules', { commissionType: ruleForm.commissionType, staffId: ruleForm.staffId || null, serviceId: ruleForm.targetType === 'SERVICE' ? (ruleForm.serviceId || services[0]?.id || null) : null, productId: ruleForm.targetType === 'PRODUCT' ? (ruleForm.productId || products[0]?.id || null) : null, calcMode: ruleForm.calcMode, rateValue: ruleForm.rateValue }); await loadSubmodules(); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
              <h2 className="font-bold text-sm">Tambah Aturan Komisi</h2>
              <select value={ruleForm.commissionType} onChange={(e) => setRuleForm({ ...ruleForm, commissionType: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="SERVICE_FEE">Jasa Medis / Grooming (SERVICE_FEE)</option>
                <option value="STAFF_SALES">Komisi Penjualan (STAFF_SALES)</option>
                <option value="REFERRAL">Komisi Referral (REFERRAL)</option>
              </select>
              <select value={ruleForm.staffId} onChange={(e) => setRuleForm({ ...ruleForm, staffId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="">-- Berlaku untuk Semua Staf --</option>
                {staffOptions.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
              </select>
              <select value={ruleForm.targetType} onChange={(e) => setRuleForm({ ...ruleForm, targetType: e.target.value as 'ALL' | 'SERVICE' | 'PRODUCT' })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="SERVICE">Target Servis Spesifik</option>
                <option value="PRODUCT">Target Produk Spesifik</option>
                <option value="ALL">Semua Item untuk Staf Terpilih</option>
              </select>
              {ruleForm.targetType === 'SERVICE' && (
                <select value={ruleForm.serviceId || services[0]?.id} onChange={(e) => setRuleForm({ ...ruleForm, serviceId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              )}
              {ruleForm.targetType === 'PRODUCT' && (
                <select value={ruleForm.productId || products[0]?.id} onChange={(e) => setRuleForm({ ...ruleForm, productId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select value={ruleForm.calcMode} onChange={(e) => setRuleForm({ ...ruleForm, calcMode: e.target.value })} className="rounded-xl border px-3 py-2 text-sm">
                  <option value="PERCENTAGE">Persen (%)</option>
                  <option value="FIXED">Nominal (Rp)</option>
                </select>
                <input type="number" min={0.01} step="0.01" value={ruleForm.rateValue} onChange={(e) => setRuleForm({ ...ruleForm, rateValue: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
              </div>
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Aturan Komisi</button>
            </form>
          </div>
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <div className="border-b px-4 py-3 text-xs font-bold uppercase text-slate-500">Buku Besar Komisi Staf (Auto-Accrual dari POS)</div>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Staf</th><th className="px-4 py-3">Tipe</th><th className="px-4 py-3">No. Invoice</th><th className="px-4 py-3 text-right">Komisi</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {commissionLedger.map((cl) => (
                  <tr key={cl.id}>
                    <td className="px-4 py-3 font-medium">{cl.staffName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{cl.commissionType}</td>
                    <td className="px-4 py-3 tabular-nums text-xs font-semibold text-teal-700">{cl.invoiceNo}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold">Rp {cl.amount.toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3"><StatusPill status={cl.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {cl.status === 'ACCRUED' && (
                        <button type="button" onClick={async () => { if (!liveConnected) return; await api.post(`/commissions/ledger/${cl.id}/settle`); await loadSubmodules(); }} className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white">Bayar Komisi</button>
                      )}
                    </td>
                  </tr>
                ))}
                {commissionLedger.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-400">Belum ada komisi tercatat dari transaksi POS.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'accounting' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
              <div className="border-b px-4 py-3 text-xs font-bold uppercase text-slate-500">Profil Perusahaan Akuntansi</div>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">Nama Perusahaan</th><th className="px-4 py-3">NPWP</th><th className="px-4 py-3">Provider</th><th className="px-4 py-3 text-right">Hapus</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {accountingCompanies.map((ac) => (
                    <tr key={ac.id}>
                      <td className="px-4 py-3 font-semibold">{ac.companyName}</td>
                      <td className="px-4 py-3 tabular-nums text-xs">{ac.taxIdNpwp || '-'}</td>
                      <td className="px-4 py-3 text-xs font-mono text-teal-700">{ac.provider}</td>
                      <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/accounting/companies/${ac.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                    </tr>
                  ))}
                  {accountingCompanies.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-xs text-slate-400">Belum ada profil perusahaan akuntansi.</td></tr>}
                </tbody>
              </table>
            </div>
            <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; await api.post('/accounting/companies', compForm); await loadSubmodules(); setCompForm({ companyName: '', taxIdNpwp: '', provider: 'CSV_EXPORT' }); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
              <h2 className="font-bold text-sm">Tambah Perusahaan Akuntansi</h2>
              <input required placeholder="Nama Entitas / Klinik" value={compForm.companyName} onChange={(e) => setCompForm({ ...compForm, companyName: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <input placeholder="NPWP (Opsional)" value={compForm.taxIdNpwp} onChange={(e) => setCompForm({ ...compForm, taxIdNpwp: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <select value={compForm.provider} onChange={(e) => setCompForm({ ...compForm, provider: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="CSV_EXPORT">CSV Jurnal Umum</option>
                <option value="ACCURATE">Accurate Online</option>
                <option value="JURNAL_ID">Mekari Jurnal.id</option>
                <option value="XERO">Xero Accounting</option>
              </select>
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Perusahaan</button>
            </form>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
              <div className="border-b px-4 py-3 text-xs font-bold uppercase text-slate-500">Riwayat Ekspor Jurnal Akuntansi</div>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">Perusahaan</th><th className="px-4 py-3">Periode</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Unduh CSV</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {accountingExports.map((ex) => (
                    <tr key={ex.id}>
                      <td className="px-4 py-3 font-medium">{ex.companyName} <span className="text-xs text-slate-400">({ex.provider})</span></td>
                      <td className="px-4 py-3 tabular-nums text-xs">{ex.periodStart} s/d {ex.periodEnd}</td>
                      <td className="px-4 py-3"><StatusPill status={ex.status} /></td>
                      <td className="px-4 py-3 text-right">
                        {ex.fileUrl && (
                          <a href={ex.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white"><Download className="h-3 w-3" /> Unduh Jurnal</a>
                        )}
                      </td>
                    </tr>
                  ))}
                  {accountingExports.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-xs text-slate-400">Belum ada ekspor jurnal dibuat.</td></tr>}
                </tbody>
              </table>
            </div>
            <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; const cid = exportForm.companyId || accountingCompanies[0]?.id; if (!cid) return; await api.post('/accounting/exports', { ...exportForm, companyId: cid }); await loadSubmodules(); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
              <h2 className="font-bold text-sm">Generate Ekspor Jurnal CSV</h2>
              <select value={exportForm.companyId || accountingCompanies[0]?.id || ''} onChange={(e) => setExportForm({ ...exportForm, companyId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="">-- Pilih Perusahaan --</option>
                {accountingCompanies.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
              </select>
              <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <input type="date" required value={exportForm.periodStart} onChange={(e) => setExportForm({ ...exportForm, periodStart: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input type="date" required value={exportForm.periodEnd} onChange={(e) => setExportForm({ ...exportForm, periodEnd: e.target.value })} className="rounded-xl border px-3 py-2" />
              </div>
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Generate Jurnal Akuntansi</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'taxes' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">Kode</th><th className="px-4 py-3">Nama Pajak</th><th className="px-4 py-3 text-right">Tarif %</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {taxes.map((t) => <tr key={t.id}><td className="px-4 py-3 font-mono font-bold text-teal-700">{t.code}</td><td className="px-4 py-3">{t.name}</td><td className="px-4 py-3 text-right tabular-nums">{t.rate_percent}%</td></tr>)}
                </tbody>
              </table>
            </div>
            <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/tax-rates', taxForm); await loadSubmodules(); setTaxForm({ code: '', name: '', ratePercent: 11 }); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
              <h2 className="font-bold text-sm">Tambah Tarif Pajak</h2>
              <input required placeholder="Kode (PPN11 / SST6)" value={taxForm.code} onChange={(e) => setTaxForm({ ...taxForm, code: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <input required placeholder="Nama Pajak" value={taxForm.name} onChange={(e) => setTaxForm({ ...taxForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <input type="number" step="0.1" value={taxForm.ratePercent} onChange={(e) => setTaxForm({ ...taxForm, ratePercent: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Tarif</button>
            </form>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
              <div className="border-b px-4 py-3 text-xs font-bold uppercase text-slate-500">Pemetaan Pajak Otomatis per Cabang &amp; Tipe Item</div>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">Cabang</th><th className="px-4 py-3">Target</th><th className="px-4 py-3">Tarif Pajak</th><th className="px-4 py-3 text-right">Prioritas</th><th className="px-4 py-3 text-right">Hapus</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {taxMappings.map((tm) => (
                    <tr key={tm.id}>
                      <td className="px-4 py-3 font-medium">{tm.locationName}</td>
                      <td className="px-4 py-3 text-xs">{tm.targetKind}</td>
                      <td className="px-4 py-3 font-mono text-xs text-teal-700">{tm.taxCode} ({tm.ratePercent}%)</td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs">{tm.priority}</td>
                      <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/tax-mappings/${tm.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                    </tr>
                  ))}
                  {taxMappings.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-400">Belum ada aturan pemetaan pajak otomatis.</td></tr>}
                </tbody>
              </table>
            </div>
            <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; const tid = mapForm.taxRateId || taxes[0]?.id; if (!tid) return; await api.post('/tax-mappings', { locationId: mapForm.locationId || null, targetKind: mapForm.targetKind, taxRateId: tid, priority: mapForm.priority }); await loadSubmodules(); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
              <h2 className="font-bold text-sm">Tambah Pemetaan Pajak</h2>
              <select value={mapForm.locationId} onChange={(e) => setMapForm({ ...mapForm, locationId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="">-- Berlaku Semua Cabang --</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <select value={mapForm.targetKind} onChange={(e) => setMapForm({ ...mapForm, targetKind: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="ALL">Semua Item (ALL)</option>
                <option value="SERVICE">Khusus Servis (SERVICE)</option>
                <option value="PRODUCT">Khusus Produk (PRODUCT)</option>
              </select>
              <select value={mapForm.taxRateId || taxes[0]?.id || ''} onChange={(e) => setMapForm({ ...mapForm, taxRateId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                {taxes.map((t) => <option key={t.id} value={t.id}>{t.code} ({t.rate_percent}%)</option>)}
              </select>
              <input type="number" min={1} placeholder="Prioritas (kecil = utama)" value={mapForm.priority} onChange={(e) => setMapForm({ ...mapForm, priority: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Pemetaan</button>
            </form>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleCreateSubmit} className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Buat Invoice POS (Multi-Item)</h2><button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button></div>
            {posFormError && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{posFormError}</div>}
            <div className="space-y-3 text-sm">
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full rounded-xl border px-3 py-2">{customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}</select>
              {(() => {
                const selectedProd = itemKind === 'PRODUCT' ? products.find((p) => p.id === itemRefId) : undefined;
                const unitOptions = selectedProd ? getCompatibleUnits(selectedProd.unitName) : [];
                const activeUnit = selectedProd ? (usageUnit || selectedProd.unitName) : '';
                const converted = selectedProd ? convertToProductBaseQty(Number(qty) || 0, activeUnit, selectedProd.unitName) : 0;
                return (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-12">
                      <select
                        value={itemKind}
                        onChange={(e) => {
                          const n = e.target.value as 'SERVICE' | 'PRODUCT';
                          setPosFormError(null);
                          setItemKind(n);
                          if (n === 'SERVICE') {
                            setItemRefId(services[0]?.id ?? '');
                            setUsageUnit('');
                          } else {
                            const firstAvail = products.find((p) => !isProductOutOfStock(p)) ?? products[0];
                            setItemRefId(firstAvail?.id ?? '');
                            setUsageUnit(firstAvail?.unitName ?? '');
                          }
                        }}
                        className="rounded-xl border px-2 py-2 text-xs sm:col-span-3"
                      >
                        <option value="SERVICE">Servis</option>
                        <option value="PRODUCT">Produk</option>
                      </select>
                      <select
                        value={itemRefId}
                        onChange={(e) => {
                          setPosFormError(null);
                          setItemRefId(e.target.value);
                          const p = products.find((x) => x.id === e.target.value);
                          if (p) setUsageUnit(p.unitName);
                        }}
                        className="col-span-2 rounded-xl border px-2 py-2 text-xs sm:col-span-5"
                      >
                        {itemKind === 'SERVICE'
                          ? services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)
                          : products.map((p) => (
                              <option key={p.id} value={p.id} disabled={isProductOutOfStock(p)}>
                                {formatProductOptionLabel(p)}
                              </option>
                            ))}
                      </select>
                      <input type="number" min={0.001} step="any" value={qty} onChange={(e) => setQty(e.target.value)} className="rounded-xl border px-2 py-2 text-xs tabular-nums sm:col-span-2" />
                      <button type="button" onClick={addCartLine} className="rounded-xl bg-slate-800 px-2 py-2 text-xs font-semibold text-white sm:col-span-2">+ Item</button>
                    </div>
                    {selectedProd && unitOptions.length > 1 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-teal-50/70 px-2.5 py-1.5 text-[11px] text-teal-900">
                        <label className="inline-flex items-center gap-1.5 font-semibold">
                          Satuan Pengambilan:
                          <select value={activeUnit} onChange={(e) => setUsageUnit(e.target.value)} className="rounded border border-teal-300 bg-white px-2 py-0.5 font-semibold">
                            {unitOptions.map((u) => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </label>
                        {activeUnit.toLowerCase() !== selectedProd.unitName.toLowerCase() && (
                          <span className="tabular-nums font-medium">
                            Setara <strong>{formatStockQty(converted)} {selectedProd.unitName}</strong> (Rp {Math.round(converted * selectedProd.sellPrice).toLocaleString('id-ID')})
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
              {cartItems.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-xl border bg-slate-50 p-2 space-y-1 text-xs">
                  {cartItems.map((it, idx) => {
                    const prd = it.itemKind === 'PRODUCT' ? products.find((p) => p.id === it.itemRefId) : undefined;
                    const effQty = prd ? convertToProductBaseQty(it.quantity, it.usageUnit, prd.unitName) : it.quantity;
                    return (
                      <div key={`${it.itemRefId}-${idx}`} className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5">
                        <span><span className="font-bold text-teal-700">[{it.itemKind}]</span> {it.name} {it.usageUnit && prd && it.usageUnit.toLowerCase() !== prd.unitName.toLowerCase() ? '' : `× ${it.quantity}`}</span>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums font-semibold">Rp {Math.round(it.unitPrice * effQty).toLocaleString('id-ID')}</span>
                          <button type="button" onClick={() => setCartItems((p) => p.filter((_, i) => i !== idx))} className="text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                    );
                  })}
                  <div className="flex justify-between px-2 pt-1 font-bold text-teal-800">
                    <span>Estimasi Subtotal Keranjang</span>
                    <span className="tabular-nums">
                      Rp {cartItems.reduce((sum, x) => {
                        const prd = x.itemKind === 'PRODUCT' ? products.find((p) => p.id === x.itemRefId) : undefined;
                        const effQty = prd ? convertToProductBaseQty(x.quantity, x.usageUnit, prd.unitName) : x.quantity;
                        return sum + Math.round(x.unitPrice * effQty);
                      }, 0).toLocaleString('id-ID')}
                    </span>
                  </div>
                </div>
              )}
              <select value={discountId} onChange={(e) => setDiscountId(e.target.value)} className="w-full rounded-xl border px-3 py-2">
                <option value="">-- Tanpa Diskon Promo --</option>
                {discounts.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.discountType === 'PERCENTAGE' ? `${d.discountValue}%` : `Rp ${d.discountValue.toLocaleString('id-ID')}`})</option>)}
              </select>
              <select value={taxRateId} onChange={(e) => setTaxRateId(e.target.value)} className="w-full rounded-xl border px-3 py-2">
                <option value="">-- Pajak Default Item --</option>
                {taxes.map((t) => <option key={t.id} value={t.id}>{t.code} — {t.name} ({t.rate_percent}%)</option>)}
              </select>
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="w-full rounded-xl border px-3 py-2">
                <option value="">-- Staf Pelaksana / Kasir Default --</option>
                {staffOptions.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
              </select>
              <input placeholder="Catatan" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-xl border px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Terbitkan ({cartItems.length > 0 ? `${cartItems.length} item` : '1 item'})</button></div>
          </form>
        </div>
      )}

      {receiptOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6 print:max-h-none print:overflow-visible print:border-0">
            <div className="flex items-start justify-between border-b pb-3">
              <ClinicLetterhead branding={clinicBranding} subtitle={`Kwitansi Resmi • ${selected.invoiceNo}`} />
              <button type="button" onClick={() => setReceiptOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 print:hidden"><X className="h-4 w-4" /></button>
            </div>

            <div className="grid grid-cols-1 gap-1.5 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-2">
              <div><span className="text-slate-500">Klien:</span> <strong className="text-slate-900">{selected.customerName}</strong>{selected.customerRecordNumber ? <span className="ml-1 font-mono text-[10px] text-slate-500">({selected.customerRecordNumber})</span> : null}</div>
              <div><span className="text-slate-500">Tanggal:</span> <strong className="tabular-nums">{new Date(selected.issueDate).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</strong></div>
              {selected.patientName && <div><span className="text-slate-500">Pasien / Hewan:</span> <strong>{selected.patientName}</strong></div>}
              {selected.locationName && <div><span className="text-slate-500">Cabang:</span> <strong>{selected.locationName}</strong></div>}
              <div className="sm:col-span-2 flex items-center justify-between pt-1 border-t border-slate-200/80">
                <span className="text-slate-500">Status Pembayaran</span>
                <StatusPill status={selected.paymentStatus} />
              </div>
            </div>

            {/* RINCIAN ITEM LAYANAN & PRODUK */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Rincian Item Tagihan</div>
              <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-default)' }}>
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2">Item / Layanan</th>
                      <th className="px-2 py-2 text-right">Qty</th>
                      <th className="px-2 py-2 text-right">Harga</th>
                      <th className="px-2.5 py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(selected.items ?? []).map((it) => {
                      const baseLine = it.quantity * it.unitPrice;
                      return (
                        <tr key={it.id}>
                          <td className="px-2.5 py-2">
                            <div className="font-semibold text-slate-800">{it.description}</div>
                            <div className="text-[10px] text-slate-500">
                              {it.itemKind === 'SERVICE' ? 'Layanan/Jasa' : it.itemKind === 'BUNDLE' ? 'Bundel' : 'Produk/Obat'}
                              {it.discountAmount > 0 ? ` • Diskon -Rp ${it.discountAmount.toLocaleString('id-ID')}` : ''}
                              {it.taxAmount > 0 ? ` • PPN ${it.taxRatePercent}% (+Rp ${it.taxAmount.toLocaleString('id-ID')})` : ''}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">{it.quantity}</td>
                          <td className="px-2 py-2 text-right tabular-nums">Rp {it.unitPrice.toLocaleString('id-ID')}</td>
                          <td className="px-2.5 py-2 text-right font-semibold tabular-nums">Rp {baseLine.toLocaleString('id-ID')}</td>
                        </tr>
                      );
                    })}
                    {(!selected.items || selected.items.length === 0) && (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-slate-400">Rincian item belum tersedia untuk invoice ini.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="border-y py-3 space-y-1 text-xs">
              <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">Rp {selected.subtotal.toLocaleString('id-ID')}</span></div>
              {selected.discountTotal > 0 && <div className="flex justify-between text-emerald-700"><span>Diskon Promo</span><span className="tabular-nums">-Rp {selected.discountTotal.toLocaleString('id-ID')}</span></div>}
              {selected.taxTotal > 0 && <div className="flex justify-between"><span>Pajak</span><span className="tabular-nums">Rp {selected.taxTotal.toLocaleString('id-ID')}</span></div>}
              <div className="flex justify-between"><span>Total Tagihan</span><span className="tabular-nums font-semibold">Rp {selected.totalAmount.toLocaleString('id-ID')}</span></div>
              <div className="flex justify-between"><span>Sudah Dibayar</span><span className="tabular-nums text-emerald-700">Rp {selected.paidAmount.toLocaleString('id-ID')}</span></div>
              {selected.creditApplied > 0 && <div className="flex justify-between"><span>Potongan Deposit</span><span className="tabular-nums text-teal-700">Rp {selected.creditApplied.toLocaleString('id-ID')}</span></div>}
              <div className="flex justify-between text-sm font-bold text-teal-800 pt-1"><span>Sisa Tagihan</span><span className="tabular-nums">Rp {selected.balanceDue.toLocaleString('id-ID')}</span></div>
            </div>

            {selected.payments && selected.payments.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Riwayat Pembayaran</div>
                <div className="space-y-1">
                  {selected.payments.map((pm) => (
                    <div key={pm.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                      <div>
                        <span className="font-mono font-semibold text-teal-800">{pm.paymentNo}</span>
                        <span className="ml-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 border">{pm.paymentMethod.replace('_', ' ')}</span>
                        <span className="ml-1.5 text-[10px] text-slate-500">{new Date(pm.paidAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}</span>
                      </div>
                      <span className="font-bold tabular-nums text-emerald-700">Rp {pm.amount.toLocaleString('id-ID')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selected.notes && (
              <div className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <strong>Catatan:</strong> {selected.notes}
              </div>
            )}

            {clinicBranding?.receiptFooter && <p className="text-center text-[11px] text-slate-500 italic">{clinicBranding.receiptFooter}</p>}
            <div className="flex justify-end gap-2 print:hidden">
              <button type="button" onClick={() => setReceiptOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Tutup</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white"><Printer className="h-3.5 w-3.5" /> Cetak / PDF</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
