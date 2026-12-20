import React, { useEffect, useState } from 'react';
import { ClipboardList, FileText, FolderTree, MapPin, Pencil, Play, RefreshCw, Repeat, Settings2, ShieldCheck, Stethoscope, Trash2, X } from 'lucide-react';
import type { LocationItem, ServiceItem } from '../types/erp';
import { KrelosesToolbar } from '../components/KrelosesToolbar';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface ServicesViewProps {
  services: ServiceItem[];
  locations: LocationItem[];
  liveConnected: boolean;
  quickAction?: 'CREATE_SERVICE' | null;
  onClearQuickAction?: () => void;
  onCreate: (payload: Omit<ServiceItem, 'id' | 'categoryName'>) => Promise<void>;
  onUpdate: (id: string, payload: Omit<ServiceItem, 'id' | 'categoryName'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

type SvcTab = 'services' | 'categories' | 'pricing' | 'plans' | 'subscriptions' | 'templates' | 'policies' | 'settings';

interface ServiceLocationRow { id: string; serviceId: string; serviceName: string; basePrice: number; locationId: string; locationName: string; priceOverride: number | null; }
interface ServiceTemplateRow { id: string; name: string; serviceName: string | null; categoryName: string | null; fieldsSchema: string[]; }

interface CategoryRow { id: string; parentId: string | null; name: string; colorHex: string; }
interface PolicyRow { id: string; name: string; cancellationWindowHours: number; rescheduleWindowHours: number; refundPercentage: number; status: string; }
interface PlanItemRow { id: string; itemKind: 'SERVICE' | 'PRODUCT'; itemName: string; quantitySessions: number; }
interface PlanRow { id: string; name: string; diagnosis: string | null; locationName: string; durationDays: number; totalPrice: number; status: string; items?: PlanItemRow[]; }
interface SubscriptionRow { id: string; name: string; serviceName: string; billingCycle: string; cyclePrice: number; sessionsPerCycle: number | null; status: string; }
interface CustomerSubRow { id: string; planName: string; billingCycle: string; cyclePrice: number; customerName: string; patientName: string | null; currentPeriodStart: string; currentPeriodEnd: string; remainingSessions: number | null; autoRenew: boolean; status: string; }
interface SimpleRef { id: string; name?: string; fullName?: string; }

const EMPTY_FORM: Omit<ServiceItem, 'id' | 'categoryName'> = {
  code: '', name: '', categoryId: null, policyId: null, serviceType: 'SERVICE', colorHex: '#0F766E', durationMinutes: 30, bufferBeforeMinutes: 5, bufferAfterMinutes: 10, maxCapacity: 1, basePrice: 150000, status: 'ACTIVE',
};

export const ServicesView: React.FC<ServicesViewProps> = ({ services, locations, liveConnected, quickAction, onClearQuickAction, onCreate, onUpdate, onDelete }) => {
  const [tab, setTab] = useState<SvcTab>('services');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [catName, setCatName] = useState('');
  const [catParentId, setCatParentId] = useState('');

  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [polForm, setPolForm] = useState({ name: '', cancellationWindowHours: 24, rescheduleWindowHours: 12, refundPercentage: 100 });

  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [planForm, setPlanForm] = useState({ name: '', diagnosis: '', locationId: locations[0]?.id ?? '', durationDays: 14, totalPrice: 500000 });
  const [planDraftItems, setPlanDraftItems] = useState<Array<{ itemKind: 'SERVICE' | 'PRODUCT'; itemRefId: string; itemName: string; quantitySessions: number }>>([]);
  const [planItemKind, setPlanItemKind] = useState<'SERVICE' | 'PRODUCT'>('SERVICE');
  const [planItemRefId, setPlanItemRefId] = useState(services[0]?.id ?? '');
  const [planItemQty, setPlanItemQty] = useState(1);

  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [subForm, setSubForm] = useState({ name: '', serviceId: services[0]?.id ?? '', billingCycle: 'MONTHLY', cyclePrice: 250000, sessionsPerCycle: 2 });
  const [customerSubs, setCustomerSubs] = useState<CustomerSubRow[]>([]);
  const [custSubForm, setCustSubForm] = useState({ subscriptionPlanId: '', customerId: '', autoRenew: true });
  const [customerOptions, setCustomerOptions] = useState<SimpleRef[]>([]);
  const [productOptions, setProductOptions] = useState<SimpleRef[]>([]);

  const [svcSettings, setSvcSettings] = useState({ defaultBufferBeforeMin: 5, defaultBufferAfterMin: 10, enforceGapBetweenBookings: true, defaultInitialStatus: 'CONFIRMED' });
  const [svcLocations, setSvcLocations] = useState<ServiceLocationRow[]>([]);
  const [locPriceForm, setLocPriceForm] = useState({ serviceId: services[0]?.id ?? '', locationId: locations[0]?.id ?? '', priceOverride: 175000 });
  const [svcTemplates, setSvcTemplates] = useState<ServiceTemplateRow[]>([]);
  const [tplForm, setTplForm] = useState({ name: '', serviceId: '', categoryId: '', fieldsText: 'Berat Badan, Suhu Tubuh, Keluhan Utama' });

  const loadSubmodules = async (listsOnly = false) => {
    if (!liveConnected) return;
    const [cats, pols, tps, subs, csubs, slocs, stpls, custs, prds, st] = await Promise.all([
      api.get<CategoryRow[]>('/service-categories'),
      api.get<PolicyRow[]>('/service-policies'),
      api.get<PlanRow[]>('/treatment-plans'),
      api.get<SubscriptionRow[]>('/service-subscriptions'),
      api.get<CustomerSubRow[]>('/customer-service-subscriptions'),
      api.get<ServiceLocationRow[]>('/service-locations'),
      api.get<ServiceTemplateRow[]>('/service-templates'),
      api.get<SimpleRef[]>('/customers').catch(() => [] as SimpleRef[]),
      api.get<SimpleRef[]>('/products').catch(() => [] as SimpleRef[]),
      listsOnly
        ? Promise.resolve(null)
        : api.get<{ default_buffer_before_min?: number; default_buffer_after_min?: number; enforce_gap_between_bookings?: boolean; default_initial_status?: string } | null>('/service-settings'),
    ]);
    setCategories(cats);
    setPolicies(pols);
    setPlans(tps);
    setSubscriptions(subs);
    setCustomerSubs(csubs);
    setSvcLocations(slocs);
    setSvcTemplates(stpls);
    setCustomerOptions(custs);
    setProductOptions(prds);
    if (!listsOnly && st) {
      setSvcSettings({
        defaultBufferBeforeMin: st.default_buffer_before_min ?? 5,
        defaultBufferAfterMin: st.default_buffer_after_min ?? 10,
        enforceGapBetweenBookings: Boolean(st.enforce_gap_between_bookings ?? true),
        defaultInitialStatus: st.default_initial_status ?? 'CONFIRMED',
      });
    }
  };

  useEffect(() => {
    void loadSubmodules();
  }, [liveConnected]);

  useRealtimePoll(() => loadSubmodules(true), 20000, liveConnected);

  useEffect(() => {
    if (quickAction === 'CREATE_SERVICE') {
      setTab('services');
      setEditing(null);
      setForm(EMPTY_FORM);
      setModalOpen(true);
      onClearQuickAction?.();
    }
  }, [quickAction]);

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editing) await onUpdate(editing.id, form);
    else await onCreate(form);
    setModalOpen(false);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveConnected) {
      await api.post('/service-categories', { name: catName, parentId: catParentId || null });
      await loadSubmodules();
    } else {
      setCategories((p) => [...p, { id: `cat-${Date.now()}`, parentId: catParentId || null, name: catName, colorHex: '#0F766E' }]);
    }
    setCatName('');
  };

  const handleAddPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveConnected) {
      await api.post('/service-policies', polForm);
      await loadSubmodules();
    } else {
      setPolicies((p) => [...p, { ...polForm, id: `pol-${Date.now()}`, status: 'ACTIVE' }]);
    }
    setPolForm({ name: '', cancellationWindowHours: 24, rescheduleWindowHours: 12, refundPercentage: 100 });
  };

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveConnected) {
      await api.post('/treatment-plans', {
        ...planForm,
        items: planDraftItems.map((it) => ({ itemKind: it.itemKind, itemRefId: it.itemRefId, quantitySessions: it.quantitySessions })),
      });
      await loadSubmodules();
    } else {
      setPlans((p) => [...p, { id: `tp-${Date.now()}`, name: planForm.name, diagnosis: planForm.diagnosis, locationName: 'Pusat', durationDays: planForm.durationDays, totalPrice: planForm.totalPrice, status: 'ACTIVE', items: planDraftItems.map((it, idx) => ({ id: `tpi-${idx}`, itemKind: it.itemKind, itemName: it.itemName, quantitySessions: it.quantitySessions })) }]);
    }
    setPlanForm({ name: '', diagnosis: '', locationId: locations[0]?.id ?? '', durationDays: 14, totalPrice: 500000 });
    setPlanDraftItems([]);
  };

  const saveSettings = async () => {
    if (liveConnected) {
      await api.put('/service-settings', svcSettings);
    }
  };

  const filtered = services.filter((s) => s.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Servis, Kategori, Kebijakan &amp; Rencana Perawatan</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Cakupan penuh modul Servis Kreloses: katalog, pohon kategori bertingkat, rencana perawatan, kebijakan, &amp; buffer global.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
          {([
            ['services', 'Daftar Servis', <Stethoscope className="h-3.5 w-3.5" />],
            ['categories', 'Pohon Kategori', <FolderTree className="h-3.5 w-3.5" />],
            ['pricing', 'Harga Cabang', <MapPin className="h-3.5 w-3.5" />],
            ['plans', 'Rencana Perawatan', <ClipboardList className="h-3.5 w-3.5" />],
            ['subscriptions', 'Langganan', <Repeat className="h-3.5 w-3.5" />],
            ['templates', 'Templat', <FileText className="h-3.5 w-3.5" />],
            ['policies', 'Kebijakan', <ShieldCheck className="h-3.5 w-3.5" />],
            ['settings', 'Pengaturan', <Settings2 className="h-3.5 w-3.5" />],
          ] as Array<[SvcTab, string, React.ReactNode]>).map(([k, lbl, icon]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={tab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              {icon} {lbl}
            </button>
          ))}
        </div>
      </div>

      {tab === 'services' && (
        <div className="space-y-4">
          <KrelosesToolbar search={search} onSearchChange={setSearch} createLabel="Servis Baru" onCreate={() => { setEditing(null); setForm(EMPTY_FORM); setModalOpen(true); }} />
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Servis</th><th className="px-4 py-3">Tipe</th><th className="px-4 py-3">Durasi &amp; Buffer</th><th className="px-4 py-3 text-right">Harga</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {filtered.map((svc) => (
                  <tr key={svc.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3"><div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: svc.colorHex }} /><div><div className="font-semibold">{svc.name}</div><div className="text-xs text-slate-500">{svc.categoryName}</div></div></div></td>
                    <td className="px-4 py-3 text-xs">{svc.serviceType}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{svc.durationMinutes}m (+{svc.bufferBeforeMinutes}m/+{svc.bufferAfterMinutes}m)</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs font-semibold">Rp {svc.basePrice.toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3"><StatusPill status={svc.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button type="button" onClick={() => { setEditing(svc); setForm({ code: svc.code, name: svc.name, categoryId: svc.categoryId ?? null, policyId: svc.policyId ?? null, serviceType: svc.serviceType, colorHex: svc.colorHex, durationMinutes: svc.durationMinutes, bufferBeforeMinutes: svc.bufferBeforeMinutes, bufferAfterMinutes: svc.bufferAfterMinutes, maxCapacity: svc.maxCapacity, basePrice: svc.basePrice, status: svc.status }); setModalOpen(true); }} className="rounded-lg border p-1.5 text-slate-600 hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => void onDelete(svc.id)} className="rounded-lg border p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-2xl border bg-white p-5 lg:col-span-7" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="mb-3 font-bold text-sm">Pohon Kategori Servis</h2>
            <div className="space-y-2 text-sm">
              {categories.filter((c) => !c.parentId).map((root) => (
                <div key={root.id} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-default)' }}>
                  <div className="flex items-center justify-between font-bold text-teal-800">
                    <span>{root.name}</span>
                    <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/service-categories/${root.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="mt-2 space-y-1 pl-5">
                    {categories.filter((ch) => ch.parentId === root.id).map((child) => (
                      <div key={child.id} className="flex items-center justify-between text-xs font-medium text-slate-700">
                        <span>↳ {child.name}</span>
                        <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/service-categories/${child.id}`); await loadSubmodules(); } }} className="rounded p-0.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3 w-3" /></button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <form onSubmit={handleAddCategory} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-5" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Tambah Kategori / Sub-Kategori</h2>
            <input required placeholder="Nama Kategori (mis. FRAKTUR)" value={catName} onChange={(e) => setCatName(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <select value={catParentId} onChange={(e) => setCatParentId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="">-- Kategori Root --</option>
              {categories.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>Induk: {c.name}</option>)}
            </select>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Kategori</button>
          </form>
        </div>
      )}

      {tab === 'plans' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Rencana</th><th className="px-4 py-3">Diagnosis</th><th className="px-4 py-3">Durasi</th><th className="px-4 py-3 text-right">Harga</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{p.name}</div>
                      {p.items && p.items.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {p.items.map((it) => (
                            <span key={it.id} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                              [{it.itemKind === 'SERVICE' ? 'Servis' : 'Produk'}] {it.itemName} &times;{it.quantitySessions}
                              <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/treatment-plans/${p.id}/items/${it.id}`); await loadSubmodules(); } }} className="text-rose-500 hover:text-rose-700">&times;</button>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.diagnosis || '-'}</td><td className="px-4 py-3 tabular-nums text-xs">{p.durationDays} hari</td><td className="px-4 py-3 text-right tabular-nums text-xs">Rp {p.totalPrice.toLocaleString('id-ID')}</td><td className="px-4 py-3"><StatusPill status={p.status} /></td><td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/treatment-plans/${p.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={handleAddPlan} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Tambah Rencana Perawatan</h2>
            <input required placeholder="Nama Paket Perawatan" value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input placeholder="Diagnosis" value={planForm.diagnosis} onChange={(e) => setPlanForm({ ...planForm, diagnosis: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input type="number" min={1} placeholder="Durasi (hari)" value={planForm.durationDays} onChange={(e) => setPlanForm({ ...planForm, durationDays: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
              <input type="number" min={0} placeholder="Harga" value={planForm.totalPrice} onChange={(e) => setPlanForm({ ...planForm, totalPrice: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
            </div>
            <div className="rounded-xl border bg-slate-50 p-2.5 space-y-2 text-xs" style={{ borderColor: 'var(--border-default)' }}>
              <div className="font-semibold text-slate-700">Rincian Item Perawatan</div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-12">
                <select value={planItemKind} onChange={(e) => { const k = e.target.value as 'SERVICE' | 'PRODUCT'; setPlanItemKind(k); setPlanItemRefId(k === 'SERVICE' ? (services[0]?.id ?? '') : (productOptions[0]?.id ?? '')); }} className="rounded-lg border bg-white px-2 py-1.5 sm:col-span-4">
                  <option value="SERVICE">Servis</option>
                  <option value="PRODUCT">Produk</option>
                </select>
                <select value={planItemRefId} onChange={(e) => setPlanItemRefId(e.target.value)} className="rounded-lg border bg-white px-2 py-1.5 sm:col-span-5">
                  {planItemKind === 'SERVICE'
                    ? services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)
                    : productOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <input type="number" min={1} value={planItemQty} onChange={(e) => setPlanItemQty(Number(e.target.value))} className="col-span-2 rounded-lg border bg-white px-2 py-1.5 sm:col-span-3" />
              </div>
              <button
                type="button"
                onClick={() => {
                  const refId = planItemRefId || (planItemKind === 'SERVICE' ? services[0]?.id : productOptions[0]?.id) || '';
                  if (!refId) return;
                  const refName = planItemKind === 'SERVICE'
                    ? (services.find((s) => s.id === refId)?.name ?? 'Servis')
                    : (productOptions.find((p) => p.id === refId)?.name ?? 'Produk');
                  setPlanDraftItems((prev) => [...prev, { itemKind: planItemKind, itemRefId: refId, itemName: refName, quantitySessions: Math.max(1, planItemQty) }]);
                }}
                className="w-full rounded-lg border bg-white py-1 font-semibold text-teal-700 hover:bg-teal-50"
              >
                + Tambah Baris Item
              </button>
              {planDraftItems.map((it, idx) => (
                <div key={`${it.itemRefId}-${idx}`} className="flex items-center justify-between rounded bg-white px-2 py-1">
                  <span>[{it.itemKind}] {it.itemName} &times;{it.quantitySessions}</span>
                  <button type="button" onClick={() => setPlanDraftItems((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-600">&times;</button>
                </div>
              ))}
            </div>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Rencana</button>
          </form>
        </div>
      )}

      {tab === 'subscriptions' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">Paket Langganan</th><th className="px-4 py-3">Servis</th><th className="px-4 py-3">Siklus</th><th className="px-4 py-3 text-right">Tarif Siklus</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Hapus</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {subscriptions.map((sub) => (
                    <tr key={sub.id}>
                      <td className="px-4 py-3 font-semibold">{sub.name}</td>
                      <td className="px-4 py-3 text-xs">{sub.serviceName}</td>
                      <td className="px-4 py-3 text-xs">{sub.billingCycle}{sub.sessionsPerCycle ? ` (${sub.sessionsPerCycle} sesi)` : ''}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs">Rp {sub.cyclePrice.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-3"><StatusPill status={sub.status} /></td>
                      <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/service-subscriptions/${sub.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                    </tr>
                  ))}
                  {subscriptions.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada paket langganan servis berkala.</td></tr>}
                </tbody>
              </table>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (liveConnected) {
                  await api.post('/service-subscriptions', { ...subForm, serviceId: subForm.serviceId || services[0]?.id });
                  await loadSubmodules();
                  setSubForm({ ...subForm, name: '' });
                }
              }}
              className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
              style={{ borderColor: 'var(--border-default)' }}
            >
              <h2 className="font-bold text-sm">Buat Paket Langganan Servis</h2>
              <input required placeholder="Nama Langganan (mis. Grooming Member)" value={subForm.name} onChange={(e) => setSubForm({ ...subForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
              <select value={subForm.serviceId || services[0]?.id} onChange={(e) => setSubForm({ ...subForm, serviceId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <select value={subForm.billingCycle} onChange={(e) => setSubForm({ ...subForm, billingCycle: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="WEEKLY">Mingguan (WEEKLY)</option>
                <option value="MONTHLY">Bulanan (MONTHLY)</option>
                <option value="QUARTERLY">Triwulan (QUARTERLY)</option>
                <option value="YEARLY">Tahunan (YEARLY)</option>
              </select>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input type="number" min={0} placeholder="Harga Siklus" value={subForm.cyclePrice} onChange={(e) => setSubForm({ ...subForm, cyclePrice: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
                <input type="number" min={1} placeholder="Sesi/Siklus" value={subForm.sessionsPerCycle} onChange={(e) => setSubForm({ ...subForm, sessionsPerCycle: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
              </div>
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Langganan</button>
            </form>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
              <div className="border-b px-4 py-3 text-xs font-bold uppercase text-slate-500">Langganan Aktif Pelanggan</div>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">Pelanggan</th><th className="px-4 py-3">Paket</th><th className="px-4 py-3">Periode</th><th className="px-4 py-3 text-right">Sisa Sesi</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {customerSubs.map((cs) => (
                    <tr key={cs.id}>
                      <td className="px-4 py-3 font-medium">{cs.customerName}</td>
                      <td className="px-4 py-3 text-xs">{cs.planName} ({cs.billingCycle})</td>
                      <td className="px-4 py-3 tabular-nums text-xs">{cs.currentPeriodStart} s/d {cs.currentPeriodEnd}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs font-bold text-teal-700">{cs.remainingSessions ?? 'Unlimited'}</td>
                      <td className="px-4 py-3"><StatusPill status={cs.status} /></td>
                      <td className="px-4 py-3 text-right">
                        {cs.status === 'ACTIVE' && (
                          <div className="inline-flex gap-1">
                            <button type="button" onClick={async () => { if (liveConnected) { await api.post(`/customer-service-subscriptions/${cs.id}/consume`); await loadSubmodules(); } }} title="Pakai 1 Sesi" className="rounded-lg bg-teal-700 px-2 py-1 text-[11px] font-semibold text-white"><Play className="inline h-3 w-3 mr-0.5" />Pakai</button>
                            <button type="button" onClick={async () => { if (liveConnected) { await api.post(`/customer-service-subscriptions/${cs.id}/renew`); await loadSubmodules(); } }} title="Perpanjang Siklus" className="rounded-lg border px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"><RefreshCw className="inline h-3 w-3 mr-0.5" />Renew</button>
                            <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/customer-service-subscriptions/${cs.id}`); await loadSubmodules(); } }} title="Batalkan" className="rounded-lg border p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3 w-3" /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {customerSubs.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada pelanggan yang terdaftar pada langganan.</td></tr>}
                </tbody>
              </table>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!liveConnected) return;
                const planId = custSubForm.subscriptionPlanId || subscriptions[0]?.id;
                const custId = custSubForm.customerId || customerOptions[0]?.id;
                if (!planId || !custId) return;
                await api.post('/customer-service-subscriptions', { subscriptionPlanId: planId, customerId: custId, autoRenew: custSubForm.autoRenew });
                await loadSubmodules();
              }}
              className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
              style={{ borderColor: 'var(--border-default)' }}
            >
              <h2 className="font-bold text-sm">Daftarkan Pelanggan ke Langganan</h2>
              <select value={custSubForm.subscriptionPlanId || subscriptions[0]?.id || ''} onChange={(e) => setCustSubForm({ ...custSubForm, subscriptionPlanId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="">-- Pilih Paket Langganan --</option>
                {subscriptions.map((sub) => <option key={sub.id} value={sub.id}>{sub.name} ({sub.billingCycle})</option>)}
              </select>
              <select value={custSubForm.customerId || customerOptions[0]?.id || ''} onChange={(e) => setCustSubForm({ ...custSubForm, customerId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                <option value="">-- Pilih Pelanggan --</option>
                {customerOptions.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
              </select>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input type="checkbox" checked={custSubForm.autoRenew} onChange={(e) => setCustSubForm({ ...custSubForm, autoRenew: e.target.checked })} />
                Perpanjang otomatis setiap siklus
              </label>
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Aktifkan Langganan Klien</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'pricing' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Servis</th><th className="px-4 py-3">Cabang</th><th className="px-4 py-3 text-right">Harga Dasar</th><th className="px-4 py-3 text-right">Harga Cabang</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {svcLocations.map((sl) => (
                  <tr key={sl.id}>
                    <td className="px-4 py-3 font-semibold">{sl.serviceName}</td>
                    <td className="px-4 py-3 text-xs">{sl.locationName}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs text-slate-500">Rp {sl.basePrice.toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs font-bold text-teal-700">Rp {(sl.priceOverride ?? sl.basePrice).toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/service-locations/${sl.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
                {svcLocations.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada override harga servis per cabang (POS memakai harga dasar).</td></tr>}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; await api.put('/service-locations', { serviceId: locPriceForm.serviceId || services[0]?.id, locationId: locPriceForm.locationId || locations[0]?.id, priceOverride: locPriceForm.priceOverride }); await loadSubmodules(); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Atur Harga Servis per Cabang</h2>
            <select value={locPriceForm.serviceId || services[0]?.id} onChange={(e) => setLocPriceForm({ ...locPriceForm, serviceId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select value={locPriceForm.locationId || locations[0]?.id} onChange={(e) => setLocPriceForm({ ...locPriceForm, locationId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <input type="number" min={0} required placeholder="Harga Override Cabang" value={locPriceForm.priceOverride} onChange={(e) => setLocPriceForm({ ...locPriceForm, priceOverride: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Harga Cabang</button>
          </form>
        </div>
      )}

      {tab === 'templates' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Templat</th><th className="px-4 py-3">Servis / Kategori</th><th className="px-4 py-3">Kolom Isian</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {svcTemplates.map((tp) => (
                  <tr key={tp.id}>
                    <td className="px-4 py-3 font-semibold">{tp.name}</td>
                    <td className="px-4 py-3 text-xs">{tp.serviceName ?? tp.categoryName ?? 'Umum'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{(tp.fieldsSchema ?? []).join(', ')}</td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/service-templates/${tp.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
                {svcTemplates.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada templat formulir layanan.</td></tr>}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; const fieldsSchema = tplForm.fieldsText.split(',').map((x) => x.trim()).filter(Boolean); await api.post('/service-templates', { name: tplForm.name, serviceId: tplForm.serviceId || null, categoryId: tplForm.categoryId || null, fieldsSchema }); await loadSubmodules(); setTplForm({ ...tplForm, name: '' }); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Buat Templat Servis</h2>
            <input required placeholder="Nama Templat (mis. Cek Pra-Vaksin)" value={tplForm.name} onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <select value={tplForm.serviceId} onChange={(e) => setTplForm({ ...tplForm, serviceId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="">-- Servis Terkait (Opsional) --</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <textarea rows={2} required placeholder="Kolom pisahkan koma" value={tplForm.fieldsText} onChange={(e) => setTplForm({ ...tplForm, fieldsText: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Templat</button>
          </form>
        </div>
      )}

      {tab === 'policies' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Kebijakan</th><th className="px-4 py-3">Pembatalan</th><th className="px-4 py-3">Perubahan</th><th className="px-4 py-3">Refund</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {policies.map((pol) => (
                  <tr key={pol.id}><td className="px-4 py-3 font-semibold">{pol.name}</td><td className="px-4 py-3 tabular-nums text-xs">H-{pol.cancellationWindowHours} jam</td><td className="px-4 py-3 tabular-nums text-xs">H-{pol.rescheduleWindowHours} jam</td><td className="px-4 py-3 tabular-nums text-xs">{pol.refundPercentage}%</td><td className="px-4 py-3"><StatusPill status={pol.status} /></td><td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/service-policies/${pol.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={handleAddPolicy} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Tambah Kebijakan Servis</h2>
            <input required placeholder="Nama Kebijakan" value={polForm.name} onChange={(e) => setPolForm({ ...polForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
              <label>Batal (jam)<input type="number" value={polForm.cancellationWindowHours} onChange={(e) => setPolForm({ ...polForm, cancellationWindowHours: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-2 py-1.5" /></label>
              <label>Ubah (jam)<input type="number" value={polForm.rescheduleWindowHours} onChange={(e) => setPolForm({ ...polForm, rescheduleWindowHours: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-2 py-1.5" /></label>
              <label>Refund %<input type="number" value={polForm.refundPercentage} onChange={(e) => setPolForm({ ...polForm, refundPercentage: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-2 py-1.5" /></label>
            </div>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Kebijakan</button>
          </form>
        </div>
      )}

      {tab === 'settings' && (
        <div className="max-w-lg space-y-4 rounded-2xl border bg-white p-4 sm:p-6" style={{ borderColor: 'var(--border-default)' }}>
          <h2 className="font-bold text-base">Pengaturan Global Servis &amp; Buffer Booking</h2>
          <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <label>Buffer Sebelum (menit)<input type="number" value={svcSettings.defaultBufferBeforeMin} onChange={(e) => setSvcSettings({ ...svcSettings, defaultBufferBeforeMin: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2" /></label>
            <label>Buffer Setelah (menit)<input type="number" value={svcSettings.defaultBufferAfterMin} onChange={(e) => setSvcSettings({ ...svcSettings, defaultBufferAfterMin: Number(e.target.value) })} className="mt-1 w-full rounded-xl border px-3 py-2" /></label>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={svcSettings.enforceGapBetweenBookings} onChange={(e) => setSvcSettings({ ...svcSettings, enforceGapBetweenBookings: e.target.checked })} />
            Wajib jaga waktu jeda antar booking berdekatan
          </label>
          <button type="button" onClick={() => void saveSettings()} className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan Pengaturan</button>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveService} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">{editing ? 'Edit Servis' : 'Tambah Servis'}</h2><button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button></div>
            <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <input required placeholder="Nama Servis" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-xl border px-3 py-2 sm:col-span-2" />
              <select value={form.categoryId ?? ''} onChange={(e) => setForm({ ...form, categoryId: e.target.value || null })} className="rounded-xl border px-3 py-2">
                <option value="">-- Kategori Servis --</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select value={form.policyId ?? ''} onChange={(e) => setForm({ ...form, policyId: e.target.value || null })} className="rounded-xl border px-3 py-2">
                <option value="">-- Kebijakan (Opsional) --</option>
                {policies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select value={form.serviceType} onChange={(e) => setForm({ ...form, serviceType: e.target.value as 'SERVICE' | 'CLASS' })} className="rounded-xl border px-3 py-2"><option value="SERVICE">SERVICE</option><option value="CLASS">CLASS</option></select>
              <input type="number" required placeholder="Tarif Dasar" value={form.basePrice} onChange={(e) => setForm({ ...form, basePrice: Number(e.target.value) })} className="rounded-xl border px-3 py-2" />
              <input type="number" required placeholder="Durasi (menit)" value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })} className="rounded-xl border px-3 py-2" />
              <input type="color" value={form.colorHex} onChange={(e) => setForm({ ...form, colorHex: e.target.value })} className="h-10 w-full rounded-xl border px-1 py-1" />
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
