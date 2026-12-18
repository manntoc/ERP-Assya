import React from 'react';
import { FileText, Printer, X } from 'lucide-react';
import type { ClinicBranding } from '../types/erp';
import { ClinicLetterhead } from './ClinicLetterhead';

export interface RxSlipItem {
  id: string;
  description: string;
  quantity: number;
  isPrescribed: boolean;
  isDispensed: boolean;
}

interface RxSlipModalProps {
  bookingId: string;
  locationName: string;
  customerName: string;
  patientName: string;
  species?: string | null;
  doctorName: string;
  diagnosisText?: string | null;
  items: RxSlipItem[];
  clinicBranding?: ClinicBranding;
  onClose: () => void;
}

/**
 * Formal printable Veterinary Prescription Slip ("Slip Resep Obat") modal supporting
 * either individual cart item slips or full prescribed item lists matching Kreloses.
 */
export const RxSlipModal: React.FC<RxSlipModalProps> = ({
  bookingId,
  locationName,
  customerName,
  patientName,
  species,
  doctorName,
  diagnosisText,
  items,
  clinicBranding,
  onClose,
}) => (
  <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
    <div className="max-h-[92vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl border bg-white p-4 text-xs shadow-2xl sm:p-6">
      <div className="flex items-center justify-between border-b pb-3">
        <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <FileText className="h-4 w-4 text-indigo-700" /> Slip Resep Obat Dokter Hewan
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
      </div>

      <div className="rounded-2xl border border-slate-300 p-5 space-y-4 print:border-0">
        <div className="flex items-start justify-between border-b pb-3">
          <ClinicLetterhead branding={clinicBranding} subtitle={`SLIP RESEP OBAT • ${locationName}`} />
          <div className="text-right text-[11px] text-slate-500">
            <div className="font-mono font-bold text-indigo-800">RX-{bookingId.slice(0, 8).toUpperCase()}</div>
            <div>Tgl: {new Date().toLocaleDateString('id-ID')}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3">
          <div><strong>Pemilik / Klien:</strong> {customerName}</div>
          <div><strong>Pasien:</strong> {patientName}{species ? ` (${species})` : ''}</div>
          <div><strong>Dokter Penulis:</strong> {doctorName || 'Dokter Klinik'}</div>
          <div><strong>Diagnosis:</strong> {diagnosisText || '-'}</div>
        </div>

        <div className="space-y-2">
          <div className="font-bold uppercase text-[11px] text-slate-600">R/ Daftar Item Obat &amp; Aturan</div>
          {items.map((it, idx) => (
            <div key={it.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
              <div>
                <div className="font-bold text-sm text-slate-900">R/ {idx + 1}. {it.description}</div>
                <div className="text-[11px] text-slate-500">
                  Status: {it.isDispensed ? 'Sudah Diserahkan Apotek' : it.isPrescribed ? 'Menunggu Racik / Serah Apotek' : 'Item Klinik'}
                </div>
              </div>
              <div className="text-sm font-bold tabular-nums text-indigo-800">No. &times;{it.quantity}</div>
            </div>
          ))}
        </div>

        <div className="flex justify-end pt-4">
          <div className="text-center w-44 border-t border-slate-400 pt-1.5 text-[11px] text-slate-600">
            Tanda Tangan Dokter<br />
            <strong className="text-slate-900">{doctorName || 'Dokter Penanggung Jawab'}</strong>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-xl border px-4 py-1.5 font-semibold">Tutup</button>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-1.5 font-semibold text-white">
          <Printer className="h-3.5 w-3.5" /> Cetak Slip Resep
        </button>
      </div>
    </div>
  </div>
);
