import React, { useState } from 'react';
import { LineChart, Plus, TableProperties, Trash2, X } from 'lucide-react';
import { api } from '../services/api';

export interface VitalRecordRow {
  id: string;
  temperatureC: number | null;
  weightKg: number | null;
  behavior: string | null;
  bcsScore: number | null;
  bloodGlucose: number | null;
  mapBp: number | null;
  crtSec: number | null;
  heartRateBpm: number | null;
  mucousMembrane: string | null;
  spo2Percent: number | null;
  respiratoryRateBpm: number | null;
  recordedAt: string;
}

export interface VitalMetricMeta {
  key: string;
  title: string;
  unit: string;
}

interface VitalTrendAndBulkModalProps {
  bookingId: string;
  patientName: string;
  vitals: VitalRecordRow[];
  metrics: VitalMetricMeta[];
  initialMode: 'CHART' | 'BULK';
  initialMetricKey?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

interface BulkEntryRow {
  recordedAt: string;
  temperatureC: string;
  weightKg: string;
  heartRateBpm: string;
  respiratoryRateBpm: string;
  bcsScore: string;
  bloodGlucose: string;
  mapBp: string;
  crtSec: string;
  spo2Percent: string;
  behavior: string;
  mucousMembrane: string;
}

const makeEmptyBulkRow = (offsetHours = 0): BulkEntryRow => {
  const d = new Date(Date.now() - offsetHours * 3600 * 1000);
  const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  return {
    recordedAt: localIso,
    temperatureC: '',
    weightKg: '',
    heartRateBpm: '',
    respiratoryRateBpm: '',
    bcsScore: '',
    bloodGlucose: '',
    mapBp: '',
    crtSec: '',
    spo2Percent: '',
    behavior: '',
    mucousMembrane: '',
  };
};

/**
 * Kreloses-style Vital History Line Chart modal & Bulk Multi-Row Vital Entry grid.
 */
export const VitalTrendAndBulkModal: React.FC<VitalTrendAndBulkModalProps> = ({
  bookingId,
  patientName,
  vitals,
  metrics,
  initialMode,
  initialMetricKey,
  onClose,
  onSaved,
}) => {
  const [mode, setMode] = useState<'CHART' | 'BULK'>(initialMode);
  const [selectedKey, setSelectedKey] = useState<string>(initialMetricKey || metrics[0]?.key || 'temperatureC');
  const [bulkRows, setBulkRows] = useState<BulkEntryRow[]>(() => [makeEmptyBulkRow(4), makeEmptyBulkRow(0)]);
  const [saving, setSaving] = useState(false);

  const activeMetric = metrics.find((m) => m.key === selectedKey) ?? metrics[0];
  const chronological = [...vitals].sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());

  const points = chronological
    .map((v) => ({
      id: v.id,
      recordedAt: v.recordedAt,
      raw: (v as unknown as Record<string, unknown>)[selectedKey],
      v,
    }))
    .filter((pt) => pt.raw !== null && pt.raw !== undefined && pt.raw !== '');

  const numericPts = points
    .map((pt) => ({ ...pt, num: typeof pt.raw === 'number' ? pt.raw : Number(pt.raw) }))
    .filter((pt) => Number.isFinite(pt.num));

  const minVal = numericPts.length > 0 ? Math.min(...numericPts.map((p) => p.num)) : 0;
  const maxVal = numericPts.length > 0 ? Math.max(...numericPts.map((p) => p.num)) : 1;
  const avgVal = numericPts.length > 0 ? Math.round((numericPts.reduce((s, p) => s + p.num, 0) / numericPts.length) * 100) / 100 : 0;

  const chartW = 580;
  const chartH = 180;
  const padX = 42;
  const padY = 20;
  const rangeY = Math.max(0.1, maxVal - minVal);

  const coords = numericPts.map((pt, idx) => {
    const x = numericPts.length === 1 ? chartW / 2 : padX + (idx / (numericPts.length - 1)) * (chartW - padX * 2);
    const y = chartH - padY - ((pt.num - minVal) / rangeY) * (chartH - padY * 2);
    return { ...pt, x, y };
  });

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const entries = bulkRows
      .filter((r) =>
        Boolean(
          r.temperatureC ||
            r.weightKg ||
            r.heartRateBpm ||
            r.respiratoryRateBpm ||
            r.bcsScore ||
            r.bloodGlucose ||
            r.mapBp ||
            r.crtSec ||
            r.spo2Percent ||
            r.behavior ||
            r.mucousMembrane,
        ),
      )
      .map((r) => ({
        recordedAt: r.recordedAt ? new Date(r.recordedAt).toISOString() : undefined,
        temperatureC: r.temperatureC ? Number(r.temperatureC) : null,
        weightKg: r.weightKg ? Number(r.weightKg) : null,
        heartRateBpm: r.heartRateBpm ? Number(r.heartRateBpm) : null,
        respiratoryRateBpm: r.respiratoryRateBpm ? Number(r.respiratoryRateBpm) : null,
        bcsScore: r.bcsScore ? Number(r.bcsScore) : null,
        bloodGlucose: r.bloodGlucose ? Number(r.bloodGlucose) : null,
        mapBp: r.mapBp ? Number(r.mapBp) : null,
        crtSec: r.crtSec ? Number(r.crtSec) : null,
        spo2Percent: r.spo2Percent ? Number(r.spo2Percent) : null,
        behavior: r.behavior || null,
        mucousMembrane: r.mucousMembrane || null,
      }));

    if (entries.length === 0) return;
    setSaving(true);
    try {
      await api.post(`/appointments/${bookingId}/vitals/bulk`, { entries });
      await onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border bg-white p-6 text-xs shadow-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {mode === 'CHART' ? `Data Historis & Grafik Tren: ${activeMetric?.title || '-'}` : `Entri Massal Tanda Vital — ${patientName}`}
            </h2>
            <p className="text-slate-500">Pasien: <strong>{patientName}</strong> • {vitals.length} titik pencatatan vital terekam</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border bg-slate-50 p-0.5 font-semibold">
              <button
                type="button"
                onClick={() => setMode('CHART')}
                className={`inline-flex items-center gap-1 rounded-md px-3 py-1 ${mode === 'CHART' ? 'bg-teal-700 text-white' : 'text-slate-600'}`}
              >
                <LineChart className="h-3.5 w-3.5" /> Grafik Tren
              </button>
              <button
                type="button"
                onClick={() => setMode('BULK')}
                className={`inline-flex items-center gap-1 rounded-md px-3 py-1 ${mode === 'BULK' ? 'bg-teal-700 text-white' : 'text-slate-600'}`}
              >
                <TableProperties className="h-3.5 w-3.5" /> Entri Massal
              </button>
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
          </div>
        </div>

        {mode === 'CHART' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                value={selectedKey}
                onChange={(e) => setSelectedKey(e.target.value)}
                className="rounded-xl border px-3 py-1.5 font-semibold text-teal-900"
              >
                {metrics.map((m) => (
                  <option key={m.key} value={m.key}>{m.title} {m.unit ? `(${m.unit})` : ''}</option>
                ))}
              </select>
              {numericPts.length > 0 && (
                <div className="flex flex-wrap gap-3 tabular-nums">
                  <span>Terbaru: <strong className="text-teal-800">{numericPts[numericPts.length - 1].num} {activeMetric?.unit}</strong></span>
                  <span>Min: <strong>{minVal}</strong></span>
                  <span>Maks: <strong>{maxVal}</strong></span>
                  <span>Rata-rata: <strong>{avgVal}</strong></span>
                </div>
              )}
            </div>

            {numericPts.length > 0 ? (
              <div className="rounded-xl border bg-slate-50/70 p-3">
                <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-48 overflow-visible">
                  <line x1={padX} y1={padY} x2={chartW - padX} y2={padY} stroke="#CBD5E1" strokeDasharray="3 3" />
                  <line x1={padX} y1={chartH / 2} x2={chartW - padX} y2={chartH / 2} stroke="#E2E8F0" strokeDasharray="3 3" />
                  <line x1={padX} y1={chartH - padY} x2={chartW - padX} y2={chartH - padY} stroke="#CBD5E1" />
                  <text x={padX - 6} y={padY + 4} textAnchor="end" fontSize="10" fill="#64748B">{maxVal}</text>
                  <text x={padX - 6} y={chartH - padY + 4} textAnchor="end" fontSize="10" fill="#64748B">{minVal}</text>

                  {coords.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#0F766E"
                      strokeWidth="2.5"
                      points={coords.map((c) => `${c.x},${c.y}`).join(' ')}
                    />
                  )}
                  {coords.map((c) => (
                    <g key={c.id}>
                      <circle cx={c.x} cy={c.y} r="4.5" fill="#0F766E" stroke="#FFFFFF" strokeWidth="1.5">
                        <title>{`${new Date(c.recordedAt).toLocaleString('id-ID')}: ${c.num} ${activeMetric?.unit || ''}`}</title>
                      </circle>
                      <text x={c.x} y={c.y - 8} textAnchor="middle" fontSize="9.5" fontWeight="bold" fill="#0F766E">
                        {c.num}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed p-6 text-center text-slate-400">
                Parameter ini bertipe teks atau belum memiliki titik angka historis yang cukup untuk grafik garis.
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border max-h-56 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Tanggal &amp; Waktu</th>
                    <th className="px-3 py-2">{activeMetric?.title}</th>
                    <th className="px-3 py-2">Vital Tambahan Tercatat</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {[...points].reverse().map((pt) => (
                    <tr key={pt.id}>
                      <td className="px-3 py-1.5 tabular-nums text-slate-600">{new Date(pt.recordedAt).toLocaleString('id-ID')}</td>
                      <td className="px-3 py-1.5 font-bold text-teal-800 tabular-nums">{String(pt.raw)} {activeMetric?.unit}</td>
                      <td className="px-3 py-1.5 text-slate-500">
                        {[
                          pt.v.temperatureC !== null ? `Suhu ${pt.v.temperatureC}°C` : null,
                          pt.v.weightKg !== null ? `BB ${pt.v.weightKg}kg` : null,
                          pt.v.heartRateBpm !== null ? `HR ${pt.v.heartRateBpm}` : null,
                          pt.v.respiratoryRateBpm !== null ? `RR ${pt.v.respiratoryRateBpm}` : null,
                        ].filter(Boolean).join(' • ') || '-'}
                      </td>
                    </tr>
                  ))}
                  {points.length === 0 && (
                    <tr><td colSpan={3} className="px-3 py-6 text-center text-slate-400">Belum ada catatan historis untuk parameter ini.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <form onSubmit={handleBulkSubmit} className="space-y-3">
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-2 py-2">Waktu</th>
                    <th className="px-2 py-2">Suhu °C</th>
                    <th className="px-2 py-2">BB kg</th>
                    <th className="px-2 py-2">HR bpm</th>
                    <th className="px-2 py-2">RR bpm</th>
                    <th className="px-2 py-2">BCS</th>
                    <th className="px-2 py-2">SpO2 %</th>
                    <th className="px-2 py-2">MAP</th>
                    <th className="px-2 py-2">Perilaku</th>
                    <th className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {bulkRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className="p-1.5"><input type="datetime-local" value={row.recordedAt} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, recordedAt: e.target.value } : r)))} className="rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5"><input type="number" step="0.1" value={row.temperatureC} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, temperatureC: e.target.value } : r)))} className="w-16 rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5"><input type="number" step="0.01" value={row.weightKg} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, weightKg: e.target.value } : r)))} className="w-16 rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5"><input type="number" value={row.heartRateBpm} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, heartRateBpm: e.target.value } : r)))} className="w-14 rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5"><input type="number" value={row.respiratoryRateBpm} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, respiratoryRateBpm: e.target.value } : r)))} className="w-14 rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5"><input type="number" step="0.5" min="1" max="9" value={row.bcsScore} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, bcsScore: e.target.value } : r)))} className="w-12 rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5"><input type="number" min="0" max="100" value={row.spo2Percent} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, spo2Percent: e.target.value } : r)))} className="w-14 rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5"><input type="number" value={row.mapBp} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, mapBp: e.target.value } : r)))} className="w-14 rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5"><input placeholder="Aktif / Lemas" value={row.behavior} onChange={(e) => setBulkRows((prev) => prev.map((r, i) => (i === idx ? { ...r, behavior: e.target.value } : r)))} className="w-24 rounded border px-1.5 py-1" /></td>
                      <td className="p-1.5">
                        {bulkRows.length > 1 && (
                          <button type="button" onClick={() => setBulkRows((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setBulkRows((prev) => [...prev, makeEmptyBulkRow(0)])}
                className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-semibold text-teal-800 hover:bg-teal-50"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah Baris Waktu
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className="rounded-xl border px-4 py-1.5 font-semibold">Batal</button>
                <button type="submit" disabled={saving} className="rounded-xl bg-teal-700 px-5 py-1.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
                  {saving ? 'Menyimpan...' : 'Simpan Semua Entri Vital'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
