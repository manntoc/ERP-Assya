import React, { useEffect, useState } from 'react';
import { Handshake, Newspaper, PackageCheck, Percent, Settings2, ShieldCheck, TicketCheck, Trash2 } from 'lucide-react';
import type { CustomerItem, LocationItem, ServiceItem } from '../types/erp';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface PromotionsViewProps {
  locations: LocationItem[];
  services: ServiceItem[];
  customers?: CustomerItem[];
  liveConnected: boolean;
}

type PromoTab = 'discounts' | 'packages' | 'policies' | 'customerPackages' | 'partners' | 'articles' | 'settings';

interface DiscountTargetRow { id: string; targetKind: 'SERVICE' | 'PRODUCT'; targetId: string; targetName: string; }
interface DiscountRow { id: string; code: string | null; name: string; scope: string; discountType: string; discountValue: number; status: string; targets?: DiscountTargetRow[]; }
interface PackagePolicyRow { id: string; name: string; termsText: string; allowTransfer: boolean; allowPartialRefund: boolean; status: string; }
interface PackageRow { id: string; name: string; locationName: string; policyId?: string | null; policyName?: string | null; packagePrice: number; validityDays: number; status: string; }
interface ProductOption { id: string; name: string; }
interface CustomerPkgRow { id: string; customerId: string; customerName: string; packageName: string; totalUnits: number; remainingUnits: number; expiresAt: string | null; status: string; }
interface PartnerRow { id: string; name: string; partner_type: string; contact_name: string | null; phone: string | null; status: string; }
interface ArticleRow { id: string; title: string; summary: string | null; status: string; published_at: string | null; }

export const PromotionsView: React.FC<PromotionsViewProps> = ({ locations, services, customers = [], liveConnected }) => {
  const [tab, setTab] = useState<PromoTab>('discounts');
  const [discounts, setDiscounts] = useState<DiscountRow[]>([]);
  const [discForm, setDiscForm] = useState({ code: '', name: '', scope: 'PER_ORDER', discountType: 'PERCENTAGE', discountValue: 10, targetMode: 'ALL' as 'ALL' | 'SERVICE' | 'PRODUCT', targetId: services[0]?.id ?? '' });

  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [pkgPolicies, setPkgPolicies] = useState<PackagePolicyRow[]>([]);
  const [polForm, setPolForm] = useState({ name: '', termsText: '', allowTransfer: false, allowPartialRefund: false });
  const [pkgForm, setPkgForm] = useState({ name: '', locationId: locations[0]?.id ?? '', policyId: '', packagePrice: 500000, validityDays: 90, itemKind: 'SERVICE', itemRefId: services[0]?.id ?? '', quantity: 5 });
  const [productOptions, setProductOptions] = useState<ProductOption[]>([]);
  const [custPackages, setCustPackages] = useState<CustomerPkgRow[]>([]);
  const [enrollForm, setEnrollForm] = useState({ customerId: customers[0]?.id ?? '', promoPackageId: '' });

  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [partnerForm, setPartnerForm] = useState({ name: '', partnerType: 'CORPORATE', contactName: '', phone: '' });

  const [articles, setArticles] = useState<ArticleRow[]>([]);
  const [artForm, setArtForm] = useState({ title: '', summary: '', bodyMarkdown: '' });
  const [promoSettings, setPromoSettings] = useState({ expiryReminderEnabled: true, expiryReminderChannel: 'WHATSAPP', expiryReminderUnit: 'DAYS', expiryReminderTiming: 7 });
  const [settingsSaved, setSettingsSaved] = useState(false);

  const loadAll = async (listsOnly = false) => {
    if (!liveConnected) return;
    const [d, p, pols, prds, cp, pt, ar, ps] = await Promise.all([
      api.get<DiscountRow[]>('/promotions/discounts'),
      api.get<PackageRow[]>('/promotions/packages'),
      api.get<PackagePolicyRow[]>('/promotions/package-policies'),
      api.get<ProductOption[]>('/products').catch(() => [] as ProductOption[]),
      api.get<CustomerPkgRow[]>('/promotions/customer-packages'),
      api.get<PartnerRow[]>('/promotions/partners'),
      api.get<ArticleRow[]>('/promotions/articles'),
      listsOnly
        ? Promise.resolve(null)
        : api.get<{ expiryReminderEnabled: boolean; expiryReminderChannel: string; expiryReminderUnit: string; expiryReminderTiming: number }>('/promotions/settings'),
    ]);
    setDiscounts(d);
    setPackages(p);
    setPkgPolicies(pols);
    setProductOptions(prds);
    setCustPackages(cp);
    setPartners(pt);
    setArticles(ar);
    if (ps) setPromoSettings(ps);
  };

  useEffect(() => {
    void loadAll();
  }, [liveConnected]);

  useRealtimePoll(() => loadAll(true), 20000, liveConnected);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Promosi, Diskon, Paket &amp; Mitra</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Kelola diskon Per Order/Per Item, paket sesi/produk, mitra, dan artikel News Feed.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
          {([
            ['discounts', 'Diskon', <Percent className="h-3.5 w-3.5" />],
            ['packages', 'Paket Promosi', <PackageCheck className="h-3.5 w-3.5" />],
            ['policies', 'Kebijakan Paket', <ShieldCheck className="h-3.5 w-3.5" />],
            ['customerPackages', 'Paket Pelanggan (Redeem)', <TicketCheck className="h-3.5 w-3.5" />],
            ['partners', 'Mitra', <Handshake className="h-3.5 w-3.5" />],
            ['articles', 'News Feed', <Newspaper className="h-3.5 w-3.5" />],
            ['settings', 'Pengaturan', <Settings2 className="h-3.5 w-3.5" />],
          ] as Array<[PromoTab, string, React.ReactNode]>).map(([k, lbl, icon]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={tab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              {icon} {lbl}
            </button>
          ))}
        </div>
      </div>

      {tab === 'discounts' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama &amp; Kode</th><th className="px-4 py-3">Cakupan</th><th className="px-4 py-3">Nilai</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {discounts.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{d.name}</div>
                      <div className="text-xs font-mono text-teal-700">{d.code || '-'}</div>
                      {d.targets && d.targets.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {d.targets.map((t) => <span key={t.id} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">[{t.targetKind}] {t.targetName}</span>)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">{d.scope}</td>
                    <td className="px-4 py-3 tabular-nums text-xs font-bold">{d.discountType === 'PERCENTAGE' ? `${d.discountValue}%` : `Rp ${d.discountValue.toLocaleString('id-ID')}`}</td>
                    <td className="px-4 py-3"><StatusPill status={d.status} /></td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/promotions/discounts/${d.id}`); await loadAll(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              const targetId = discForm.targetId || (discForm.targetMode === 'SERVICE' ? services[0]?.id : productOptions[0]?.id) || '';
              const targets = discForm.targetMode !== 'ALL' && targetId ? [{ targetKind: discForm.targetMode, targetId }] : [];
              await api.post('/promotions/discounts', { code: discForm.code || null, name: discForm.name, scope: discForm.scope, discountType: discForm.discountType, discountValue: discForm.discountValue, targets });
              await loadAll();
              setDiscForm({ ...discForm, code: '', name: '' });
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Buat Diskon Baru</h2>
            <input required placeholder="Nama Diskon *" value={discForm.name} onChange={(e) => setDiscForm({ ...discForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input placeholder="Kode Promo (opsional)" value={discForm.code} onChange={(e) => setDiscForm({ ...discForm, code: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select value={discForm.scope} onChange={(e) => setDiscForm({ ...discForm, scope: e.target.value })} className="rounded-xl border px-3 py-2 text-sm"><option value="PER_ORDER">Per Order</option><option value="PER_ITEM">Per Item</option></select>
              <select value={discForm.discountType} onChange={(e) => setDiscForm({ ...discForm, discountType: e.target.value })} className="rounded-xl border px-3 py-2 text-sm"><option value="PERCENTAGE">Persen (%)</option><option value="FIXED_AMOUNT">Nominal (Rp)</option></select>
            </div>
            <input type="number" min={0} value={discForm.discountValue} onChange={(e) => setDiscForm({ ...discForm, discountValue: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <select value={discForm.targetMode} onChange={(e) => { const m = e.target.value as 'ALL' | 'SERVICE' | 'PRODUCT'; setDiscForm({ ...discForm, targetMode: m, targetId: m === 'SERVICE' ? (services[0]?.id ?? '') : (productOptions[0]?.id ?? '') }); }} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="ALL">Berlaku Semua Item</option>
              <option value="SERVICE">Target Servis Spesifik</option>
              <option value="PRODUCT">Target Produk Spesifik</option>
            </select>
            {discForm.targetMode !== 'ALL' && (
              <select value={discForm.targetId} onChange={(e) => setDiscForm({ ...discForm, targetId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
                {discForm.targetMode === 'SERVICE'
                  ? services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)
                  : productOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Diskon</button>
          </form>
        </div>
      )}

      {tab === 'packages' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Paket</th><th className="px-4 py-3">Lokasi</th><th className="px-4 py-3">Masa Berlaku</th><th className="px-4 py-3 text-right">Harga</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {packages.map((p) => <tr key={p.id}><td className="px-4 py-3"><div className="font-semibold">{p.name}</div>{p.policyName && <div className="text-[11px] text-teal-700">Kebijakan: {p.policyName}</div>}</td><td className="px-4 py-3 text-xs">{p.locationName}</td><td className="px-4 py-3 tabular-nums text-xs">{p.validityDays} hari</td><td className="px-4 py-3 text-right tabular-nums text-xs">Rp {p.packagePrice.toLocaleString('id-ID')}</td><td className="px-4 py-3"><StatusPill status={p.status} /></td><td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/promotions/packages/${p.id}`); await loadAll(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td></tr>)}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/promotions/packages', { ...pkgForm, policyId: pkgForm.policyId || null, locationId: pkgForm.locationId || locations[0]?.id, itemRefId: pkgForm.itemRefId || services[0]?.id }); await loadAll(); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Buat Paket Promosi</h2>
            <input required placeholder="Nama Paket (mis. 5x Grooming)" value={pkgForm.name} onChange={(e) => setPkgForm({ ...pkgForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <select value={pkgForm.itemRefId || services[0]?.id} onChange={(e) => setPkgForm({ ...pkgForm, itemRefId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <select value={pkgForm.policyId} onChange={(e) => setPkgForm({ ...pkgForm, policyId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="">-- Kebijakan Paket (Opsional) --</option>
              {pkgPolicies.map((pol) => <option key={pol.id} value={pol.id}>{pol.name}</option>)}
            </select>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input type="number" min={0} placeholder="Harga" value={pkgForm.packagePrice} onChange={(e) => setPkgForm({ ...pkgForm, packagePrice: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
              <input type="number" min={1} placeholder="Sesi/Qty" value={pkgForm.quantity} onChange={(e) => setPkgForm({ ...pkgForm, quantity: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
              <input type="number" min={1} placeholder="Hari" value={pkgForm.validityDays} onChange={(e) => setPkgForm({ ...pkgForm, validityDays: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
            </div>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Paket</button>
          </form>
        </div>
      )}

      {tab === 'policies' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Kebijakan</th><th className="px-4 py-3">Ketentuan</th><th className="px-4 py-3">Transfer / Refund</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {pkgPolicies.map((pol) => (
                  <tr key={pol.id}>
                    <td className="px-4 py-3 font-semibold">{pol.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{pol.termsText}</td>
                    <td className="px-4 py-3 text-xs">{pol.allowTransfer ? 'Boleh Transfer' : 'Non-Transfer'} • {pol.allowPartialRefund ? 'Partial Refund' : 'No Refund'}</td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/promotions/package-policies/${pol.id}`); await loadAll(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
                {pkgPolicies.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada kebijakan paket promosi.</td></tr>}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/promotions/package-policies', polForm); await loadAll(); setPolForm({ name: '', termsText: '', allowTransfer: false, allowPartialRefund: false }); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Buat Kebijakan Paket</h2>
            <input required placeholder="Nama Kebijakan" value={polForm.name} onChange={(e) => setPolForm({ ...polForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <textarea required rows={3} placeholder="Syarat & Ketentuan Paket" value={polForm.termsText} onChange={(e) => setPolForm({ ...polForm, termsText: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={polForm.allowTransfer} onChange={(e) => setPolForm({ ...polForm, allowTransfer: e.target.checked })} /> Izinkan pindah tangan / transfer klien</label>
            <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={polForm.allowPartialRefund} onChange={(e) => setPolForm({ ...polForm, allowPartialRefund: e.target.checked })} /> Izinkan partial refund sisa sesi</label>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Kebijakan</button>
          </form>
        </div>
      )}

      {tab === 'customerPackages' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Klien</th><th className="px-4 py-3">Paket</th><th className="px-4 py-3 text-right">Sisa Sesi</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Pemakaian</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {custPackages.map((cp) => (
                  <tr key={cp.id}>
                    <td className="px-4 py-3 font-semibold">{cp.customerName}</td>
                    <td className="px-4 py-3 text-xs">{cp.packageName}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs font-bold text-teal-700">{cp.remainingUnits} / {cp.totalUnits}</td>
                    <td className="px-4 py-3"><StatusPill status={cp.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {cp.status === 'ACTIVE' && cp.remainingUnits > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (liveConnected) {
                              await api.post(`/promotions/customer-packages/${cp.id}/redeem`);
                              await loadAll();
                            }
                          }}
                          className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          Redeem 1 Sesi
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {custPackages.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada klien yang terdaftar paket promosi.</td></tr>}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              const targetCust = enrollForm.customerId || customers[0]?.id;
              const targetPkg = enrollForm.promoPackageId || packages[0]?.id;
              if (!targetCust || !targetPkg) return;
              await api.post('/promotions/customer-packages', { customerId: targetCust, promoPackageId: targetPkg });
              await loadAll();
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Daftarkan Klien ke Paket</h2>
            <select value={enrollForm.customerId || customers[0]?.id} onChange={(e) => setEnrollForm({ ...enrollForm, customerId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
            </select>
            <select value={enrollForm.promoPackageId || packages[0]?.id || ''} onChange={(e) => setEnrollForm({ ...enrollForm, promoPackageId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {packages.map((pk) => <option key={pk.id} value={pk.id}>{pk.name} (Rp {pk.packagePrice.toLocaleString('id-ID')})</option>)}
            </select>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Aktifkan Paket Klien</button>
          </form>
        </div>
      )}

      {tab === 'partners' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Mitra</th><th className="px-4 py-3">Tipe</th><th className="px-4 py-3">Kontak</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {partners.map((pt) => <tr key={pt.id}><td className="px-4 py-3 font-semibold">{pt.name}</td><td className="px-4 py-3 text-xs">{pt.partner_type}</td><td className="px-4 py-3 text-xs">{pt.contact_name || '-'} ({pt.phone || '-'})</td><td className="px-4 py-3"><StatusPill status={pt.status} /></td><td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/promotions/partners/${pt.id}`); await loadAll(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td></tr>)}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/promotions/partners', partnerForm); await loadAll(); setPartnerForm({ name: '', partnerType: 'CORPORATE', contactName: '', phone: '' }); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Tambah Mitra Baru</h2>
            <input required placeholder="Nama Mitra *" value={partnerForm.name} onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input placeholder="PIC / Kontak" value={partnerForm.contactName} onChange={(e) => setPartnerForm({ ...partnerForm, contactName: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input placeholder="Telepon" value={partnerForm.phone} onChange={(e) => setPartnerForm({ ...partnerForm, phone: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Mitra</button>
          </form>
        </div>
      )}

      {tab === 'articles' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            {articles.map((a) => (
              <div key={a.id} className="rounded-2xl border bg-white p-4" style={{ borderColor: 'var(--border-default)' }}>
                <div className="flex justify-between"><span className="font-bold">{a.title}</span><StatusPill status={a.status} /></div>
                <p className="mt-1 text-xs text-slate-600">{a.summary || '-'}</p>
              </div>
            ))}
            {articles.length === 0 && <div className="rounded-2xl border border-dashed bg-white p-8 text-center text-xs text-slate-400">Belum ada artikel News Feed.</div>}
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/promotions/articles', artForm); await loadAll(); setArtForm({ title: '', summary: '', bodyMarkdown: '' }); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-5" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Terbitkan Artikel News Feed</h2>
            <input required placeholder="Judul Artikel *" value={artForm.title} onChange={(e) => setArtForm({ ...artForm, title: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input placeholder="Ringkasan" value={artForm.summary} onChange={(e) => setArtForm({ ...artForm, summary: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <textarea required rows={4} placeholder="Isi Artikel (Markdown)..." value={artForm.bodyMarkdown} onChange={(e) => setArtForm({ ...artForm, bodyMarkdown: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Terbitkan Artikel</button>
          </form>
        </div>
      )}

      {tab === 'settings' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!liveConnected) return;
            await api.put('/promotions/settings', promoSettings);
            setSettingsSaved(true);
            window.setTimeout(() => setSettingsSaved(false), 2500);
          }}
          className="max-w-lg space-y-4 rounded-2xl border bg-white p-6"
          style={{ borderColor: 'var(--border-default)' }}
        >
          <h2 className="font-bold text-base">Pengaturan Pengingat Masa Berlaku Paket Promosi</h2>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={promoSettings.expiryReminderEnabled} onChange={(e) => setPromoSettings({ ...promoSettings, expiryReminderEnabled: e.target.checked })} />
            Aktifkan pengingat otomatis sebelum paket pelanggan kedaluwarsa
          </label>
          <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
            <select value={promoSettings.expiryReminderChannel} onChange={(e) => setPromoSettings({ ...promoSettings, expiryReminderChannel: e.target.value })} className="rounded-xl border px-3 py-2">
              <option value="WHATSAPP">WhatsApp</option><option value="EMAIL">Email</option><option value="SMS">SMS</option><option value="IN_APP">In-App</option>
            </select>
            <input type="number" min={1} value={promoSettings.expiryReminderTiming} onChange={(e) => setPromoSettings({ ...promoSettings, expiryReminderTiming: Number(e.target.value) })} className="rounded-xl border px-3 py-2" />
            <select value={promoSettings.expiryReminderUnit} onChange={(e) => setPromoSettings({ ...promoSettings, expiryReminderUnit: e.target.value })} className="rounded-xl border px-3 py-2">
              <option value="DAYS">Hari Sebelum</option><option value="HOURS">Jam Sebelum</option>
            </select>
          </div>
          <div className="flex items-center gap-3">
            <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan Pengaturan Promosi</button>
            {settingsSaved && <span className="text-xs font-semibold text-emerald-700">Tersimpan!</span>}
          </div>
        </form>
      )}
    </div>
  );
};
