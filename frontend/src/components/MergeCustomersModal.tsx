import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, GitMerge, X } from 'lucide-react';
import type { CustomerItem } from '../types/erp';
import { api } from '../services/api';

interface CustomerPreviewCard {
  id: string;
  recordNumber: string;
  fullName: string;
  firstName: string;
  lastName: string;
  idType: string | null;
  idNumber: string | null;
  phone: string;
  email: string;
  addressText: string;
  creditBalance: number;
  subAccountsCount: number;
  appointmentsCount: number;
  invoicesCount: number;
  packagesCount: number;
}

interface MergePreviewResponse {
  source: CustomerPreviewCard;
  target: CustomerPreviewCard;
}

interface MergeCustomersModalProps {
  customers: CustomerItem[];
  initialSourceId?: string;
  initialTargetId?: string;
  liveConnected: boolean;
  onClose: () => void;
  onMerged: (targetId: string, summaryText: string) => Promise<void>;
}

/**
 * Side-by-side Customer Merge modal matching Kreloses "Gabungkan Klien": previews pet/booking/
 * invoice/credit counts before merging and lets staff swap source/target or resolve conflicts.
 */
export const MergeCustomersModal: React.FC<MergeCustomersModalProps> = ({
  customers,
  initialSourceId,
  initialTargetId,
  liveConnected,
  onClose,
  onMerged,
}) => {
  const [sourceId, setSourceId] = useState(initialSourceId || customers[1]?.id || '');
  const [targetId, setTargetId] = useState(initialTargetId || customers[0]?.id || '');
  const [preview, setPreview] = useState<MergePreviewResponse | null>(null);
  const [profilePolicy, setProfilePolicy] = useState<'FILL_MISSING' | 'USE_SOURCE' | 'KEEP_TARGET'>('FILL_MISSING');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!liveConnected || !sourceId || !targetId || sourceId === targetId) {
      setPreview(null);
      return;
    }
    let active = true;
    (async () => {
      try {
        const res = await api.get<MergePreviewResponse>(
          `/customers/merge-preview?sourceId=${encodeURIComponent(sourceId)}&targetId=${encodeURIComponent(targetId)}`,
        );
        if (active) setPreview(res);
      } catch {
        if (active) setPreview(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [liveConnected, sourceId, targetId]);

  const swapSides = () => {
    setSourceId(targetId);
    setTargetId(sourceId);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceId || !targetId || sourceId === targetId) {
      setErr('Klien Sumber dan Klien Utama harus berbeda.');
      return;
    }
    setSubmitting(true);
    setErr(null);
    try {
      const res = await api.post<{
        merged: boolean;
        summary?: { movedSubAccounts: number; movedAppointments: number; movedInvoices: number; transferredCredit: number };
      }>('/customers/merge', {
        sourceCustomerId: sourceId,
        targetCustomerId: targetId,
        resolutionStrategy: {
          profile: profilePolicy,
          firstName: profilePolicy,
          lastName: profilePolicy,
          idNumber: profilePolicy,
        },
      });
      const s = res.summary;
      const summaryText = s
        ? `Berhasil menggabungkan klien (${s.movedSubAccounts} hewan, ${s.movedAppointments} booking, ${s.movedInvoices} invoice, deposit Rp ${s.transferredCredit.toLocaleString('id-ID')} dipindahkan).`
        : 'Klien berhasil digabungkan.';
      await onMerged(targetId, summaryText);
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Gagal menggabungkan klien');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
      <form onSubmit={handleSubmit} className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border bg-white p-6 text-xs shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
              <GitMerge className="h-5 w-5 text-teal-700" /> Gabungkan Klien Duplikat (Merge Customers)
            </h2>
            <p className="text-slate-500">Memindahkan seluruh hewan, booking, rekam medis, invoice, paket, pengingat, &amp; deposit dari klien duplikat ke klien utama.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        {err && <div className="rounded-xl bg-rose-50 p-3 font-semibold text-rose-700">{err}</div>}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-11 items-end">
          <label className="md:col-span-5 font-semibold">
            Klien Sumber (Duplikat — akan diarsipkan)
            <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="mt-1 w-full rounded-xl border border-amber-300 bg-amber-50/40 px-3 py-2 font-normal">
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.fullName} ({c.recordNumber} • {c.phone})</option>
              ))}
            </select>
          </label>
          <div className="md:col-span-1 flex justify-center pb-1">
            <button type="button" onClick={swapSides} title="Tukar Sumber & Target" className="rounded-xl border p-2 text-slate-700 hover:bg-slate-50">
              <ArrowLeftRight className="h-4 w-4" />
            </button>
          </div>
          <label className="md:col-span-5 font-semibold">
            Klien Utama (Target — dipertahankan)
            <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="mt-1 w-full rounded-xl border border-emerald-400 bg-emerald-50/40 px-3 py-2 font-normal">
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.fullName} ({c.recordNumber} • {c.phone})</option>
              ))}
            </select>
          </label>
        </div>

        {preview && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {[
              { label: 'DATA SUMBER (AKAN DIPINDAH)', data: preview.source, tone: 'border-amber-200 bg-amber-50/50' },
              { label: 'KLIEN UTAMA (DIPERTAHANKAN)', data: preview.target, tone: 'border-emerald-200 bg-emerald-50/50' },
            ].map((side) => (
              <div key={side.label} className={`rounded-xl border p-3.5 space-y-1.5 ${side.tone}`}>
                <div className="text-[10px] font-bold uppercase text-slate-600">{side.label}</div>
                <div className="text-sm font-bold text-slate-900">{side.data.fullName} <span className="font-mono text-xs font-normal text-slate-500">({side.data.recordNumber})</span></div>
                <div>Telp: <strong>{side.data.phone}</strong> • Email: <strong>{side.data.email}</strong></div>
                <div>ID ({side.data.idType || 'KTP'}): <strong>{side.data.idNumber || '-'}</strong></div>
                <div className="text-slate-600">Alamat: {side.data.addressText}</div>
                <div className="grid grid-cols-4 gap-1.5 pt-2 border-t text-center tabular-nums">
                  <div className="rounded bg-white p-1.5 border"><div className="font-bold text-teal-800">{side.data.subAccountsCount}</div><div className="text-[10px] text-slate-500">Hewan</div></div>
                  <div className="rounded bg-white p-1.5 border"><div className="font-bold text-slate-800">{side.data.appointmentsCount}</div><div className="text-[10px] text-slate-500">Booking</div></div>
                  <div className="rounded bg-white p-1.5 border"><div className="font-bold text-slate-800">{side.data.invoicesCount}</div><div className="text-[10px] text-slate-500">Invoice</div></div>
                  <div className="rounded bg-white p-1.5 border"><div className="font-bold text-emerald-700">Rp {Math.round(side.data.creditBalance).toLocaleString('id-ID')}</div><div className="text-[10px] text-slate-500">Deposit</div></div>
                </div>
              </div>
            ))}
          </div>
        )}

        <label className="block font-semibold">
          Strategi Penyatuan Field Profil
          <select value={profilePolicy} onChange={(e) => setProfilePolicy(e.target.value as typeof profilePolicy)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal">
            <option value="FILL_MISSING">Pertahankan Data Klien Utama &amp; Lengkapi Kolom Kosong dari Sumber (Disarankan)</option>
            <option value="KEEP_TARGET">Pertahankan Sepenuhnya Data Profil Klien Utama</option>
            <option value="USE_SOURCE">Timpa Profil Klien Utama dengan Nama &amp; ID dari Klien Sumber</option>
          </select>
        </label>

        <label className="inline-flex items-center gap-2 font-semibold text-rose-800">
          <input type="checkbox" required checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          Saya mengerti klien sumber akan digabungkan permanen ke klien utama (tetap tercatat di Audit Log).
        </label>

        <div className="flex justify-end gap-2 border-t pt-3">
          <button type="button" onClick={onClose} className="rounded-xl border px-4 py-2 font-semibold">Batal</button>
          <button type="submit" disabled={submitting || !confirmed || sourceId === targetId} className="rounded-xl bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
            {submitting ? 'Menggabungkan...' : 'Gabungkan Sekarang'}
          </button>
        </div>
      </form>
    </div>
  );
};
