import React, { useEffect, useState } from 'react';
import { BellPlus, CalendarClock, Camera, Check, ClipboardCheck, Copy, ExternalLink, FileScan, GitMerge, KeyRound, ListChecks, PawPrint, Pencil, Plus, Printer, QrCode, ReceiptText, Syringe, Trash2, UserCheck, Users, Wallet, X } from 'lucide-react';
import type { AppointmentItem, ClinicBranding, CustomerItem, LocationItem, SalesInvoiceItem } from '../types/erp';
import { KrelosesToolbar, exportRowsToCsv } from '../components/KrelosesToolbar';
import { MergeCustomersModal } from '../components/MergeCustomersModal';
import { PatientHealthBookModal } from '../components/PatientHealthBookModal';
import { QrCodePreview } from '../components/QrCodePreview';
import { ScanCardOcrModal } from '../components/ScanCardOcrModal';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface CustomersViewProps {
  customers: CustomerItem[];
  locations: LocationItem[];
  appointments?: AppointmentItem[];
  invoices?: SalesInvoiceItem[];
  clinicBranding?: ClinicBranding;
  liveConnected: boolean;
  quickAction?: 'NEW_CLIENT' | 'SCAN_CARD' | 'MERGE_CUSTOMERS' | null;
  onClearQuickAction?: () => void;
  onRefresh: () => Promise<void>;
  onCreateCustomer: (payload: Record<string, unknown>) => Promise<void>;
  onUpdateCustomer: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onCreateSubAccount: (customerId: string, payload: { name: string; subjectKind: 'PET' | 'HUMAN_DEPENDENT' | 'OTHER'; species: string; breed: string }) => Promise<void>;
  onDeleteSubAccount: (customerId: string, subAccountId: string) => Promise<void>;
}

type FormTab = 'profile' | 'address' | 'notes';
type CustPageTab = 'clients' | 'templates' | 'selfReg';

interface CustomFieldDef { key: string; label: string; fieldType: 'TEXT' | 'NUMBER' | 'DATE'; }
interface CustomerTemplateRow { id: string; name: string; targetScope: string; fieldsSchema: CustomFieldDef[]; isActive: boolean; }
interface CustomerFieldValueRow { id: string; templateId: string; templateName: string; values: Record<string, string>; updatedAt: string; }

interface SelfRegSubmission {
  id: string;
  status: string;
  matchedCustomerId: string | null;
  payload: {
    firstName?: string;
    lastName?: string;
    phone?: string;
    email?: string;
    petName?: string;
    species?: string;
    isPetHotelIntake?: boolean;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    pets?: Array<{ name?: string; species?: string; vaccineStatus?: string }>;
  };
  createdAt: string;
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  customers,
  locations,
  appointments = [],
  invoices = [],
  clinicBranding,
  liveConnected,
  quickAction,
  onClearQuickAction,
  onRefresh,
  onCreateCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onCreateSubAccount,
  onDeleteSubAccount,
}) => {
  const [search, setSearch] = useState('');
  const [custPageTab, setCustPageTab] = useState<CustPageTab>('clients');
  const [segmentFilter, setSegmentFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [uploadedPhotos, setUploadedPhotos] = useState<Record<string, string>>({});
  const [hiddenCols, setHiddenCols] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(customers[0]?.id ?? null);

  const [custModal, setCustModal] = useState(false);
  const [formTab, setFormTab] = useState<FormTab>('profile');
  const [editingCust, setEditingCust] = useState<CustomerItem | null>(null);
  const [form, setForm] = useState({
    customerType: 'INDIVIDUAL' as 'INDIVIDUAL' | 'BUSINESS',
    title: '',
    firstName: '',
    middleName: '',
    lastName: '',
    nickname: '',
    gender: 'UNSPECIFIED',
    idType: 'KTP',
    idNumber: '',
    occupation: '',
    religion: '',
    maritalStatus: '',
    branchLocationId: locations[0]?.id ?? '',
    phone: '',
    email: '',
    streetLine: '',
    city: '',
    province: '',
    postalCode: '',
    notes: '',
  });

  const [subModal, setSubModal] = useState(false);
  const [subName, setSubName] = useState('');
  const [species, setSpecies] = useState('Kucing');
  const [breed, setBreed] = useState('');

  const [mergeModal, setMergeModal] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [scanCardModal, setScanCardModal] = useState(false);
  const [mergeSuccessMsg, setMergeSuccessMsg] = useState<string | null>(null);
  const [remTitle, setRemTitle] = useState('');
  const [remDate, setRemDate] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [remChannel, setRemChannel] = useState<'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP'>('WHATSAPP');

  const [selfSlug, setSelfSlug] = useState('assya-clinic-daftar');
  const [selfLocId, setSelfLocId] = useState(locations[0]?.id ?? '');
  const [selfRequireApproval, setSelfRequireApproval] = useState(true);
  const [selfEnabled, setSelfEnabled] = useState(true);
  const [selfSubs, setSelfSubs] = useState<SelfRegSubmission[]>([]);
  const [portalOpen, setPortalOpen] = useState(false);
  const [portalForm, setPortalForm] = useState({ firstName: '', lastName: '', phone: '', email: '', petName: '', species: 'Kucing' });
  const [portalResult, setPortalResult] = useState<string | null>(null);
  const [creditModalOpen, setCreditModalOpen] = useState(false);
  const [creditAmount, setCreditAmount] = useState('200000');
  const [healthBookPet, setHealthBookPet] = useState<{ id: string; name: string; species?: string | null; breed?: string | null } | null>(null);
  const [portalAccessData, setPortalAccessData] = useState<{ pin: string; portalPath: string; recordNumber: string } | null>(null);
  const [creditNotes, setCreditNotes] = useState('Deposit uang muka perawatan');
  const [creditLedger, setCreditLedger] = useState<Array<{ id: string; entry_type: string; amount_delta: number; balance_after: number; notes: string | null; created_at: string }>>([]);
  const [custTemplates, setCustTemplates] = useState<CustomerTemplateRow[]>([]);
  const [tplName, setTplName] = useState('');
  const [tplFieldLabel, setTplFieldLabel] = useState('');
  const [tplFieldType, setTplFieldType] = useState<'TEXT' | 'NUMBER' | 'DATE'>('TEXT');
  const [tplDraftFields, setTplDraftFields] = useState<CustomFieldDef[]>([]);
  const [custFieldValues, setCustFieldValues] = useState<CustomerFieldValueRow[]>([]);
  const [selectedTplId, setSelectedTplId] = useState('');
  const [fieldInputs, setFieldInputs] = useState<Record<string, string>>({});

  const openCreditModal = async (custId: string) => {
    setCreditModalOpen(true);
    if (!liveConnected) return;
    const rows = await api.get<Array<{ id: string; entry_type: string; amount_delta: number; balance_after: number; notes: string | null; created_at: string }>>(`/customers/${custId}/credit-ledger`);
    setCreditLedger(rows);
  };

  const loadSelfReg = async (submissionsOnly = false) => {
    if (!liveConnected) return;
    const data = await api.get<{
      defaultSlug?: string;
      config: { locationId: string | null; publicSlug: string; requireApproval: boolean; isEnabled: boolean } | null;
      submissions: SelfRegSubmission[];
    }>('/self-registrations');
    if (!submissionsOnly) {
      if (data.config) {
        setSelfSlug(data.config.publicSlug);
        setSelfLocId(data.config.locationId ?? locations[0]?.id ?? '');
        setSelfRequireApproval(data.config.requireApproval);
        setSelfEnabled(data.config.isEnabled);
      } else if (data.defaultSlug) {
        setSelfSlug(data.defaultSlug);
      }
    }
    setSelfSubs(data.submissions);
  };

  useRealtimePoll(() => loadSelfReg(true), 12000, liveConnected);

  React.useEffect(() => {
    void loadSelfReg();
    if (liveConnected) {
      void api.get<CustomerTemplateRow[]>('/customer-templates').then((ts) => {
        setCustTemplates(ts);
        if (ts[0] && !selectedTplId) setSelectedTplId(ts[0].id);
      });
    }
  }, [liveConnected]);

  const selected = customers.find((c) => c.id === activeId) ?? customers[0] ?? null;

  React.useEffect(() => {
    if (!liveConnected || !selected) return;
    void api.get<CustomerFieldValueRow[]>(`/customers/${selected.id}/field-values`).then(setCustFieldValues);
  }, [liveConnected, selected?.id]);

  const filtered = customers.filter((c) => {
    const matchesSearch =
      c.fullName.toLowerCase().includes(search.toLowerCase()) ||
      c.recordNumber.toLowerCase().includes(search.toLowerCase()) ||
      c.subAccounts.some((s) => s.name.toLowerCase().includes(search.toLowerCase()));
    const matchesSeg = segmentFilter === 'ALL' || c.reportingSegment === segmentFilter;
    return matchesSearch && matchesSeg;
  });

  const openCreateCustomer = () => {
    setEditingCust(null);
    setFormTab('profile');
    setForm({
      customerType: 'INDIVIDUAL', title: '', firstName: '', middleName: '', lastName: '', nickname: '',
      gender: 'UNSPECIFIED', idType: 'KTP', idNumber: '', occupation: '', religion: '', maritalStatus: '',
      branchLocationId: locations[0]?.id ?? '', phone: '', email: '', streetLine: '', city: '', province: '', postalCode: '', notes: '',
    });
    setCustModal(true);
  };

  const openEditCustomer = (c: CustomerItem) => {
    setEditingCust(c);
    setFormTab('profile');
    const parts = c.fullName.split(' ');
    setForm({
      customerType: c.customerType, title: '', firstName: parts[0] ?? '', middleName: '', lastName: parts.slice(1).join(' ') || '-',
      nickname: '', gender: 'UNSPECIFIED', idType: 'KTP', idNumber: '', occupation: '', religion: '', maritalStatus: '',
      branchLocationId: locations[0]?.id ?? '', phone: c.phone === '-' ? '' : c.phone, email: c.email === '-' ? '' : c.email,
      streetLine: '', city: '', province: '', postalCode: '', notes: '',
    });
    setCustModal(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingCust) await onUpdateCustomer(editingCust.id, { ...form, status: editingCust.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE' });
    else await onCreateCustomer(form);
    setCustModal(false);
  };

  useEffect(() => {
    if (!quickAction) return;
    if (quickAction === 'NEW_CLIENT') {
      openCreateCustomer();
    } else if (quickAction === 'SCAN_CARD') {
      setScanCardModal(true);
    } else if (quickAction === 'MERGE_CUSTOMERS') {
      const s = selectedIds.length >= 2 ? selectedIds[1] : (customers[1]?.id ?? '');
      const t = selectedIds.length >= 2 ? selectedIds[0] : (activeId || customers[0]?.id || '');
      setSourceId(s);
      setTargetId(t);
      setMergeModal(true);
    }
    onClearQuickAction?.();
  }, [quickAction]);

  const handleBulkDelete = async () => {
    if (liveConnected && selectedIds.length > 0) {
      await api.post('/customers/bulk-delete', { ids: selectedIds });
      await onRefresh();
    } else {
      for (const id of selectedIds) await onDeleteCustomer(id);
    }
    setSelectedIds([]);
  };

  const handleSaveSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    await onCreateSubAccount(selected.id, { name: subName, subjectKind: 'PET', species, breed });
    setSubName('');
    setBreed('');
    setSubModal(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Klien &amp; Pasien (360° Workspace)</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Profil lengkap multi-tab ala Kreloses, sub-akun pasien, penggabungan duplikat, &amp; registrasi mandiri.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
            <button type="button" onClick={() => setCustPageTab('clients')} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={custPageTab === 'clients' ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              <Users className="h-3.5 w-3.5" /> Daftar Klien
            </button>
            <button type="button" onClick={() => setCustPageTab('templates')} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={custPageTab === 'templates' ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              <ListChecks className="h-3.5 w-3.5" /> Field Kustom
            </button>
            <button type="button" onClick={() => setCustPageTab('selfReg')} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={custPageTab === 'selfReg' ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              <ClipboardCheck className="h-3.5 w-3.5" /> Registrasi Mandiri ({selfSubs.filter((s) => s.status === 'PENDING').length})
            </button>
          </div>
          {custPageTab === 'clients' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setScanCardModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100"
              >
                <FileScan className="h-3.5 w-3.5 text-teal-700" /> Scan Card (OCR)
              </button>
              <button
                type="button"
                onClick={() => {
                  const s = selectedIds.length >= 2 ? selectedIds[1] : (customers.find((c) => c.id !== (activeId || customers[0]?.id))?.id ?? '');
                  const t = selectedIds.length >= 2 ? selectedIds[0] : (activeId || customers[0]?.id || '');
                  setSourceId(s);
                  setTargetId(t);
                  setMergeModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-50"
                style={{ borderColor: 'var(--border-default)' }}
              >
                <GitMerge className="h-3.5 w-3.5 text-teal-700" /> Gabungkan Klien {selectedIds.length === 2 ? '(2 dipilih)' : ''}
              </button>
            </div>
          )}
        </div>
      </div>

      {mergeSuccessMsg && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900">
          <span>{mergeSuccessMsg}</span>
          <button type="button" onClick={() => setMergeSuccessMsg(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {custPageTab === 'clients' && (
      <div className="space-y-4">

      <KrelosesToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Cari nama, no. catatan, atau pasien..."
        createLabel="Klien Baru"
        onCreate={openCreateCustomer}
        selectedCount={selectedIds.length}
        onBulkDelete={() => void handleBulkDelete()}
        onExportCsv={() => exportRowsToCsv('klien.csv', ['No. Catatan', 'Nama', 'Segmen', 'Telepon', 'Email', 'Saldo Kredit'], filtered.map((c) => [c.recordNumber, c.fullName, c.groupName, c.phone, c.email, c.creditBalance]))}
        columns={[{ key: 'recordNumber', label: 'No. Catatan' }, { key: 'group', label: 'Grup' }, { key: 'credit', label: 'Saldo Kredit' }]}
        hiddenColumns={hiddenCols}
        onToggleColumn={(k) => setHiddenCols((prev) => prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k])}
        filterContent={
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 font-semibold">
              Segmen Pelaporan:
              <select value={segmentFilter} onChange={(e) => setSegmentFilter(e.target.value)} className="rounded-lg border px-2.5 py-1.5">
                <option value="ALL">Semua Segmen</option><option value="VVIP">VVIP</option><option value="VIP">VIP</option><option value="STANDARD">Standard</option>
              </select>
            </label>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-7" style={{ borderColor: 'var(--border-default)' }}>
          <table className="w-full text-left text-sm">
            <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
              <tr>
                <th className="w-9 px-3 py-3"><input type="checkbox" checked={selectedIds.length > 0 && selectedIds.length === filtered.length} onChange={(e) => setSelectedIds(e.target.checked ? filtered.map((x) => x.id) : [])} /></th>
                <th className="px-3 py-3">Klien</th>
                {!hiddenCols.includes('recordNumber') && <th className="px-3 py-3">No. Catatan</th>}
                {!hiddenCols.includes('group') && <th className="px-3 py-3">Grup</th>}
                {!hiddenCols.includes('credit') && <th className="px-3 py-3 text-right">Deposit</th>}
                <th className="px-3 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
              {filtered.map((cust) => (
                <tr key={cust.id} onClick={() => setActiveId(cust.id)} className="cursor-pointer hover:bg-slate-50" style={selected?.id === cust.id ? { backgroundColor: 'var(--brand-primary-soft)' } : undefined}>
                  <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selectedIds.includes(cust.id)} onChange={() => setSelectedIds((p) => p.includes(cust.id) ? p.filter((x) => x !== cust.id) : [...p, cust.id])} />
                  </td>
                  <td className="px-3 py-3"><div className="font-semibold">{cust.fullName}</div><div className="text-xs text-slate-500">{cust.phone}</div></td>
                  {!hiddenCols.includes('recordNumber') && <td className="px-3 py-3 tabular-nums text-xs">{cust.recordNumber}</td>}
                  {!hiddenCols.includes('group') && <td className="px-3 py-3"><span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold">{cust.groupName}</span></td>}
                  {!hiddenCols.includes('credit') && <td className="px-3 py-3 text-right tabular-nums text-xs font-semibold text-teal-700">Rp {cust.creditBalance.toLocaleString('id-ID')}</td>}
                  <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex gap-1">
                      <button type="button" onClick={() => openEditCustomer(cust)} className="rounded-lg border bg-white p-1.5 text-slate-600 hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => void onDeleteCustomer(cust.id)} className="rounded-lg border bg-white p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-5">
          {selected ? (
            <div className="rounded-2xl border bg-white p-5" style={{ borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}>
              <div className="flex items-start justify-between border-b pb-4" style={{ borderColor: 'var(--border-default)' }}>
                <div>
                  <div className="flex items-center gap-2"><h2 className="text-lg font-bold">{selected.fullName}</h2><StatusPill status={selected.status} /></div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">{selected.recordNumber} • {selected.email}</div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!liveConnected}
                    onClick={async () => {
                      if (!liveConnected) return;
                      const res = await api.post<{ pin: string; portalPath: string; recordNumber: string }>(`/customers/${selected.id}/portal-access`);
                      setPortalAccessData(res);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Akses Portal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const other = customers.find((c) => c.id !== selected.id);
                      setSourceId(other?.id ?? '');
                      setTargetId(selected.id);
                      setMergeModal(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                    title="Gabungkan klien duplikat ke klien ini"
                  >
                    <GitMerge className="h-3.5 w-3.5" /> Gabungkan
                  </button>
                  <button type="button" onClick={() => setSubModal(true)} className="inline-flex items-center gap-1 rounded-xl border border-teal-700 px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"><Plus className="h-3.5 w-3.5" /> Pasien</button>
                </div>
              </div>
              {portalAccessData && (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold text-emerald-950">
                    <span>PIN &amp; Magic Link Portal Pemilik Hewan</span>
                    <button type="button" onClick={() => setPortalAccessData(null)}><X className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="text-emerald-900">PIN 6-Digit: <strong className="font-mono text-sm">{portalAccessData.pin}</strong> • Rekam: <strong className="font-mono">{portalAccessData.recordNumber}</strong></div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded bg-white px-2 py-1 font-mono text-[11px]">{portalAccessData.portalPath}</code>
                    <button type="button" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/${portalAccessData.portalPath}`)} className="rounded-lg bg-emerald-700 px-2.5 py-1 font-semibold text-white">Salin Link</button>
                    <a href={portalAccessData.portalPath} className="rounded-lg border border-emerald-700 bg-white px-2.5 py-1 font-semibold text-emerald-800">Buka</a>
                  </div>
                </div>
              )}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="flex items-center gap-1.5"><Wallet className="h-3.5 w-3.5 text-teal-600" /> Saldo Deposit</span>
                    <button type="button" onClick={() => void openCreditModal(selected.id)} className="font-bold text-teal-700 hover:underline">+ Top-Up / Mutasi</button>
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-teal-700">Rp {selected.creditBalance.toLocaleString('id-ID')}</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3"><div className="flex items-center gap-1.5 text-xs text-slate-500"><UserCheck className="h-3.5 w-3.5 text-blue-600" /> Segmen</div><div className="mt-1 text-base font-bold">{selected.reportingSegment}</div></div>
              </div>
              {(selected.emergencyContactName || selected.emergencyContactPhone) && (
                <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-950">
                  <strong>Kontak Darurat:</strong> {selected.emergencyContactName || '-'} {selected.emergencyContactPhone ? `(${selected.emergencyContactPhone})` : ''}
                </div>
              )}
              <div className="mt-5">
                <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500"><PawPrint className="h-3.5 w-3.5 text-teal-600" /> Sub-Akun / Pasien ({selected.subAccounts.length})</h3>
                <div className="space-y-2">
                  {selected.subAccounts.map((sub) => (
                    <div key={sub.id} className="flex items-start justify-between rounded-xl border p-3" style={{ borderColor: 'var(--border-default)' }}>
                      <div className="flex items-center gap-3">
                        {(uploadedPhotos[sub.id] ?? sub.photoUrl) ? (
                          <img src={(uploadedPhotos[sub.id] ?? sub.photoUrl) as string} alt={sub.name} className="h-10 w-10 rounded-lg object-cover border" />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                            <PawPrint className="h-4 w-4" />
                          </div>
                        )}
                        <div>
                          <div className="font-semibold text-sm">{sub.name} <span className="tabular-nums text-[11px] font-normal text-slate-500">({sub.subAccountCode})</span></div>
                          <div className="text-xs text-slate-600">{sub.species ?? sub.subjectKind}{sub.breed ? ` • ${sub.breed}` : ''}</div>
                          {sub.satusehatIhsId && <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">IHS: {sub.satusehatIhsId}</div>}
                          {(sub.vaccineStatus || sub.dewormedStatus || sub.dietHabit || sub.temperament || sub.allergies) && (
                            <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
                              {sub.vaccineStatus && <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">Vaksin: {sub.vaccineStatus}</span>}
                              {sub.dewormedStatus && <span className="rounded bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-800">Obat Cacing: {sub.dewormedStatus}</span>}
                              {sub.temperament && <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-800">Sifat: {sub.temperament}</span>}
                              {sub.dietHabit && <span className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">Pakan: {sub.dietHabit}</span>}
                              {sub.allergies && <span className="rounded bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">Alergi/Info: {sub.allergies}</span>}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setHealthBookPet({ id: sub.id, name: sub.name, species: sub.species, breed: sub.breed })}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-700 px-2 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                          title="Buku Kesehatan, Vaksinasi & Hasil Lab"
                        >
                          <Syringe className="h-3 w-3" /> Vaksin &amp; Lab
                        </button>
                        <label className="cursor-pointer rounded p-1 text-slate-600 hover:bg-slate-100" title="Unggah Foto Pasien">
                          <Camera className="h-3.5 w-3.5" />
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              if (liveConnected) {
                                const fd = new FormData();
                                fd.append('file', file);
                                fd.append('entityType', 'customer_sub_account');
                                fd.append('entityId', sub.id);
                                const res = await api.upload<{ url: string }>('/uploads', fd);
                                setUploadedPhotos((prev) => ({ ...prev, [sub.id]: res.url }));
                                await onRefresh();
                              } else {
                                setUploadedPhotos((prev) => ({ ...prev, [sub.id]: URL.createObjectURL(file) }));
                              }
                            }}
                          />
                        </label>
                        <button type="button" onClick={() => void onDeleteSubAccount(selected.id, sub.id)} className="rounded p-1 text-rose-500 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-5 border-t pt-4" style={{ borderColor: 'var(--border-default)' }}>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
                  <BellPlus className="h-3.5 w-3.5 text-teal-600" /> Pengingat Kunjungan / Follow-Up ({selected.reminders?.length ?? 0})
                </h3>
                <div className="space-y-1.5 mb-3">
                  {(selected.reminders ?? []).map((rem) => (
                    <div key={rem.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs">
                      <span className="font-medium">{rem.title}</span>
                      <span className="tabular-nums text-[11px] text-slate-500">{rem.dueDate} • {rem.channel}</span>
                    </div>
                  ))}
                  {(selected.reminders?.length ?? 0) === 0 && (
                    <div className="text-xs text-slate-400">Belum ada jadwal pengingat.</div>
                  )}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!remTitle || !liveConnected) return;
                    await api.post(`/customers/${selected.id}/reminders`, { title: remTitle, dueDate: remDate, channel: remChannel });
                    setRemTitle('');
                    await onRefresh();
                  }}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs"
                >
                  <input required placeholder="Judul pengingat (Vaksin/Kontrol)" value={remTitle} onChange={(e) => setRemTitle(e.target.value)} className="sm:col-span-3 rounded-lg border px-2.5 py-1.5" />
                  <input type="date" required value={remDate} onChange={(e) => setRemDate(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
                  <select value={remChannel} onChange={(e) => setRemChannel(e.target.value as 'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP')} className="rounded-lg border px-2.5 py-1.5">
                    <option value="WHATSAPP">WhatsApp</option><option value="EMAIL">Email</option><option value="SMS">SMS</option><option value="IN_APP">In-App</option>
                  </select>
                  <button type="submit" className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white">Jadwalkan</button>
                </form>
              </div>

              <div className="mt-5 border-t pt-4 space-y-3" style={{ borderColor: 'var(--border-default)' }}>
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
                    <CalendarClock className="h-3.5 w-3.5 text-teal-600" /> Riwayat Kunjungan ({appointments.filter((a) => a.customerId === selected.id).length})
                  </h3>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {appointments
                      .filter((a) => a.customerId === selected.id)
                      .slice(0, 6)
                      .map((apt) => (
                        <div key={apt.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs">
                          <div>
                            <span className="font-semibold">{apt.serviceName}</span>
                            {apt.patientName && <span className="text-slate-500"> ({apt.patientName})</span>}
                            <div className="text-[11px] text-slate-500 tabular-nums">{new Date(apt.startAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                          </div>
                          <StatusPill status={apt.status} />
                        </div>
                      ))}
                    {appointments.filter((a) => a.customerId === selected.id).length === 0 && (
                      <div className="text-xs text-slate-400">Belum ada riwayat kunjungan.</div>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
                    <ReceiptText className="h-3.5 w-3.5 text-blue-600" /> Riwayat Tagihan POS ({invoices.filter((i) => i.customerId === selected.id).length})
                  </h3>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {invoices
                      .filter((i) => i.customerId === selected.id)
                      .slice(0, 6)
                      .map((inv) => (
                        <div key={inv.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs">
                          <div>
                            <span className="font-semibold tabular-nums text-teal-700">{inv.invoiceNo}</span>
                            <div className="text-[11px] text-slate-500 tabular-nums">Total: Rp {inv.totalAmount.toLocaleString('id-ID')}</div>
                          </div>
                          <StatusPill status={inv.paymentStatus} />
                        </div>
                      ))}
                    {invoices.filter((i) => i.customerId === selected.id).length === 0 && (
                      <div className="text-xs text-slate-400">Belum ada tagihan POS.</div>
                    )}
                  </div>
                </div>

                {custTemplates.length > 0 && (
                  <div className="border-t pt-3 space-y-2" style={{ borderColor: 'var(--border-default)' }}>
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
                      <ListChecks className="h-3.5 w-3.5 text-teal-700" /> Field Kustom Klien
                    </h3>
                    <select value={selectedTplId || custTemplates[0]?.id || ''} onChange={(e) => setSelectedTplId(e.target.value)} className="w-full rounded-lg border px-2.5 py-1.5 text-xs">
                      {custTemplates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                    {(custTemplates.find((t) => t.id === (selectedTplId || custTemplates[0]?.id))?.fieldsSchema ?? []).map((f) => (
                      <div key={f.key} className="grid grid-cols-1 items-center gap-1.5 text-xs sm:grid-cols-12 sm:gap-2">
                        <span className="text-slate-600 sm:col-span-5">{f.label}</span>
                        <input
                          type={f.fieldType === 'NUMBER' ? 'number' : f.fieldType === 'DATE' ? 'date' : 'text'}
                          value={fieldInputs[f.key] ?? custFieldValues.find((v) => v.templateId === (selectedTplId || custTemplates[0]?.id))?.values?.[f.key] ?? ''}
                          onChange={(e) => setFieldInputs((prev) => ({ ...prev, [f.key]: e.target.value }))}
                          className="rounded-lg border px-2 py-1 sm:col-span-7"
                        />
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={async () => {
                        const tid = selectedTplId || custTemplates[0]?.id;
                        if (!liveConnected || !tid) return;
                        await api.put(`/customers/${selected.id}/field-values`, { templateId: tid, values: fieldInputs });
                        const updated = await api.get<CustomerFieldValueRow[]>(`/customers/${selected.id}/field-values`);
                        setCustFieldValues(updated);
                      }}
                      className="w-full rounded-lg bg-teal-700 py-1.5 text-xs font-semibold text-white"
                    >
                      Simpan Field Kustom
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      </div>
      )}

      {custPageTab === 'templates' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <div className="border-b px-4 py-3 font-bold text-sm" style={{ borderColor: 'var(--border-default)' }}>Templat Field Kustom Klien</div>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Templat</th><th className="px-4 py-3">Scope</th><th className="px-4 py-3">Daftar Field</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {custTemplates.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-semibold">{t.name}</td>
                    <td className="px-4 py-3 text-xs">{t.targetScope}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="flex flex-wrap gap-1">
                        {t.fieldsSchema.map((f) => <span key={f.key} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">{f.label} ({f.fieldType})</span>)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/customer-templates/${t.id}`); setCustTemplates(await api.get<CustomerTemplateRow[]>('/customer-templates')); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
                {custTemplates.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada templat field kustom klien.</td></tr>}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected || tplDraftFields.length === 0) return;
              await api.post('/customer-templates', { name: tplName, targetScope: 'CUSTOMER', fieldsSchema: tplDraftFields });
              setCustTemplates(await api.get<CustomerTemplateRow[]>('/customer-templates'));
              setTplName('');
              setTplDraftFields([]);
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Buat Templat Field Kustom</h2>
            <input required placeholder="Nama Templat (mis. Riwayat Alergi)" value={tplName} onChange={(e) => setTplName(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="rounded-xl border bg-slate-50 p-2.5 space-y-2 text-xs">
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12">
                <input placeholder="Label Field" value={tplFieldLabel} onChange={(e) => setTplFieldLabel(e.target.value)} className="rounded-lg border bg-white px-2 py-1.5 sm:col-span-7" />
                <select value={tplFieldType} onChange={(e) => setTplFieldType(e.target.value as 'TEXT' | 'NUMBER' | 'DATE')} className="rounded-lg border bg-white px-2 py-1.5 sm:col-span-5">
                  <option value="TEXT">Teks</option>
                  <option value="NUMBER">Angka</option>
                  <option value="DATE">Tanggal</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!tplFieldLabel.trim()) return;
                  const key = tplFieldLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
                  setTplDraftFields((p) => [...p, { key, label: tplFieldLabel.trim(), fieldType: tplFieldType }]);
                  setTplFieldLabel('');
                }}
                className="w-full rounded-lg border bg-white py-1 font-semibold text-teal-700"
              >
                + Tambah Field
              </button>
              {tplDraftFields.map((f, idx) => <div key={idx} className="flex justify-between rounded bg-white px-2 py-1"><span>{f.label} ({f.fieldType})</span><button type="button" onClick={() => setTplDraftFields((p) => p.filter((_, i) => i !== idx))} className="text-rose-600">&times;</button></div>)}
            </div>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Templat</button>
          </form>
        </div>
      )}

      {custPageTab === 'selfReg' && (() => {
        const publicRegisterUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/#/Daftar/${selfSlug || 'assya-clinic'}`;
        return (
        <div className="space-y-6">
          {/* POSTER QR CODE REGISTRASI MEJA RESEPSIONIS */}
          <div className="rounded-2xl border bg-white p-5 sm:p-6 shadow-xs" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex flex-col items-center gap-6 md:flex-row md:items-start md:justify-between">
              <div className="space-y-3 text-center md:text-left">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                  <QrCode className="h-3.5 w-3.5" /> Poster QR Meja Resepsionis
                </div>
                <h2 className="text-lg font-bold text-slate-900">
                  Pasien Baru? Scan QR Ini Untuk Isi Data Lewat HP
                </h2>
                <p className="max-w-xl text-xs text-slate-600">
                  Pemilik hewan dapat mengisi profil, PIN Portal, kontak darurat, <strong>lebih dari 1 hewan sekaligus</strong>, serta formulir syarat <strong>Pet Hotel / Boarding</strong> tanpa antre. Dilengkapi deteksi anti-duplikat nomor WhatsApp.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start print:hidden">
                  <a
                    href={`#/Daftar/${selfSlug || 'assya-clinic'}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Buka Halaman Pendaftaran
                  </a>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard?.writeText(publicRegisterUrl)}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" /> Salin Link Daftar
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-700 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                  >
                    <Printer className="h-3.5 w-3.5" /> Cetak Poster QR
                  </button>
                </div>
                <div className="rounded-lg bg-slate-50 px-3 py-1.5 font-mono text-[11px] text-slate-600 break-all">
                  {publicRegisterUrl}
                </div>
              </div>
              <div className="shrink-0 rounded-2xl border bg-slate-50/80 p-4 text-center">
                <QrCodePreview
                  value={publicRegisterUrl}
                  size={168}
                  title="QR Registrasi Pasien Baru"
                  downloadFileName={`qr-daftar-${selfSlug || 'assya-clinic'}.png`}
                />
                <div className="mt-1.5 text-[11px] font-bold text-slate-700">{clinicBranding?.clinicName || 'AssyaVetClinic'}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 print:hidden">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              await api.put('/self-registrations/config', {
                locationId: selfLocId || locations[0]?.id || null,
                publicSlug: selfSlug,
                requireApproval: selfRequireApproval,
                isEnabled: selfEnabled,
              });
              await loadSelfReg();
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Pengaturan Portal Registrasi Mandiri</h2>
            <label className="block text-xs font-semibold text-slate-600">
              Slug Publik
              <input required value={selfSlug} onChange={(e) => setSelfSlug(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Cabang Default
              <select value={selfLocId || locations[0]?.id} onChange={(e) => setSelfLocId(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-xs">
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={selfRequireApproval} onChange={(e) => setSelfRequireApproval(e.target.checked)} /> Wajib Approval Staf Sebelum Jadi Klien</label>
            <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={selfEnabled} onChange={(e) => setSelfEnabled(e.target.checked)} /> Aktifkan Portal Publik</label>
            <div className="flex flex-col gap-2 pt-1">
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Konfigurasi Portal</button>
              <button type="button" onClick={() => { setPortalResult(null); setPortalOpen(true); }} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-teal-700 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50">
                <ExternalLink className="h-3.5 w-3.5" /> Uji Cepat (Modal Internal)
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <div className="border-b px-4 py-3 font-bold text-sm" style={{ borderColor: 'var(--border-default)' }}>Antrean Pengajuan Klien Mandiri</div>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Pemilik &amp; Kontak</th><th className="px-4 py-3">Pasien / Hewan</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {selfSubs.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{s.payload?.firstName} {s.payload?.lastName}</div>
                      <div className="text-xs text-slate-500">{s.payload?.phone} {s.payload?.email ? `• ${s.payload.email}` : ''}</div>
                      {s.payload?.isPetHotelIntake && <span className="mt-1 inline-block rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">Intake Pet Hotel</span>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {s.payload?.pets && s.payload.pets.length > 0
                        ? s.payload.pets.map((p, idx) => <div key={idx}>{p.name} ({p.species || '-'})</div>)
                        : (s.payload?.petName ? `${s.payload.petName} (${s.payload.species || '-'})` : '-')}
                    </td>
                    <td className="px-4 py-3"><StatusPill status={s.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {s.status === 'PENDING' && (
                        <div className="inline-flex gap-1.5">
                          <button type="button" onClick={async () => { if (liveConnected) { await api.post(`/self-registrations/${s.id}/decision`, { decision: 'APPROVE' }); await loadSelfReg(); await onRefresh(); } }} className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"><Check className="inline h-3 w-3" /> Setujui</button>
                          <button type="button" onClick={async () => { if (liveConnected) { await api.post(`/self-registrations/${s.id}/decision`, { decision: 'REJECT' }); await loadSelfReg(); } }} className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white">Tolak</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {selfSubs.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada pengajuan registrasi mandiri.</td></tr>}
              </tbody>
            </table>
          </div>
          </div>
        </div>
        );
      })()}

      {portalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPortalResult(null);
              try {
                const res = await fetch(`/api/v1/public/self-register/${encodeURIComponent(selfSlug)}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                  body: JSON.stringify(portalForm),
                });
                const json = await res.json();
                if (!res.ok) throw new Error(json?.error?.message || 'Gagal registrasi');
                setPortalResult(`Berhasil dikirim! Status: ${json.data.status}`);
                setPortalForm({ firstName: '', lastName: '', phone: '', email: '', petName: '', species: 'Kucing' });
                await loadSelfReg();
                if (json.data.status === 'APPROVED') await onRefresh();
              } catch (err) {
                setPortalResult(err instanceof Error ? err.message : 'Gagal mengirim registrasi');
              }
            }}
            className="max-h-[92vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6"
          >
            <div className="flex items-center justify-between"><h2 className="text-base font-bold">Portal Publik: /public/self-register/{selfSlug}</h2><button type="button" onClick={() => setPortalOpen(false)}><X className="h-4 w-4" /></button></div>
            {portalResult && <div className="rounded-xl bg-teal-50 p-2.5 text-xs font-semibold text-teal-800">{portalResult}</div>}
            <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <input required placeholder="Nama Depan *" value={portalForm.firstName} onChange={(e) => setPortalForm({ ...portalForm, firstName: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input required placeholder="Nama Belakang *" value={portalForm.lastName} onChange={(e) => setPortalForm({ ...portalForm, lastName: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input required placeholder="No. HP / WhatsApp *" value={portalForm.phone} onChange={(e) => setPortalForm({ ...portalForm, phone: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input type="email" placeholder="Email" value={portalForm.email} onChange={(e) => setPortalForm({ ...portalForm, email: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input placeholder="Nama Hewan / Pasien" value={portalForm.petName} onChange={(e) => setPortalForm({ ...portalForm, petName: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input placeholder="Spesies (Kucing/Anjing)" value={portalForm.species} onChange={(e) => setPortalForm({ ...portalForm, species: e.target.value })} className="rounded-xl border px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setPortalOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Tutup</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Kirim Registrasi Mandiri</button></div>
          </form>
        </div>
      )}

      {custModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <form onSubmit={handleSaveCustomer} className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">{editingCust ? 'Edit Klien' : 'Tambah Klien Baru'}</h2><button type="button" onClick={() => setCustModal(false)}><X className="h-4 w-4" /></button></div>
            <div className="flex flex-wrap gap-1 border-b pb-2" style={{ borderColor: 'var(--border-default)' }}>
              {([['profile', 'Profil & Demografi'], ['address', 'Alamat & Kontak'], ['notes', 'Keterangan']] as Array<[FormTab, string]>).map(([k, lbl]) => (
                <button key={k} type="button" onClick={() => setFormTab(k)} className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={formTab === k ? { backgroundColor: 'var(--brand-primary-soft)', color: 'var(--brand-primary)' } : { color: 'var(--text-secondary)' }}>{lbl}</button>
              ))}
            </div>
            {formTab === 'profile' && (
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                <select value={form.customerType} onChange={(e) => setForm({ ...form, customerType: e.target.value as 'INDIVIDUAL' | 'BUSINESS' })} className="rounded-xl border px-3 py-2"><option value="INDIVIDUAL">Perorangan</option><option value="BUSINESS">Bisnis</option></select>
                <input placeholder="Gelar (Tn/Ny/Dr)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="rounded-xl border px-3 py-2" />
                <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="rounded-xl border px-3 py-2"><option value="UNSPECIFIED">Jenis Kelamin</option><option value="MALE">Laki-laki</option><option value="FEMALE">Perempuan</option></select>
                <input required placeholder="Nama Depan *" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input placeholder="Nama Tengah" value={form.middleName} onChange={(e) => setForm({ ...form, middleName: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input required placeholder="Nama Belakang *" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input placeholder="Nama Panggilan" value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input placeholder="Tipe ID (KTP/SIM)" value={form.idType} onChange={(e) => setForm({ ...form, idType: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input placeholder="Nomor ID" value={form.idNumber} onChange={(e) => setForm({ ...form, idNumber: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input placeholder="Pekerjaan" value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input placeholder="Agama" value={form.religion} onChange={(e) => setForm({ ...form, religion: e.target.value })} className="rounded-xl border px-3 py-2" />
                <select value={form.branchLocationId} onChange={(e) => setForm({ ...form, branchLocationId: e.target.value })} className="rounded-xl border px-3 py-2">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
              </div>
            )}
            {formTab === 'address' && (
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <input placeholder="Telepon / WhatsApp" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input placeholder="Alamat Jalan" value={form.streetLine} onChange={(e) => setForm({ ...form, streetLine: e.target.value })} className="rounded-xl border px-3 py-2 sm:col-span-2" />
                <input placeholder="Kota" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="rounded-xl border px-3 py-2" />
                <input placeholder="Provinsi" value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} className="rounded-xl border px-3 py-2" />
              </div>
            )}
            {formTab === 'notes' && (
              <textarea rows={4} placeholder="Keterangan tambahan profil klien..." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            )}
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setCustModal(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan Klien</button></div>
          </form>
        </div>
      )}

      {subModal && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveSub} className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Tambah Pasien untuk {selected.fullName}</h2><button type="button" onClick={() => setSubModal(false)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-3 text-sm">
              <input required placeholder="Nama Pasien / Hewan *" value={subName} onChange={(e) => setSubName(e.target.value)} className="w-full rounded-xl border px-3 py-2" />
              <input placeholder="Spesies (Kucing/Anjing)" value={species} onChange={(e) => setSpecies(e.target.value)} className="w-full rounded-xl border px-3 py-2" />
              <input placeholder="Ras (Breed)" value={breed} onChange={(e) => setBreed(e.target.value)} className="w-full rounded-xl border px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setSubModal(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Tambah</button></div>
          </form>
        </div>
      )}

      {mergeModal && (
        <MergeCustomersModal
          customers={customers}
          initialSourceId={sourceId}
          initialTargetId={targetId}
          liveConnected={liveConnected}
          onClose={() => setMergeModal(false)}
          onMerged={async (nextTargetId, summaryText) => {
            setActiveId(nextTargetId);
            setSelectedIds([]);
            setMergeSuccessMsg(summaryText);
            await onRefresh();
          }}
        />
      )}

      {scanCardModal && (
        <ScanCardOcrModal
          locations={locations}
          liveConnected={liveConnected}
          onClose={() => setScanCardModal(false)}
          onSelectExistingCustomer={(existingId) => {
            setActiveId(existingId);
            setCustPageTab('clients');
          }}
          onCustomerCreated={async (newId) => {
            await onRefresh();
            setActiveId(newId);
            setMergeSuccessMsg('Klien baru berhasil didaftarkan dari hasil Scan Card OCR.');
          }}
        />
      )}

      {creditModalOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-base font-bold">Deposit &amp; Mutasi Kredit: {selected.fullName}</h2>
                <p className="text-xs text-teal-700 font-semibold tabular-nums">Saldo Aktif: Rp {selected.creditBalance.toLocaleString('id-ID')}</p>
              </div>
              <button type="button" onClick={() => setCreditModalOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!liveConnected) return;
                await api.post(`/customers/${selected.id}/credit-topup`, { amount: Number(creditAmount), notes: creditNotes });
                await onRefresh();
                const rows = await api.get<Array<{ id: string; entry_type: string; amount_delta: number; balance_after: number; notes: string | null; created_at: string }>>(`/customers/${selected.id}/credit-ledger`);
                setCreditLedger(rows);
              }}
              className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs"
            >
              <input type="number" min={1000} required value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} className="rounded-xl border px-3 py-2 font-semibold tabular-nums" placeholder="Nominal Rp" />
              <input value={creditNotes} onChange={(e) => setCreditNotes(e.target.value)} className="rounded-xl border px-3 py-2 sm:col-span-2" placeholder="Catatan deposit" />
              <button type="submit" className="sm:col-span-3 rounded-xl bg-teal-700 py-2 font-semibold text-white">Tambah Saldo Deposit (Top-Up)</button>
            </form>
            <div className="max-h-56 overflow-x-auto overflow-y-auto rounded-xl border" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-xs">
                <thead className="border-b uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-3 py-2">Jenis</th><th className="px-3 py-2">Catatan</th><th className="px-3 py-2 text-right">Mutasi</th><th className="px-3 py-2 text-right">Saldo</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {creditLedger.map((lg) => (
                    <tr key={lg.id}>
                      <td className="px-3 py-2 font-semibold">{lg.entry_type}</td>
                      <td className="px-3 py-2 text-slate-600">{lg.notes || '-'}</td>
                      <td className={`px-3 py-2 text-right tabular-nums font-bold ${Number(lg.amount_delta) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {Number(lg.amount_delta) >= 0 ? `+Rp ${Number(lg.amount_delta).toLocaleString('id-ID')}` : `-Rp ${Math.abs(Number(lg.amount_delta)).toLocaleString('id-ID')}`}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">Rp {Number(lg.balance_after).toLocaleString('id-ID')}</td>
                    </tr>
                  ))}
                  {creditLedger.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-400">Belum ada riwayat mutasi deposit.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {healthBookPet && selected && (
        <PatientHealthBookModal
          subAccountId={healthBookPet.id}
          patientName={healthBookPet.name}
          ownerName={selected.fullName}
          species={healthBookPet.species}
          breed={healthBookPet.breed}
          clinicBranding={clinicBranding}
          liveConnected={liveConnected}
          onClose={() => setHealthBookPet(null)}
          onUpdated={onRefresh}
        />
      )}
    </div>
  );
};
