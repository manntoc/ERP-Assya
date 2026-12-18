import React, { useEffect, useState } from 'react';
import { ExternalLink, FileText, Printer, ShieldCheck, Syringe, Trash2, UploadCloud, X } from 'lucide-react';
import type { ClinicBranding } from '../types/erp';
import { ClinicLetterhead } from './ClinicLetterhead';
import { api } from '../services/api';

export interface VaccinationRecordItem {
  id: string;
  recordKind: 'VACCINE' | 'DEWORMING' | 'ECTOPARASITE' | 'HEALTH_CHECK';
  vaccineName: string;
  batchNumber: string | null;
  doseText: string | null;
  weightKg: number | null;
  temperatureC: number | null;
  administeredDate: string;
  nextDueDate: string | null;
  certificateNo: string;
  notes: string | null;
  vetName: string;
  vetRegistrationNo?: string | null;
  isDueSoon?: boolean;
}

export interface MedicalAttachmentItem {
  id: string;
  category: 'LAB_RESULT' | 'RADIOLOGY' | 'ULTRASOUND' | 'PHOTO' | 'DOCUMENT';
  title: string;
  fileUrl: string;
  storageDriver: string;
  resultSummary: string | null;
  isVisibleInPortal: boolean;
  uploaderName?: string;
  createdAt: string;
}

interface PatientHealthBookModalProps {
  subAccountId: string;
  patientName: string;
  ownerName: string;
  species?: string | null;
  breed?: string | null;
  appointmentId?: string | null;
  clinicBranding?: ClinicBranding;
  liveConnected: boolean;
  onClose: () => void;
  onUpdated?: () => Promise<void> | void;
}

export const PatientHealthBookModal: React.FC<PatientHealthBookModalProps> = ({
  subAccountId,
  patientName,
  ownerName,
  species,
  breed,
  appointmentId,
  clinicBranding,
  liveConnected,
  onClose,
  onUpdated,
}) => {
  const [activeSection, setActiveSection] = useState<'vaccinations' | 'attachments'>('vaccinations');
  const [vaccinations, setVaccinations] = useState<VaccinationRecordItem[]>([]);
  const [attachments, setAttachments] = useState<MedicalAttachmentItem[]>([]);
  const [certPreview, setCertPreview] = useState<VaccinationRecordItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [vacForm, setVacForm] = useState({
    recordKind: 'VACCINE' as VaccinationRecordItem['recordKind'],
    vaccineName: '',
    batchNumber: '',
    doseText: '1 Dosis (1 ml)',
    weightKg: '',
    temperatureC: '',
    administeredDate: new Date().toISOString().slice(0, 10),
    nextDueDate: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    notes: '',
    reminderChannel: 'WHATSAPP' as 'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP',
  });

  const [attCategory, setAttCategory] = useState<MedicalAttachmentItem['category']>('LAB_RESULT');
  const [attTitle, setAttTitle] = useState('');
  const [attSummary, setAttSummary] = useState('');
  const [attVisiblePortal, setAttVisiblePortal] = useState(true);
  const [attFile, setAttFile] = useState<File | null>(null);

  const loadAll = async () => {
    if (!liveConnected) return;
    const [vacRes, attRes] = await Promise.all([
      api.get<{ records: VaccinationRecordItem[] }>(`/patients/${subAccountId}/vaccinations`),
      api.get<MedicalAttachmentItem[]>(`/patients/${subAccountId}/attachments`),
    ]);
    setVaccinations(vacRes.records);
    setAttachments(attRes);
  };

  useEffect(() => {
    void loadAll();
  }, [subAccountId, liveConnected]);

  const handleSaveVaccination = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveConnected) return;
    const res = await api.post<{ certificateNo: string }>(`/patients/${subAccountId}/vaccinations`, {
      ...vacForm,
      appointmentId: appointmentId || null,
      weightKg: vacForm.weightKg ? Number(vacForm.weightKg) : null,
      temperatureC: vacForm.temperatureC ? Number(vacForm.temperatureC) : null,
      nextDueDate: vacForm.nextDueDate || null,
    });
    setVacForm({ ...vacForm, vaccineName: '', batchNumber: '', notes: '' });
    setNotice(`Catatan vaksinasi tersimpan (${res.certificateNo}) + pengingat booster dijadwalkan.`);
    await loadAll();
    if (onUpdated) await onUpdated();
  };

  const handleUploadAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveConnected || !attFile) return;
    const fd = new FormData();
    fd.append('category', attCategory);
    fd.append('title', attTitle);
    fd.append('file', attFile);
    if (appointmentId) fd.append('appointmentId', appointmentId);
    if (attSummary) fd.append('resultSummary', attSummary);
    fd.append('isVisibleInPortal', attVisiblePortal ? '1' : '0');

    const res = await api.upload<{ storageDriver: string }>(`/patients/${subAccountId}/attachments`, fd);
    setAttTitle('');
    setAttSummary('');
    setAttFile(null);
    setNotice(`Lampiran medis berhasil diunggah (${res.storageDriver}).`);
    await loadAll();
    if (onUpdated) await onUpdated();
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-900/60 p-4">
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border bg-white p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Buku Kesehatan, Vaksinasi &amp; Lampiran Lab: {patientName}</h2>
            <p className="text-xs text-slate-500">Pemilik: {ownerName} • {species || 'Hewan'}{breed ? ` (${breed})` : ''}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex flex-wrap rounded-xl border bg-slate-50 p-1 text-xs font-semibold">
              <button type="button" onClick={() => setActiveSection('vaccinations')} className="rounded-lg px-3 py-1.5" style={activeSection === 'vaccinations' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>
                <Syringe className="mr-1 inline h-3.5 w-3.5" /> Kartu Vaksin ({vaccinations.length})
              </button>
              <button type="button" onClick={() => setActiveSection('attachments')} className="rounded-lg px-3 py-1.5" style={activeSection === 'attachments' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>
                <FileText className="mr-1 inline h-3.5 w-3.5" /> Hasil Lab / USG ({attachments.length})
              </button>
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
          </div>
        </div>

        {notice && <div className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">{notice}</div>}

        {certPreview ? (
          <div className="rounded-2xl border-2 border-teal-700 bg-white p-6 space-y-4 text-xs">
            <ClinicLetterhead branding={clinicBranding} subtitle="SERTIFIKAT VAKSINASI & KETERANGAN KESEHATAN HEWAN" />
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
              <div><span className="text-slate-500">No. Sertifikat:</span> <strong className="font-mono">{certPreview.certificateNo}</strong></div>
              <div><span className="text-slate-500">Tanggal Tindakan:</span> <strong>{certPreview.administeredDate}</strong></div>
              <div><span className="text-slate-500">Nama Pasien / Hewan:</span> <strong>{patientName} ({species || '-'}{breed ? ` • ${breed}` : ''})</strong></div>
              <div><span className="text-slate-500">Pemilik:</span> <strong>{ownerName}</strong></div>
              <div><span className="text-slate-500">Vaksin / Tindakan:</span> <strong>{certPreview.vaccineName} ({certPreview.recordKind})</strong></div>
              <div><span className="text-slate-500">No. Batch / Dosis:</span> <strong>{certPreview.batchNumber || '-'} • {certPreview.doseText || '-'}</strong></div>
              <div><span className="text-slate-500">Berat / Suhu:</span> <strong>{certPreview.weightKg ? `${certPreview.weightKg} kg` : '-'} / {certPreview.temperatureC ? `${certPreview.temperatureC} °C` : '-'}</strong></div>
              <div><span className="text-slate-500">Jadwal Booster Berikutnya:</span> <strong className="text-teal-800">{certPreview.nextDueDate || '-'}</strong></div>
            </div>
            {certPreview.notes && <div className="text-slate-700">Catatan Dokter: {certPreview.notes}</div>}
            <div className="flex items-center justify-between border-t pt-4">
              <div className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                <ShieldCheck className="h-4 w-4" /> Dokter Pemeriksa: {certPreview.vetName} {certPreview.vetRegistrationNo ? `(STR: ${certPreview.vetRegistrationNo})` : ''}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setCertPreview(null)} className="rounded-xl border px-3.5 py-1.5 font-semibold">Kembali</button>
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-1.5 font-semibold text-white">
                  <Printer className="h-3.5 w-3.5" /> Cetak Sertifikat
                </button>
              </div>
            </div>
          </div>
        ) : activeSection === 'vaccinations' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <form onSubmit={handleSaveVaccination} className="space-y-2.5 rounded-2xl border bg-slate-50/60 p-4 text-xs lg:col-span-5">
              <h3 className="font-bold text-sm text-slate-800">+ Catat Vaksin / Obat Cacing</h3>
              <select value={vacForm.recordKind} onChange={(e) => setVacForm({ ...vacForm, recordKind: e.target.value as VaccinationRecordItem['recordKind'] })} className="w-full rounded-xl border bg-white px-3 py-2">
                <option value="VACCINE">Vaksinasi (Vaccine)</option>
                <option value="DEWORMING">Obat Cacing (Deworming)</option>
                <option value="ECTOPARASITE">Anti Kutu / Ektoparasit</option>
                <option value="HEALTH_CHECK">Surat Keterangan Sehat</option>
              </select>
              <input required placeholder="Nama Vaksin / Produk (mis. Felocel 4 / Rabies) *" value={vacForm.vaccineName} onChange={(e) => setVacForm({ ...vacForm, vaccineName: e.target.value })} className="w-full rounded-xl border bg-white px-3 py-2" />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input placeholder="No. Batch / Lot" value={vacForm.batchNumber} onChange={(e) => setVacForm({ ...vacForm, batchNumber: e.target.value })} className="rounded-xl border bg-white px-3 py-2" />
                <input placeholder="Dosis (1 ml)" value={vacForm.doseText} onChange={(e) => setVacForm({ ...vacForm, doseText: e.target.value })} className="rounded-xl border bg-white px-3 py-2" />
                <input type="number" step="0.01" placeholder="Berat (kg)" value={vacForm.weightKg} onChange={(e) => setVacForm({ ...vacForm, weightKg: e.target.value })} className="rounded-xl border bg-white px-3 py-2" />
                <input type="number" step="0.1" placeholder="Suhu (°C)" value={vacForm.temperatureC} onChange={(e) => setVacForm({ ...vacForm, temperatureC: e.target.value })} className="rounded-xl border bg-white px-3 py-2" />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="block"><span className="text-[11px] text-slate-500">Tgl Pemberian *</span><input type="date" required value={vacForm.administeredDate} onChange={(e) => setVacForm({ ...vacForm, administeredDate: e.target.value })} className="mt-0.5 w-full rounded-xl border bg-white px-2.5 py-1.5" /></label>
                <label className="block"><span className="text-[11px] text-slate-500">Booster Berikutnya</span><input type="date" value={vacForm.nextDueDate} onChange={(e) => setVacForm({ ...vacForm, nextDueDate: e.target.value })} className="mt-0.5 w-full rounded-xl border bg-white px-2.5 py-1.5" /></label>
              </div>
              <select value={vacForm.reminderChannel} onChange={(e) => setVacForm({ ...vacForm, reminderChannel: e.target.value as typeof vacForm.reminderChannel })} className="w-full rounded-xl border bg-white px-3 py-2">
                <option value="WHATSAPP">Pengingat Booster via WhatsApp</option>
                <option value="EMAIL">Pengingat Booster via Email</option>
                <option value="IN_APP">Pengingat Internal</option>
              </select>
              <textarea rows={2} placeholder="Catatan klinis..." value={vacForm.notes} onChange={(e) => setVacForm({ ...vacForm, notes: e.target.value })} className="w-full rounded-xl border bg-white px-3 py-2" />
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white hover:bg-teal-800">Simpan &amp; Terbitkan Sertifikat</button>
            </form>

            <div className="space-y-2.5 lg:col-span-7 text-xs">
              {vaccinations.map((v) => (
                <div key={v.id} className="rounded-xl border p-3.5 flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">{v.recordKind}</span>
                      <span className="font-bold text-sm text-slate-900">{v.vaccineName}</span>
                      <span className="font-mono text-[11px] text-slate-400">{v.certificateNo}</span>
                    </div>
                    <div className="text-slate-600">Diberikan: <strong>{v.administeredDate}</strong> {v.batchNumber ? `• Batch: ${v.batchNumber}` : ''} {v.weightKg ? `• ${v.weightKg} kg` : ''}</div>
                    <div className="text-slate-500">Dokter: {v.vetName} {v.nextDueDate ? <span className="ml-2 font-semibold text-amber-700">• Booster: {v.nextDueDate}</span> : null}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setCertPreview(v)} className="inline-flex items-center gap-1 rounded-lg border border-teal-700 px-2.5 py-1 font-semibold text-teal-700 hover:bg-teal-50">
                      <Printer className="h-3 w-3" /> Sertifikat
                    </button>
                    <button type="button" onClick={async () => { await api.delete(`/patients/${subAccountId}/vaccinations/${v.id}`); await loadAll(); }} className="rounded p-1 text-rose-600 hover:bg-rose-50">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {vaccinations.length === 0 && <div className="rounded-2xl border border-dashed p-8 text-center text-slate-400">Belum ada riwayat vaksinasi atau obat cacing tercatat.</div>}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 text-xs">
            <form onSubmit={handleUploadAttachment} className="space-y-2.5 rounded-2xl border bg-slate-50/60 p-4 lg:col-span-5">
              <h3 className="font-bold text-sm text-slate-800 flex items-center gap-1.5"><UploadCloud className="h-4 w-4 text-blue-700" /> Unggah Hasil Lab / Radiologi</h3>
              <select value={attCategory} onChange={(e) => setAttCategory(e.target.value as MedicalAttachmentItem['category'])} className="w-full rounded-xl border bg-white px-3 py-2">
                <option value="LAB_RESULT">Hasil Cek Darah / Lab</option>
                <option value="RADIOLOGY">Rontgen / X-Ray</option>
                <option value="ULTRASOUND">USG (Ultrasound)</option>
                <option value="PHOTO">Foto Klinis Luka / Lesi</option>
                <option value="DOCUMENT">Dokumen Rujukan / PDF</option>
              </select>
              <input required placeholder="Judul Pemeriksaan (mis. Hematologi Lengkap) *" value={attTitle} onChange={(e) => setAttTitle(e.target.value)} className="w-full rounded-xl border bg-white px-3 py-2" />
              <input type="file" required accept="image/*,.pdf" onChange={(e) => setAttFile(e.target.files?.[0] ?? null)} className="w-full rounded-xl border bg-white px-2.5 py-1.5" />
              <textarea rows={3} placeholder="Ringkasan interpretasi hasil untuk dokter & pemilik hewan..." value={attSummary} onChange={(e) => setAttSummary(e.target.value)} className="w-full rounded-xl border bg-white px-3 py-2" />
              <label className="flex items-center gap-2 font-semibold text-slate-700">
                <input type="checkbox" checked={attVisiblePortal} onChange={(e) => setAttVisiblePortal(e.target.checked)} />
                Tampilkan di Portal Pemilik Hewan
              </label>
              <button type="submit" className="w-full rounded-xl bg-blue-700 py-2 font-semibold text-white hover:bg-blue-800">Unggah Lampiran Medis</button>
            </form>

            <div className="space-y-2.5 lg:col-span-7">
              {attachments.map((att) => (
                <div key={att.id} className="rounded-xl border p-3.5 flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">{att.category}</span>
                      <span className="font-bold text-sm text-slate-900">{att.title}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{att.storageDriver}</span>
                    </div>
                    {att.resultSummary && <p className="text-slate-600">{att.resultSummary}</p>}
                    <div className="text-[11px] text-slate-400">{new Date(att.createdAt).toLocaleString('id-ID')} • {att.isVisibleInPortal ? 'Tampil di Portal Klien' : 'Internal Klinik'}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a href={att.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-blue-700 px-2.5 py-1 font-semibold text-blue-700 hover:bg-blue-50">
                      <ExternalLink className="h-3 w-3" /> Buka
                    </a>
                    <button type="button" onClick={async () => { await api.delete(`/patients/${subAccountId}/attachments/${att.id}`); await loadAll(); }} className="rounded p-1 text-rose-600 hover:bg-rose-50">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {attachments.length === 0 && <div className="rounded-2xl border border-dashed p-8 text-center text-slate-400">Belum ada lampiran hasil lab, USG, atau rontgen.</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
