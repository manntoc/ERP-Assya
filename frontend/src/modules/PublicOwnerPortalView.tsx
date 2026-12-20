import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BedDouble, Bell, Calendar, CheckCheck, ChevronDown, ChevronRight, ExternalLink, FileText, HeartPulse, KeyRound, LogOut, PawPrint, Printer, ReceiptText, Syringe, UserPlus, Wallet } from 'lucide-react';
import { PublicSelfRegisterView } from './PublicSelfRegisterView';
import { DailyReportMediaGallery, type DailyReportMediaItem } from '../components/CameraMultiMediaPicker';
import { DailyReportFormattedBody, type DailyReportFormattedSection } from '../components/DailyReportFormattedBody';
import { useRealtimePoll } from '../utils/realtimeSync';

interface PublicOwnerPortalViewProps {
  slug: string;
}

interface PortalClinicInfo {
  name: string;
  logoUrl: string | null;
  tagline: string | null;
  phone: string | null;
  addressLine: string | null;
  receiptFooter?: string | null;
  bookingPath: string;
}

interface PortalDailyReportItem {
  id: string;
  reportDate: string;
  reportPeriod: string;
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
  authorName: string | null;
  createdAt: string;
}

const renderDailyReportCard = (dr: PortalDailyReportItem) => (
  <div key={dr.id} className="rounded-xl bg-white border border-purple-100 p-3 space-y-1.5">
    <div className="flex flex-wrap items-center gap-2 text-[11px]">
      <span className="font-bold text-purple-900">{dr.reportDate} ({dr.reportPeriod})</span>
      <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-800">Mood: {dr.moodStatus}</span>
      <span className="rounded bg-sky-100 px-1.5 py-0.5 font-bold text-sky-800">Makan: {dr.appetiteStatus}</span>
      {dr.temperatureC !== null && <span className="text-slate-600">{dr.temperatureC}°C</span>}
      {dr.weightKg !== null && <span className="text-slate-600">{dr.weightKg} kg</span>}
    </div>
    <DailyReportFormattedBody
      rawSummaryText={dr.summaryText}
      formattedGreeting={dr.formattedGreeting}
      formattedIntro={dr.formattedIntro}
      formattedSections={dr.formattedSections}
      formattedClosing={dr.formattedClosing}
      formattedText={dr.formattedText}
    />
    <DailyReportMediaGallery mediaItems={dr.mediaItems} fallbackPhotoUrl={dr.photoUrl} />
    {dr.authorName && <div className="text-[10px] text-slate-400">Oleh: {dr.authorName}</div>}
  </div>
);

interface PortalDashboardData {
  clinic: PortalClinicInfo;
  owner: {
    id: string;
    fullName: string;
    recordNumber: string;
    joinedAt: string;
    creditBalance: number;
    packages: Array<{ id: string; packageName: string; totalUnits: number; remainingUnits: number; expiresAt: string | null; status: string }>;
  };
  pets: Array<{
    id: string;
    code: string;
    name: string;
    species: string | null;
    breed: string | null;
    gender: string | null;
    photoUrl: string | null;
    vaccinations: Array<{ id: string; recordKind: string; vaccineName: string; batchNumber: string | null; doseText: string | null; weightKg: number | null; administeredDate: string; nextDueDate: string | null; certificateNo: string; vetName: string }>;
    attachments: Array<{ id: string; category: string; title: string; fileUrl: string; resultSummary: string | null; createdAt: string }>;
    activeInpatient: {
      appointmentId: string;
      admittedAt: string;
      facilityName: string;
      diagnosis: string | null;
      treatmentPlan: string | null;
      recentLogs: Array<{ id: string; scheduledAt: string; category: string; instruction: string; temperatureC: number | null; weightKg: number | null; appetiteStatus: string | null; taskStatus: string }>;
      dailyReports?: PortalDailyReportItem[];
    } | null;
    dailyReports?: PortalDailyReportItem[];
    dischargeSummaries?: Array<{ id: string; summaryNumber: string; dischargeCondition: string; finalDiagnosis: string; homeCareInstructions: string; dietRestrictions: string | null; followUpDate: string | null; dischargedAt: string }>;
  }>;
  appointments: Array<{ id: string; startAt: string; serviceName: string; locationName: string; patientName: string | null; queueStage: string; status: string; isConfirmed: boolean }>;
  invoices: Array<{ id: string; invoiceNo: string; issueDate: string; totalAmount: number; paidAmount: number; balanceDue: number; paymentStatus: string; items: Array<{ description: string; quantity: number; lineTotal: number }> }>;
}

const PORTAL_TOKEN_KEY = 'assya_owner_portal_jwt';
const PORTAL_SEEN_NOTIF_KEY = 'assya_owner_portal_seen_reports';
const fmtIdr = (v: number) => `Rp ${Math.round(v).toLocaleString('id-ID')}`;

interface PortalProgressNotification {
  id: string;
  petId: string;
  petName: string;
  title: string;
  subtitle: string;
  timestamp: string;
  kind: 'DAILY' | 'DISCHARGE';
}

const getPetDailyReports = (pet: PortalDashboardData['pets'][number]): PortalDailyReportItem[] => {
  const merged = new Map<string, PortalDailyReportItem>();
  for (const r of pet.dailyReports ?? []) merged.set(r.id, r);
  for (const r of pet.activeInpatient?.dailyReports ?? []) {
    if (!merged.has(r.id)) merged.set(r.id, r);
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

export const PublicOwnerPortalView: React.FC<PublicOwnerPortalViewProps> = ({ slug }) => {
  const [clinicInfo, setClinicInfo] = useState<PortalClinicInfo | null>(null);
  const [dashboard, setDashboard] = useState<PortalDashboardData | null>(null);
  const [portalJwt, setPortalJwt] = useState<string | null>(() => window.sessionStorage.getItem(`${PORTAL_TOKEN_KEY}_${slug}`));
  const [tab, setTab] = useState<'pets' | 'appointments' | 'invoices'>('pets');
  const [expandedReportsByPet, setExpandedReportsByPet] = useState<Record<string, boolean>>({});
  const [expandedLogsByPet, setExpandedLogsByPet] = useState<Record<string, boolean>>({});
  const [notifOpen, setNotifOpen] = useState(false);
  const [seenNotifIds, setSeenNotifIds] = useState<string[]>([]);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const [contact, setContact] = useState('');
  const [secret, setSecret] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const seenStorageKey = dashboard ? `${PORTAL_SEEN_NOTIF_KEY}_${slug}_${dashboard.owner.id}` : null;

  const markNotificationsSeen = (ids: string[]) => {
    if (!seenStorageKey || ids.length === 0) return;
    setSeenNotifIds((prev) => {
      const next = Array.from(new Set([...prev, ...ids])).slice(-200);
      try {
        window.localStorage.setItem(seenStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(ev.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const loadDashboardWithToken = async (jwtOrNull: string | null, magicToken?: string | null) => {
    const qs = magicToken ? `?token=${encodeURIComponent(magicToken)}` : '';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (jwtOrNull) headers.Authorization = `Bearer ${jwtOrNull}`;
    const res = await fetch(`/api/v1/public/owner-portal/${encodeURIComponent(slug)}/dashboard${qs}`, { headers });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.data) {
      throw new Error(json?.error?.message || 'Sesi portal berakhir.');
    }
    const data = json.data as PortalDashboardData;
    setDashboard(data);
    setClinicInfo(data.clinic);
    try {
      const rawSeen = window.localStorage.getItem(`${PORTAL_SEEN_NOTIF_KEY}_${slug}_${data.owner.id}`);
      const parsedSeen = rawSeen ? JSON.parse(rawSeen) : [];
      setSeenNotifIds(Array.isArray(parsedSeen) ? parsedSeen.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      setSeenNotifIds([]);
    }
  };

  useEffect(() => {
    const hashParts = window.location.hash.split('?');
    const query = new URLSearchParams(hashParts[1] || '');
    const magicToken = query.get('token');

    setLoading(true);
    setError(null);

    (async () => {
      try {
        if (magicToken) {
          const authRes = await fetch(`/api/v1/public/owner-portal/${encodeURIComponent(slug)}/auth`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ accessToken: magicToken }),
          });
          const authJson = await authRes.json().catch(() => ({}));
          if (authRes.ok && authJson?.data?.portalToken) {
            const tok = authJson.data.portalToken as string;
            window.sessionStorage.setItem(`${PORTAL_TOKEN_KEY}_${slug}`, tok);
            setPortalJwt(tok);
            await loadDashboardWithToken(tok);
            return;
          }
        }

        if (portalJwt) {
          try {
            await loadDashboardWithToken(portalJwt);
            return;
          } catch {
            window.sessionStorage.removeItem(`${PORTAL_TOKEN_KEY}_${slug}`);
            setPortalJwt(null);
          }
        }

        const infoRes = await fetch(`/api/v1/public/owner-portal/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } });
        const infoJson = await infoRes.json().catch(() => ({}));
        if (!infoRes.ok || !infoJson?.data) {
          throw new Error(infoJson?.error?.message || 'Portal klinik tidak ditemukan.');
        }
        setClinicInfo({ ...infoJson.data.clinic, bookingPath: infoJson.data.bookingPath });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat portal.');
      } finally {
        setLoading(false);
      }
    })();
  }, [slug]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/public/owner-portal/${encodeURIComponent(slug)}/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ contact, secret }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.data?.portalToken) {
        throw new Error(json?.error?.message || 'Gagal masuk ke portal pemilik hewan.');
      }
      const tok = json.data.portalToken as string;
      window.sessionStorage.setItem(`${PORTAL_TOKEN_KEY}_${slug}`, tok);
      setPortalJwt(tok);
      await loadDashboardWithToken(tok);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kredensial tidak valid.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    window.sessionStorage.removeItem(`${PORTAL_TOKEN_KEY}_${slug}`);
    setPortalJwt(null);
    setDashboard(null);
    setNotifOpen(false);
  };

  const ownerId = dashboard?.owner.id ?? null;

  // Sinkronisasi otomatis setiap 15 detik + instan via BroadcastChannel saat tab aktif
  useRealtimePoll(
    () => {
      if (portalJwt) return loadDashboardWithToken(portalJwt);
    },
    15000,
    Boolean(portalJwt && ownerId),
  );

  const progressNotifications = useMemo<PortalProgressNotification[]>(() => {
    if (!dashboard) return [];
    const items: PortalProgressNotification[] = [];
    for (const pet of dashboard.pets) {
      for (const dr of getPetDailyReports(pet)) {
        items.push({
          id: `daily:${dr.id}`,
          petId: pet.id,
          petName: pet.name,
          title: `Update ${dr.reportPeriod} • ${pet.name}`,
          subtitle: `${dr.reportDate} • Mood ${dr.moodStatus} • ${dr.summaryText}`,
          timestamp: dr.createdAt || dr.reportDate,
          kind: 'DAILY',
        });
      }
      for (const ds of pet.dischargeSummaries ?? []) {
        items.push({
          id: `discharge:${ds.id}`,
          petId: pet.id,
          petName: pet.name,
          title: `Resume Pemulangan • ${pet.name}`,
          subtitle: `${ds.summaryNumber} • Kondisi: ${ds.dischargeCondition}`,
          timestamp: ds.dischargedAt,
          kind: 'DISCHARGE',
        });
      }
    }
    return items.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [dashboard]);

  const unreadNotifCount = useMemo(
    () => progressNotifications.filter((n) => !seenNotifIds.includes(n.id)).length,
    [progressNotifications, seenNotifIds],
  );

  const openNotificationTarget = (item: PortalProgressNotification) => {
    markNotificationsSeen([item.id]);
    setTab('pets');
    setExpandedReportsByPet((prev) => ({ ...prev, [item.petId]: true }));
    setNotifOpen(false);
    window.setTimeout(() => {
      document.getElementById(`portal-pet-${item.petId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handlePortalAccessFromRegister = async (portalPath: string) => {
    const q = portalPath.split('?')[1] || '';
    const token = new URLSearchParams(q).get('token');
    if (!token) {
      setAuthMode('login');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const authRes = await fetch(`/api/v1/public/owner-portal/${encodeURIComponent(slug)}/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ accessToken: token }),
      });
      const authJson = await authRes.json().catch(() => ({}));
      if (authRes.ok && authJson?.data?.portalToken) {
        const tok = authJson.data.portalToken as string;
        window.sessionStorage.setItem(`${PORTAL_TOKEN_KEY}_${slug}`, tok);
        setPortalJwt(tok);
        await loadDashboardWithToken(tok);
      } else {
        setAuthMode('login');
      }
    } finally {
      setLoading(false);
    }
  };

  if (loading && !clinicInfo && !dashboard) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6" style={{ backgroundColor: 'var(--bg-canvas)' }}>
        <div className="rounded-2xl border bg-white px-6 py-4 text-sm font-semibold text-slate-600 shadow-sm">
          Memuat Portal Pemilik Hewan...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen py-8 px-4" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-6 shadow-sm" style={{ borderColor: 'var(--border-default)' }}>
          <div className="flex items-center gap-3">
            {clinicInfo?.logoUrl ? (
              <img src={clinicInfo.logoUrl} alt={clinicInfo.name} className="h-12 w-12 rounded-xl border object-contain bg-white p-1" />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-700 text-lg font-bold text-white">
                {(clinicInfo?.name || 'A').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="text-xl font-bold text-slate-900">{clinicInfo?.name || 'Portal Pemilik Hewan'}</h1>
              <p className="text-xs text-slate-500">{clinicInfo?.tagline || 'Buku Kesehatan Digital, Status Rawat Inap & Kwitansi Klien'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {dashboard && (
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label="Notifikasi Pembaruan Progres"
                  className="relative inline-flex items-center justify-center rounded-xl border bg-white p-2 text-slate-700 hover:bg-slate-50"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white shadow-sm animate-pulse">
                      {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b px-4 py-3">
                      <div>
                        <div className="text-xs font-bold text-slate-900">Pembaruan Progres Pasien</div>
                        <div className="text-[11px] text-slate-500">
                          {unreadNotifCount > 0 ? `${unreadNotifCount} pembaruan belum dibaca` : 'Semua pembaruan sudah dibaca'}
                        </div>
                      </div>
                      {unreadNotifCount > 0 && (
                        <button
                          type="button"
                          onClick={() => markNotificationsSeen(progressNotifications.map((n) => n.id))}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                        >
                          <CheckCheck className="h-3.5 w-3.5" /> Tandai dibaca
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 divide-y overflow-y-auto">
                      {progressNotifications.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-slate-400">
                          Belum ada laporan perkembangan pasien.
                        </div>
                      ) : (
                        progressNotifications.map((n) => {
                          const isUnread = !seenNotifIds.includes(n.id);
                          return (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => openNotificationTarget(n)}
                              className={`w-full px-4 py-2.5 text-left transition hover:bg-slate-50 ${isUnread ? 'bg-purple-50/50' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900">{n.title}</span>
                                {isUnread && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-rose-600" />}
                              </div>
                              <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">{n.subtitle}</p>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            {clinicInfo?.bookingPath && (
              <a href={clinicInfo.bookingPath} className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">
                + Booking Kunjungan
              </a>
            )}
            {dashboard && (
              <button type="button" onClick={handleLogout} className="inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                <LogOut className="h-3.5 w-3.5" /> Keluar
              </button>
            )}
          </div>
        </div>

        {!dashboard ? (
          <div className="space-y-4">
            <div className="mx-auto flex max-w-md justify-center">
              <div className="inline-flex w-full rounded-xl border bg-white p-1 text-xs font-semibold shadow-xs" style={{ borderColor: 'var(--border-default)' }}>
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 transition"
                  style={authMode === 'login' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : { color: 'var(--text-secondary)' }}
                >
                  <KeyRound className="h-3.5 w-3.5" /> Masuk Portal
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 transition"
                  style={authMode === 'register' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : { color: 'var(--text-secondary)' }}
                >
                  <UserPlus className="h-3.5 w-3.5" /> Daftar Pemilik Baru
                </button>
              </div>
            </div>

            {authMode === 'login' ? (
              <form onSubmit={handleLogin} className="mx-auto max-w-md space-y-4 rounded-2xl border bg-white p-6 shadow-sm" style={{ borderColor: 'var(--border-default)' }}>
                <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <KeyRound className="h-5 w-5 text-teal-700" /> Masuk Portal Pemilik Hewan
                </div>
                <p className="text-xs text-slate-500">
                  Masukkan Nomor WhatsApp / Email yang terdaftar di klinik beserta <strong>PIN Portal</strong> (atau <strong>Nomor Rekam Klien</strong> seperti <code>ASSYA-...</code>).
                </p>
                {error && <div className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{error}</div>}
                <label className="block text-xs font-semibold text-slate-700">
                  No. WhatsApp / Email Terdaftar *
                  <input required value={contact} onChange={(e) => setContact(e.target.value)} placeholder="0812xxxx atau email@domain.com" className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  PIN Portal / Nomor Rekam Klien *
                  <input required value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="PIN 6 digit atau ASSYA-XXXXXX" className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
                </label>
                <button type="submit" disabled={loading} className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
                  {loading ? 'Memverifikasi...' : 'Buka Buku Kesehatan Hewan'}
                </button>
                <div className="border-t pt-3 text-center text-xs text-slate-500">
                  Belum pernah terdaftar di klinik?{' '}
                  <button type="button" onClick={() => setAuthMode('register')} className="font-bold text-teal-700 hover:underline">
                    Daftar Pemilik Baru Sekarang
                  </button>
                </div>
              </form>
            ) : (
              <div className="mx-auto max-w-2xl">
                <PublicSelfRegisterView
                  slug={slug}
                  embedded
                  onPortalAccessReady={(portalPath) => {
                    void handlePortalAccessFromRegister(portalPath);
                  }}
                />
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border bg-white p-4">
                <div className="text-xs text-slate-500">Pemilik Terdaftar</div>
                <div className="mt-1 text-base font-bold text-slate-900">{dashboard.owner.fullName}</div>
                <div className="font-mono text-xs text-teal-700">{dashboard.owner.recordNumber}</div>
              </div>
              <div className="rounded-2xl border bg-white p-4">
                <div className="flex items-center gap-1.5 text-xs text-slate-500"><Wallet className="h-3.5 w-3.5 text-emerald-600" /> Saldo Deposit Klinik</div>
                <div className="mt-1 text-lg font-bold text-emerald-700 tabular-nums">{fmtIdr(dashboard.owner.creditBalance)}</div>
              </div>
              <div className="rounded-2xl border bg-white p-4">
                <div className="text-xs text-slate-500">Paket Perawatan Aktif</div>
                <div className="mt-1 text-lg font-bold text-slate-900">{dashboard.owner.packages.length} Paket</div>
                {dashboard.owner.packages[0] && (
                  <div className="text-[11px] text-teal-700">{dashboard.owner.packages[0].packageName} (Sisa {dashboard.owner.packages[0].remainingUnits}x)</div>
                )}
              </div>
            </div>

            <div className="inline-flex flex-wrap rounded-xl border bg-white p-1 text-xs font-semibold">
              <button type="button" onClick={() => setTab('pets')} className="rounded-lg px-4 py-2" style={tab === 'pets' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>
                <PawPrint className="mr-1.5 inline h-3.5 w-3.5" /> Hewan, Vaksin &amp; Rawat Inap ({dashboard.pets.length})
              </button>
              <button type="button" onClick={() => setTab('appointments')} className="rounded-lg px-4 py-2" style={tab === 'appointments' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>
                <Calendar className="mr-1.5 inline h-3.5 w-3.5" /> Riwayat Kunjungan ({dashboard.appointments.length})
              </button>
              <button type="button" onClick={() => setTab('invoices')} className="rounded-lg px-4 py-2" style={tab === 'invoices' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>
                <ReceiptText className="mr-1.5 inline h-3.5 w-3.5" /> Kwitansi &amp; Tagihan ({dashboard.invoices.length})
              </button>
            </div>

            {tab === 'pets' && (
              <div className="space-y-5">
                {dashboard.pets.map((pet) => {
                  const petReports = getPetDailyReports(pet);
                  const reportsOpen = Boolean(expandedReportsByPet[pet.id]);
                  const logsOpen = Boolean(expandedLogsByPet[pet.id]);
                  const unreadPetReports = petReports.filter((dr) => !seenNotifIds.includes(`daily:${dr.id}`)).length;
                  const latestReport = petReports[0] ?? null;

                  return (
                  <div key={pet.id} id={`portal-pet-${pet.id}`} className="rounded-2xl border bg-white p-6 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                      <div className="flex items-center gap-3">
                        {pet.photoUrl ? (
                          <img src={pet.photoUrl} alt={pet.name} className="h-12 w-12 rounded-xl object-cover border" />
                        ) : (
                          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><PawPrint className="h-6 w-6" /></div>
                        )}
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">{pet.name} <span className="font-mono text-xs font-normal text-slate-400">({pet.code})</span></h2>
                          <div className="text-xs text-slate-500">{pet.species || 'Hewan'}{pet.breed ? ` • ${pet.breed}` : ''}{pet.gender ? ` • ${pet.gender}` : ''}</div>
                        </div>
                      </div>
                      {pet.activeInpatient && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-100 px-3 py-1 text-xs font-bold text-purple-800">
                          <BedDouble className="h-3.5 w-3.5" /> Sedang Rawat Inap ({pet.activeInpatient.facilityName})
                        </span>
                      )}
                    </div>

                    {pet.activeInpatient && (
                      <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-4 space-y-2.5 text-xs">
                        <div className="font-bold text-purple-950 flex items-center gap-1.5">
                          <HeartPulse className="h-4 w-4 text-purple-700" /> Pemantauan Rawat Inap Terkini
                        </div>
                        <div className="text-purple-900">
                          Diagnosis Kerja: <strong>{pet.activeInpatient.diagnosis || 'Dalam observasi dokter'}</strong>
                          {pet.activeInpatient.treatmentPlan ? ` • Rencana Terapi: ${pet.activeInpatient.treatmentPlan}` : ''}
                        </div>
                        {pet.activeInpatient.recentLogs.length > 0 && (
                          <div className="rounded-xl border border-purple-200/80 bg-white/80 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setExpandedLogsByPet((prev) => ({ ...prev, [pet.id]: !logsOpen }))}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-semibold text-purple-950 hover:bg-purple-50/70"
                            >
                              <span>Catatan Observasi &amp; Tindakan Medis ({pet.activeInpatient.recentLogs.length})</span>
                              {logsOpen ? <ChevronDown className="h-4 w-4 text-purple-700" /> : <ChevronRight className="h-4 w-4 text-purple-700" />}
                            </button>
                            {logsOpen && (
                              <div className="space-y-1.5 border-t border-purple-100 p-2.5 max-h-72 overflow-y-auto">
                                {pet.activeInpatient.recentLogs.map((lg) => (
                                  <div key={lg.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border border-purple-100">
                                    <div>
                                      <span className="mr-2 rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-800">{lg.category}</span>
                                      <span className="font-semibold">{lg.instruction}</span>
                                      {(lg.temperatureC || lg.weightKg || lg.appetiteStatus) && (
                                        <span className="ml-2 text-slate-500">
                                          {[lg.temperatureC ? `${lg.temperatureC}°C` : null, lg.weightKg ? `${lg.weightKg}kg` : null, lg.appetiteStatus ? `Makan: ${lg.appetiteStatus}` : null].filter(Boolean).join(' • ')}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] font-semibold text-emerald-700">{lg.taskStatus} • {new Date(lg.scheduledAt).toLocaleString('id-ID')}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {petReports.length > 0 && (
                      <div className="rounded-xl border border-purple-200 bg-purple-50/50 text-xs overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpen = !reportsOpen;
                            setExpandedReportsByPet((prev) => ({ ...prev, [pet.id]: nextOpen }));
                            if (nextOpen && unreadPetReports > 0) {
                              markNotificationsSeen(petReports.map((dr) => `daily:${dr.id}`));
                            }
                          }}
                          className="flex w-full items-center justify-between gap-3 p-3.5 text-left hover:bg-purple-100/40 transition"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 font-bold text-purple-950">
                              <HeartPulse className="h-4 w-4 text-purple-700 shrink-0" />
                              <span>Laporan Perkembangan Harian ({petReports.length})</span>
                              {unreadPetReports > 0 && (
                                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  {unreadPetReports} Baru
                                </span>
                              )}
                            </div>
                            {!reportsOpen && latestReport && (
                              <div className="mt-1 truncate text-[11px] text-purple-900/80">
                                Terbaru: {latestReport.reportDate} ({latestReport.reportPeriod}) • Mood {latestReport.moodStatus} — {latestReport.summaryText}
                              </div>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-purple-800 border border-purple-200 shrink-0">
                            {reportsOpen ? 'Tutup' : 'Lihat'}
                            {reportsOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          </span>
                        </button>
                        {reportsOpen && (
                          <div className="border-t border-purple-200 p-3.5 space-y-2 max-h-96 overflow-y-auto">
                            {petReports.map(renderDailyReportCard)}
                          </div>
                        )}
                      </div>
                    )}

                    {(pet.dischargeSummaries?.length ?? 0) > 0 && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2 text-xs">
                        <div className="font-bold text-emerald-950">Resume Pemulangan Rawat Inap ({pet.dischargeSummaries?.length})</div>
                        {pet.dischargeSummaries?.map((ds) => (
                          <div key={ds.id} className="rounded-lg bg-white border border-emerald-100 p-3 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-bold text-emerald-800">{ds.summaryNumber}</span>
                              <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Kondisi Pulang: {ds.dischargeCondition}</span>
                            </div>
                            <div><strong>Diagnosis Akhir:</strong> {ds.finalDiagnosis}</div>
                            <div><strong>Instruksi Rumah:</strong> {ds.homeCareInstructions}</div>
                            {ds.dietRestrictions && <div><strong>Pakan / Pantangan:</strong> {ds.dietRestrictions}</div>}
                            {ds.followUpDate && <div className="font-semibold text-amber-700">Jadwal Kontrol Ulang: {ds.followUpDate}</div>}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 text-xs">
                      <div className="space-y-2">
                        <h3 className="font-bold text-slate-800 flex items-center gap-1.5"><Syringe className="h-4 w-4 text-teal-700" /> Riwayat Vaksinasi &amp; Pencegahan ({pet.vaccinations.length})</h3>
                        {pet.vaccinations.map((v) => (
                          <div key={v.id} className="rounded-xl border p-3 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-900">{v.vaccineName}</span>
                              <span className="font-mono text-[10px] text-slate-400">{v.certificateNo}</span>
                            </div>
                            <div className="text-slate-600">Tgl: {v.administeredDate} • Dokter: {v.vetName}</div>
                            {v.nextDueDate && <div className="font-semibold text-amber-700">Jadwal Booster: {v.nextDueDate}</div>}
                          </div>
                        ))}
                        {pet.vaccinations.length === 0 && <div className="rounded-xl border border-dashed p-4 text-slate-400">Belum ada catatan vaksinasi.</div>}
                      </div>

                      <div className="space-y-2">
                        <h3 className="font-bold text-slate-800 flex items-center gap-1.5"><FileText className="h-4 w-4 text-blue-700" /> Hasil Lab &amp; Dokumen Medis ({pet.attachments.length})</h3>
                        {pet.attachments.map((a) => (
                          <div key={a.id} className="rounded-xl border p-3 flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-slate-900">[{a.category}] {a.title}</div>
                              {a.resultSummary && <div className="text-slate-600 mt-0.5">{a.resultSummary}</div>}
                            </div>
                            <a href={a.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-blue-700 px-2.5 py-1 font-semibold text-blue-700 shrink-0">
                              <ExternalLink className="h-3 w-3" /> Lihat
                            </a>
                          </div>
                        ))}
                        {pet.attachments.length === 0 && <div className="rounded-xl border border-dashed p-4 text-slate-400">Belum ada hasil lab atau dokumen dibagikan.</div>}
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            {tab === 'appointments' && (
              <div className="rounded-2xl border bg-white p-5 space-y-2.5 text-xs">
                {dashboard.appointments.map((ap) => (
                  <div key={ap.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5">
                    <div>
                      <div className="font-bold text-sm text-slate-900">{ap.serviceName} — {ap.patientName || 'Pasien'}</div>
                      <div className="text-slate-500">{new Date(ap.startAt).toLocaleString('id-ID')} • {ap.locationName}</div>
                    </div>
                    <span className="rounded-full bg-teal-50 px-3 py-1 font-bold text-teal-800">{ap.queueStage} {ap.isConfirmed ? '• Terkonfirmasi' : '• Menunggu Konfirmasi'}</span>
                  </div>
                ))}
                {dashboard.appointments.length === 0 && <div className="py-8 text-center text-slate-400">Belum ada jadwal kunjungan.</div>}
              </div>
            )}

            {tab === 'invoices' && (
              <div className="space-y-3 text-xs">
                {dashboard.invoices.map((inv) => (
                  <div key={inv.id} className="rounded-2xl border bg-white p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                      <div>
                        <span className="font-mono font-bold text-sm text-slate-900">{inv.invoiceNo}</span>
                        <span className="ml-2 text-slate-500">{new Date(inv.issueDate).toLocaleDateString('id-ID')}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-0.5 font-bold ${inv.paymentStatus === 'PAID' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{inv.paymentStatus}</span>
                        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold"><Printer className="h-3 w-3" /> Cetak</button>
                      </div>
                    </div>
                    {inv.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between text-slate-700">
                        <span>{it.description} &times;{it.quantity}</span>
                        <span className="tabular-nums font-medium">{fmtIdr(it.lineTotal)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between border-t pt-2 font-bold text-sm">
                      <span>Total Tagihan</span>
                      <span className="tabular-nums text-teal-800">{fmtIdr(inv.totalAmount)}</span>
                    </div>
                  </div>
                ))}
                {dashboard.invoices.length === 0 && <div className="rounded-2xl border bg-white p-8 text-center text-slate-400">Belum ada kwitansi pembayaran.</div>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
