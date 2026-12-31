import React, { useEffect, useState } from 'react';
import { Award, CalendarCheck2, Check, Clock, Database, Download, FileClock, KeyRound, Pencil, QrCode, RefreshCw, Shield, Trash2, Users, X } from 'lucide-react';
import type { LocationItem, ServiceItem, StaffItem } from '../types/erp';
import { KrelosesToolbar } from '../components/KrelosesToolbar';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface StaffViewProps {
  staffList: StaffItem[];
  locations: LocationItem[];
  services: ServiceItem[];
  liveConnected: boolean;
  onCreate: (payload: Record<string, unknown>) => Promise<void>;
  onUpdate: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRefresh?: () => Promise<void>;
}

type StaffTab = 'list' | 'leaves' | 'reviews' | 'timesheets' | 'rbac' | 'audit';
type ModalTab = 'detail' | 'hours' | 'services' | 'access';

interface LeaveBalanceRow {
  id: string;
  staffId: string;
  staffName: string;
  year: number;
  leaveType: string;
  entitledDays: number;
  usedDays: number;
  remainingDays: number;
}

interface AnnualReviewRow {
  id: string;
  staffId: string;
  staffName: string;
  reviewerName: string;
  reviewDate: string;
  ratingScore: number | null;
  summary: string | null;
  status: string;
}

interface LeaveRow {
  id: string;
  staffName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string | null;
  status: string;
}

interface TimesheetRow {
  id: string;
  staffName: string;
  locationName: string;
  workDate: string;
  clockInAt: string;
  clockOutAt: string | null;
  source: string;
  approvalStatus: string;
}

interface SecurityPermissionItem {
  moduleKey: string;
  resourceKey: string;
  action: 'READ' | 'CREATE' | 'UPDATE' | 'DELETE' | 'EXPORT' | 'APPROVE' | 'CONFIGURE';
  scope: 'ALL' | 'LOCATION' | 'OWN';
}

interface SecurityGroupRow {
  id: string;
  name: string;
  description: string | null;
  userCount: number;
  status: string;
  permissions?: SecurityPermissionItem[];
}

interface AuditLogRow {
  id: string;
  actor_username?: string | null;
  module_key: string;
  entity_type: string;
  entity_id: string | null;
  action: string;
  ip_address: string | null;
  created_at: string;
}

const MATRIX_RESOURCES: Array<{ moduleKey: string; resourceKey: string; label: string }> = [
  { moduleKey: 'CRM', resourceKey: 'customer', label: 'Klien & Sub-Akun' },
  { moduleKey: 'CAL', resourceKey: 'appointment', label: 'Kalender Booking' },
  { moduleKey: 'CAL', resourceKey: 'reminder', label: 'Otomasi Pengingat' },
  { moduleKey: 'SVC', resourceKey: 'clinical_note', label: 'Catatan Klinis SOAP' },
  { moduleKey: 'INV', resourceKey: 'product', label: 'Produk & Inventori' },
  { moduleKey: 'INV', resourceKey: 'restock', label: 'Restock Goods-In' },
  { moduleKey: 'INV', resourceKey: 'cost_price', label: 'Harga Pokok (Masking)' },
  { moduleKey: 'FIN', resourceKey: 'sale', label: 'Penjualan & Kasir POS' },
  { moduleKey: 'FIN', resourceKey: 'credit_note', label: 'Nota Kredit' },
  { moduleKey: 'FIN', resourceKey: 'refund', label: 'Refund Keuangan' },
  { moduleKey: 'FIN', resourceKey: 'expense', label: 'Biaya & Pengeluaran' },
  { moduleKey: 'FIN', resourceKey: 'accounting', label: 'Ekspor Akuntansi' },
  { moduleKey: 'LOC', resourceKey: 'branch', label: 'Lokasi & Branding' },
  { moduleKey: 'IAM', resourceKey: 'staff', label: 'Manajemen Staf & HR' },
  { moduleKey: 'IAM', resourceKey: 'audit_log', label: 'Audit Trail Keamanan' },
  { moduleKey: 'IAM', resourceKey: 'backup', label: 'Backup Data Klinik' },
  { moduleKey: 'INT', resourceKey: 'report', label: 'Laporan & Ekspor' },
  { moduleKey: 'INT', resourceKey: 'satusehat', label: 'Konfigurasi SATUSEHAT' },
  { moduleKey: 'INT', resourceKey: 'import', label: 'Impor Massal CSV' },
];
const MATRIX_ACTIONS: Array<SecurityPermissionItem['action']> = ['READ', 'CREATE', 'UPDATE', 'DELETE', 'EXPORT', 'APPROVE', 'CONFIGURE'];

export const StaffView: React.FC<StaffViewProps> = ({ staffList, locations, services, liveConnected, onCreate, onUpdate, onDelete, onRefresh }) => {
  const [tab, setTab] = useState<StaffTab>('list');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<ModalTab>('detail');
  const [editing, setEditing] = useState<StaffItem | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [jobTitle, setJobTitle] = useState('Veterinarian');
  const [teamName, setTeamName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [dailyBookingLimit, setDailyBookingLimit] = useState('12');
  const [defaultLocationId, setDefaultLocationId] = useState(locations[0]?.id ?? '');
  const [payPeriod, setPayPeriod] = useState('MONTHLY');
  const [payAmount, setPayAmount] = useState('');
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedLocationIds, setSelectedLocationIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [workStart, setWorkStart] = useState('08:00');
  const [workEnd, setWorkEnd] = useState('17:00');

  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalanceRow[]>([]);
  const [balForm, setBalForm] = useState({ staffId: staffList[0]?.id ?? '', year: new Date().getFullYear(), leaveType: 'ANNUAL', entitledDays: 12 });
  const [annualReviews, setAnnualReviews] = useState<AnnualReviewRow[]>([]);
  const [revForm, setRevForm] = useState({ staffId: staffList[0]?.id ?? '', reviewDate: new Date().toISOString().slice(0, 10), ratingScore: 4.5, summary: '', status: 'COMPLETED' });
  const [timesheets, setTimesheets] = useState<TimesheetRow[]>([]);
  const [groups, setGroups] = useState<SecurityGroupRow[]>([]);
  const [restrictOwnBookings, setRestrictOwnBookings] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [matrixPerms, setMatrixPerms] = useState<SecurityPermissionItem[]>([]);
  const [matrixScope, setMatrixScope] = useState<'ALL' | 'LOCATION' | 'OWN'>('ALL');
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [leaveForm, setLeaveForm] = useState({ staffId: staffList[0]?.id ?? '', leaveType: 'ANNUAL', startDate: new Date().toISOString().slice(0, 10), endDate: new Date().toISOString().slice(0, 10), reason: '' });
  const [qrTokenInput, setQrTokenInput] = useState('');
  const [qrMessage, setQrMessage] = useState<string | null>(null);
  const [acctForm, setAcctForm] = useState({ username: '', email: '', password: '', securityGroupId: '' });
  const [acctMsg, setAcctMsg] = useState<string | null>(null);
  const [resetPwInput, setResetPwInput] = useState('');
  const [resetPwMsg, setResetPwMsg] = useState<string | null>(null);
  const [auditModule, setAuditModule] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [securityMsg, setSecurityMsg] = useState<string | null>(null);

  const loadAuditLogs = async (mod = auditModule, q = auditSearch) => {
    if (!liveConnected) return;
    setAuditLoading(true);
    try {
      const params = new URLSearchParams();
      if (mod) params.set('moduleKey', mod);
      if (q.trim()) params.set('search', q.trim());
      const qs = params.toString() ? `?${params.toString()}` : '';
      const logs = await api.get<AuditLogRow[]>(`/audit-logs${qs}`);
      setAuditLogs(logs);
    } finally {
      setAuditLoading(false);
    }
  };

  const loadSubmodules = async (listsOnly = false) => {
    if (!liveConnected) return;
    const params = new URLSearchParams();
    if (auditModule) params.set('moduleKey', auditModule);
    if (auditSearch.trim()) params.set('search', auditSearch.trim());
    const auditQs = params.toString() ? `?${params.toString()}` : '';

    const [lv, lbal, revs, ts, ac, logs] = await Promise.all([
      api.get<LeaveRow[]>('/staff/leaves'),
      api.get<LeaveBalanceRow[]>('/staff/leave-balances'),
      api.get<AnnualReviewRow[]>('/staff/reviews'),
      api.get<TimesheetRow[]>('/timesheets'),
      listsOnly
        ? Promise.resolve(null)
        : api.get<{ policy: { restrict_to_own_bookings: boolean } | null; securityGroups: SecurityGroupRow[] }>('/iam/access-control'),
      api.get<AuditLogRow[]>(`/audit-logs${auditQs}`),
    ]);
    setLeaves(lv);
    setLeaveBalances(lbal);
    setAnnualReviews(revs);
    setTimesheets(ts);
    if (ac) {
      setGroups(ac.securityGroups);
      setRestrictOwnBookings(Boolean(ac.policy?.restrict_to_own_bookings));
    }
    setAuditLogs(logs);
  };

  useEffect(() => {
    void loadSubmodules();
  }, [liveConnected]);

  useRealtimePoll(() => loadSubmodules(true), 20000, liveConnected);

  const openCreate = () => {
    setEditing(null);
    setModalTab('detail');
    setFirstName('');
    setLastName('');
    setJobTitle('Veterinarian');
    setTeamName('');
    setRegistrationNumber('');
    setDailyBookingLimit('12');
    setDefaultLocationId(locations[0]?.id ?? '');
    setSelectedServiceIds([]);
    setSelectedLocationIds(locations[0]?.id ? [locations[0].id] : []);
    setSelectedGroupIds([]);
    setModalOpen(true);
  };

  const openEdit = (s: StaffItem) => {
    setEditing(s);
    setModalTab('detail');
    setFirstName(s.firstName);
    setLastName(s.lastName);
    setJobTitle(s.jobTitle);
    setRegistrationNumber(s.registrationNumber ?? '');
    setDailyBookingLimit(s.dailyBookingLimit !== null ? String(s.dailyBookingLimit) : '');
    setDefaultLocationId(s.defaultLocationId ?? locations[0]?.id ?? '');
    setSelectedServiceIds(s.serviceIds ?? []);
    setSelectedLocationIds(s.locationIds ?? (s.defaultLocationId ? [s.defaultLocationId] : []));
    setSelectedGroupIds(s.securityGroupIds ?? []);
    setModalOpen(true);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      firstName,
      lastName,
      jobTitle,
      teamName: teamName || null,
      registrationNumber: registrationNumber || null,
      defaultLocationId: defaultLocationId || null,
      dailyBookingLimit: dailyBookingLimit ? Number(dailyBookingLimit) : null,
      payPeriod: payAmount ? payPeriod : null,
      payAmount: payAmount ? Number(payAmount) : null,
      workingHoursJson: { mon_fri: `${workStart}-${workEnd}` },
      serviceIds: selectedServiceIds,
      locationIds: selectedLocationIds,
      status: editing?.status ?? 'ACTIVE',
    };
    if (editing) {
      await onUpdate(editing.id, payload);
      if (liveConnected) {
        await api.put(`/staff/${editing.id}/access`, {
          locationIds: selectedLocationIds,
          securityGroupIds: selectedGroupIds,
        });
      }
    } else {
      await onCreate(payload);
    }
    setModalOpen(false);
  };

  const toggleRestrictOwn = async () => {
    const next = !restrictOwnBookings;
    setRestrictOwnBookings(next);
    if (liveConnected) {
      await api.put('/iam/access-control', { restrictToOwnBookings: next, enforceLocationScope: true });
    }
  };

  const handleLeaveDecision = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    if (liveConnected) {
      await api.post(`/staff/leaves/${id}/decision`, { decision });
      await loadSubmodules();
    }
  };

  const handleTimesheetDecision = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    if (liveConnected) {
      await api.post(`/timesheets/${id}/decision`, { decision });
      await loadSubmodules();
    }
  };

  const openMatrixEditor = (grp: SecurityGroupRow) => {
    setEditingGroupId(grp.id);
    setMatrixPerms(grp.permissions ? [...grp.permissions] : []);
    setMatrixScope(grp.permissions?.[0]?.scope ?? 'ALL');
  };

  const toggleMatrixCell = (moduleKey: string, resourceKey: string, action: SecurityPermissionItem['action']) => {
    setMatrixPerms((prev) => {
      const exists = prev.some((p) => p.moduleKey === moduleKey && p.resourceKey === resourceKey && p.action === action);
      if (exists) {
        return prev.filter((p) => !(p.moduleKey === moduleKey && p.resourceKey === resourceKey && p.action === action));
      }
      return [...prev, { moduleKey, resourceKey, action, scope: matrixScope }];
    });
  };

  const saveMatrixPermissions = async () => {
    if (!editingGroupId || !liveConnected) return;
    const normalized = matrixPerms.map((p) => ({ ...p, scope: matrixScope }));
    await api.put(`/iam/security-groups/${editingGroupId}/permissions`, { permissions: normalized });
    await loadSubmodules();
    setEditingGroupId(null);
  };

  const filteredStaff = staffList.filter((s) => s.fullName.toLowerCase().includes(search.toLowerCase()) || s.jobTitle.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Staf, Cuti, Timesheet &amp; Kontrol Akses</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Form HR bertab, persetujuan cuti/absensi QR, serta grup keamanan &amp; kebijakan RBAC.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
          {([
            ['list', 'Daftar Staf', <Users className="h-3.5 w-3.5" />],
            ['leaves', 'Cuti & Kuota', <CalendarCheck2 className="h-3.5 w-3.5" />],
            ['reviews', 'Penilaian Kinerja', <Award className="h-3.5 w-3.5" />],
            ['timesheets', 'Timesheet', <Clock className="h-3.5 w-3.5" />],
            ['rbac', 'Grup Keamanan & Akses', <Shield className="h-3.5 w-3.5" />],
            ['audit', 'Log Audit', <FileClock className="h-3.5 w-3.5" />],
          ] as Array<[StaffTab, string, React.ReactNode]>).map(([k, lbl, icon]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={tab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              {icon} {lbl}
            </button>
          ))}
        </div>
      </div>

      {tab === 'list' && (
        <div className="space-y-4">
          <KrelosesToolbar search={search} onSearchChange={setSearch} createLabel="Tambahkan Staf" onCreate={openCreate} />
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Staf</th><th className="px-4 py-3">Jabatan</th><th className="px-4 py-3">STR/PTR</th><th className="px-4 py-3">Lokasi</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {filteredStaff.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold">{s.fullName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{s.jobTitle || '-'}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{s.registrationNumber || '-'}</td>
                    <td className="px-4 py-3 text-xs">{s.locationName}</td>
                    <td className="px-4 py-3"><StatusPill status={s.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button type="button" onClick={() => openEdit(s)} className="rounded-lg border p-1.5 text-slate-600 hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => void onDelete(s.id)} className="rounded-lg border p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'leaves' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Staf</th><th className="px-4 py-3">Jenis</th><th className="px-4 py-3">Rentang Tanggal</th><th className="px-4 py-3">Hari</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Persetujuan</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {leaves.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-semibold">{l.staffName}</td>
                    <td className="px-4 py-3 text-xs">{l.leaveType}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{l.startDate} – {l.endDate}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{l.totalDays}</td>
                    <td className="px-4 py-3"><StatusPill status={l.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {l.status === 'PENDING' && (
                        <div className="inline-flex gap-1.5">
                          <button type="button" onClick={() => void handleLeaveDecision(l.id, 'APPROVED')} className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"><Check className="h-3 w-3 inline" /> Setujui</button>
                          <button type="button" onClick={() => void handleLeaveDecision(l.id, 'REJECTED')} className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white">Tolak</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {leaves.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">Tidak ada pengajuan cuti.</td></tr>}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              await api.post('/staff/leaves', { ...leaveForm, staffId: leaveForm.staffId || staffList[0]?.id });
              await loadSubmodules();
              setLeaveForm({ ...leaveForm, reason: '' });
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Ajukan Cuti Staf</h2>
            <select value={leaveForm.staffId || staffList[0]?.id} onChange={(e) => setLeaveForm({ ...leaveForm, staffId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {staffList.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}
            </select>
            <select value={leaveForm.leaveType} onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="ANNUAL">Cuti Tahunan (ANNUAL)</option>
              <option value="SICK">Sakit (SICK)</option>
              <option value="SPECIAL">Khusus (SPECIAL)</option>
              <option value="UNPAID">Tanpa Gaji (UNPAID)</option>
            </select>
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <input type="date" required value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input type="date" required value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} className="rounded-xl border px-3 py-2" />
            </div>
            <input placeholder="Alasan Cuti" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Kirim Pengajuan Cuti</button>
          </form>

          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <div className="border-b px-4 py-3 text-xs font-bold uppercase text-slate-500">Kuota &amp; Saldo Cuti Staf</div>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Staf</th><th className="px-4 py-3">Tahun</th><th className="px-4 py-3">Jenis</th><th className="px-4 py-3 text-right">Kuota</th><th className="px-4 py-3 text-right">Terpakai</th><th className="px-4 py-3 text-right">Sisa</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {leaveBalances.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-medium">{b.staffName}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{b.year}</td>
                    <td className="px-4 py-3 text-xs">{b.leaveType}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs">{b.entitledDays} hr</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs text-amber-700">{b.usedDays} hr</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs font-bold text-teal-700">{b.remainingDays} hr</td>
                  </tr>
                ))}
                {leaveBalances.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-400">Belum ada catatan saldo cuti (terisi otomatis saat cuti disetujui atau diatur di samping).</td></tr>}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              await api.put('/staff/leave-balances', { ...balForm, staffId: balForm.staffId || staffList[0]?.id });
              await loadSubmodules();
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Atur Kuota Cuti Staf</h2>
            <select value={balForm.staffId || staffList[0]?.id} onChange={(e) => setBalForm({ ...balForm, staffId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {staffList.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}
            </select>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input type="number" min={2020} value={balForm.year} onChange={(e) => setBalForm({ ...balForm, year: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
              <select value={balForm.leaveType} onChange={(e) => setBalForm({ ...balForm, leaveType: e.target.value })} className="rounded-xl border px-3 py-2 text-sm">
                <option value="ANNUAL">ANNUAL</option>
                <option value="SICK">SICK</option>
                <option value="SPECIAL">SPECIAL</option>
              </select>
            </div>
            <input type="number" min={0} step="0.5" placeholder="Kuota (Hari)" value={balForm.entitledDays} onChange={(e) => setBalForm({ ...balForm, entitledDays: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Kuota Cuti</button>
          </form>
        </div>
      )}

      {tab === 'reviews' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Staf</th><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3 text-right">Skor</th><th className="px-4 py-3">Ringkasan</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {annualReviews.map((rv) => (
                  <tr key={rv.id}>
                    <td className="px-4 py-3 font-semibold">{rv.staffName}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{rv.reviewDate}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs font-bold text-teal-700">{rv.ratingScore !== null ? `${rv.ratingScore}/5` : '-'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{rv.summary || '-'}</td>
                    <td className="px-4 py-3"><StatusPill status={rv.status} /></td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/staff/reviews/${rv.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
                {annualReviews.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada catatan penilaian kinerja tahunan.</td></tr>}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              await api.post('/staff/reviews', { ...revForm, staffId: revForm.staffId || staffList[0]?.id });
              await loadSubmodules();
              setRevForm({ ...revForm, summary: '' });
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Catat Penilaian Tahunan Staf</h2>
            <select value={revForm.staffId || staffList[0]?.id} onChange={(e) => setRevForm({ ...revForm, staffId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {staffList.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}
            </select>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input type="date" required value={revForm.reviewDate} onChange={(e) => setRevForm({ ...revForm, reviewDate: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
              <input type="number" min={1} max={5} step="0.1" placeholder="Skor (1-5)" value={revForm.ratingScore} onChange={(e) => setRevForm({ ...revForm, ratingScore: Number(e.target.value) })} className="rounded-xl border px-3 py-2 text-sm" />
            </div>
            <select value={revForm.status} onChange={(e) => setRevForm({ ...revForm, status: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="COMPLETED">COMPLETED</option>
              <option value="SCHEDULED">SCHEDULED</option>
            </select>
            <textarea rows={3} placeholder="Catatan & Ringkasan Kinerja" value={revForm.summary} onChange={(e) => setRevForm({ ...revForm, summary: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Penilaian</button>
          </form>
        </div>
      )}

      {tab === 'timesheets' && (
        <div className="space-y-4">
          <div className="rounded-2xl border bg-white p-5 space-y-3" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-sm flex items-center gap-1.5"><QrCode className="h-4 w-4 text-teal-700" /> Absensi Kios QR (Clock-In / Clock-Out)</h2>
                <p className="text-xs text-slate-500">Tempel token QR dari halaman Lokasi &rarr; QR Timesheet atau ambil token cabang aktif.</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!liveConnected || !locations[0]?.id) return;
                  try {
                    const res = await api.get<{ qrToken: string }>(`/timesheets/qr-token?locationId=${locations[0].id}`);
                    setQrTokenInput(res.qrToken);
                    setQrMessage('Token QR cabang aktif berhasil dimuat.');
                  } catch (err) {
                    setQrMessage(err instanceof Error ? err.message : 'Gagal memuat token QR');
                  }
                }}
                className="rounded-xl border border-teal-700 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"
              >
                Ambil Token QR Cabang
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input placeholder="Tempel Token QR Kios..." value={qrTokenInput} onChange={(e) => setQrTokenInput(e.target.value)} className="min-w-[260px] flex-1 rounded-xl border px-3 py-2 font-mono text-xs" />
              <button
                type="button"
                onClick={async () => {
                  if (!liveConnected || !qrTokenInput) return;
                  try {
                    await api.post('/timesheets/scan', { qrToken: qrTokenInput, action: 'CLOCK_IN' });
                    setQrMessage('Clock-In QR berhasil dicatat (Menunggu Approval).');
                    await loadSubmodules();
                  } catch (err) {
                    setQrMessage(err instanceof Error ? err.message : 'Clock-In gagal');
                  }
                }}
                className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Scan Clock-In
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!liveConnected || !qrTokenInput) return;
                  try {
                    await api.post('/timesheets/scan', { qrToken: qrTokenInput, action: 'CLOCK_OUT' });
                    setQrMessage('Clock-Out QR berhasil dicatat.');
                    await loadSubmodules();
                  } catch (err) {
                    setQrMessage(err instanceof Error ? err.message : 'Clock-Out gagal');
                  }
                }}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-800"
              >
                Scan Clock-Out
              </button>
            </div>
            {qrMessage && <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-teal-800">{qrMessage}</div>}
          </div>

          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Staf</th><th className="px-4 py-3">Lokasi</th><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3">Sumber</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {timesheets.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-semibold">{t.staffName}</td>
                    <td className="px-4 py-3 text-xs">{t.locationName}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{t.workDate}</td>
                    <td className="px-4 py-3 text-xs">{t.source}</td>
                    <td className="px-4 py-3"><StatusPill status={t.approvalStatus} /></td>
                    <td className="px-4 py-3 text-right">
                      {t.approvalStatus === 'PENDING' && (
                        <button type="button" onClick={() => void handleTimesheetDecision(t.id, 'APPROVED')} className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white">Approve</button>
                      )}
                    </td>
                  </tr>
                ))}
                {timesheets.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada catatan absensi QR.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'rbac' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-2xl border bg-white p-5" style={{ borderColor: 'var(--border-default)' }}>
              <div>
                <h2 className="font-bold text-sm">Kebijakan Kontrol Akses Kalender</h2>
                <p className="text-xs text-slate-500">Batasi staf agar hanya dapat melihat booking milik mereka sendiri (`restrict_to_own_bookings`).</p>
              </div>
              <button type="button" onClick={() => void toggleRestrictOwn()} className="shrink-0 rounded-xl px-4 py-2 text-xs font-bold text-white" style={{ backgroundColor: restrictOwnBookings ? '#0F766E' : '#64748B' }}>
                {restrictOwnBookings ? 'AKTIF (Own Only)' : 'NONAKTIF (Semua)'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl border bg-white p-5" style={{ borderColor: 'var(--border-default)' }}>
              <div>
                <h2 className="font-bold text-sm flex items-center gap-1.5"><Database className="h-4 w-4 text-teal-700" /> Backup Data Klinik (.json)</h2>
                <p className="text-xs text-slate-500">Unduh snapshot data tenant lengkap dengan checksum SHA-256 untuk arsip keamanan.</p>
              </div>
              <button
                type="button"
                disabled={!liveConnected}
                onClick={async () => {
                  try {
                    await api.downloadBlob('/system/backup-export', `assya-backup-${new Date().toISOString().slice(0, 10)}.json`);
                    setSecurityMsg('Backup snapshot data klinik berhasil diunduh.');
                    await loadAuditLogs();
                  } catch (err) {
                    setSecurityMsg(err instanceof Error ? err.message : 'Gagal mengunduh backup.');
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" /> Unduh Backup
              </button>
            </div>
          </div>
          {securityMsg && <div className="rounded-xl bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-800">{securityMsg}</div>}
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Grup Keamanan</th><th className="px-4 py-3">Deskripsi</th><th className="px-4 py-3 text-right">Izin</th><th className="px-4 py-3 text-right">Pengguna</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {groups.map((g) => (
                  <tr key={g.id}>
                    <td className="px-4 py-3 font-semibold">{g.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{g.description || '-'}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs">{g.permissions?.length ?? 0}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs">{g.userCount}</td>
                    <td className="px-4 py-3"><StatusPill status={g.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => openMatrixEditor(g)} className="inline-flex items-center gap-1 rounded-lg border border-teal-700 px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50">
                        <KeyRound className="h-3 w-3" /> Matriks Izin
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {editingGroupId && (
            <div className="rounded-2xl border bg-white p-5 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-sm">Editor Matriks RBAC: {groups.find((g) => g.id === editingGroupId)?.name}</h3>
                  <p className="text-xs text-slate-500">Centang hak akses per modul &amp; aksi, lalu simpan.</p>
                </div>
                <div className="flex items-center gap-2">
                  <select value={matrixScope} onChange={(e) => setMatrixScope(e.target.value as 'ALL' | 'LOCATION' | 'OWN')} className="rounded-lg border px-2.5 py-1 text-xs font-semibold">
                    <option value="ALL">Scope: ALL (Semua Cabang)</option>
                    <option value="LOCATION">Scope: LOCATION (Cabang Staf)</option>
                    <option value="OWN">Scope: OWN (Milik Sendiri)</option>
                  </select>
                  <button type="button" onClick={() => void saveMatrixPermissions()} className="rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white">Simpan Matriks</button>
                  <button type="button" onClick={() => setEditingGroupId(null)} className="rounded-xl border px-3 py-1.5 text-xs">Tutup</button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                    <tr>
                      <th className="px-3 py-2">Modul / Resource</th>
                      {MATRIX_ACTIONS.map((act) => <th key={act} className="px-3 py-2 text-center">{act}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                    {MATRIX_RESOURCES.map((res) => (
                      <tr key={`${res.moduleKey}.${res.resourceKey}`}>
                        <td className="px-3 py-2.5 font-semibold">{res.label} <span className="text-[10px] text-slate-400">({res.moduleKey}.{res.resourceKey})</span></td>
                        {MATRIX_ACTIONS.map((act) => {
                          const checked = matrixPerms.some((p) => p.moduleKey === res.moduleKey && p.resourceKey === res.resourceKey && p.action === act);
                          return (
                            <td key={act} className="px-3 py-2.5 text-center">
                              <input type="checkbox" checked={checked} onChange={() => toggleMatrixCell(res.moduleKey, res.resourceKey, act)} />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-white p-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={auditModule}
                onChange={(e) => {
                  setAuditModule(e.target.value);
                  void loadAuditLogs(e.target.value, auditSearch);
                }}
                className="rounded-xl border px-3 py-1.5 font-semibold"
              >
                <option value="">Semua Modul</option>
                <option value="IAM">IAM (Staf &amp; Akses)</option>
                <option value="CRM">CRM (Klien)</option>
                <option value="CAL">CAL (Kalender &amp; Antrean)</option>
                <option value="INV">INV (Produk &amp; Stok)</option>
                <option value="FIN">FIN (Keuangan &amp; POS)</option>
                <option value="LOC">LOC (Lokasi)</option>
                <option value="INT">INT (Integrasi &amp; Laporan)</option>
              </select>
              <input
                placeholder="Cari pelaku, entitas, aksi..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                className="rounded-xl border px-3 py-1.5 text-xs"
              />
              <button type="button" onClick={() => void loadAuditLogs(auditModule, auditSearch)} disabled={auditLoading} className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                <RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? 'animate-spin text-teal-700' : ''}`} /> Filter
              </button>
            </div>
            <button
              type="button"
              disabled={!liveConnected}
              onClick={async () => {
                const p = new URLSearchParams();
                if (auditModule) p.set('moduleKey', auditModule);
                if (auditSearch.trim()) p.set('search', auditSearch.trim());
                await api.downloadBlob(`/audit-logs/export${p.toString() ? `?${p.toString()}` : ''}`, `assya-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 font-semibold text-white disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Ekspor CSV Audit
            </button>
          </div>
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Waktu</th><th className="px-4 py-3">Pelaku</th><th className="px-4 py-3">Modul</th><th className="px-4 py-3">Entitas</th><th className="px-4 py-3">Aksi</th><th className="px-4 py-3">IP</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 tabular-nums text-xs text-slate-500">{new Date(log.created_at).toLocaleString('id-ID')}</td>
                    <td className="px-4 py-2.5 text-xs font-semibold text-slate-700">{log.actor_username || 'System'}</td>
                    <td className="px-4 py-2.5 font-bold text-xs">{log.module_key}</td>
                    <td className="px-4 py-2.5 text-xs">{log.entity_type}</td>
                    <td className="px-4 py-2.5"><StatusPill status="ACTIVE" customLabel={log.action} /></td>
                    <td className="px-4 py-2.5 tabular-nums text-xs text-slate-500">{log.ip_address || '-'}</td>
                  </tr>
                ))}
                {auditLogs.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada log audit.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveStaff} className="w-full max-w-xl space-y-4 rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{editing ? 'Edit Profil Staf' : 'Tambahkan Staf'}</h2>
              <button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="flex flex-wrap gap-1 border-b pb-2" style={{ borderColor: 'var(--border-default)' }}>
              {([['detail', 'Detail & HR'], ['hours', 'Jam Kerja'], ['services', 'Servis Dikuasai'], ['access', 'Akses & Cabang']] as Array<[ModalTab, string]>).map(([k, lbl]) => (
                <button key={k} type="button" onClick={() => setModalTab(k)} className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={modalTab === k ? { backgroundColor: 'var(--brand-primary-soft)', color: 'var(--brand-primary)' } : { color: 'var(--text-secondary)' }}>{lbl}</button>
              ))}
            </div>
            {modalTab === 'detail' && (
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <input required placeholder="Nama Depan *" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="rounded-xl border px-3 py-2" />
                <input placeholder="Nama Belakang" value={lastName} onChange={(e) => setLastName(e.target.value)} className="rounded-xl border px-3 py-2" />
                <input placeholder="Jabatan (Job Title)" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className="rounded-xl border px-3 py-2" />
                <input placeholder="Tim / Departemen" value={teamName} onChange={(e) => setTeamName(e.target.value)} className="rounded-xl border px-3 py-2" />
                <input placeholder="No. Registrasi / STR" value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value)} className="rounded-xl border px-3 py-2" />
                <input type="number" min={0} placeholder="Batas Booking/Hari" value={dailyBookingLimit} onChange={(e) => setDailyBookingLimit(e.target.value)} className="rounded-xl border px-3 py-2" />
                <select value={payPeriod} onChange={(e) => setPayPeriod(e.target.value)} className="rounded-xl border px-3 py-2">
                  <option value="MONTHLY">Bulanan</option><option value="WEEKLY">Mingguan</option><option value="DAILY">Harian</option><option value="HOURLY">Per Jam</option>
                </select>
                <input type="number" min={0} placeholder="Kompensasi (Rp)" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="rounded-xl border px-3 py-2" />
                <select value={defaultLocationId} onChange={(e) => setDefaultLocationId(e.target.value)} className="rounded-xl border px-3 py-2 sm:col-span-2">
                  {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
            )}
            {modalTab === 'hours' && (
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <label className="block"><span className="text-xs font-semibold text-slate-600">Jam Masuk</span><input type="time" value={workStart} onChange={(e) => setWorkStart(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" /></label>
                <label className="block"><span className="text-xs font-semibold text-slate-600">Jam Pulang</span><input type="time" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" /></label>
              </div>
            )}
            {modalTab === 'services' && (
              <div className="max-h-48 space-y-2 overflow-y-auto">
                {services.map((svc) => (
                  <label key={svc.id} className="flex items-center gap-2 rounded-lg border p-2 text-xs">
                    <input
                      type="checkbox"
                      checked={selectedServiceIds.includes(svc.id)}
                      onChange={() => setSelectedServiceIds((prev) => prev.includes(svc.id) ? prev.filter((x) => x !== svc.id) : [...prev, svc.id])}
                    />
                    <span className="font-semibold">{svc.name}</span>
                  </label>
                ))}
              </div>
            )}
            {modalTab === 'access' && (
              <div className="max-h-56 space-y-4 overflow-y-auto text-xs">
                <div>
                  <div className="mb-1.5 font-bold text-slate-600">Penugasan Lokasi Cabang (Kios QR &amp; Jadwal)</div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {locations.map((loc) => (
                      <label key={loc.id} className="flex items-center gap-2 rounded-lg border p-2">
                        <input
                          type="checkbox"
                          checked={selectedLocationIds.includes(loc.id)}
                          onChange={() => setSelectedLocationIds((prev) => prev.includes(loc.id) ? prev.filter((x) => x !== loc.id) : [...prev, loc.id])}
                        />
                        <span>{loc.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
                {editing?.userId ? (
                  <div className="space-y-3">
                    <div>
                      <div className="mb-1.5 font-bold text-slate-600">Grup Keamanan RBAC Akun Login</div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {groups.map((grp) => (
                          <label key={grp.id} className="flex items-center gap-2 rounded-lg border p-2">
                            <input
                              type="checkbox"
                              checked={selectedGroupIds.includes(grp.id)}
                              onChange={() => setSelectedGroupIds((prev) => prev.includes(grp.id) ? prev.filter((x) => x !== grp.id) : [...prev, grp.id])}
                            />
                            <span className="font-semibold">{grp.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2 rounded-xl border bg-slate-50 p-3">
                      <div className="font-bold text-slate-700">Reset Password Akun Staf</div>
                      {resetPwMsg && <div className="rounded bg-teal-50 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800">{resetPwMsg}</div>}
                      <div className="flex gap-2">
                        <input type="password" placeholder="Password Baru (min. 8 karakter)" value={resetPwInput} onChange={(e) => setResetPwInput(e.target.value)} className="flex-1 rounded-lg border bg-white px-2.5 py-1.5" />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!liveConnected || resetPwInput.length < 8) {
                              setResetPwMsg('Masukkan password minimal 8 karakter.');
                              return;
                            }
                            try {
                              await api.post(`/staff/${editing.id}/reset-password`, { newPassword: resetPwInput });
                              setResetPwMsg('Password staf berhasil direset.');
                              setResetPwInput('');
                            } catch (err) {
                              setResetPwMsg(err instanceof Error ? err.message : 'Gagal reset password');
                            }
                          }}
                          className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-white shrink-0"
                        >
                          Reset Password
                        </button>
                      </div>
                    </div>
                  </div>
                ) : editing ? (
                  <div className="space-y-2 rounded-xl border bg-slate-50 p-3">
                    <div className="font-bold text-slate-700">Aktifkan Akun Login Staf (JWT)</div>
                    {acctMsg && <div className="rounded bg-teal-50 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800">{acctMsg}</div>}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input placeholder="Username (tanpa spasi)" value={acctForm.username} onChange={(e) => setAcctForm({ ...acctForm, username: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5" />
                      <input type="email" placeholder="Email Login" value={acctForm.email} onChange={(e) => setAcctForm({ ...acctForm, email: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5" />
                      <input type="password" placeholder="Password (min. 8 karakter)" value={acctForm.password} onChange={(e) => setAcctForm({ ...acctForm, password: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5" />
                      <select value={acctForm.securityGroupId || groups[0]?.id || ''} onChange={(e) => setAcctForm({ ...acctForm, securityGroupId: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5">
                        {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!liveConnected || !acctForm.username || !acctForm.email || acctForm.password.length < 8) {
                          setAcctMsg('Lengkapi username, email, dan password minimal 8 karakter.');
                          return;
                        }
                        try {
                          await api.post(`/staff/${editing.id}/account`, {
                            ...acctForm,
                            securityGroupId: acctForm.securityGroupId || groups[0]?.id || null,
                          });
                          setAcctMsg('Akun login berhasil dibuat & ditautkan.');
                          setAcctForm({ username: '', email: '', password: '', securityGroupId: '' });
                          if (onRefresh) await onRefresh();
                        } catch (err) {
                          setAcctMsg(err instanceof Error ? err.message : 'Gagal membuat akun');
                        }
                      }}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-white"
                    >
                      Buat Akun Login
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl bg-slate-50 p-3 text-slate-500">
                    Simpan profil staf terlebih dahulu untuk menautkan akun login &amp; Grup Keamanan RBAC.
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan Staf</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
