import React, { useEffect, useState } from 'react';
import { Building2, CalendarOff, Database, Image, Pencil, Plus, QrCode, Sliders, Trash2, Upload, X } from 'lucide-react';
import type { ClinicBranding, LocationItem } from '../types/erp';
import { DEFAULT_BRANDING } from '../components/ClinicLetterhead';
import { KrelosesToolbar, exportRowsToCsv } from '../components/KrelosesToolbar';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface LocationsViewProps {
  locations: LocationItem[];
  liveConnected: boolean;
  clinicBranding?: ClinicBranding;
  onBrandingUpdated?: (b: ClinicBranding) => void;
  onCreate: (payload: Omit<LocationItem, 'id'>) => Promise<void>;
  onUpdate: (id: string, payload: Omit<LocationItem, 'id'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

interface FacilityRow {
  id: string;
  locationId: string;
  locationName: string;
  name: string;
  facilityType: string;
  capacity: number;
  unitLabel: string;
  status: string;
}

interface ClosedDateRow {
  id: string;
  locationName: string;
  title: string;
  startAt: string;
  endAt: string;
  reason: string | null;
}

interface StaticDataRow {
  id: string;
  moduleKey: string;
  itemType: string;
  name: string;
  description: string | null;
}

interface QueueConfigRow {
  id: string | null;
  locationId: string;
  locationName: string;
  queuePrefix: string;
  soundEnabled: boolean;
  displayWelcomeText: string;
  autoCallNext: boolean;
}

type LocTab = 'locations' | 'facilities' | 'closed' | 'queueCfg' | 'qr' | 'static' | 'branding';

const EMPTY_LOC: Omit<LocationItem, 'id'> = { code: '', name: '', locationType: 'CLINIC', city: '', phone: '', status: 'ACTIVE' };

export const LocationsView: React.FC<LocationsViewProps> = ({ locations, liveConnected, clinicBranding, onBrandingUpdated, onCreate, onUpdate, onDelete }) => {
  const [tab, setTab] = useState<LocTab>('locations');
  const [brandingForm, setBrandingForm] = useState<ClinicBranding>(clinicBranding ?? DEFAULT_BRANDING);
  const [brandingSaved, setBrandingSaved] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LocationItem | null>(null);
  const [form, setForm] = useState(EMPTY_LOC);

  const [facilities, setFacilities] = useState<FacilityRow[]>([
    { id: 'fac-1', locationId: locations[0]?.id ?? '', locationName: locations[0]?.name ?? 'Pusat', name: 'Poli Konsultasi 1', facilityType: 'ROOM', capacity: 1, unitLabel: 'Ruang', status: 'ACTIVE' },
  ]);
  const [facModal, setFacModal] = useState(false);
  const [facForm, setFacForm] = useState({ locationId: locations[0]?.id ?? '', name: '', facilityType: 'ROOM', capacity: 1, unitLabel: 'Slot' });

  const [closedDates, setClosedDates] = useState<ClosedDateRow[]>([]);
  const [closedModal, setClosedModal] = useState(false);
  const [closedForm, setClosedForm] = useState({ locationId: locations[0]?.id ?? '', title: '', startAt: '', endAt: '', reason: '' });

  const [staticRows, setStaticRows] = useState<StaticDataRow[]>([]);
  const [staticModal, setStaticModal] = useState(false);
  const [staticForm, setStaticForm] = useState({ moduleKey: 'LOCATION', itemType: 'FACILITY_UNIT', name: '', description: '' });

  const [qrLocationId, setQrLocationId] = useState(locations[0]?.id ?? '');
  const [qrPayload, setQrPayload] = useState<{ qrToken: string; expiresAt: string } | null>(null);
  const [queueConfigs, setQueueConfigs] = useState<QueueConfigRow[]>([]);
  const [qCfgForm, setQCfgForm] = useState({ locationId: locations[0]?.id ?? '', queuePrefix: 'A', soundEnabled: true, displayWelcomeText: 'Selamat Datang di Klinik Assya', autoCallNext: false });

  const loadSubmodules = async (listsOnly = false) => {
    if (!liveConnected) return;
    const [facs, cds, st, qcfgs] = await Promise.all([
      api.get<FacilityRow[]>('/facilities'),
      api.get<ClosedDateRow[]>('/closed-dates'),
      api.get<StaticDataRow[]>('/static-data'),
      api.get<QueueConfigRow[]>('/queue/configs'),
    ]);
    setFacilities(facs);
    setClosedDates(cds);
    setStaticRows(st);
    setQueueConfigs(qcfgs);
    if (!listsOnly && qcfgs[0]) {
      setQCfgForm({
        locationId: qcfgs[0].locationId,
        queuePrefix: qcfgs[0].queuePrefix,
        soundEnabled: qcfgs[0].soundEnabled,
        displayWelcomeText: qcfgs[0].displayWelcomeText,
        autoCallNext: qcfgs[0].autoCallNext,
      });
    }
  };

  useEffect(() => {
    void loadSubmodules();
  }, [liveConnected]);

  useRealtimePoll(() => loadSubmodules(true), 20000, liveConnected);

  useEffect(() => {
    if (clinicBranding) setBrandingForm(clinicBranding);
  }, [clinicBranding]);

  const filteredLocs = locations.filter((l) => l.name.toLowerCase().includes(search.toLowerCase()) || l.code.toLowerCase().includes(search.toLowerCase()));

  const handleSaveLoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editing) await onUpdate(editing.id, form);
    else await onCreate(form);
    setModalOpen(false);
  };

  const handleSaveFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveConnected) {
      await api.post('/facilities', facForm);
      await loadSubmodules();
    } else {
      setFacilities((prev) => [...prev, { ...facForm, id: `fac-${Date.now()}`, locationName: locations.find((l) => l.id === facForm.locationId)?.name ?? '-', status: 'ACTIVE' }]);
    }
    setFacModal(false);
  };

  const handleDeleteFacility = async (id: string) => {
    if (liveConnected) {
      await api.delete(`/facilities/${id}`);
      await loadSubmodules();
    } else {
      setFacilities((prev) => prev.filter((f) => f.id !== id));
    }
  };

  const handleSaveClosed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveConnected) {
      await api.post('/closed-dates', closedForm);
      await loadSubmodules();
    } else {
      setClosedDates((prev) => [...prev, { id: `cd-${Date.now()}`, locationName: locations.find((l) => l.id === closedForm.locationId)?.name ?? 'Semua', title: closedForm.title, startAt: closedForm.startAt, endAt: closedForm.endAt, reason: closedForm.reason }]);
    }
    setClosedModal(false);
  };

  const handleSaveStatic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveConnected) {
      await api.post('/static-data', staticForm);
      await loadSubmodules();
    } else {
      setStaticRows((prev) => [...prev, { ...staticForm, id: `st-${Date.now()}` }]);
    }
    setStaticModal(false);
  };

  const handleGenerateQr = async () => {
    if (liveConnected) {
      const res = await api.get<{ qrToken: string; expiresAt: string }>(`/timesheets/qr-token?locationId=${qrLocationId}`);
      setQrPayload(res);
    } else {
      setQrPayload({ qrToken: btoa(JSON.stringify({ lid: qrLocationId, exp: Date.now() + 300000 })), expiresAt: new Date(Date.now() + 300000).toISOString() });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Lokasi, Fasilitas &amp; Operasional Cabang</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Kelola cabang klinik, kapasitas fasilitas/kandang, tanggal tutup, kios QR absensi, dan data statis.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
          {([
            ['locations', 'Daftar Lokasi', <Building2 className="h-3.5 w-3.5" />],
            ['facilities', 'Fasilitas', <Plus className="h-3.5 w-3.5" />],
            ['closed', 'Tanggal Tutup', <CalendarOff className="h-3.5 w-3.5" />],
            ['queueCfg', 'Konfigurasi Antrean', <Sliders className="h-3.5 w-3.5" />],
            ['qr', 'QR Timesheet', <QrCode className="h-3.5 w-3.5" />],
            ['static', 'Data Statis', <Database className="h-3.5 w-3.5" />],
            ['branding', 'Branding & Kop Klinik', <Image className="h-3.5 w-3.5" />],
          ] as Array<[LocTab, string, React.ReactNode]>).map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={tab === key ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}
            >
              {icon} {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'locations' && (
        <div className="space-y-4">
          <KrelosesToolbar
            search={search}
            onSearchChange={setSearch}
            createLabel="Lokasi Baru"
            onCreate={() => { setEditing(null); setForm(EMPTY_LOC); setModalOpen(true); }}
            onExportCsv={() => exportRowsToCsv('lokasi.csv', ['Kode', 'Nama', 'Tipe', 'Kota', 'Telepon', 'Status'], filteredLocs.map((l) => [l.code, l.name, l.locationType, l.city, l.phone, l.status]))}
          />
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Kode</th><th className="px-4 py-3">Nama Cabang</th><th className="px-4 py-3">Tipe</th><th className="px-4 py-3">Kota</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {filteredLocs.map((loc) => (
                  <tr key={loc.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 tabular-nums text-xs font-semibold text-teal-700">{loc.code}</td>
                    <td className="px-4 py-3 font-semibold">{loc.name}</td>
                    <td className="px-4 py-3 text-xs">{loc.locationType}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{loc.city || '-'}</td>
                    <td className="px-4 py-3"><StatusPill status={loc.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button type="button" onClick={() => { setEditing(loc); setForm({ code: loc.code, name: loc.name, locationType: loc.locationType, city: loc.city ?? '', phone: loc.phone ?? '', status: loc.status }); setModalOpen(true); }} className="rounded-lg border p-1.5 text-slate-600 hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => void onDelete(loc.id)} className="rounded-lg border p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'facilities' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => { setFacForm({ locationId: locations[0]?.id ?? '', name: '', facilityType: 'ROOM', capacity: 1, unitLabel: 'Slot' }); setFacModal(true); }} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"><Plus className="h-4 w-4" /> Tambah Fasilitas</button>
          </div>
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Nama Fasilitas</th><th className="px-4 py-3">Lokasi</th><th className="px-4 py-3">Tipe</th><th className="px-4 py-3 text-right">Kapasitas</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {facilities.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-3 font-semibold">{f.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{f.locationName}</td>
                    <td className="px-4 py-3 text-xs">{f.facilityType}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs font-semibold">{f.capacity} {f.unitLabel}</td>
                    <td className="px-4 py-3"><StatusPill status={f.status} /></td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={() => void handleDeleteFacility(f.id)} className="rounded-lg border p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'closed' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => { setClosedForm({ locationId: locations[0]?.id ?? '', title: '', startAt: '', endAt: '', reason: '' }); setClosedModal(true); }} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"><Plus className="h-4 w-4" /> Tambah Tanggal Tutup</button>
          </div>
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Judul Penutupan</th><th className="px-4 py-3">Lokasi</th><th className="px-4 py-3">Mulai</th><th className="px-4 py-3">Selesai</th><th className="px-4 py-3">Alasan</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {closedDates.map((cd) => (
                  <tr key={cd.id}>
                    <td className="px-4 py-3 font-semibold">{cd.title}</td>
                    <td className="px-4 py-3 text-xs">{cd.locationName}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{cd.startAt}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{cd.endAt}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{cd.reason || '-'}</td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/closed-dates/${cd.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
                {closedDates.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">Belum ada tanggal tutup terjadwal.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'queueCfg' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-7" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Cabang</th><th className="px-4 py-3">Prefix</th><th className="px-4 py-3">Teks TV Antrean</th><th className="px-4 py-3">Suara / Auto-Call</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {queueConfigs.map((qc) => (
                  <tr
                    key={qc.locationId}
                    onClick={() => setQCfgForm({ locationId: qc.locationId, queuePrefix: qc.queuePrefix, soundEnabled: qc.soundEnabled, displayWelcomeText: qc.displayWelcomeText, autoCallNext: qc.autoCallNext })}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-semibold">{qc.locationName}</td>
                    <td className="px-4 py-3 font-mono font-bold text-teal-700">{qc.queuePrefix}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{qc.displayWelcomeText}</td>
                    <td className="px-4 py-3 text-xs">{qc.soundEnabled ? 'Suara ON' : 'Hening'} • {qc.autoCallNext ? 'Auto-Call' : 'Manual'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              await api.put('/queue/configs', { ...qCfgForm, locationId: qCfgForm.locationId || locations[0]?.id });
              await loadSubmodules();
            }}
            className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-5"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <h2 className="font-bold text-sm">Pengaturan Antrean Cabang</h2>
            <select value={qCfgForm.locationId || locations[0]?.id} onChange={(e) => setQCfgForm({ ...qCfgForm, locationId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <input required maxLength={10} placeholder="Prefix Nomor Poli (mis. A / B)" value={qCfgForm.queuePrefix} onChange={(e) => setQCfgForm({ ...qCfgForm, queuePrefix: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm font-mono uppercase" />
            <input placeholder="Teks Sambutan Layar TV" value={qCfgForm.displayWelcomeText} onChange={(e) => setQCfgForm({ ...qCfgForm, displayWelcomeText: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={qCfgForm.soundEnabled} onChange={(e) => setQCfgForm({ ...qCfgForm, soundEnabled: e.target.checked })} /> Aktifkan Bel / Suara Panggilan</label>
            <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={qCfgForm.autoCallNext} onChange={(e) => setQCfgForm({ ...qCfgForm, autoCallNext: e.target.checked })} /> Auto-Call Antrean Berikutnya</label>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Konfigurasi Antrean</button>
          </form>
        </div>
      )}

      {tab === 'qr' && (
        <div className="rounded-2xl border bg-white p-6 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
          <h2 className="text-base font-bold">Kios QR Timesheet (Token HMAC Dinamis 5 Menit)</h2>
          <div className="flex flex-wrap items-center gap-3">
            <select value={qrLocationId} onChange={(e) => setQrLocationId(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <button type="button" onClick={() => void handleGenerateQr()} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">
              <QrCode className="h-4 w-4" /> Terbitkan Token QR Baru
            </button>
          </div>
          {qrPayload && (
            <div className="rounded-xl border bg-slate-50 p-4 space-y-1">
              <div className="text-xs font-semibold text-teal-700">Token Aktif (Berlaku s/d {new Date(qrPayload.expiresAt).toLocaleTimeString('id-ID')}):</div>
              <div className="break-all font-mono text-xs text-slate-700">{qrPayload.qrToken}</div>
            </div>
          )}
        </div>
      )}

      {tab === 'static' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setStaticModal(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"><Plus className="h-4 w-4" /> Tambah Opsi Statis</button>
          </div>
          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Modul</th><th className="px-4 py-3">Tipe Dropdown</th><th className="px-4 py-3">Nama Opsi</th><th className="px-4 py-3">Deskripsi</th><th className="px-4 py-3 text-right">Hapus</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {staticRows.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 text-xs font-bold text-teal-700">{s.moduleKey}</td>
                    <td className="px-4 py-3 text-xs font-mono">{s.itemType}</td>
                    <td className="px-4 py-3 font-semibold">{s.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{s.description || '-'}</td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/static-data/${s.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'branding' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBrandingSaved(null);
            if (!liveConnected) return;
            const saved = await api.updateClinicBranding(brandingForm);
            setBrandingForm(saved);
            if (onBrandingUpdated) onBrandingUpdated(saved);
            setBrandingSaved('Branding & kop cetakan klinik berhasil disimpan.');
          }}
          className="max-w-2xl space-y-4 rounded-2xl border bg-white p-6 text-xs"
          style={{ borderColor: 'var(--border-default)' }}
        >
          <div>
            <h2 className="text-base font-bold text-slate-900">Branding Logo &amp; Kop Cetakan Klinik</h2>
            <p className="text-slate-500">Tampil pada header aplikasi serta cetakan Kwitansi POS, Lembar Resep, Etiket Obat, dan Surat Persetujuan.</p>
          </div>
          {brandingSaved && <div className="rounded-xl bg-emerald-50 px-3 py-2 font-semibold text-emerald-700">{brandingSaved}</div>}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-slate-50 p-3">
            {brandingForm.logoUrl ? (
              <img src={brandingForm.logoUrl} alt="Logo Klinik" className="h-14 w-14 rounded-xl border bg-white object-contain p-1" />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-teal-700 text-lg font-bold text-white">{brandingForm.clinicName.charAt(0) || 'A'}</div>
            )}
            <div className="flex-1 space-y-1.5">
              <div className="font-semibold text-slate-700">Unggah Logo Klinik (PNG / JPG / SVG / WEBP)</div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100">
                  <Upload className="h-3.5 w-3.5" /> {uploadingLogo ? 'Mengunggah...' : 'Pilih File Logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file || !liveConnected) return;
                      setUploadingLogo(true);
                      try {
                        const fd = new FormData();
                        fd.append('file', file);
                        const up = await api.upload<{ url: string }>('/uploads', fd);
                        setBrandingForm((prev) => ({ ...prev, logoUrl: up.url }));
                      } finally {
                        setUploadingLogo(false);
                      }
                    }}
                  />
                </label>
                {brandingForm.logoUrl && (
                  <button type="button" onClick={() => setBrandingForm({ ...brandingForm, logoUrl: null })} className="rounded-lg border px-2.5 py-1.5 text-rose-600 hover:bg-rose-50">Hapus Logo</button>
                )}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><label className="font-semibold text-slate-600">Nama Klinik *</label><input required value={brandingForm.clinicName} onChange={(e) => setBrandingForm({ ...brandingForm, clinicName: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
            <div><label className="font-semibold text-slate-600">Subjudul / Tagline</label><input value={brandingForm.tagline} onChange={(e) => setBrandingForm({ ...brandingForm, tagline: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
            <div><label className="font-semibold text-slate-600">Telepon Resmi</label><input value={brandingForm.phone} onChange={(e) => setBrandingForm({ ...brandingForm, phone: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
            <div><label className="font-semibold text-slate-600">Email Resmi</label><input type="email" value={brandingForm.email} onChange={(e) => setBrandingForm({ ...brandingForm, email: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
            <div className="sm:col-span-2"><label className="font-semibold text-slate-600">Alamat Lengkap Kop</label><input value={brandingForm.addressLine} onChange={(e) => setBrandingForm({ ...brandingForm, addressLine: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
            <div className="sm:col-span-2"><label className="font-semibold text-slate-600">Catatan Kaki Kwitansi / Resep</label><input value={brandingForm.receiptFooter} onChange={(e) => setBrandingForm({ ...brandingForm, receiptFooter: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
          </div>
          <button type="submit" className="rounded-xl bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800">Simpan Branding Klinik</button>
        </form>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveLoc} className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">{editing ? 'Edit Lokasi' : 'Tambah Lokasi'}</h2><button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-3 text-sm">
              <input required placeholder="Kode (KLN-01)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <input required placeholder="Nama Cabang" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <select value={form.locationType} onChange={(e) => setForm({ ...form, locationType: e.target.value as LocationItem['locationType'] })} className="w-full rounded-xl border px-3 py-2">
                <option value="CLINIC">CLINIC</option><option value="BRANCH">BRANCH</option><option value="MOBILE_OFFSITE">MOBILE_OFFSITE</option><option value="WAREHOUSE">WAREHOUSE</option>
              </select>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input placeholder="Kota" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
                <input placeholder="Telepon" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              </div>
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan</button></div>
          </form>
        </div>
      )}

      {facModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveFacility} className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Tambah Fasilitas</h2><button type="button" onClick={() => setFacModal(false)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-3 text-sm">
              <select value={facForm.locationId} onChange={(e) => setFacForm({ ...facForm, locationId: e.target.value })} className="w-full rounded-xl border px-3 py-2">
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <input required placeholder="Nama Fasilitas / Kandang / Alat" value={facForm.name} onChange={(e) => setFacForm({ ...facForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <select value={facForm.facilityType} onChange={(e) => setFacForm({ ...facForm, facilityType: e.target.value })} className="w-full rounded-xl border px-3 py-2">
                <option value="ROOM">ROOM</option><option value="INPATIENT_CAGE">INPATIENT_CAGE</option><option value="OPERATING_THEATER">OPERATING_THEATER</option><option value="EQUIPMENT">EQUIPMENT</option><option value="GROOMING_STATION">GROOMING_STATION</option>
              </select>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input type="number" min={1} required value={facForm.capacity} onChange={(e) => setFacForm({ ...facForm, capacity: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2" />
                <input placeholder="Unit (Slot/Kandang)" value={facForm.unitLabel} onChange={(e) => setFacForm({ ...facForm, unitLabel: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              </div>
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setFacModal(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan</button></div>
          </form>
        </div>
      )}

      {closedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveClosed} className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Tambah Tanggal Tutup</h2><button type="button" onClick={() => setClosedModal(false)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-3 text-sm">
              <select value={closedForm.locationId} onChange={(e) => setClosedForm({ ...closedForm, locationId: e.target.value })} className="w-full rounded-xl border px-3 py-2">
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <input required placeholder="Judul (Mis. Libur Nasional)" value={closedForm.title} onChange={(e) => setClosedForm({ ...closedForm, title: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <input type="datetime-local" required value={closedForm.startAt} onChange={(e) => setClosedForm({ ...closedForm, startAt: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <input type="datetime-local" required value={closedForm.endAt} onChange={(e) => setClosedForm({ ...closedForm, endAt: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <input placeholder="Alasan" value={closedForm.reason} onChange={(e) => setClosedForm({ ...closedForm, reason: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setClosedModal(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan</button></div>
          </form>
        </div>
      )}

      {staticModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveStatic} className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Tambah Data Statis Dropdown</h2><button type="button" onClick={() => setStaticModal(false)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-3 text-sm">
              <select value={staticForm.moduleKey} onChange={(e) => setStaticForm({ ...staticForm, moduleKey: e.target.value })} className="w-full rounded-xl border px-3 py-2">
                {['LOCATION', 'SERVICE', 'PRODUCT', 'PROMOTION', 'CLIENT', 'STAFF', 'FINANCE'].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <input required placeholder="Tipe (mis. CANCELLATION_REASON)" value={staticForm.itemType} onChange={(e) => setStaticForm({ ...staticForm, itemType: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <input required placeholder="Nama Pilihan" value={staticForm.name} onChange={(e) => setStaticForm({ ...staticForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <input placeholder="Deskripsi" value={staticForm.description} onChange={(e) => setStaticForm({ ...staticForm, description: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setStaticModal(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
