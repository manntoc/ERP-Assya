import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  BedDouble,
  Camera,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  HeartPulse,
  Loader2,
  LogIn,
  LogOut,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Syringe,
  UserCheck,
  X,
} from 'lucide-react';
import type { ClinicBranding, LocationItem, SessionContext } from '../types/erp';
import { api } from '../services/api';
import { CameraMultiMediaPicker, DailyReportMediaGallery, type DailyReportMediaItem } from '../components/CameraMultiMediaPicker';
import { DailyReportFormattedBody, type DailyReportFormattedSection } from '../components/DailyReportFormattedBody';
import { PageLoadingSpinner } from '../components/LoadingIndicators';
import { useRealtimePoll } from '../utils/realtimeSync';

type PwaTab = 'mar' | 'cages' | 'report' | 'sbar';
type SheetSubTab = 'mar' | 'vitals' | 'cage';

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

const ZONE_LABELS: Record<string, string> = {
  GENERAL: 'Umum / Bedah',
  ICU: 'ICU / Oksigen',
  ISOLATION: 'Isolasi',
  BOARDING: 'Boarding',
};

const ZONE_BADGES: Record<string, string> = {
  GENERAL: 'bg-teal-100 text-teal-900',
  ICU: 'bg-indigo-100 text-indigo-900',
  ISOLATION: 'bg-rose-100 text-rose-900',
  BOARDING: 'bg-sky-100 text-sky-900',
};

const CATEGORY_LABELS: Record<string, string> = {
  MEDICATION: 'Obat / Injeksi',
  FLUID_THERAPY: 'Terapi Infus',
  FEEDING: 'Pakan / Nutrisi',
  VITALS: 'Cek Vital',
  NURSING: 'Perawatan Kandang',
};

const InstallGuideModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-[1px] sm:items-center">
      <div className="w-full max-w-sm rounded-3xl bg-white p-5 space-y-3.5 text-xs shadow-2xl">
        <div className="mx-auto h-1 w-10 rounded-full bg-slate-200 sm:hidden" />
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <h3 className="text-sm font-bold text-slate-900">Pasang Assya Paramedis di HP</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-2.5 text-slate-700">
          <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3">
            <div className="font-bold text-teal-800">Android (Chrome / Brave)</div>
            <p className="mt-1 leading-relaxed">Ketuk menu titik tiga (⋮) di pojok kanan atas browser → pilih <strong>Tambahkan ke Layar utama / Install App</strong>.</p>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3">
            <div className="font-bold text-teal-800">iPhone (Safari)</div>
            <p className="mt-1 leading-relaxed">Ketuk ikon <strong>Bagikan (Share)</strong> di bawah layar → gulir ke bawah dan pilih <strong>Tambah ke Layar Utama</strong>.</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="h-10 w-full rounded-xl bg-teal-700 font-semibold text-white hover:bg-teal-800">
          Mengerti
        </button>
      </div>
    </div>
  );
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
  const [locFilter, setLocFilter] = useState<string>('');
  const [wardZone, setWardZone] = useState<'ALL' | 'GENERAL' | 'ICU' | 'ISOLATION' | 'BOARDING'>('ALL');
  const effectiveLocFilter = locFilter || activeLocationId || '';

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
  const [toastMsg, setToastMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  // Patient clinical sheet drawer
  const [sheetApptId, setSheetApptId] = useState<string | null>(null);
  const [sheetTab, setSheetTab] = useState<SheetSubTab>('mar');
  const [sheetData, setSheetData] = useState<PatientSheetOverview | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [vitalForm, setVitalForm] = useState({ temperatureC: '', weightKg: '', heartRateBpm: '', respiratoryRateBpm: '', behavior: '' });
  const [nursingForm, setNursingForm] = useState({ category: 'NURSING' as 'NURSING' | 'VITALS' | 'FEEDING' | 'FLUID_THERAPY', instruction: '', dosageNotes: '', temperatureC: '', weightKg: '' });
  const [transferTargetId, setTransferTargetId] = useState('');
  const [markSterilOnTransfer, setMarkSterilOnTransfer] = useState(true);
  const [sheetFeedback, setSheetFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Daily report (Tab 3) & SBAR (Tab 4) state
  const [selectedApptId, setSelectedApptId] = useState<string>('');
  const [selectedOverview, setSelectedOverview] = useState<PatientSheetOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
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

  const flashToast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setToastMsg({ kind, text });
    window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const loadWorkspace = useCallback(async (silent = false) => {
    if (!liveConnected) return;
    if (!silent) setLoadingData(true);
    try {
      const marParams = new URLSearchParams({ status: marStatusFilter });
      if (effectiveLocFilter) marParams.set('locationId', effectiveLocFilter);
      if (wardZone !== 'ALL') marParams.set('wardZone', wardZone);

      const boardUrl = effectiveLocFilter ? `/inpatient/ward-board?locationId=${effectiveLocFilter}` : '/inpatient/ward-board';
      const [marRes, boardRes] = await Promise.all([
        api.get<NurseStationPayload>(`/inpatient/nurse-station?${marParams.toString()}`),
        api.get<WardBoardPayload>(boardUrl),
      ]);
      setMarData(marRes);
      setBoard(boardRes);
    } finally {
      if (!silent) setLoadingData(false);
    }
  }, [effectiveLocFilter, liveConnected, marStatusFilter, wardZone]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useRealtimePoll(() => loadWorkspace(true), 12000, liveConnected);

  const activePatients = useMemo(() => {
    const list: Array<{ appointmentId: string; label: string; patientName: string; customerName: string; cageName: string; species: string | null }> = [];
    const seen = new Set<string>();
    (board?.cages ?? []).forEach((cg) => {
      cg.occupants.forEach((occ) => {
        if (!seen.has(occ.appointmentId)) {
          seen.add(occ.appointmentId);
          list.push({
            appointmentId: occ.appointmentId,
            label: `${occ.patientName} (${cg.name}) — ${occ.customerName}`,
            patientName: occ.patientName,
            customerName: occ.customerName,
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
          patientName: occ.patientName,
          customerName: occ.customerName,
          cageName: 'Belum Diatur',
          species: occ.species,
        });
      }
    });
    return list;
  }, [board]);

  const effectiveApptId = selectedApptId || activePatients[0]?.appointmentId || '';
  const effectivePatient = useMemo(
    () => activePatients.find((p) => p.appointmentId === effectiveApptId) ?? null,
    [activePatients, effectiveApptId],
  );

  const loadSelectedOverview = useCallback(async (apptId: string) => {
    if (!liveConnected || !apptId) return;
    setLoadingOverview(true);
    try {
      const res = await api.get<PatientSheetOverview>(`/appointments/${apptId}/overview`);
      setSelectedOverview(res);
    } finally {
      setLoadingOverview(false);
    }
  }, [liveConnected]);

  useEffect(() => {
    if (liveConnected && effectiveApptId && (tab === 'report' || tab === 'sbar')) {
      void loadSelectedOverview(effectiveApptId);
    }
  }, [effectiveApptId, liveConnected, loadSelectedOverview, tab]);

  const openPatientSheet = async (apptId: string, initialTab?: SheetSubTab) => {
    setSheetApptId(apptId);
    if (initialTab) setSheetTab(initialTab);
    else setSheetTab('mar');
    setSheetFeedback(null);
    setSheetLoading(true);
    try {
      const res = await api.get<PatientSheetOverview>(`/appointments/${apptId}/overview`);
      setSheetData(res);
      const freeCages = (board?.cages ?? []).filter((c) => c.id !== res.booking.facilityId && c.cageStatus === 'AVAILABLE');
      setTransferTargetId(freeCages[0]?.id ?? '');
    } catch (err) {
      setSheetFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal memuat lembar pasien.' });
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
      flashToast(err instanceof Error ? err.message : 'Gagal memperbarui status tugas.', 'err');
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
      flashToast(err instanceof Error ? err.message : 'Gagal menandai sterilisasi.', 'err');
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
          <div className="rounded-3xl border border-teal-200/80 bg-white p-6 shadow-md space-y-4">
            <div className="flex items-center gap-3">
              {clinicBranding.logoUrl ? (
                <img src={clinicBranding.logoUrl} alt={clinicBranding.clinicName} className="h-11 w-11 rounded-2xl border bg-white object-contain p-0.5" />
              ) : (
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-700 text-lg font-bold text-white">A</div>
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
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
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
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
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
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={loginBusy}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition"
              >
                {loginBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                {loginBusy ? 'Memverifikasi...' : 'Masuk ke Assya Paramedis'}
              </button>
            </form>

            {!isStandalone && (
              <button
                type="button"
                onClick={() => void triggerInstall()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 py-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-100/70 transition"
              >
                <Download className="h-3.5 w-3.5" /> Cara Pasang App di HP (Android / iPhone)
              </button>
            )}
          </div>
        </div>

        <InstallGuideModal open={installGuideOpen} onClose={() => setInstallGuideOpen(false)} />
      </div>
    );
  }

  const visibleCages = (board?.cages ?? []).filter((c) => wardZone === 'ALL' || c.wardZone === wardZone);
  const overdueCount = marData?.kpis.overdueCount ?? 0;

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* STICKY MOBILE TOP BAR */}
      <header className="sticky top-0 z-30 border-b border-teal-800/15 bg-teal-700 px-3.5 py-2.5 text-white shadow-sm">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white">
              <HeartPulse className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-tight">Assya Paramedis</div>
              <div className="truncate text-[11px] text-teal-100">{session?.staffName || 'Paramedis'} • {session?.roleLabel || 'Ward'}</div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <select
              aria-label="Filter Cabang"
              value={effectiveLocFilter}
              onChange={(e) => {
                setLocFilter(e.target.value);
                if (e.target.value) onChangeLocation(e.target.value);
              }}
              className="h-8 max-w-[125px] truncate rounded-xl border border-white/25 bg-teal-800/70 px-2.5 text-[11px] font-semibold text-white outline-none"
            >
              <option value="" className="bg-white text-slate-900">Semua Cabang</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id} className="bg-white text-slate-900">{l.name}</option>
              ))}
            </select>
            {!isStandalone && (
              <button
                type="button"
                onClick={() => void triggerInstall()}
                title="Pasang ke Layar Utama HP"
                aria-label="Pasang ke Layar Utama HP"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25 transition"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              title="Muat ulang data"
              aria-label="Muat ulang data"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25 transition"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {toastMsg && (
        <div className="mx-auto mt-2.5 max-w-xl px-3.5">
          <div className={`rounded-xl border px-3 py-2 text-xs font-semibold shadow-2xs ${
            toastMsg.kind === 'err'
              ? 'border-rose-300 bg-rose-50 text-rose-800'
              : 'border-teal-300 bg-teal-50 text-teal-900'
          }`}>
            {toastMsg.text}
          </div>
        </div>
      )}

      {/* MAIN SCROLLABLE CONTENT */}
      <main className="mx-auto max-w-xl space-y-3.5 p-3.5 text-xs">
        {/* BANGSAL ZONE CHIPS (SHARED ON MAR & CAGES) */}
        {(tab === 'mar' || tab === 'cages') && (
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {ZONE_OPTIONS.map((z) => (
              <button
                key={z.key}
                type="button"
                onClick={() => setWardZone(z.key)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  wardZone === z.key ? 'bg-teal-700 text-white shadow-2xs' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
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
              <button
                type="button"
                onClick={() => setMarStatusFilter('OVERDUE')}
                className={`rounded-2xl border p-3 text-left transition ${
                  marStatusFilter === 'OVERDUE' ? 'border-rose-400 bg-rose-50 ring-2 ring-rose-200' : 'border-rose-200 bg-rose-50/70'
                }`}
              >
                <div className="text-[11px] font-semibold text-rose-700">Terlewat</div>
                <div className="mt-0.5 text-xl font-bold text-rose-900 tabular-nums">{overdueCount}</div>
              </button>
              <button
                type="button"
                onClick={() => setMarStatusFilter('ACTIONABLE')}
                className={`rounded-2xl border p-3 text-left transition ${
                  marStatusFilter === 'ACTIONABLE' ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-200' : 'border-amber-200 bg-amber-50/70'
                }`}
              >
                <div className="text-[11px] font-semibold text-amber-800">Segera (&lt;60m)</div>
                <div className="mt-0.5 text-xl font-bold text-amber-900 tabular-nums">{marData?.kpis.dueSoonCount ?? 0}</div>
              </button>
              <button
                type="button"
                onClick={() => setMarStatusFilter('DONE')}
                className={`rounded-2xl border p-3 text-left transition ${
                  marStatusFilter === 'DONE' ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200' : 'border-emerald-200 bg-emerald-50/70'
                }`}
              >
                <div className="text-[11px] font-semibold text-emerald-800">Selesai</div>
                <div className="mt-0.5 text-xl font-bold text-emerald-900 tabular-nums">{marData?.kpis.doneCount ?? 0}</div>
              </button>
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
                    marStatusFilter === key ? 'bg-teal-700 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {!marData && loadingData ? (
              <div className="space-y-2.5 animate-pulse">
                {[0, 1, 2].map((k) => (
                  <div key={k} className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                    <div className="flex justify-between">
                      <div className="h-4 w-32 rounded bg-slate-200" />
                      <div className="h-4 w-16 rounded-full bg-slate-100" />
                    </div>
                    <div className="h-12 rounded-xl bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {(marData?.tasks ?? []).map((t) => {
                  const accentClass =
                    t.urgency === 'OVERDUE'
                      ? 'border-l-4 border-l-rose-500'
                      : t.urgency === 'DUE_SOON'
                        ? 'border-l-4 border-l-amber-400'
                        : t.urgency === 'DONE'
                          ? 'border-l-4 border-l-emerald-500'
                          : 'border-l-4 border-l-sky-400';

                  return (
                    <div key={t.id} className={`rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5 ${accentClass}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-slate-900">{t.patientName}</span>
                            <span className="rounded-md bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-900">{t.cageName}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {t.customerName} • {new Date(t.scheduledAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                        {t.urgency === 'OVERDUE' && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800"><AlertTriangle className="h-3 w-3" /> TERLEWAT</span>}
                        {t.urgency === 'DUE_SOON' && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800"><Clock className="h-3 w-3" /> SEGERA</span>}
                        {t.urgency === 'DONE' && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800"><CheckCircle2 className="h-3 w-3" /> SELESAI</span>}
                        {t.urgency === 'UPCOMING' && <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">TERJADWAL</span>}
                      </div>

                      <div className="rounded-xl bg-slate-50 px-3 py-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-teal-800">
                          {CATEGORY_LABELS[t.category] || t.category}
                        </div>
                        <div className="mt-0.5 text-xs font-bold text-slate-900">{t.instruction}</div>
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
                              onWheel={(ev) => ev.currentTarget.blur()}
                              placeholder="Suhu °C"
                              value={quickTemp[t.id] ?? ''}
                              onChange={(e) => setQuickTemp({ ...quickTemp, [t.id]: e.target.value })}
                              className="h-9 w-22 rounded-xl border border-slate-300 px-2.5 text-xs tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => void handleMarTask(t, 'DONE')}
                              className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-700 px-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 transition"
                            >
                              {busyId === t.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Selesai
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => void handleMarTask(t, 'SKIPPED')}
                              title="Lewati tugas ini"
                              aria-label="Lewati tugas"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 disabled:opacity-50 transition"
                            >
                              <SkipForward className="h-4 w-4" />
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
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-teal-200 bg-teal-50/70 px-2.5 font-semibold text-teal-800 hover:bg-teal-100/70 transition"
                        >
                          Pasien <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {(marData?.tasks ?? []).length === 0 && (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-400">
                    Tidak ada tugas MAR pada filter ini.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: KANDANG & PASIEN RAWAT INAP (TANPA QR — TAP LANGSUNG) */}
        {tab === 'cages' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl border border-purple-200 bg-purple-50/50 p-3">
                <div className="text-[11px] font-semibold text-purple-800">Terisi</div>
                <div className="mt-0.5 text-lg font-bold text-purple-900 tabular-nums">{board?.kpis.occupiedCages ?? 0}</div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="text-[11px] font-semibold text-emerald-800">Tersedia</div>
                <div className="mt-0.5 text-lg font-bold text-emerald-900 tabular-nums">{board?.kpis.availableCages ?? 0}</div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3">
                <div className="text-[11px] font-semibold text-amber-800">Sterilisasi</div>
                <div className="mt-0.5 text-lg font-bold text-amber-900 tabular-nums">{board?.kpis.sterilizationCages ?? 0}</div>
              </div>
            </div>

            {(board?.unassignedPatients.length ?? 0) > 0 && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                <div className="font-bold text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-700" /> Belum Ada Kandang ({board?.unassignedPatients.length})
                </div>
                {board?.unassignedPatients.map((up) => (
                  <button
                    key={up.appointmentId}
                    type="button"
                    onClick={() => void openPatientSheet(up.appointmentId, 'cage')}
                    className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-white px-3 py-2 text-left hover:bg-amber-50/40 transition"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{up.patientName}</div>
                      <div className="text-[11px] text-slate-500">{up.customerName} • Hari ke-{up.dayNumber}</div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-purple-700 px-2.5 py-1 text-[11px] font-semibold text-white">
                      Atur <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            )}

            {!board && loadingData ? (
              <div className="space-y-2.5 animate-pulse">
                {[0, 1].map((k) => (
                  <div key={k} className="rounded-2xl border bg-white p-4 space-y-2.5">
                    <div className="h-4 w-28 rounded bg-slate-200" />
                    <div className="h-16 rounded-xl bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {visibleCages.map((cg) => (
                  <div
                    key={cg.id}
                    className={`rounded-2xl border bg-white p-3.5 shadow-2xs space-y-2.5 ${
                      cg.cageStatus === 'STERILIZATION'
                        ? 'border-amber-300 bg-amber-50/20'
                        : cg.cageStatus === 'OCCUPIED'
                          ? (cg.wardZone === 'ISOLATION' ? 'border-rose-300' : 'border-purple-300')
                          : 'border-emerald-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <BedDouble className="h-4 w-4 shrink-0 text-teal-700" />
                        <span className="truncate text-sm font-bold text-slate-900">{cg.name}</span>
                        <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${ZONE_BADGES[cg.wardZone] || 'bg-slate-100 text-slate-700'}`}>
                          {ZONE_LABELS[cg.wardZone] || cg.wardZone}
                        </span>
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        cg.cageStatus === 'AVAILABLE' ? 'bg-emerald-100 text-emerald-800'
                        : cg.cageStatus === 'OCCUPIED' ? 'bg-purple-100 text-purple-900'
                        : cg.cageStatus === 'STERILIZATION' ? 'bg-amber-200 text-amber-950'
                        : 'bg-slate-200 text-slate-700'
                      }`}>
                        {cg.cageStatus === 'AVAILABLE' ? 'SIAP PAKAI' : cg.cageStatus === 'OCCUPIED' ? 'TERISI' : cg.cageStatus === 'STERILIZATION' ? 'STERILISASI' : cg.cageStatus}
                      </span>
                    </div>

                    {cg.occupants.map((occ) => (
                      <button
                        key={occ.appointmentId}
                        type="button"
                        onClick={() => void openPatientSheet(occ.appointmentId)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-left space-y-1.5 active:bg-teal-50 transition"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">{occ.patientName} {occ.species ? `(${occ.species})` : ''}</span>
                          <span className="shrink-0 rounded-full bg-teal-700 px-2 py-0.5 text-[10px] font-bold text-white">Hari {occ.dayNumber}</span>
                        </div>
                        <div className="text-[11px] text-slate-600">Pemilik: <strong>{occ.customerName}</strong> • {occ.leadDoctorName}</div>
                        {occ.diagnosis && <div className="text-[11px] text-slate-700">Dx: {occ.diagnosis}</div>}
                        <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
                          <div className="flex flex-wrap gap-1">
                            {occ.alertFlags.map((fl) => (
                              <span key={fl} className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">{fl}</span>
                            ))}
                          </div>
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-teal-800">
                            {occ.pendingTasksCount > 0 ? `${occ.pendingTasksCount} MAR tertunda` : 'Lembar Pasien'} <ChevronRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </button>
                    ))}

                    {cg.cageStatus === 'STERILIZATION' && (
                      <button
                        type="button"
                        disabled={busyId === cg.id}
                        onClick={() => void handleSterilize(cg)}
                        className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-amber-600 font-semibold text-white hover:bg-amber-700 disabled:opacity-50 transition"
                      >
                        {busyId === cg.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                        Selesai Sterilisasi (Siap Pakai)
                      </button>
                    )}
                  </div>
                ))}

                {visibleCages.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-400">
                    Tidak ada kandang di zona bangsal ini.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: LAPOR PEMILIK (KAMERA + AI FORMATTER) */}
        {tab === 'report' && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-emerald-200 bg-white p-4 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-950">
                  <Camera className="h-4 w-4 text-emerald-700" /> Laporan Harian Pemilik
                </div>
                {effectivePatient && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                    {effectivePatient.cageName}
                  </span>
                )}
              </div>

              {activePatients.length === 0 ? (
                <div className="rounded-xl border border-dashed p-6 text-center text-slate-400">
                  Belum ada pasien rawat inap aktif saat ini.
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!effectiveApptId) return;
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
                        saved = await api.upload<{ usedAi?: boolean; aiModelUsed?: string | null }>(`/appointments/${effectiveApptId}/daily-reports`, fd);
                      } else {
                        saved = await api.post<{ usedAi?: boolean; aiModelUsed?: string | null }>(`/appointments/${effectiveApptId}/daily-reports`, {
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
                      await loadSelectedOverview(effectiveApptId);
                    } catch (err) {
                      setDailyFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal mengirim laporan harian.' });
                    } finally {
                      setDailySubmitting(false);
                    }
                  }}
                  className="space-y-2.5"
                >
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">Pasien Rawat Inap</label>
                    <select
                      value={effectiveApptId}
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
                    <select value={dailyForm.reportPeriod} onChange={(e) => setDailyForm({ ...dailyForm, reportPeriod: e.target.value as 'PAGI' | 'SORE' | 'MALAM' })} className="h-9 rounded-xl border border-slate-300 bg-white px-2 font-medium">
                      <option value="PAGI">Pagi</option>
                      <option value="SORE">Sore</option>
                      <option value="MALAM">Malam</option>
                    </select>
                    <select value={dailyForm.moodStatus} onChange={(e) => setDailyForm({ ...dailyForm, moodStatus: e.target.value as typeof dailyForm.moodStatus })} className="h-9 rounded-xl border border-slate-300 bg-white px-2 font-medium">
                      <option value="AKTIF">Aktif</option>
                      <option value="STABIL">Stabil</option>
                      <option value="LEMAS">Lemas</option>
                      <option value="KRITIS">Kritis</option>
                    </select>
                    <select value={dailyForm.appetiteStatus} onChange={(e) => setDailyForm({ ...dailyForm, appetiteStatus: e.target.value as typeof dailyForm.appetiteStatus })} className="h-9 rounded-xl border border-slate-300 bg-white px-2 font-medium">
                      <option value="NORMAL">Lahap</option>
                      <option value="LOW">Menurun</option>
                      <option value="ASSISTED">Suap</option>
                      <option value="NONE">Puasa/Tdk</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" min={10} max={50} step="0.1" onWheel={(ev) => ev.currentTarget.blur()} placeholder="Suhu °C (mis. 38.5)" value={dailyForm.temperatureC} onChange={(e) => setDailyForm({ ...dailyForm, temperatureC: e.target.value })} className="h-9 rounded-xl border border-slate-300 px-3 tabular-nums" />
                    <input type="number" min={0} max={999} step="0.01" onWheel={(ev) => ev.currentTarget.blur()} placeholder="Berat kg" value={dailyForm.weightKg} onChange={(e) => setDailyForm({ ...dailyForm, weightKg: e.target.value })} className="h-9 rounded-xl border border-slate-300 px-3 tabular-nums" />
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
                    Kirim notifikasi WhatsApp ke pemilik
                  </label>

                  <button
                    type="submit"
                    disabled={dailySubmitting}
                    className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition"
                  >
                    {dailySubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    {dailySubmitting ? 'Mengirim...' : 'Simpan & Kirim Laporan'}
                  </button>
                </form>
              )}
            </div>

            {loadingOverview && !selectedOverview ? (
              <div className="rounded-2xl border bg-white p-4 space-y-2 animate-pulse">
                <div className="h-4 w-40 rounded bg-slate-200" />
                <div className="h-16 rounded-xl bg-slate-100" />
              </div>
            ) : (selectedOverview?.dailyReports?.length ?? 0) > 0 && (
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
                    value={effectiveApptId}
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
                      if (!effectiveApptId) return;
                      setSbarSubmitting(true);
                      try {
                        await api.post(`/appointments/${effectiveApptId}/shift-handovers`, handoverForm);
                        setHandoverForm({ ...handoverForm, situation: '', background: '', assessment: '', recommendation: '' });
                        flashToast('Catatan operan shift SBAR tersimpan.');
                        await loadSelectedOverview(effectiveApptId);
                      } catch (err) {
                        flashToast(err instanceof Error ? err.message : 'Gagal menyimpan operan shift.', 'err');
                      } finally {
                        setSbarSubmitting(false);
                      }
                    }}
                    className="space-y-2"
                  >
                    <select value={handoverForm.shiftName} onChange={(e) => setHandoverForm({ ...handoverForm, shiftName: e.target.value as 'PAGI' | 'SIANG' | 'MALAM' })} className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 font-semibold">
                      <option value="PAGI">Shift Pagi</option>
                      <option value="SIANG">Shift Siang</option>
                      <option value="MALAM">Shift Malam</option>
                    </select>
                    <input required placeholder="S — Situasi terkini pasien *" value={handoverForm.situation} onChange={(e) => setHandoverForm({ ...handoverForm, situation: e.target.value })} className="h-9 w-full rounded-xl border border-slate-300 px-3" />
                    <input placeholder="B — Riwayat / latar belakang" value={handoverForm.background} onChange={(e) => setHandoverForm({ ...handoverForm, background: e.target.value })} className="h-9 w-full rounded-xl border border-slate-300 px-3" />
                    <input placeholder="A — Asesmen kondisi saat ini" value={handoverForm.assessment} onChange={(e) => setHandoverForm({ ...handoverForm, assessment: e.target.value })} className="h-9 w-full rounded-xl border border-slate-300 px-3" />
                    <textarea required rows={2} placeholder="R — Rekomendasi untuk shift berikutnya *" value={handoverForm.recommendation} onChange={(e) => setHandoverForm({ ...handoverForm, recommendation: e.target.value })} className="w-full rounded-xl border border-slate-300 p-2.5" />
                    <button type="submit" disabled={sbarSubmitting} className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-slate-800 font-semibold text-white hover:bg-slate-900 disabled:opacity-60 transition">
                      {sbarSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {sbarSubmitting ? 'Menyimpan...' : 'Simpan SBAR'}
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
                                try {
                                  await api.post(`/appointments/${effectiveApptId}/shift-handovers/${sh.id}/ack`, {});
                                  flashToast('Operan shift dikonfirmasi diterima.');
                                  await loadSelectedOverview(effectiveApptId);
                                } catch (err) {
                                  flashToast(err instanceof Error ? err.message : 'Gagal konfirmasi shift.', 'err');
                                }
                              }}
                              className="rounded-lg bg-teal-700 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-teal-800"
                            >
                              Terima Shift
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
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-slate-900">{session?.staffName || 'Paramedis'}</div>
                  <div className="text-[11px] text-slate-500">Role: {session?.roleLabel || 'Paramedis'}</div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-bold text-teal-800 border border-teal-200">
                  <ShieldCheck className="h-3.5 w-3.5" /> Paramedis PWA
                </span>
              </div>

              {!isStandalone && (
                <button
                  type="button"
                  onClick={() => void triggerInstall()}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 font-semibold text-teal-800 hover:bg-teal-100/70 transition"
                >
                  <Download className="h-4 w-4" /> Panduan Pasang Aplikasi di HP
                </button>
              )}

              {!session?.isParamedic && onOpenFullErp && (
                <button
                  type="button"
                  onClick={onOpenFullErp}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  <Monitor className="h-4 w-4" /> Buka Web ERP Lengkap
                </button>
              )}

              <button
                type="button"
                onClick={() => void onLogout()}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 font-semibold text-rose-700 hover:bg-rose-100 transition"
              >
                <LogOut className="h-4 w-4" /> Keluar dari Akun
              </button>
            </div>
          </div>
        )}
      </main>

      {/* MOBILE BOTTOM NAVIGATION */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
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
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-semibold transition ${
                  active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="relative">
                  {icon}
                  {key === 'mar' && overdueCount > 0 && (
                    <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
                      {overdueCount > 9 ? '9+' : overdueCount}
                    </span>
                  )}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* PATIENT CLINICAL SHEET DRAWER (TANPA INPUT TAGIHAN/HARGA) */}
      {sheetApptId && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-900/50 backdrop-blur-[1px] sm:items-center sm:justify-center sm:p-4">
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white text-xs shadow-2xl sm:rounded-3xl">
            <div className="shrink-0 border-b border-slate-100 px-4 pt-3 pb-3 space-y-2.5">
              <div className="mx-auto h-1 w-10 rounded-full bg-slate-200 sm:hidden" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-bold text-slate-900">
                    {sheetData?.booking.patientName || 'Pasien Rawat Inap'} {sheetData?.booking.species ? `(${sheetData.booking.species})` : ''}
                  </h2>
                  <div className="truncate text-[11px] text-slate-500">
                    {sheetData?.booking.customerName} • {sheetData?.booking.facilityName} • {sheetData?.booking.leadDoctorName}
                  </div>
                </div>
                <button type="button" onClick={() => setSheetApptId(null)} className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100">
                  <X className="h-5 w-5" />
                </button>
              </div>

              {!sheetLoading && sheetData && (
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
                  {([
                    ['mar', `MAR & Tugas (${sheetData.inpatientLogs?.length ?? 0})`],
                    ['vitals', `Tanda Vital (${sheetData.vitals.length})`],
                    ['cage', 'Kandang & Foto'],
                  ] as const).map(([subKey, lbl]) => (
                    <button
                      key={subKey}
                      type="button"
                      onClick={() => setSheetTab(subKey)}
                      className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                        sheetTab === subKey ? 'bg-white text-teal-800 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
              {sheetFeedback && (
                <div className={`rounded-xl border px-3 py-2 font-semibold ${
                  sheetFeedback.kind === 'err' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-teal-200 bg-teal-50 text-teal-900'
                }`}>
                  {sheetFeedback.text}
                </div>
              )}

              {sheetLoading ? (
                <PageLoadingSpinner compact label="Memuat lembar perawatan pasien..." />
              ) : sheetData && (
                <>
                  {sheetTab === 'mar' && (
                    <div className="space-y-3.5">
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setSheetBusy(true);
                          setSheetFeedback(null);
                          try {
                            await api.post(`/appointments/${sheetData.booking.id}/inpatient-logs`, {
                              category: nursingForm.category,
                              instruction: nursingForm.instruction,
                              dosageNotes: nursingForm.dosageNotes || null,
                              temperatureC: nursingForm.temperatureC ? Number(nursingForm.temperatureC) : null,
                              weightKg: nursingForm.weightKg ? Number(nursingForm.weightKg) : null,
                              taskStatus: 'DONE',
                            });
                            setNursingForm({ ...nursingForm, instruction: '', dosageNotes: '', temperatureC: '', weightKg: '' });
                            await openPatientSheet(sheetData.booking.id, 'mar');
                            setSheetFeedback({ kind: 'ok', text: 'Catatan perawatan ditambahkan.' });
                            await loadWorkspace(true);
                          } catch (err) {
                            setSheetFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan catatan.' });
                          } finally {
                            setSheetBusy(false);
                          }
                        }}
                        className="rounded-2xl border border-purple-200 bg-purple-50/30 p-3.5 space-y-2.5"
                      >
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Syringe className="h-3.5 w-3.5 text-purple-700" /> Catat Perawatan Non-Tagihan
                        </div>
                        <select value={nursingForm.category} onChange={(e) => setNursingForm({ ...nursingForm, category: e.target.value as typeof nursingForm.category })} className="h-9 w-full rounded-xl border bg-white px-2.5">
                          <option value="NURSING">Perawatan Kandang / Luka</option>
                          <option value="FEEDING">Pemberian Pakan / Minum</option>
                          <option value="VITALS">Cek Suhu &amp; Berat</option>
                          <option value="FLUID_THERAPY">Pantau Infus</option>
                        </select>
                        <input required placeholder="Catatan perawatan yang dikerjakan *" value={nursingForm.instruction} onChange={(e) => setNursingForm({ ...nursingForm, instruction: e.target.value })} className="h-9 w-full rounded-xl border bg-white px-2.5" />
                        <button type="submit" disabled={sheetBusy} className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-purple-700 font-semibold text-white hover:bg-purple-800 disabled:opacity-60">
                          {sheetBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Simpan Perawatan
                        </button>
                      </form>

                      <div className="space-y-2">
                        <div className="font-bold text-slate-800">Jadwal MAR &amp; Observasi ({sheetData.inpatientLogs?.length ?? 0})</div>
                        {(sheetData.inpatientLogs ?? []).map((lg) => (
                          <div key={lg.id} className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${lg.taskStatus === 'DONE' ? 'bg-emerald-50/40 border-emerald-200' : 'bg-white'}`}>
                            <div className="min-w-0">
                              <div className="text-[10px] font-bold uppercase text-purple-800">{CATEGORY_LABELS[lg.category] || lg.category}</div>
                              <div className="font-bold text-slate-900">{lg.instruction}</div>
                              <div className="text-[11px] text-slate-500">
                                {new Date(lg.scheduledAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                                {lg.dosageNotes ? ` • ${lg.dosageNotes}` : ''}
                              </div>
                            </div>
                            {lg.taskStatus === 'PENDING' ? (
                              <button
                                type="button"
                                disabled={busyId === lg.id}
                                onClick={async () => {
                                  setBusyId(lg.id);
                                  try {
                                    await api.patch(`/appointments/${sheetData.booking.id}/inpatient-logs/${lg.id}`, { taskStatus: 'DONE' });
                                    await openPatientSheet(sheetData.booking.id, 'mar');
                                    await loadWorkspace(true);
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Selesai
                              </button>
                            ) : (
                              <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">{lg.taskStatus}</span>
                            )}
                          </div>
                        ))}
                        {(sheetData.inpatientLogs?.length ?? 0) === 0 && (
                          <div className="rounded-xl border border-dashed p-5 text-center text-slate-400">Belum ada tugas MAR/observasi.</div>
                        )}
                      </div>
                    </div>
                  )}

                  {sheetTab === 'vitals' && (
                    <div className="space-y-3.5">
                      {sheetData.vitals[0] && (
                        <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-teal-200 bg-teal-50/60 p-3 text-center">
                          <div>
                            <div className="text-[10px] text-teal-700">Suhu</div>
                            <div className="font-bold text-teal-950 tabular-nums">{sheetData.vitals[0].temperatureC !== null ? `${sheetData.vitals[0].temperatureC}°C` : '-'}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-teal-700">Berat</div>
                            <div className="font-bold text-teal-950 tabular-nums">{sheetData.vitals[0].weightKg !== null ? `${sheetData.vitals[0].weightKg}kg` : '-'}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-teal-700">Nadi</div>
                            <div className="font-bold text-teal-950 tabular-nums">{sheetData.vitals[0].heartRateBpm ?? '-'}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-teal-700">Napas</div>
                            <div className="font-bold text-teal-950 tabular-nums">{sheetData.vitals[0].respiratoryRateBpm ?? '-'}</div>
                          </div>
                        </div>
                      )}

                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setSheetBusy(true);
                          setSheetFeedback(null);
                          try {
                            await api.post(`/appointments/${sheetData.booking.id}/vitals`, {
                              temperatureC: vitalForm.temperatureC ? Number(vitalForm.temperatureC) : null,
                              weightKg: vitalForm.weightKg ? Number(vitalForm.weightKg) : null,
                              heartRateBpm: vitalForm.heartRateBpm ? Number(vitalForm.heartRateBpm) : null,
                              respiratoryRateBpm: vitalForm.respiratoryRateBpm ? Number(vitalForm.respiratoryRateBpm) : null,
                              behavior: vitalForm.behavior || null,
                            });
                            setVitalForm({ temperatureC: '', weightKg: '', heartRateBpm: '', respiratoryRateBpm: '', behavior: '' });
                            await openPatientSheet(sheetData.booking.id, 'vitals');
                            setSheetFeedback({ kind: 'ok', text: 'Tanda vital berhasil dicatat.' });
                          } catch (err) {
                            setSheetFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan tanda vital.' });
                          } finally {
                            setSheetBusy(false);
                          }
                        }}
                        className="rounded-2xl border p-3.5 space-y-2.5"
                      >
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <HeartPulse className="h-4 w-4 text-teal-700" /> Catat Tanda Vital Cepat
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" min={10} max={50} step="0.1" onWheel={(ev) => ev.currentTarget.blur()} placeholder="Suhu (°C)" value={vitalForm.temperatureC} onChange={(e) => setVitalForm({ ...vitalForm, temperatureC: e.target.value })} className="h-9 rounded-xl border px-2.5 tabular-nums" />
                          <input type="number" min={0} step="0.01" onWheel={(ev) => ev.currentTarget.blur()} placeholder="Berat (kg)" value={vitalForm.weightKg} onChange={(e) => setVitalForm({ ...vitalForm, weightKg: e.target.value })} className="h-9 rounded-xl border px-2.5 tabular-nums" />
                          <input type="number" min={0} onWheel={(ev) => ev.currentTarget.blur()} placeholder="Nadi (BPM)" value={vitalForm.heartRateBpm} onChange={(e) => setVitalForm({ ...vitalForm, heartRateBpm: e.target.value })} className="h-9 rounded-xl border px-2.5 tabular-nums" />
                          <input type="number" min={0} onWheel={(ev) => ev.currentTarget.blur()} placeholder="Napas (/mnt)" value={vitalForm.respiratoryRateBpm} onChange={(e) => setVitalForm({ ...vitalForm, respiratoryRateBpm: e.target.value })} className="h-9 rounded-xl border px-2.5 tabular-nums" />
                        </div>
                        <input placeholder="Perilaku / catatan singkat (mis. Aktif, Mau makan)" value={vitalForm.behavior} onChange={(e) => setVitalForm({ ...vitalForm, behavior: e.target.value })} className="h-9 w-full rounded-xl border px-2.5" />
                        <button type="submit" disabled={sheetBusy} className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
                          {sheetBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Simpan Tanda Vital
                        </button>
                      </form>

                      {sheetData.vitals.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="font-bold text-slate-700">Riwayat Vital Terbaru</div>
                          {sheetData.vitals.slice(0, 4).map((v) => (
                            <div key={v.id} className="flex items-center justify-between rounded-xl border bg-slate-50 px-3 py-2 text-[11px]">
                              <span className="font-semibold text-slate-800">
                                {v.temperatureC !== null ? `${v.temperatureC}°C` : '-'} • {v.weightKg !== null ? `${v.weightKg}kg` : '-'} {v.behavior ? `• ${v.behavior}` : ''}
                              </span>
                              <span className="text-slate-400">{new Date(v.recordedAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {sheetTab === 'cage' && (
                    <div className="space-y-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedApptId(sheetData.booking.id);
                          setSheetApptId(null);
                          setTab('report');
                        }}
                        className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 font-semibold text-white hover:bg-emerald-800 transition"
                      >
                        <Camera className="h-4 w-4" /> Buat Laporan &amp; Foto untuk Pemilik
                      </button>

                      <div className="rounded-2xl border bg-slate-50/70 p-3.5 space-y-1">
                        <div className="font-bold text-slate-800">Info Medis Singkat</div>
                        <div className="text-slate-600">Kandang: <strong>{sheetData.booking.facilityName || '-'}</strong></div>
                        <div className="text-slate-600">Diagnosis: <strong>{sheetData.booking.diagnosisText || '-'}</strong></div>
                        {sheetData.booking.inpatientAlertFlags && (
                          <div className="pt-1 text-rose-700 font-bold">Alert: {sheetData.booking.inpatientAlertFlags}</div>
                        )}
                      </div>

                      {(board?.cages ?? []).some((c) => c.id !== sheetData.booking.facilityId && c.cageStatus === 'AVAILABLE') ? (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!transferTargetId) return;
                            setSheetBusy(true);
                            setSheetFeedback(null);
                            try {
                              await api.post(`/appointments/${sheetData.booking.id}/transfer-cage`, {
                                toFacilityId: transferTargetId,
                                reason: 'Pemindahan kandang dari PWA Paramedis',
                                markPreviousSterilization: markSterilOnTransfer,
                              });
                              await loadWorkspace(true);
                              await openPatientSheet(sheetData.booking.id, 'cage');
                              setSheetFeedback({ kind: 'ok', text: 'Pasien berhasil dipindahkan ke kandang baru.' });
                            } catch (err) {
                              setSheetFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal memindahkan kandang.' });
                            } finally {
                              setSheetBusy(false);
                            }
                          }}
                          className="rounded-2xl border p-3.5 space-y-2.5"
                        >
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <ArrowRightLeft className="h-4 w-4 text-purple-700" /> Pindah Kandang
                          </div>
                          <select value={transferTargetId} onChange={(e) => setTransferTargetId(e.target.value)} className="h-9 w-full rounded-xl border bg-white px-2.5">
                            {(board?.cages ?? []).filter((c) => c.id !== sheetData.booking.facilityId && c.cageStatus === 'AVAILABLE').map((c) => (
                              <option key={c.id} value={c.id}>{c.name} ({ZONE_LABELS[c.wardZone] || c.wardZone})</option>
                            ))}
                          </select>
                          <label className="inline-flex items-center gap-2 text-slate-600">
                            <input type="checkbox" checked={markSterilOnTransfer} onChange={(e) => setMarkSterilOnTransfer(e.target.checked)} />
                            Tandai kandang lama perlu sterilisasi
                          </label>
                          <button type="submit" disabled={sheetBusy} className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-purple-700 font-semibold text-purple-800 hover:bg-purple-50 disabled:opacity-60">
                            {sheetBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Pindahkan Pasien
                          </button>
                        </form>
                      ) : (
                        <div className="rounded-xl border border-dashed p-4 text-center text-slate-400">
                          Tidak ada kandang kosong tersedia untuk pindah kandang.
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <InstallGuideModal open={installGuideOpen} onClose={() => setInstallGuideOpen(false)} />
    </div>
  );
};
