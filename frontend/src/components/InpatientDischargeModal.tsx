import React, { useState } from 'react';
import { FileCheck2, Pill, Plus, Printer, Trash2, X } from 'lucide-react';
import type { ClinicBranding, ProductItem } from '../types/erp';
import { api } from '../services/api';
import { ClinicLetterhead } from './ClinicLetterhead';

export interface DischargeSummaryRecord {
  id: string;
  summaryNumber: string;
  dischargeCondition: string;
  finalDiagnosis: string;
  hospitalCourse: string | null;
  homeCareInstructions: string;
  dietRestrictions: string | null;
  followUpDate: string | null;
  takeHomeMeds: Array<{ productId?: string; productName: string; quantity: number; dosageInstruction?: string }>;
  dischargedAt: string;
  dischargedByName?: string | null;
}

interface InpatientDischargeModalProps {
  bookingId: string;
  patientName: string;
  species?: string | null;
  customerName: string;
  facilityName: string;
  diagnosisText?: string | null;
  clinicBranding?: ClinicBranding;
  products: ProductItem[];
  existingSummary?: DischargeSummaryRecord | null;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}

interface TakeHomeRow {
  productId: string;
  quantity: number;
  dosageInstruction: string;
}

/**
 * Inpatient discharge wizard & printable medical resume with take-home prescriptions,
 * cage sterilization transition, follow-up reminder creation, and billing routing.
 */
export const InpatientDischargeModal: React.FC<InpatientDischargeModalProps> = ({
  bookingId,
  patientName,
  species,
  customerName,
  facilityName,
  diagnosisText,
  clinicBranding,
  products,
  existingSummary,
  onClose,
  onCompleted,
}) => {
  const sellableProducts = products.filter((p) => p.productType !== 'GROUP');
  const [summaryRecord, setSummaryRecord] = useState<DischargeSummaryRecord | null>(existingSummary ?? null);
  const [dischargeCondition, setDischargeCondition] = useState<'IMPROVED' | 'RECOVERED' | 'STABLE_HOME_CARE' | 'REFERRED'>('IMPROVED');
  const [finalDiagnosis, setFinalDiagnosis] = useState(diagnosisText || '');
  const [hospitalCourse, setHospitalCourse] = useState('Kondisi stabil, nafsu makan membaik, tanda vital dalam rentang normal.');
  const [homeCareInstructions, setHomeCareInstructions] = useState('Berikan obat sesuai jadwal, jaga kandang tetap kering & hangat, pantau nafsu makan.');
  const [dietRestrictions, setDietRestrictions] = useState('Pakan basah / pemulihan porsi kecil namun sering selama 3 hari pertama.');
  const [followUpDate, setFollowUpDate] = useState(() => {
    const d = new Date(Date.now() + 5 * 86400 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [sendToPayment, setSendToPayment] = useState(true);
  const [meds, setMeds] = useState<TakeHomeRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const addMedRow = () => {
    const first = sellableProducts[0];
    if (!first) return;
    setMeds((prev) => [...prev, { productId: first.id, quantity: 1, dosageInstruction: '2x sehari setelah makan selama 5 hari' }]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr(null);
    try {
      const res = await api.post<{ summary: DischargeSummaryRecord }>(`/appointments/${bookingId}/discharge-package`, {
        dischargeCondition,
        finalDiagnosis,
        hospitalCourse,
        homeCareInstructions,
        dietRestrictions: dietRestrictions || null,
        followUpDate: followUpDate || null,
        reminderChannel: 'WHATSAPP',
        sendToPayment,
        takeHomeMeds: meds,
      });
      setSummaryRecord(res.summary);
      await onCompleted();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Gagal memproses paket pemulangan');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border bg-white p-6 text-xs shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
              <FileCheck2 className="h-5 w-5 text-emerald-700" /> Paket Pemulangan Rawat Inap &amp; Resume Medis
            </h2>
            <div className="text-slate-500">
              Pasien: <strong>{patientName}</strong>{species ? ` (${species})` : ''} • Pemilik: <strong>{customerName}</strong> • Kandang: {facilityName}
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        {summaryRecord ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900 font-semibold">
              Resume Pemulangan <strong>{summaryRecord.summaryNumber}</strong> tersimpan. Kandang telah ditandai perlu sterilisasi &amp; jadwal kontrol telah dibuat.
            </div>
            <div className="rounded-2xl border border-slate-300 bg-white p-6 space-y-4 print:border-0">
              <div className="flex items-start justify-between border-b pb-4">
                <ClinicLetterhead branding={clinicBranding} subtitle="RESUME MEDIS PEMULANGAN RAWAT INAP" />
                <div className="text-right">
                  <div className="font-mono text-sm font-bold text-teal-800">{summaryRecord.summaryNumber}</div>
                  <div className="text-[11px] text-slate-500">Tgl Pulang: {new Date(summaryRecord.dischargedAt).toLocaleString('id-ID')}</div>
                  <div className="mt-1 inline-block rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Kondisi: {summaryRecord.dischargeCondition}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
                <div><strong>Nama Pasien:</strong> {patientName} {species ? `(${species})` : ''}</div>
                <div><strong>Pemilik:</strong> {customerName}</div>
                <div><strong>Diagnosis Akhir:</strong> {summaryRecord.finalDiagnosis}</div>
                <div><strong>Jadwal Kontrol:</strong> {summaryRecord.followUpDate || '-'}</div>
              </div>

              {summaryRecord.hospitalCourse && (
                <div>
                  <div className="font-bold text-slate-700 uppercase text-[11px]">Ringkasan Perawatan di Klinik</div>
                  <p className="mt-1 whitespace-pre-line text-slate-800">{summaryRecord.hospitalCourse}</p>
                </div>
              )}

              <div>
                <div className="font-bold text-slate-700 uppercase text-[11px]">Instruksi Perawatan di Rumah</div>
                <p className="mt-1 whitespace-pre-line text-slate-800">{summaryRecord.homeCareInstructions}</p>
              </div>

              {summaryRecord.dietRestrictions && (
                <div>
                  <div className="font-bold text-slate-700 uppercase text-[11px]">Anjuran Pakan / Pantangan</div>
                  <p className="mt-1 text-slate-800">{summaryRecord.dietRestrictions}</p>
                </div>
              )}

              {summaryRecord.takeHomeMeds.length > 0 && (
                <div>
                  <div className="font-bold text-slate-700 uppercase text-[11px] mb-1.5">Obat Bawa Pulang (Resep Apotek)</div>
                  <div className="space-y-1">
                    {summaryRecord.takeHomeMeds.map((m, i) => (
                      <div key={i} className="flex justify-between rounded-lg border px-3 py-1.5">
                        <span><strong>{m.productName}</strong> — {m.dosageInstruction || 'Sesuai petunjuk dokter'}</span>
                        <span className="font-bold tabular-nums">&times;{m.quantity}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-xl border px-4 py-2 font-semibold">Tutup</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">
                <Printer className="h-4 w-4" /> Cetak Resume Medis
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {err && <div className="rounded-xl bg-rose-50 p-3 font-semibold text-rose-700">{err}</div>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="font-semibold">
                Kondisi Saat Pulang *
                <select value={dischargeCondition} onChange={(e) => setDischargeCondition(e.target.value as typeof dischargeCondition)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal">
                  <option value="IMPROVED">Membaik (Pulang Terpantau)</option>
                  <option value="RECOVERED">Sembuh Total</option>
                  <option value="STABLE_HOME_CARE">Stabil — Lanjut Rawat Rumah</option>
                  <option value="REFERRED">Rujuk Fasilitas Lanjutan</option>
                </select>
              </label>
              <label className="font-semibold">
                Diagnosis Akhir *
                <input required value={finalDiagnosis} onChange={(e) => setFinalDiagnosis(e.target.value)} placeholder="Mis. Gastroenteritis Akut Teratasi" className="mt-1 w-full rounded-xl border px-3 py-2 font-normal" />
              </label>
            </div>

            <label className="block font-semibold">
              Ringkasan Tindakan &amp; Perkembangan Selama Rawat Inap
              <textarea rows={2} value={hospitalCourse} onChange={(e) => setHospitalCourse(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal" />
            </label>

            <label className="block font-semibold">
              Instruksi Perawatan Rumah Untuk Pemilik *
              <textarea required rows={3} value={homeCareInstructions} onChange={(e) => setHomeCareInstructions(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal" />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="font-semibold">
                Anjuran / Pantangan Pakan
                <input value={dietRestrictions} onChange={(e) => setDietRestrictions(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal" />
              </label>
              <label className="font-semibold">
                Tanggal Kontrol Ulang (Auto Pengingat WhatsApp)
                <input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal" />
              </label>
            </div>

            <div className="rounded-xl border bg-slate-50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 flex items-center gap-1.5"><Pill className="h-3.5 w-3.5 text-indigo-700" /> Obat Bawa Pulang (Auto Masuk Resep &amp; Keranjang Apotek)</span>
                <button type="button" onClick={addMedRow} className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-1 font-semibold text-white">
                  <Plus className="h-3 w-3" /> Tambah Obat
                </button>
              </div>
              {meds.map((m, idx) => (
                <div key={idx} className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-12">
                  <select
                    value={m.productId}
                    onChange={(e) => setMeds((prev) => prev.map((row, i) => (i === idx ? { ...row, productId: e.target.value } : row)))}
                    className="rounded-lg border bg-white px-2 py-1.5 sm:col-span-5"
                  >
                    {sellableProducts.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0.5}
                    step="0.5"
                    value={m.quantity}
                    onChange={(e) => setMeds((prev) => prev.map((row, i) => (i === idx ? { ...row, quantity: Number(e.target.value) || 1 } : row)))}
                    className="rounded-lg border bg-white px-2 py-1.5 tabular-nums sm:col-span-2"
                  />
                  <input
                    placeholder="Aturan pakai..."
                    value={m.dosageInstruction}
                    onChange={(e) => setMeds((prev) => prev.map((row, i) => (i === idx ? { ...row, dosageInstruction: e.target.value } : row)))}
                    className="rounded-lg border bg-white px-2 py-1.5 sm:col-span-4"
                  />
                  <button type="button" onClick={() => setMeds((prev) => prev.filter((_, i) => i !== idx))} className="flex justify-center text-rose-600 sm:col-span-1"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              {meds.length === 0 && <div className="text-slate-400">Tidak ada obat bawa pulang (opsional). Jika ditambahkan, antrean otomatis diarahkan ke tahap Apotek.</div>}
            </div>

            <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
              <input type="checkbox" checked={sendToPayment} onChange={(e) => setSendToPayment(e.target.checked)} />
              Arahkan pasien ke antrean Pembayaran / Apotek setelah pulang &amp; tagihkan sewa kandang hari terakhir
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button type="button" onClick={onClose} className="rounded-xl border px-4 py-2 font-semibold">Batal</button>
              <button type="submit" disabled={submitting} className="rounded-xl bg-emerald-700 px-5 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                {submitting ? 'Memproses...' : 'Pulangkan Pasien & Terbitkan Resume'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
