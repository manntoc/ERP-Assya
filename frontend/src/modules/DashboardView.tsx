import React, { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BookOpen, CalendarClock, Sparkles, Trash2, TrendingUp } from 'lucide-react';
import type { AppointmentItem, DashboardOverviewData, NavModuleKey } from '../types/erp';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface DashboardViewProps {
  data: DashboardOverviewData;
  appointments: AppointmentItem[];
  liveConnected: boolean;
  onNavigate: (mod: NavModuleKey) => void;
}

type HomeTab = 'overview' | 'upcoming' | 'learning' | 'activities' | 'announcements';

interface NewsArticleItem {
  id: string;
  title: string;
  summary: string | null;
  status: string;
}

interface SystemAnnouncementItem {
  id: string;
  category: string;
  title: string;
  summary: string;
  articleUrl: string | null;
  publishedAt: string;
}

interface QuickLearningItem {
  id: string;
  categoryName: string;
  title: string;
  summary: string | null;
  mediaType: string;
  contentUrl: string;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ data, appointments, liveConnected, onNavigate }) => {
  const [activeTab, setActiveTab] = useState<HomeTab>('overview');
  const [articles, setArticles] = useState<NewsArticleItem[]>([]);
  const [announcements, setAnnouncements] = useState<SystemAnnouncementItem[]>([]);
  const [learningItems, setLearningItems] = useState<QuickLearningItem[]>([]);
  const [annForm, setAnnForm] = useState({ category: 'NEW_FEATURE', title: '', summary: '' });
  const [learnForm, setLearnForm] = useState({ categoryName: 'Operasional', title: '', mediaType: 'GUIDE', contentUrl: 'queue' });

  const loadDashboardFeeds = async () => {
    if (!liveConnected) return;
    const [arts, anns, lrns] = await Promise.all([
      api.get<NewsArticleItem[]>('/promotions/articles').catch(() => [] as NewsArticleItem[]),
      api.get<SystemAnnouncementItem[]>('/dashboard/announcements').catch(() => [] as SystemAnnouncementItem[]),
      api.get<QuickLearningItem[]>('/dashboard/quick-learning').catch(() => [] as QuickLearningItem[]),
    ]);
    setArticles(arts);
    setAnnouncements(anns);
    setLearningItems(lrns);
  };

  useEffect(() => {
    void loadDashboardFeeds();
  }, [liveConnected]);

  useRealtimePoll(() => loadDashboardFeeds(), 25000, liveConnected);

  const maxBarValue = Math.max(
    1,
    ...data.salesComparison.flatMap((d) => [d.previous, d.current])
  );

  const totalBookingsCat = Math.max(
    1,
    data.bookingsByCategory.reduce((sum, x) => sum + x.count, 0)
  );

  const totalSalesSegment = Math.max(
    1,
    data.salesByReportingGroup.reduce((sum, x) => sum + x.amount, 0)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Beranda
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Ringkasan performa klinis, penjadwalan, dan pendapatan cabang aktif.
          </p>
        </div>

        <div
          className="inline-flex flex-wrap rounded-xl border p-1"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
        >
          {(
            [
              ['overview', 'Gambaran'],
              ['upcoming', 'Booking Mendatang'],
              ['learning', 'Pembelajaran Cepat'],
              ['activities', 'Aktivitas Terbaru'],
              ['announcements', 'Pengumuman'],
            ] as Array<[HomeTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={
                activeTab === key
                  ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                  : { color: 'var(--text-secondary)' }
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.kpis.map((kpi) => (
              <div
                key={kpi.key}
                className="rounded-2xl border p-5 transition hover:border-teal-600/40"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-default)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                    {kpi.label}
                  </span>
                  <span
                    className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums"
                    style={
                      kpi.trend === 'UP'
                        ? { backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success-fg)' }
                        : { backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger-fg)' }
                    }
                  >
                    {kpi.trend === 'UP' ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {Math.abs(kpi.deltaPercent)}%
                  </span>
                </div>
                <div className="mt-2 text-2xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {kpi.formattedValue}
                </div>
                <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {kpi.comparisonLabel}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Grouped Bar Chart: Sales Previous vs Current */}
            <div
              className="rounded-2xl border p-5 lg:col-span-6"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Nilai Penjualan (Rp)
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Komparasi periode sebelumnya vs saat ini
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-slate-300" /> Sebelumnya
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" /> Saat Ini
                  </span>
                </div>
              </div>
              <div className="flex h-48 items-end justify-between gap-3 pt-4">
                {data.salesComparison.map((item) => (
                  <div key={item.label} className="flex flex-1 flex-col items-center gap-2">
                    <div className="flex h-36 w-full items-end justify-center gap-1.5">
                      <div
                        className="w-4 rounded-t-md bg-slate-300 transition-all"
                        style={{ height: `${Math.max(8, (item.previous / maxBarValue) * 100)}%` }}
                        title={`Sebelumnya: Rp ${item.previous.toLocaleString('id-ID')}`}
                      />
                      <div
                        className="w-4 rounded-t-md bg-teal-600 transition-all"
                        style={{ height: `${Math.max(8, (item.current / maxBarValue) * 100)}%` }}
                        title={`Saat Ini: Rp ${item.current.toLocaleString('id-ID')}`}
                      />
                    </div>
                    <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Bookings by Category */}
            <div
              className="rounded-2xl border p-5 lg:col-span-3"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                Booking per Kategori
              </h2>
              <div className="mt-4 space-y-3">
                {data.bookingsByCategory.map((row) => {
                  const pct = Math.round((row.count / totalBookingsCat) * 100);
                  return (
                    <div key={row.category}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                          {row.category}
                        </span>
                        <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {row.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: row.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sales by Reporting Group */}
            <div
              className="rounded-2xl border p-5 lg:col-span-3"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                Penjualan per Segmen
              </h2>
              <div className="mt-4 space-y-3">
                {data.salesByReportingGroup.map((row) => {
                  const pct = Math.round((row.amount / totalSalesSegment) * 100);
                  return (
                    <div key={row.segment}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                          {row.segment}
                        </span>
                        <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {pct}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: row.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'upcoming' && (
        <div
          className="rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-teal-600" />
              <h2 className="text-base font-semibold">Jadwal Booking Terdekat</h2>
            </div>
            <button type="button" onClick={() => onNavigate('calendar')} className="text-xs font-semibold text-teal-700 hover:underline">
              Buka Kalender TimeGrid &rarr;
            </button>
          </div>
          <div className="space-y-3 text-sm">
            {(data.upcomingBookings && data.upcomingBookings.length > 0
              ? data.upcomingBookings.map((b) => ({
                  id: b.id,
                  time: new Date(b.startAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
                  client: b.clientLabel,
                  service: b.serviceName,
                  staff: b.staffName,
                  status: b.status,
                }))
              : appointments
                  .filter((a) => a.status !== 'CANCELLED' && a.status !== 'REJECTED')
                  .slice(0, 8)
                  .map((a) => ({
                    id: a.id,
                    time: new Date(a.startAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
                    client: a.patientName ? `${a.customerName} (${a.patientName})` : a.customerName,
                    service: a.serviceName,
                    staff: a.staffName ?? '-',
                    status: a.status,
                  }))
            ).map((b) => (
              <div
                key={b.id}
                onClick={() => onNavigate('calendar')}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl border p-3 transition hover:bg-slate-50"
                style={{ borderColor: 'var(--border-default)' }}
              >
                <div className="flex items-center gap-4">
                  <span className="tabular-nums text-xs font-semibold text-teal-700">{b.time}</span>
                  <div>
                    <div className="font-semibold">{b.client}</div>
                    <div className="text-xs text-slate-500">
                      {b.service} • {b.staff}
                    </div>
                  </div>
                </div>
                <StatusPill status={b.status} />
              </div>
            ))}
            {(!data.upcomingBookings || data.upcomingBookings.length === 0) && appointments.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">Belum ada jadwal booking aktif.</div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'learning' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {learningItems.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border p-4 flex flex-col justify-between"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
              >
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-teal-700">{item.categoryName}</span>
                    <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/dashboard/quick-learning/${item.id}`); await loadDashboardFeeds(); } }} className="text-rose-500 hover:text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="font-semibold text-sm">{item.title}</div>
                  {item.summary && <p className="mt-1 text-xs text-slate-500">{item.summary}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (['dashboard', 'calendar', 'queue', 'messages', 'customers', 'services', 'products', 'promotions', 'finance', 'reports', 'staff', 'locations', 'integrations'].includes(item.contentUrl)) {
                      onNavigate(item.contentUrl as NavModuleKey);
                    }
                  }}
                  className="mt-3 text-left text-xs font-semibold text-teal-700 hover:underline"
                >
                  Buka Panduan ({item.mediaType}) &rarr;
                </button>
              </div>
            ))}
            {learningItems.length === 0 && ([
              { title: 'Alur Antrean Real-Time & Check-In', category: 'Operasional', type: 'LIVE MODULE', mod: 'queue' as NavModuleKey },
              { title: 'Manajemen Batch FEFO & Stok Kedaluwarsa', category: 'Inventaris', type: 'LIVE MODULE', mod: 'products' as NavModuleKey },
              { title: 'Tanda Tangan Digital Resep Psikotropika', category: 'Kepatuhan Klinis', type: 'LIVE MODULE', mod: 'products' as NavModuleKey },
            ]).map((item) => (
              <button
                key={item.title}
                type="button"
                onClick={() => onNavigate(item.mod)}
                className="rounded-2xl border p-4 text-left transition hover:border-teal-600/50 hover:bg-slate-50"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-teal-700">{item.category}</span>
                  <BookOpen className="h-4 w-4 text-slate-400" />
                </div>
                <div className="font-semibold text-sm">{item.title}</div>
                <div className="mt-2 text-xs text-slate-500">Buka modul ({item.type}) &rarr;</div>
              </button>
            ))}
          </div>
          {liveConnected && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post('/dashboard/quick-learning', learnForm);
                await loadDashboardFeeds();
                setLearnForm({ ...learnForm, title: '' });
              }}
              className="flex flex-wrap items-center gap-2 rounded-2xl border bg-white p-4 text-xs"
              style={{ borderColor: 'var(--border-default)' }}
            >
              <span className="font-bold text-slate-700">Tambah Pembelajaran:</span>
              <input required placeholder="Kategori" value={learnForm.categoryName} onChange={(e) => setLearnForm({ ...learnForm, categoryName: e.target.value })} className="rounded-lg border px-2.5 py-1.5" />
              <input required placeholder="Judul Panduan" value={learnForm.title} onChange={(e) => setLearnForm({ ...learnForm, title: e.target.value })} className="flex-1 min-w-[180px] rounded-lg border px-2.5 py-1.5" />
              <select value={learnForm.contentUrl} onChange={(e) => setLearnForm({ ...learnForm, contentUrl: e.target.value })} className="rounded-lg border px-2.5 py-1.5">
                <option value="queue">Modul Antrean</option>
                <option value="finance">Modul POS &amp; Keuangan</option>
                <option value="calendar">Modul Kalender</option>
                <option value="customers">Modul Klien</option>
              </select>
              <button type="submit" className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white">Simpan Panduan</button>
            </form>
          )}
        </div>
      )}

      {activeTab === 'activities' && (
        <div
          className="rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-teal-600" />
              <h2 className="text-base font-semibold">Log Aktivitas Audit Terbaru</h2>
            </div>
            <button type="button" onClick={() => onNavigate('staff')} className="text-xs font-semibold text-teal-700 hover:underline">
              Lihat Semua Log &rarr;
            </button>
          </div>
          <div className="space-y-2 text-sm text-slate-600">
            {(data.recentActivities ?? []).map((act) => (
              <div key={act.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <div>
                  <span className="font-bold text-slate-900">{act.actorName}</span> melakukan{' '}
                  <span className="font-semibold text-teal-700">{act.action}</span> pada{' '}
                  <span className="font-mono">{act.moduleKey}.{act.entityType}</span>
                </div>
                <span className="tabular-nums text-[11px] text-slate-400">{new Date(act.createdAt).toLocaleString('id-ID')}</span>
              </div>
            ))}
            {(!data.recentActivities || data.recentActivities.length === 0) && (
              <div className="py-6 text-center text-xs text-slate-400">
                Hubungkan API Live (JWT) untuk melihat log aktivitas audit langsung dari database.
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'announcements' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {announcements.map((ann) => (
              <div
                key={ann.id}
                className="rounded-2xl border p-5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">
                    <Sparkles className="h-3.5 w-3.5" /> {ann.category}
                  </div>
                  <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/dashboard/announcements/${ann.id}`); await loadDashboardFeeds(); } }} className="text-rose-500 hover:text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
                <h3 className="font-semibold">{ann.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{ann.summary}</p>
              </div>
            ))}
            {articles.map((art) => (
              <div
                key={art.id}
                className="rounded-2xl border p-5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
              >
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  <Sparkles className="h-3.5 w-3.5" /> News Feed Klinik
                </div>
                <h3 className="font-semibold">{art.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{art.summary || '-'}</p>
              </div>
            ))}
            {announcements.length === 0 && articles.length === 0 && (
              <>
                <div
                  className="rounded-2xl border p-5"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
                >
                  <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">
                    <Sparkles className="h-3.5 w-3.5" /> Fitur Baru
                  </div>
                  <h3 className="font-semibold">Live Queue Board &amp; Mode TV Ruang Tunggu</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Papan antrean kini mendukung pemanggilan real-time per poli serta sinkronisasi otomatis saat pasien check-in di kalender.
                  </p>
                </div>
                <div
                  className="rounded-2xl border p-5"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
                >
                  <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                    Perbaikan &amp; Peningkatan
                  </div>
                  <h3 className="font-semibold">Pelacakan Batch FEFO &amp; Kesiapan SATUSEHAT</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Pengeluaran obat kini otomatis memilih batch dengan tanggal kedaluwarsa terdekat dan mencatat buku besar stok permanen.
                  </p>
                </div>
              </>
            )}
          </div>
          {liveConnected && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post('/dashboard/announcements', annForm);
                await loadDashboardFeeds();
                setAnnForm({ ...annForm, title: '', summary: '' });
              }}
              className="grid grid-cols-1 gap-2 rounded-2xl border bg-white p-4 text-xs md:grid-cols-12"
              style={{ borderColor: 'var(--border-default)' }}
            >
              <select value={annForm.category} onChange={(e) => setAnnForm({ ...annForm, category: e.target.value })} className="rounded-lg border px-2.5 py-1.5 md:col-span-2">
                <option value="NEW_FEATURE">NEW_FEATURE</option>
                <option value="IMPROVEMENT">IMPROVEMENT</option>
                <option value="NOTICE">NOTICE</option>
                <option value="MAINTENANCE">MAINTENANCE</option>
              </select>
              <input required placeholder="Judul Pengumuman" value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} className="rounded-lg border px-2.5 py-1.5 md:col-span-3" />
              <input required placeholder="Isi Pengumuman" value={annForm.summary} onChange={(e) => setAnnForm({ ...annForm, summary: e.target.value })} className="rounded-lg border px-2.5 py-1.5 md:col-span-5" />
              <button type="submit" className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white md:col-span-2">Terbitkan</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
