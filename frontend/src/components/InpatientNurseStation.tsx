import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Clock, ExternalLink, RefreshCw, SkipForward, Sparkles } from 'lucide-react';
import type { LocationItem } from '../types/erp';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface NurseStationTask {
  id: string;
  appointmentId: string;
  standingOrderId: string | null;
  scheduledAt: string;
  urgency: 'OVERDUE' | 'DUE_SOON' | 'UPCOMING' | 'DONE' | 'SKIPPED';
  taskStatus: 'PENDING' | 'DONE' | 'SKIPPED';
  category: string;
  instruction: string;
  dosageNotes: string | null;
  patientName: string;
  species: string | null;
  customerName: string;
  cageName: string;
  wardZone: string;
  billableKind: 'PRODUCT' | 'SERVICE' | null;
  productName: string | null;
  serviceName: string | null;
  billableQty: number;
  billedCartItemId: string | null;
  completedByName: string | null;
}

interface NurseStationResponse {
  kpis: { overdueCount: number; dueSoonCount: number; pendingCount: number; doneCount: number };
  tasks: NurseStationTask[];
}

interface InpatientNurseStationProps {
  locations: LocationItem[];
  liveConnected: boolean;
  onOpenPatientWorkspace: (appointmentId: string) => void;
}

/**
 * Cross-patient Ward Nurse Station / Medication Administration Record (MAR) timeline
 * allowing nurses to complete due therapies across cages in one centralized board.
 */
export const InpatientNurseStation: React.FC<InpatientNurseStationProps> = ({
  locations,
  liveConnected,
  onOpenPatientWorkspace,
}) => {
  const [data, setData] = useState<NurseStationResponse | null>(null);
  const [locationId, setLocationId] = useState('');
  const [wardZone, setWardZone] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ACTIONABLE' | 'OVERDUE' | 'PENDING' | 'DONE' | 'ALL'>('ACTIONABLE');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [quickTemp, setQuickTemp] = useState<Record<string, string>>({});

  const loadStation = async () => {
    if (!liveConnected) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ status: statusFilter });
      if (locationId) params.set('locationId', locationId);
      if (wardZone !== 'ALL') params.set('wardZone', wardZone);
      const res = await api.get<NurseStationResponse>(`/inpatient/nurse-station?${params.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStation();
  }, [liveConnected, locationId, wardZone, statusFilter]);

  useRealtimePoll(() => loadStation(), 12000, liveConnected);

  const handleTaskAction = async (task: NurseStationTask, nextStatus: 'DONE' | 'SKIPPED') => {
    if (!liveConnected) return;
    setBusyId(task.id);
    try {
      const tempVal = quickTemp[task.id] ? Number(quickTemp[task.id]) : undefined;
      await api.patch(`/appointments/${task.appointmentId}/inpatient-logs/${task.id}`, {
        taskStatus: nextStatus,
        ...(tempVal ? { temperatureC: tempVal } : {}),
      });
      await loadStation();
    } finally {
      setBusyId(null);
    }
  };

  const urgencyBadge = (u: NurseStationTask['urgency']) => {
    if (u === 'OVERDUE') return <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold text-rose-800"><AlertTriangle className="h-3 w-3" /> TERLEWAT</span>;
    if (u === 'DUE_SOON') return <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800"><Clock className="h-3 w-3" /> SEGERA JATUH TEMPO</span>;
    if (u === 'DONE') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800"><CheckCircle2 className="h-3 w-3" /> SELESAI</span>;
    if (u === 'SKIPPED') return <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">DILEWATI</span>;
    return <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-bold text-sky-800">TERJADWAL</span>;
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
          <div className="text-xs font-semibold text-rose-700">Terlewat (Overdue)</div>
          <div className="mt-1 text-2xl font-bold text-rose-900 tabular-nums">{data?.kpis.overdueCount ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="text-xs font-semibold text-amber-800">Jatuh Tempo (&lt; 60 Mnt)</div>
          <div className="mt-1 text-2xl font-bold text-amber-900 tabular-nums">{data?.kpis.dueSoonCount ?? 0}</div>
        </div>
        <div className="rounded-2xl border bg-white p-4">
          <div className="text-xs font-semibold text-slate-500">Total Antrean Tugas</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{data?.kpis.pendingCount ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="text-xs font-semibold text-emerald-800">Selesai Hari Ini</div>
          <div className="mt-1 text-2xl font-bold text-emerald-900 tabular-nums">{data?.kpis.doneCount ?? 0}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-white p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
            <ClipboardList className="h-4 w-4 text-purple-700" /> Papan Tugas Perawat Bangsal (MAR)
          </span>
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="rounded-lg border px-2.5 py-1.5">
            <option value="">Semua Cabang</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select value={wardZone} onChange={(e) => setWardZone(e.target.value)} className="rounded-lg border px-2.5 py-1.5">
            <option value="ALL">Semua Zona Bangsal</option>
            <option value="GENERAL">Umum</option>
            <option value="ICU">ICU</option>
            <option value="ISOLATION">Isolasi Infeksius</option>
            <option value="CATTERY">Cattery Khusus Kucing</option>
            <option value="SURGERY">Ruang Bedah / Pemulihan</option>
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="rounded-lg border px-2.5 py-1.5 font-semibold">
            <option value="ACTIONABLE">Perlu Tindakan (Overdue + Pending)</option>
            <option value="OVERDUE">Hanya Terlewat (Overdue)</option>
            <option value="PENDING">Semua Belum Dikerjakan</option>
            <option value="DONE">Sudah Dikerjakan</option>
            <option value="ALL">Semua Riwayat</option>
          </select>
        </div>
        <button type="button" onClick={() => void loadStation()} disabled={loading} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-teal-700' : ''}`} /> Refresh
        </button>
      </div>

      {!data && loading && (
        <div className="space-y-2.5 animate-pulse">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="rounded-2xl border bg-white p-4 space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-4 w-24 rounded-full bg-slate-200" />
                <div className="h-4 w-32 rounded bg-slate-100" />
              </div>
              <div className="h-3 w-2/3 rounded bg-slate-100" />
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2.5">
        {(data?.tasks ?? []).map((t) => (
          <div
            key={t.id}
            className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
              t.urgency === 'OVERDUE'
                ? 'border-rose-300 bg-rose-50/40'
                : t.urgency === 'DUE_SOON'
                  ? 'border-amber-300 bg-amber-50/30'
                  : t.urgency === 'DONE'
                    ? 'border-emerald-200 bg-emerald-50/30'
                    : 'bg-white'
            }`}
          >
            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {urgencyBadge(t.urgency)}
                <span className="rounded bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-900">
                  {t.cageName} ({t.wardZone})
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">{t.category}</span>
                {t.standingOrderId && (
                  <span className="inline-flex items-center gap-1 rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                    <Sparkles className="h-2.5 w-2.5" /> Standing Order MAR
                  </span>
                )}
                {(t.productName || t.serviceName) && (
                  <span className="rounded bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-900">
                    {t.productName || t.serviceName} &times;{t.billableQty} {t.billedCartItemId ? '• Sudah Ditagih' : '• Auto-Tagih & FEFO'}
                  </span>
                )}
              </div>
              <div className="text-sm font-bold text-slate-900">
                {t.patientName} {t.species ? `(${t.species})` : ''} <span className="font-normal text-slate-500">— {t.customerName}</span>
              </div>
              <div className="text-slate-800">
                <strong>{t.instruction}</strong> {t.dosageNotes ? `• ${t.dosageNotes}` : ''}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                Jadwal: {new Date(t.scheduledAt).toLocaleString('id-ID')}
                {t.completedByName ? ` • Pelaksana: ${t.completedByName}` : ''}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {t.taskStatus === 'PENDING' && (
                <>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="Suhu °C"
                    value={quickTemp[t.id] ?? ''}
                    onChange={(e) => setQuickTemp((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    className="w-20 rounded-lg border bg-white px-2 py-1.5 tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={busyId === t.id}
                    onClick={() => void handleTaskAction(t, 'DONE')}
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    Selesai &amp; Tagih
                  </button>
                  <button
                    type="button"
                    disabled={busyId === t.id}
                    onClick={() => void handleTaskAction(t, 'SKIPPED')}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <SkipForward className="h-3.5 w-3.5" /> Lewati
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => onOpenPatientWorkspace(t.appointmentId)}
                className="inline-flex items-center gap-1 rounded-lg border border-purple-300 bg-purple-50 px-3 py-1.5 font-semibold text-purple-900 hover:bg-purple-100"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Lembar Pasien
              </button>
            </div>
          </div>
        ))}
        {(data?.tasks.length ?? 0) === 0 && (
          <div className="rounded-2xl border border-dashed bg-white p-10 text-center text-xs text-slate-400">
            Tidak ada jadwal tindakan perawat yang cocok dengan filter saat ini.
          </div>
        )}
      </div>
    </div>
  );
};
