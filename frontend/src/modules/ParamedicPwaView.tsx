import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  BedDouble,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  HeartPulse,
  LogIn,
  LogOut,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  SkipForward,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type { ClinicBranding, LocationItem, SessionContext } from '../types/erp';
import { api } from '../services/api';
import { CameraMultiMediaPicker, DailyReportMediaGallery, type DailyReportMediaItem } from '../components/CameraMultiMediaPicker';
import { DailyReportFormattedBody, type DailyReportFormattedSection } from '../components/DailyReportFormattedBody';
import { useRealtimePoll } from '../utils/realtimeSync';

type PwaTab = 'mar' | 'cages' | 'report' | 'sbar';

interface NurseTask {
  id: string;
  appointmentId: string;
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
  completedByName: string | null;
}

interface NurseStationPayload {
  kpis: { overdueCount: number; dueSoonCount: number; pendingCount: number; doneCount: number };
  tasks: NurseTask[];
}

interface WardOccupant {
  appointmentId: string;
  customerName: string;
  patientName: string;
  species: string | null;
  breed: string | null;
  leadDoctorName: string;
  admittedAt: string;
  dayNumber: number;
  diagnosis: string | null;
  alertFlags: string[];
  pendingTasksCount: number;
}

interface WardCage {
  id: string;
  locationId: string;
  locationName: string;
  name: string;
  wardZone: 'GENERAL' | 'ICU' | 'ISOLATION' | 'BOARDING';
  capacity: number;
  cageStatus: 'AVAILABLE' | 'OCCUPIED' | 'STERILIZATION' | 'MAINTENANCE';
  lastSterilizedAt: string | null;
  occupantsCount: number;
  occupants: WardOccupant[];
}

interface WardBoardPayload {
  kpis: {
    totalCages: number;
    availableCages: number;
    occupiedCages: number;
    sterilizationCages: number;
    isolationOccupied: number;
  };
  cages: WardCage[];
  unassignedPatients: WardOccupant[];
}

interface PatientSheetOverview {
  booking: {
    id: string;
    patientName: string | null;
    species: string | null;
    breed: string | null;
    customerName: string;
    facilityId: string | null;
    facilityName: string;
    leadDoctorName: string;
    diagnosisText: string | null;
    inpatientAlertFlags?: string | null;
  };
  vitals: Array<{
    id: string;
    temperatureC: number | null;
    weightKg: number | null;
    behavior: string | null;
    heartRateBpm: number | null;
    respiratoryRateBpm: number | null;
    recordedAt: string;
  }>;
  inpatientLogs?: Array<{
    id: string;
    scheduledAt: string;
    category: string;
    instruction: string;
    dosageNotes: string | null;
    temperatureC: number | null;
    weightKg: number | null;
    taskStatus: string;
    completedByName: string | null;
  }>;
  shiftHandovers?: Array<{
    id: string;
    handoverDate: string;
    shiftName: 'PAGI' | 'SIANG' | 'MALAM';
    situation: string;
    background: string | null;
    assessment: string | null;
    recommendation: string;
    outgoingStaffName: string | null;
    acknowledgedByName: string | null;
  }>;
  dailyReports?: Array<{
    id: string;
    reportDate: string;
    reportPeriod: 'PAGI' | 'SORE' | 'MALAM';
    moodStatus: string;
    appetiteStatus: string;
    temperatureC: number | null;
    weightKg: number | null;
    summaryText: string;
    formattedGreeting?: string | null;
    formattedIntro?: string | null;
    formattedSections?: DailyReportFormattedSection[] | null;
    formattedClosing?: string | null;
    formattedText?: string | null;
    aiModelUsed?: string | null;
    photoUrl: string | null;
    mediaItems?: DailyReportMediaItem[];
    sentViaWhatsapp: boolean;
  }>;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface ParamedicPwaViewProps {
  liveConnected: boolean;
  session: SessionContext | null;
  locations: LocationItem[];
  activeLocationId: string;
  clinicBranding: ClinicBranding;
  onChangeLocation: (locationId: string) => void;
  onLoginSuccess: () => Promise<void>;
  onLogout: () => Promise<void>;
  onOpenFullErp?: () => void;
}

const ZONE_OPTIONS = [
  { key: 'ALL', label: 'Semua' },
  { key: 'GENERAL', label: 'Umum' },
  { key: 'ICU', label: 'ICU' },
  { key: 'ISOLATION', label: 'Isolasi' },
  { key: 'BOARDING', label: 'Boarding' },
] as const;

const ZONE_BADGES: Record<string, string> = {
  GENERAL: 'bg-teal-100 text-teal-900',
  ICU: 'bg-indigo-100 text-indigo-900',
  ISOLATION: 'bg-rose-100 text-rose-900',
  BOARDING: 'bg-sky-100 text-sky-900',
};

/**
 * Dedicated mobile-first PWA workspace for ward paramedics & nurses (#/Paramedis):
 * focused exclusively on MAR execution, cage board & sterilization, vitals/nursing logs,
 * camera-first owner daily updates, and SBAR shift handovers without billing/POS access.
 */
export const ParamedicPwaView: React.FC<ParamedicPwaViewProps> = ({
  liveConnected,
  session,
  locations,
  activeLocationId,
  clinicBranding,
  onChangeLocation,
  onLoginSuccess,
  onLogout,
  onOpenFullErp,
}) => {
  const [tab, setTab] = useState<PwaTab>('mar');
  const [locFilter, setLocFilter] = useState<string>(activeLocationId || '');
  const [wardZone, setWardZone] = useState<'ALL' | 'GENERAL' | 'ICU' | 'ISOLATION' | 'BOARDING'>('ALL');

  // Standalone login state when accessed directly on mobile before auth
  const [tenantCode, setTenantCode] = useState('assya-clinic');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // PWA Install prompt + iOS guide modal
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [isStandalone] = useState(() =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true),
  );

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  // MAR & Ward Board state
  const [marStatusFilter, setMarStatusFilter] = useState<'ACTIONABLE' | 'OVERDUE' | 'DONE'>('ACTIONABLE');
  const [marData, setMarData] = useState<NurseStationPayload | null>(null);
  const [board, setBoard] = useState<WardBoardPayload | null>(null);
  const [quickTemp, setQuickTemp] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  // Patient clinical sheet drawer
  const [sheetApptId, setSheetApptId] = useState<string | null>(null);
  const [sheetData, setSheetData] = useState<PatientSheetOverview | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [vitalForm, setVitalForm] = useState({ temperatureC: '', weightKg: '', heartRateBpm: '', respiratoryRateBpm: '', behavior: '' });
  const [nursingForm, setNursingForm] = useState({ category: 'NURSING' as 'NURSING' | 'VITALS' | 'FEEDING' | 'FLUID_THERAPY', instruction: '', dosageNotes: '', temperatureC: '', weightKg: '' });
  const [transferTargetId, setTransferTargetId] = useState('');
  const [markSterilOnTransfer, setMarkSterilOnTransfer] = useState(true);
  const [sheetFeedback, setSheetFeedback] = useState<string | null>(null);

  // Daily report (Tab 3) & SBAR (Tab 4) state
  const [selectedApptId, setSelectedApptId] = useState<string>('');
  const [selectedOverview, setSelectedOverview] = useState<PatientSheetOverview | null>(null);
  const [dailyForm, setDailyForm] = useState({
    reportPeriod: 'PAGI' as 'PAGI' | 'SORE' | 'MALAM',
    moodStatus: 'STABIL' as 'AKTIF' | 'STABIL' | 'LEMAS' | 'KRITIS',
    appetiteStatus: 'NORMAL' as 'NORMAL' | 'LOW' | 'ASSISTED' | 'NONE',
    temperatureC: '',
    weightKg: '',
    summaryText: '',
    sendWhatsApp: true,
  });
  const [dailyMediaFiles, setDailyMediaFiles] = useState<File[]>([]);
  const [dailySubmitting, setDailySubmitting] = useState(false);
  const [dailyFeedback, setDailyFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [handoverForm, setHandoverForm] = useState({
    shiftName: 'PAGI' as 'PAGI' | 'SIANG' | 'MALAM',
    situation: '',
    background: '',
    assessment: '',
    recommendation: '',
  });
  const [sbarSubmitting, setSbarSubmitting] = useState(false);

  const flashToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  };

  useEffect(() => {
    if (activeLocationId && !locFilter) {
      setLocFilter(activeLocationId);
    }
  }, [activeLocationId, locFilter]);

  const loadWorkspace = async (silent = false) => {
    if (!liveConnected) return;
    if (!silent) setLoadingData(true);
    try {
      const marParams = new URLSearchParams({ status: marStatusFilter });
      if (locFilter) marParams.set('locationId', locFilter);
      if (wardZone !== 'ALL') marParams.set('wardZone', wardZone);

      const boardUrl = locFilter ? `/inpatient/ward-board?locationId=${locFilter}` : '/inpatient/ward-board';
      const [marRes, boardRes] = await Promise.all([
        api.get<NurseStationPayload>(`/inpatient/nurse-station?${marParams.toString()}`),
        api.get<WardBoardPayload>(boardUrl),
      ]);
      setMarData(marRes);
      setBoard(boardRes);
    } finally {
      if (!silent) setLoadingData(false);
    }
  };

  useEffect(() => {
    void loadWorkspace();
  }, [liveConnected, locFilter, wardZone, marStatusFilter]);

  useRealtimePoll(() => loadWorkspace(true), 12000, liveConnected);

  const activePatients = useMemo(() => {
    const list: Array<{ appointmentId: string; label: string; cageName: string; species: string | null }> = [];
    const seen = new Set<string>();
    (board?.cages ?? []).forEach((cg) => {
      cg.occupants.forEach((occ) => {
        if (!seen.has(occ.appointmentId)) {
          seen.add(occ.appointmentId);
          list.push({
            appointmentId: occ.appointmentId,
            label: `${occ.patientName} (${cg.name}) — ${occ.customerName}`,
            cageName: cg.name,
            species: occ.species,
          });
        }
      });
    });
    (board?.unassignedPatients ?? []).forEach((occ) => {
      if (!seen.has(occ.appointmentId)) {
        seen.add(occ.appointmentId);
        list.push({
          appointmentId: occ.appointmentId,
          label: `${occ.patientName} (Belum Ada Kandang) — ${occ.customerName}`,
          cageName: 'Belum Diatur',
          species: occ.species,
        });
      }
    });
    return list;
  }, [board]);

  useEffect(() => {
    if (!selectedApptId && activePatients.length > 0) {
      setSelectedApptId(activePatients[0].appointmentId);
    }
  }, [activePatients, selectedApptId]);

  const loadSelectedOverview = async (apptId: string) => {
    if (!liveConnected || !apptId) return;
    const res = await api.get<PatientSheetOverview>(`/appointments/${apptId}/overview`);
    setSelectedOverview(res);
  };

  useEffect(() => {
    if (liveConnected && selectedApptId && (tab === 'report' || tab === 'sbar')) {
      void loadSelectedOverview(selectedApptId);
    }
  }, [liveConnected, selectedApptId, tab]);

  const openPatientSheet = async (apptId: string) => {
    setSheetApptId(apptId);
    setSheetFeedback(null);
    setSheetLoading(true);
    try {
      const res = await api.get<PatientSheetOverview>(`/appointments/${apptId}/overview`);
      setSheetData(res);
      const freeCages = (board?.cages ?? []).filter((c) => c.id !== res.booking.facilityId && c.cageStatus === 'AVAILABLE');
      setTransferTargetId(freeCages[0]?.id ?? '');
    } finally {
      setSheetLoading(false);
    }
  };

  const handleMarTask = async (task: NurseTask, nextStatus: 'DONE' | 'SKIPPED') => {
    if (!liveConnected) return;
    setBusyId(task.id);
    try {
      const tempRaw = (quickTemp[task.id] || '').trim();
      const tempVal = tempRaw ? Number(tempRaw) : undefined;
      await api.patch(`/appointments/${task.appointmentId}/inpatient-logs/${task.id}`, {
        taskStatus: nextStatus,
        ...(tempVal && !Number.isNaN(tempVal) ? { temperatureC: tempVal } : {}),
      });
      flashToast(nextStatus === 'DONE' ? `Tugas "${task.instruction}" ditandai selesai.` : `Tugas "${task.instruction}" dilewati.`);
      await loadWorkspace(true);
    } catch (err) {
      flashToast(err instanceof Error ? err.message : 'Gagal memperbarui status tugas.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSterilize = async (cage: WardCage) => {
    if (!liveConnected) return;
    setBusyId(cage.id);
    try {
      await api.post(`/inpatient/cages/${cage.id}/sterilize`, {});
      flashToast(`${cage.name} selesai disterilisasi & siap dipakai.`);
      await loadWorkspace(true);
    } catch (err) {
      flashToast(err instanceof Error ? err.message : 'Gagal menandai sterilisasi.');
    } finally {
      setBusyId(null);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      await api.login(tenantCode.trim(), identifier.trim(), password);
      await onLoginSuccess();
      setPassword('');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login gagal. Periksa tenant & kredensial.');
    } finally {
      setLoginBusy(false);
    }
  };

  const triggerInstall = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setInstallPrompt(null);
      return;
    }
    setInstallGuideOpen(true);
  };

  // --- LOGIN GATE FOR MOBILE PWA ---
  if (!liveConnected) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8 flex flex-col items-center justify-center">
        <div className="w-full max-w-md space-y-4">
          <div className="rounded-2xl border border-teal-200 bg-white p-6 shadow-md space-y-4">
            <div className="flex items-center gap-3">
              {clinicBranding.logoUrl ? (
                <img src={clinicBranding.logoUrl} alt={clinicBranding.clinicName} className="h-11 w-11 rounded-xl border bg-white object-contain p-0.5" />
              ) : (
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-lg font-bold text-white">A</div>
              )}
              <div>
                <h1 className="text-lg font-bold text-slate-900">Assya Paramedis</h1>
                <p className="text-xs text-slate-500">{clinicBranding.clinicName} • Mode Mobile Bangsal</p>
              </div>
            </div>

            {loginError && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{loginError}</div>}

            <form onSubmit={handleLoginSubmit} className="space-y-3 text-sm">
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Kode Klinik / Tenant</span>
                <input
                  required
                  value={tenantCode}
                  onChange={(e) => setTenantCode(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Email / Username Staf</span>
                <input
                  required
                  placeholder="paramedis@assya.id"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Password</span>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </label>
              <button
                type="submit"
                disabled={loginBusy}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" /> {loginBusy ? 'Memverifikasi...' : 'Masuk ke Assya Paramedis'}
              </button>
            </form>

            {!isStandalone && (
              <button
                type="button"
                onClick={() => void triggerInstall()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 py-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-100/70"
              >
                <Download className="h-3.5 w-3.5" /> Cara Pasang App di HP (Android / iPhone)
              </button>
            )}
          </div>
        </div>

        {installGuideOpen && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center">
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 space-y-3 text-xs shadow-xl">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-sm font-bold text-slate-900">Pasang Assya Paramedis di HP</h3>
                <button type="button" onClick={() => setInstallGuideOpen(false)}><X className="h-4 w-4 text-slate-500" /></button>
              </div>
              <div className="space-y-2 text-slate-700">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="font-bold text-teal-800">Android (Google Chrome / Brave)</div>
                  <p className="mt-0.5">Ketuk menu titik tiga (⋮) di pojok kanan atas browser → pilih <strong>Tambahkan ke Layar utama / Install App</strong>.</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="font-bold text-teal-800">iPhone (Safari)</div>
                  <p className="mt-0.5">Ketuk ikon <strong>Bagikan (Share)</strong> di bawah layar → gulir dan pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.</p>
                </div>
              </div>
              <button type="button" onClick={() => setInstallGuideOpen(false)} className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">Mengerti</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const visibleCages = (board?.cages ?? []).filter((c) => wardZone === 'ALL' || c.wardZone === wardZone);

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* STICKY MOBILE TOP BAR */}
      <header className="sticky top-0 z-30 border-b border-teal-800/10 bg-teal-700 px-3.5 py-2.5 text-white shadow-sm">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15 font-bold text-white">
              <HeartPulse className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-tight">Assya Paramedis</div>
              <div className="truncate text-[11px] text-teal-100">{session?.staffName || 'Paramedis'} • {session?.roleLabel || 'Ward'}</div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <select
              value={locFilter}
              onChange={(e) => {
                setLocFilter(e.target.value);
                if (e.target.value) onChangeLocation(e.target.value);
              }}
              className="h-8 max-w-[125px] truncate rounded-lg border border-white/25 bg-white/15 px-2 text-[11px] font-semibold text-white outline-none"
            >
              <option value="" className="text-slate-900">Semua Cabang</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id} className="text-slate-900">{l.name}</option>
              ))}
            </select>
            {!isStandalone && (
              <button
                type="button"
                onClick={() => void triggerInstall()}
                title="Pasang ke Layar Utama HP"
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/20 px-2 text-[11px] font-semibold text-white hover:bg-white/30"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              title="Muat ulang data"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {toastMsg && (
        <div className="mx-auto mt-2 max-w-xl px-3">
          <div className="rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 shadow-xs">
            {toastMsg}
          </div>
        </div>
      )}

      {/* MAIN SCROLLABLE CONTENT */}
      <main className="mx-auto max-w-xl space-y-3.5 p-3.5 text-xs">
        {/* BANGSAL ZONE CHIPS (SHARED ON MAR & CAGES) */}
        {(tab === 'mar' || tab === 'cages') && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {ZONE_OPTIONS.map((z) => (
              <button
                key={z.key}
                type="button"
                onClick={() => setWardZone(z.key)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  wardZone === z.key ? 'bg-teal-700 text-white shadow-xs' : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>
        )}

        {/* TAB 1: JADWAL MAR */}
        {tab === 'mar' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3">
                <div className="text-[11px] font-semibold text-rose-700">Terlewat</div>
                <div className="mt-0.5 text-xl font-bold text-rose-900 tabular-nums">{marData?.kpis.overdueCount ?? 0}</div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
                <div className="text-[11px] font-semibold text-amber-800">Segera (&lt;60m)</div>
                <div className="mt-0.5 text-xl font-bold text-amber-900 tabular-nums">{marData?.kpis.dueSoonCount ?? 0}</div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="text-[11px] font-semibold text-emerald-800">Selesai</div>
                <div className="mt-0.5 text-xl font-bold text-emerald-900 tabular-nums">{marData?.kpis.doneCount ?? 0}</div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1">
              {([
                ['ACTIONABLE', 'Perlu Aksi'],
                ['OVERDUE', 'Terlewat'],
                ['DONE', 'Selesai'],
              ] as const).map(([key, lbl]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMarStatusFilter(key)}
                  className={`rounded-lg py-1.5 font-semibold transition ${
                    marStatusFilter === key ? 'bg-teal-700 text-white' : 'text-slate-600'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="space-y-2.5">
              {(marData?.tasks ?? []).map((t) => (
                <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900">{t.patientName}</span>
                        <span className="rounded-md bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-900">{t.cageName}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">{t.customerName} • {new Date(t.scheduledAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                    </div>
                    {t.urgency === 'OVERDUE' && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800"><AlertTriangle className="h-3 w-3" /> TERLEWAT</span>}
                    {t.urgency === 'DUE_SOON' && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800"><Clock className="h-3 w-3" /> SEGERA</span>}
                    {t.urgency === 'DONE' && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800"><CheckCircle2 className="h-3 w-3" /> SELESAI</span>}
                    {t.urgency === 'UPCOMING' && <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">TERJADWAL</span>}
                  </div>

                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-teal-800">{t.category}</div>
                    <div className="font-bold text-slate-900 text-xs">{t.instruction}</div>
                    {t.dosageNotes && <div className="mt-0.5 text-[11px] text-slate-600">{t.dosageNotes}</div>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {t.taskStatus === 'PENDING' ? (
                      <>
                        <input
                          type="number"
                          min={10}
                          max={50}
                          step="0.1"
                          placeholder="Suhu °C"
                          value={quickTemp[t.id] ?? ''}
                          onChange={(e) => setQuickTemp({ ...quickTemp, [t.id]: e.target.value })}
                          className="h-9 w-24 rounded-xl border border-slate-300 px-2.5 text-xs tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => void handleMarTask(t, 'DONE')}
                          className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-700 px-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" /> Selesai
                        </button>
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => void handleMarTask(t, 'SKIPPED')}
                          className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-slate-300 px-2.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <SkipForward className="h-3.5 w-3.5" /> Lewati
                        </button>
                      </>
                    ) : (
                      <div className="flex-1 text-[11px] font-medium text-emerald-700">
                        Oleh: {t.completedByName || 'Paramedis'}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => void openPatientSheet(t.appointmentId)}
                      className="inline-flex h-9 items-center rounded-xl border border-teal-200 bg-teal-50/70 px-3 font-semibold text-teal-800"
                    >
                      Pasien
                    </button>
                  </div>
                </div>
              ))}

              {(marData?.tasks ?? []).length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-400">
                  Tidak ada tugas MAR pada filter ini.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: KANDANG & PASIEN RAWAT INAP (TANPA QR — TAP LANGSUNG) */}
        {tab === 'cages' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl border bg-white p-3">
                <div className="text-[11px] text-slate-500">Terisi</div>
                <div className="mt-0.5 text-lg font-bold text-purple-800 tabular-nums">{board?.kpis.occupiedCages ?? 0}</div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="text-[11px] text-emerald-800">Tersedia</div>
                <div className="mt-0.5 text-lg font-bold text-emerald-900 tabular-nums">{board?.kpis.availableCages ?? 0}</div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
                <div className="text-[11px] text-amber-800">Sterilisasi</div>
                <div className="mt-0.5 text-lg font-bold text-amber-900 tabular-nums">{board?.kpis.sterilizationCages ?? 0}</div>
              </div>
            </div>

            {(board?.unassignedPatients.length ?? 0) > 0 && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                <div className="font-bold text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-700" /> Pasien Belum Ditempatkan ke Kandang ({board?.unassignedPatients.length})
                </div>
                {board?.unassignedPatients.map((up) => (
                  <button
                    key={up.appointmentId}
                    type="button"
                    onClick={() => void openPatientSheet(up.appointmentId)}
                    className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-white px-3 py-2 text-left"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{up.patientName}</div>
                      <div className="text-[11px] text-slate-500">{up.customerName} • Hari ke-{up.dayNumber}</div>
                    </div>
                    <span className="rounded-lg bg-purple-700 px-2.5 py-1 text-[11px] font-semibold text-white">Buka</span>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2.5">
              {visibleCages.map((cg) => (
                <div
                  key={cg.id}
                  className={`rounded-2xl border bg-white p-3.5 shadow-2xs space-y-2.5 ${
                    cg.cageStatus === 'STERILIZATION'
                      ? 'border-amber-300 bg-amber-50/30'
                      : cg.cageStatus === 'OCCUPIED'
                        ? (cg.wardZone === 'ISOLATION' ? 'border-rose-300' : 'border-purple-300')
                        : 'border-emerald-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <BedDouble className="h-4 w-4 text-teal-700" />
                        <span className="text-sm font-bold text-slate-900">{cg.name}</span>
                      </div>
                      <span className={`mt-1 inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${ZONE_BADGES[cg.wardZone] || 'bg-slate-100 text-slate-700'}`}>
                        {cg.wardZone}
                      </span>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      cg.cageStatus === 'AVAILABLE' ? 'bg-emerald-100 text-emerald-800'
                      : cg.cageStatus === 'OCCUPIED' ? 'bg-purple-100 text-purple-900'
                      : cg.cageStatus === 'STERILIZATION' ? 'bg-amber-200 text-amber-950'
                      : 'bg-slate-200 text-slate-700'
                    }`}>
                      {cg.cageStatus === 'AVAILABLE' ? 'TERSEDIA' : cg.cageStatus === 'OCCUPIED' ? 'TERISI' : cg.cageStatus === 'STERILIZATION' ? 'PERLU STERILISASI' : cg.cageStatus}
                    </span>
                  </div>

                  {cg.occupants.map((occ) => (
                    <button
                      key={occ.appointmentId}
                      type="button"
                      onClick={() => void openPatientSheet(occ.appointmentId)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-left space-y-1.5 active:bg-teal-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">{occ.patientName} {occ.species ? `(${occ.species})` : ''}</span>
                        <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[10px] font-bold text-white">Hari ke-{occ.dayNumber}</span>
                      </div>
                      <div className="text-[11px] text-slate-600">Pemilik: <strong>{occ.customerName}</strong> • Dokter: {occ.leadDoctorName}</div>
                      {occ.diagnosis && <div className="text-[11px] text-slate-700">Dx: {occ.diagnosis}</div>}
                      <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
                        <div className="flex flex-wrap gap-1">
                          {occ.alertFlags.map((fl) => (
                            <span key={fl} className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">{fl}</span>
                          ))}
                        </div>
                        <span className="text-[11px] font-bold text-teal-800">
                          {occ.pendingTasksCount > 0 ? `${occ.pendingTasksCount} MAR tertunda →` : 'Lihat Lembar Pasien →'}
                        </span>
                      </div>
                    </button>
                  ))}

                  {cg.cageStatus === 'STERILIZATION' && (
                    <button
                      type="button"
                      disabled={busyId === cg.id}
                      onClick={() => void handleSterilize(cg)}
                      className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-amber-600 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      <Sparkles className="h-4 w-4" /> Tandai Sterilisasi Selesai (Siap Pakai)
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: LAPOR PEMILIK (KAMERA + AI FORMATTER) */}
        {tab === 'report' && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-emerald-200 bg-white p-4 space-y-3 shadow-2xs">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-950">
                <Camera className="h-4 w-4 text-emerald-700" /> Laporan Harian Pemilik (Kamera + AI)
              </div>

              {activePatients.length === 0 ? (
                <div className="rounded-xl border border-dashed p-6 text-center text-slate-400">
                  Belum ada pasien rawat inap aktif saat ini.
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!selectedApptId) return;
                    setDailyFeedback(null);
                    const tempTrimmed = dailyForm.temperatureC.trim();
                    if (tempTrimmed !== '' && (Number(tempTrimmed) < 10 || Number(tempTrimmed) > 50 || Number.isNaN(Number(tempTrimmed)))) {
                      setDailyFeedback({ kind: 'err', text: 'Suhu tubuh (°C) harus antara 10°C – 50°C (atau kosongkan).' });
                      return;
                    }
                    setDailySubmitting(true);
                    try {
                      let saved: { usedAi?: boolean; aiModelUsed?: string | null } = {};
                      if (dailyMediaFiles.length > 0) {
                        const fd = new FormData();
                        fd.append('reportPeriod', dailyForm.reportPeriod);
                        fd.append('moodStatus', dailyForm.moodStatus);
                        fd.append('appetiteStatus', dailyForm.appetiteStatus);
                        if (tempTrimmed !== '') fd.append('temperatureC', tempTrimmed);
                        if (dailyForm.weightKg.trim() !== '') fd.append('weightKg', dailyForm.weightKg.trim());
                        fd.append('summaryText', dailyForm.summaryText);
                        fd.append('sendWhatsApp', dailyForm.sendWhatsApp ? '1' : '0');
                        fd.append('includeRunningBill', '0');
                        dailyMediaFiles.forEach((f) => fd.append('photos[]', f));
                        saved = await api.upload<{ usedAi?: boolean; aiModelUsed?: string | null }>(`/appointments/${selectedApptId}/daily-reports`, fd);
                      } else {
                        saved = await api.post<{ usedAi?: boolean; aiModelUsed?: string | null }>(`/appointments/${selectedApptId}/daily-reports`, {
                          reportPeriod: dailyForm.reportPeriod,
                          moodStatus: dailyForm.moodStatus,
                          appetiteStatus: dailyForm.appetiteStatus,
                          temperatureC: tempTrimmed !== '' ? Number(tempTrimmed) : null,
                          weightKg: dailyForm.weightKg.trim() !== '' ? Number(dailyForm.weightKg.trim()) : null,
                          summaryText: dailyForm.summaryText,
                          sendWhatsApp: dailyForm.sendWhatsApp,
                          includeRunningBill: false,
                        });
                      }
                      setDailyForm({ ...dailyForm, summaryText: '', temperatureC: '', weightKg: '' });
                      setDailyMediaFiles([]);
                      setDailyFeedback({
                        kind: 'ok',
                        text: saved.usedAi
                          ? `Laporan dirapikan AI (${saved.aiModelUsed || 'Geraikita'}) & dikirim ke Portal Pemilik.`
                          : 'Laporan berhasil disimpan & dibagikan ke Portal Pemilik.',
                      });
                      await loadSelectedOverview(selectedApptId);
                    } catch (err) {
                      setDailyFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal mengirim laporan harian.' });
                    } finally {
                      setDailySubmitting(false);
                    }
                  }}
                  className="space-y-2.5"
                >
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">Pilih Pasien Rawat Inap</label>
                    <select
                      value={selectedApptId}
                      onChange={(e) => setSelectedApptId(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                    >
                      {activePatients.map((p) => (
                        <option key={p.appointmentId} value={p.appointmentId}>{p.label}</option>
                      ))}
                    </select>
                  </div>

                  {dailyFeedback && (
                    <div className={`rounded-xl border px-3 py-2 text-xs font-medium ${dailyFeedback.kind === 'err' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
                      {dailyFeedback.text}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <select value={dailyForm.reportPeriod} onChange={(e) => setDailyForm({ ...dailyForm, reportPeriod: e.target.value as 'PAGI' | 'SORE' | 'MALAM' })} className="h-9 rounded-xl border border-slate-300 px-2 font-medium">
                      <option value="PAGI">Pagi</option>
                      <option value="SORE">Sore</option>
                      <option value="MALAM">Malam</option>
                    </select>
                    <select value={dailyForm.moodStatus} onChange={(e) => setDailyForm({ ...dailyForm, moodStatus: e.target.value as typeof dailyForm.moodStatus })} className="h-9 rounded-xl border border-slate-300 px-2 font-medium">
                      <option value="AKTIF">Aktif</option>
                      <option value="STABIL">Stabil</option>
                      <option value="LEMAS">Lemas</option>
                      <option value="KRITIS">Kritis</option>
                    </select>
                    <select value={dailyForm.appetiteStatus} onChange={(e) => setDailyForm({ ...dailyForm, appetiteStatus: e.target.value as typeof dailyForm.appetiteStatus })} className="h-9 rounded-xl border border-slate-300 px-2 font-medium">
                      <option value="NORMAL">Lahap</option>
                      <option value="LOW">Menurun</option>
                      <option value="ASSISTED">Suap</option>
                      <option value="NONE">Puasa/Tdk</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" min={10} max={50} step="0.1" placeholder="Suhu °C (mis. 38.5)" value={dailyForm.temperatureC} onChange={(e) => setDailyForm({ ...dailyForm, temperatureC: e.target.value })} className="h-9 rounded-xl border border-slate-300 px-3 tabular-nums" />
                    <input type="number" min={0} max={999} step="0.01" placeholder="Berat kg" value={dailyForm.weightKg} onChange={(e) => setDailyForm({ ...dailyForm, weightKg: e.target.value })} className="h-9 rounded-xl border border-slate-300 px-3 tabular-nums" />
                  </div>

                  <textarea
                    required
                    rows={3}
                    placeholder="Tulis/dikte kondisi pasien (AI otomatis merapikan format ke pemilik) *"
                    value={dailyForm.summaryText}
                    onChange={(e) => setDailyForm({ ...dailyForm, summaryText: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 p-3 text-xs"
                  />

                  <CameraMultiMediaPicker files={dailyMediaFiles} onChange={setDailyMediaFiles} disabled={dailySubmitting} />

                  <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                    <input type="checkbox" checked={dailyForm.sendWhatsApp} onChange={(e) => setDailyForm({ ...dailyForm, sendWhatsApp: e.target.checked })} />
                    Kirim juga notifikasi ke WhatsApp pemilik
                  </label>

                  <button
                    type="submit"
                    disabled={dailySubmitting}
                    className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <Send className="h-4 w-4" /> {dailySubmitting ? 'Mengirim...' : 'Simpan & Kirim Laporan Pemilik'}
                  </button>
                </form>
              )}
            </div>

            {(selectedOverview?.dailyReports?.length ?? 0) > 0 && (
              <div className="rounded-2xl border bg-white p-4 space-y-2.5">
                <div className="font-bold text-slate-800">Laporan Terbaru Pasien Ini</div>
                {(selectedOverview?.dailyReports ?? []).slice(0, 3).map((dr) => (
                  <div key={dr.id} className="rounded-xl border border-emerald-100 bg-emerald-50/30 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-950">{dr.reportDate} ({dr.reportPeriod})</span>
                      {dr.sentViaWhatsapp && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">WA</span>}
                    </div>
                    <DailyReportFormattedBody
                      rawSummaryText={dr.summaryText}
                      formattedGreeting={dr.formattedGreeting}
                      formattedIntro={dr.formattedIntro}
                      formattedSections={dr.formattedSections}
                      formattedClosing={dr.formattedClosing}
                      formattedText={dr.formattedText}
                      aiModelUsed={dr.aiModelUsed}
                      staffMode
                    />
                    <DailyReportMediaGallery mediaItems={dr.mediaItems} fallbackPhotoUrl={dr.photoUrl} compact />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: SHIFT SBAR & PROFIL */}
        {tab === 'sbar' && (
          <div className="space-y-3">
            <div className="rounded-2xl border bg-white p-4 space-y-3 shadow-2xs">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <UserCheck className="h-4 w-4 text-teal-700" /> Operan Shift Klinis (SBAR)
              </div>

              {activePatients.length === 0 ? (
                <div className="rounded-xl border border-dashed p-5 text-center text-slate-400">
                  Belum ada pasien rawat inap aktif untuk operan shift.
                </div>
              ) : (
                <>
                  <select
                    value={selectedApptId}
                    onChange={(e) => setSelectedApptId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                  >
                    {activePatients.map((p) => (
                      <option key={p.appointmentId} value={p.appointmentId}>{p.label}</option>
                    ))}
                  </select>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!selectedApptId) return;
                      setSbarSubmitting(true);
                      try {
                        await api.post(`/appointments/${selectedApptId}/shift-handovers`, handoverForm);
                        setHandoverForm({ ...handoverForm, situation: '', background: '', assessment: '', recommendation: '' });
                        flashToast('Catatan operan shift SBAR tersimpan.');
                        await loadSelectedOverview(selectedApptId);
                      } catch (err) {
                        flashToast(err instanceof Error ? err.message : 'Gagal menyimpan operan shift.');
                      } finally {
                        setSbarSubmitting(false);
                      }
                    }}
                    className="space-y-2"
                  >
                    <select value={handoverForm.shiftName} onChange={(e) => setHandoverForm({ ...handoverForm, shiftName: e.target.value as 'PAGI' | 'SIANG' | 'MALAM' })} className="h-9 w-full rounded-xl border border-slate-300 px-3 font-semibold">
                      <option value="PAGI">Shift Pagi</option>
                      <option value="SIANG">Shift Siang</option>
                      <option value="MALAM">Shift Malam</option>
                    </select>
                    <input required placeholder="S — Situasi terkini pasien *" value={handoverForm.situation} onChange={(e) => setHandoverForm({ ...handoverForm, situation: e.target.value })} className="h-9 w-full rounded-xl border border-slate-300 px-3" />
                    <input placeholder="B — Riwayat / latar belakang" value={handoverForm.background} onChange={(e) => setHandoverForm({ ...handoverForm, background: e.target.value })} className="h-9 w-full rounded-xl border border-slate-300 px-3" />
                    <input placeholder="A — Asesmen kondisi saat ini" value={handoverForm.assessment} onChange={(e) => setHandoverForm({ ...handoverForm, assessment: e.target.value })} className="h-9 w-full rounded-xl border border-slate-300 px-3" />
                    <textarea required rows={2} placeholder="R — Rekomendasi untuk shift berikutnya *" value={handoverForm.recommendation} onChange={(e) => setHandoverForm({ ...handoverForm, recommendation: e.target.value })} className="w-full rounded-xl border border-slate-300 p-2.5" />
                    <button type="submit" disabled={sbarSubmitting} className="h-10 w-full rounded-xl bg-slate-800 font-semibold text-white hover:bg-slate-900 disabled:opacity-60">
                      {sbarSubmitting ? 'Menyimpan...' : 'Simpan Operan Shift SBAR'}
                    </button>
                  </form>

                  <div className="space-y-2 pt-1">
                    {(selectedOverview?.shiftHandovers ?? []).map((sh) => (
                      <div key={sh.id} className="rounded-xl border bg-slate-50 p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">Shift {sh.shiftName} ({sh.handoverDate})</span>
                          {sh.acknowledgedByName ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" /> Diterima: {sh.acknowledgedByName}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.post(`/appointments/${selectedApptId}/shift-handovers/${sh.id}/ack`, {});
                                flashToast('Operan shift dikonfirmasi diterima.');
                                await loadSelectedOverview(selectedApptId);
                              }}
                              className="rounded-lg bg-teal-700 px-2.5 py-1 text-[10px] font-semibold text-white"
                            >
                              Konfirmasi Terima
                            </button>
                          )}
                        </div>
                        <div><strong>S:</strong> {sh.situation}</div>
                        {sh.assessment && <div><strong>A:</strong> {sh.assessment}</div>}
                        <div><strong>R:</strong> {sh.recommendation}</div>
                        <div className="text-[10px] text-slate-400">Oleh: {sh.outgoingStaffName || 'Paramedis'}</div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* PROFIL & SESI STAF */}
            <div className="rounded-2xl border bg-white p-4 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold text-slate-900">{session?.staffName || 'Paramedis'}</div>
                  <div className="text-[11px] text-slate-500">Role: {session?.roleLabel || 'Paramedis'}</div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-bold text-teal-800">
                  <ShieldCheck className="h-3.5 w-3.5" /> Mode Paramedis PWA
                </span>
              </div>

              {!session?.isParamedic && onOpenFullErp && (
                <button
                  type="button"
                  onClick={onOpenFullErp}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Monitor className="h-4 w-4" /> Buka Web ERP Lengkap
                </button>
              )}

              <button
                type="button"
                onClick={() => void onLogout()}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 font-semibold text-rose-700 hover:bg-rose-100"
              >
                <LogOut className="h-4 w-4" /> Keluar dari Akun
              </button>
            </div>
          </div>
        )}
      </main>

      {/* MOBILE BOTTOM NAVIGATION */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto grid max-w-xl grid-cols-4">
          {([
            ['mar', 'Jadwal MAR', <ClipboardList key="mar" className="h-5 w-5" />],
            ['cages', 'Kandang', <BedDouble key="cg" className="h-5 w-5" />],
            ['report', 'Lapor', <Camera key="rp" className="h-5 w-5" />],
            ['sbar', 'Shift & Akun', <Activity key="sb" className="h-5 w-5" />],
          ] as const).map(([key, label, icon]) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-semibold transition ${
                  active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* PATIENT CLINICAL SHEET DRAWER (TANPA INPUT TAGIHAN/HARGA) */}
      {sheetApptId && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-900/50 sm:items-center sm:justify-center sm:p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-4 space-y-4 text-xs shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between border-b pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {sheetData?.booking.patientName || 'Pasien Rawat Inap'} {sheetData?.booking.species ? `(${sheetData.booking.species})` : ''}
                </h2>
                <div className="text-[11px] text-slate-500">
                  {sheetData?.booking.customerName} • {sheetData?.booking.facilityName} • Dokter: {sheetData?.booking.leadDoctorName}
                </div>
              </div>
              <button type="button" onClick={() => setSheetApptId(null)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            {sheetFeedback && (
              <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 font-semibold text-teal-900">
                {sheetFeedback}
              </div>
            )}

            {sheetLoading ? (
              <div className="py-10 text-center text-slate-400">Memuat lembar perawatan pasien...</div>
            ) : sheetData && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedApptId(sheetData.booking.id);
                    setSheetApptId(null);
                    setTab('report');
                  }}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 font-semibold text-white"
                >
                  <Camera className="h-4 w-4" /> Buat Laporan &amp; Foto untuk Pemilik
                </button>

                {/* INPUT VITAL CEPAT */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await api.post(`/appointments/${sheetData.booking.id}/vitals`, {
                      temperatureC: vitalForm.temperatureC ? Number(vitalForm.temperatureC) : null,
                      weightKg: vitalForm.weightKg ? Number(vitalForm.weightKg) : null,
                      heartRateBpm: vitalForm.heartRateBpm ? Number(vitalForm.heartRateBpm) : null,
                      respiratoryRateBpm: vitalForm.respiratoryRateBpm ? Number(vitalForm.respiratoryRateBpm) : null,
                      behavior: vitalForm.behavior || null,
                    });
                    setVitalForm({ temperatureC: '', weightKg: '', heartRateBpm: '', respiratoryRateBpm: '', behavior: '' });
                    setSheetFeedback('Tanda vital berhasil dicatat.');
                    await openPatientSheet(sheetData.booking.id);
                  }}
                  className="rounded-2xl border p-3.5 space-y-2.5"
                >
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <HeartPulse className="h-4 w-4 text-teal-700" /> Catat Tanda Vital Cepat
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" min={10} max={50} step="0.1" placeholder="Suhu (°C)" value={vitalForm.temperatureC} onChange={(e) => setVitalForm({ ...vitalForm, temperatureC: e.target.value })} className="h-9 rounded-xl border px-2.5 tabular-nums" />
                    <input type="number" min={0} step="0.01" placeholder="Berat (kg)" value={vitalForm.weightKg} onChange={(e) => setVitalForm({ ...vitalForm, weightKg: e.target.value })} className="h-9 rounded-xl border px-2.5 tabular-nums" />
                    <input type="number" min={0} placeholder="Nadi (BPM)" value={vitalForm.heartRateBpm} onChange={(e) => setVitalForm({ ...vitalForm, heartRateBpm: e.target.value })} className="h-9 rounded-xl border px-2.5 tabular-nums" />
                    <input type="number" min={0} placeholder="Napas (/mnt)" value={vitalForm.respiratoryRateBpm} onChange={(e) => setVitalForm({ ...vitalForm, respiratoryRateBpm: e.target.value })} className="h-9 rounded-xl border px-2.5 tabular-nums" />
                  </div>
                  <input placeholder="Perilaku / catatan singkat (mis. Aktif, Mau makan)" value={vitalForm.behavior} onChange={(e) => setVitalForm({ ...vitalForm, behavior: e.target.value })} className="h-9 w-full rounded-xl border px-2.5" />
                  <button type="submit" className="h-9 w-full rounded-xl bg-teal-700 font-semibold text-white">Simpan Tanda Vital</button>
                </form>

                {/* OBSERVASI KEPERAWATAN NON-TAGIHAN */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await api.post(`/appointments/${sheetData.booking.id}/inpatient-logs`, {
                      category: nursingForm.category,
                      instruction: nursingForm.instruction,
                      dosageNotes: nursingForm.dosageNotes || null,
                      temperatureC: nursingForm.temperatureC ? Number(nursingForm.temperatureC) : null,
                      weightKg: nursingForm.weightKg ? Number(nursingForm.weightKg) : null,
                      taskStatus: 'DONE',
                    });
                    setNursingForm({ ...nursingForm, instruction: '', dosageNotes: '', temperatureC: '', weightKg: '' });
                    setSheetFeedback('Catatan keperawatan ditambahkan.');
                    await openPatientSheet(sheetData.booking.id);
                    await loadWorkspace(true);
                  }}
                  className="rounded-2xl border p-3.5 space-y-2.5"
                >
                  <div className="font-bold text-slate-900">Catat Tindakan Perawatan Kandang (Non-Tagihan)</div>
                  <select value={nursingForm.category} onChange={(e) => setNursingForm({ ...nursingForm, category: e.target.value as typeof nursingForm.category })} className="h-9 w-full rounded-xl border px-2.5">
                    <option value="NURSING">Perawatan Kandang / Luka</option>
                    <option value="FEEDING">Pemberian Pakan / Minum</option>
                    <option value="VITALS">Cek Suhu &amp; Berat</option>
                    <option value="FLUID_THERAPY">Pantau Infus</option>
                  </select>
                  <input required placeholder="Catatan perawatan yang dikerjakan *" value={nursingForm.instruction} onChange={(e) => setNursingForm({ ...nursingForm, instruction: e.target.value })} className="h-9 w-full rounded-xl border px-2.5" />
                  <button type="submit" className="h-9 w-full rounded-xl bg-purple-700 font-semibold text-white">Simpan Catatan Perawatan</button>
                </form>

                {/* PINDAH KANDANG */}
                {(board?.cages ?? []).some((c) => c.id !== sheetData.booking.facilityId && c.cageStatus === 'AVAILABLE') && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!transferTargetId) return;
                      await api.post(`/appointments/${sheetData.booking.id}/transfer-cage`, {
                        toFacilityId: transferTargetId,
                        reason: 'Pemindahan kandang dari PWA Paramedis',
                        markPreviousSterilization: markSterilOnTransfer,
                      });
                      setSheetFeedback('Pasien berhasil dipindahkan ke kandang baru.');
                      await loadWorkspace(true);
                      await openPatientSheet(sheetData.booking.id);
                    }}
                    className="rounded-2xl border p-3.5 space-y-2"
                  >
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <ArrowRightLeft className="h-4 w-4 text-purple-700" /> Pindah Kandang
                    </div>
                    <select value={transferTargetId} onChange={(e) => setTransferTargetId(e.target.value)} className="h-9 w-full rounded-xl border px-2.5">
                      {(board?.cages ?? []).filter((c) => c.id !== sheetData.booking.facilityId && c.cageStatus === 'AVAILABLE').map((c) => (
                        <option key={c.id} value={c.id}>{c.name} ({c.wardZone})</option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-2 text-slate-600">
                      <input type="checkbox" checked={markSterilOnTransfer} onChange={(e) => setMarkSterilOnTransfer(e.target.checked)} />
                      Tandai kandang lama perlu sterilisasi
                    </label>
                    <button type="submit" className="h-9 w-full rounded-xl border border-purple-700 font-semibold text-purple-800">Pindahkan Pasien</button>
                  </form>
                )}

                {/* JADWAL MAR PASIEN */}
                <div className="space-y-2">
                  <div className="font-bold text-slate-800">Daftar MAR &amp; Observasi Pasien ({sheetData.inpatientLogs?.length ?? 0})</div>
                  {(sheetData.inpatientLogs ?? []).map((lg) => (
                    <div key={lg.id} className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${lg.taskStatus === 'DONE' ? 'bg-emerald-50/40 border-emerald-200' : 'bg-white'}`}>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900">{lg.instruction}</div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(lg.scheduledAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          {lg.dosageNotes ? ` • ${lg.dosageNotes}` : ''}
                        </div>
                      </div>
                      {lg.taskStatus === 'PENDING' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.patch(`/appointments/${sheetData.booking.id}/inpatient-logs/${lg.id}`, { taskStatus: 'DONE' });
                            await openPatientSheet(sheetData.booking.id);
                            await loadWorkspace(true);
                          }}
                          className="shrink-0 rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white"
                        >
                          Selesai
                        </button>
                      ) : (
                        <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">{lg.taskStatus}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL PANDUAN INSTALL PWA */}
      {installGuideOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 space-y-3 text-xs shadow-xl">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold text-slate-900">Pasang Assya Paramedis di HP</h3>
              <button type="button" onClick={() => setInstallGuideOpen(false)}><X className="h-4 w-4 text-slate-500" /></button>
            </div>
            <div className="space-y-2 text-slate-700">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="font-bold text-teal-800">Android (Chrome / Brave)</div>
                <p className="mt-0.5">Ketuk menu ⋮ di pojok kanan atas → pilih <strong>Tambahkan ke Layar utama / Install App</strong>.</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="font-bold text-teal-800">iPhone (Safari)</div>
                <p className="mt-0.5">Ketuk ikon <strong>Bagikan (Share)</strong> di bawah layar → pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.</p>
              </div>
            </div>
            <button type="button" onClick={() => setInstallGuideOpen(false)} className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">Mengerti</button>
          </div>
        </div>
      )}
    </div>
  );
};
