import React, { useEffect, useState } from 'react';
import { Download, Globe, HeartPulse, Plus, RefreshCw, Trash2, UploadCloud } from 'lucide-react';
import type { CustomerItem, LocationItem } from '../types/erp';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';

interface IntegrationsViewProps {
  locations: LocationItem[];
  customers: CustomerItem[];
  liveConnected: boolean;
  onRefresh?: () => Promise<void>;
}

interface SweetpewRow { id: string; store_name: string; location_name: string | null; status: string; progress_percent: number; web_url: string | null; }
interface BulkImportErrorRow { id: string; row_number: number; error_message: string; }
interface BulkImportJobRow { id: string; moduleKey: string; sourceFilename: string; totalRows: number; importedCount: number; rejectedCount: number; status: string; submittedAt: string; errors: BulkImportErrorRow[]; }
interface SatusehatLogRow { id: string; resource_type: string; local_entity_id: string; ihs_resource_id: string | null; status: string; error_detail?: string | null; synced_at: string | null; }
interface SatusehatConfigState { environment: 'SIMULATION' | 'STAGING' | 'PRODUCTION'; organizationId: string; authBaseUrl: string; fhirBaseUrl: string; isActive: boolean; hasCredentials: boolean; }

export const IntegrationsView: React.FC<IntegrationsViewProps> = ({ locations, customers, liveConnected, onRefresh }) => {
  const [stores, setStores] = useState<SweetpewRow[]>([]);
  const [storeName, setStoreName] = useState('');
  const [webUrl, setWebUrl] = useState('https://sweetpew.example.id/assya');
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');

  const [importJobs, setImportJobs] = useState<BulkImportJobRow[]>([]);
  const [importModule, setImportModule] = useState<'SERVICE' | 'PRODUCT' | 'CUSTOMER'>('SERVICE');
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const [shLogs, setShLogs] = useState<SatusehatLogRow[]>([]);
  const [shSubAccountId, setShSubAccountId] = useState(() => customers[0]?.subAccounts[0]?.id ?? '');
  const [shResourceType, setShResourceType] = useState<'PATIENT' | 'PRACTITIONER' | 'ENCOUNTER' | 'CONDITION'>('PATIENT');
  const [shConfig, setShConfig] = useState<SatusehatConfigState>({
    environment: 'SIMULATION',
    organizationId: '',
    authBaseUrl: 'https://api-satusehat-stg.dto.kemkes.go.id/oauth2/v1',
    fhirBaseUrl: 'https://api-satusehat-stg.dto.kemkes.go.id/fhir-r4/v1',
    isActive: false,
    hasCredentials: false,
  });
  const [shClientId, setShClientId] = useState('');
  const [shClientSecret, setShClientSecret] = useState('');
  const [shNotice, setShNotice] = useState<string | null>(null);

  const allSubAccounts = customers.flatMap((c) => c.subAccounts.map((sa) => ({ id: sa.id, label: `${sa.name} (${c.fullName})`, ihs: sa.satusehatIhsId })));

  const loadAll = async () => {
    if (!liveConnected) return;
    const [rows, jobs, logs, cfg] = await Promise.all([
      api.get<SweetpewRow[]>('/integrations/sweetpew'),
      api.get<BulkImportJobRow[]>('/bulk-imports'),
      api.get<SatusehatLogRow[]>('/integrations/satusehat'),
      api.get<SatusehatConfigState>('/integrations/satusehat/config'),
    ]);
    setStores(rows);
    setImportJobs(jobs);
    setShLogs(logs);
    setShConfig(cfg);
  };

  useEffect(() => {
    void loadAll();
  }, [liveConnected]);

  const handleBulkUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvFile || !liveConnected) return;
    const fd = new FormData();
    fd.append('moduleKey', importModule);
    fd.append('file', csvFile);
    const res = await api.upload<{ totalRows: number; importedCount: number; rejectedCount: number; status: string }>('/bulk-imports', fd);
    setImportFeedback(`Impor ${res.status}: ${res.importedCount}/${res.totalRows} baris masuk, ${res.rejectedCount} ditolak.`);
    setCsvFile(null);
    await loadAll();
    if (onRefresh) await onRefresh();
  };

  const handleSatusehatSync = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = shSubAccountId || allSubAccounts[0]?.id;
    if (!targetId || !liveConnected) return;
    setShNotice(null);
    try {
      const res = await api.post<{ ihsResourceId: string; mode?: string }>('/integrations/satusehat/sync', { subAccountId: targetId, resourceType: shResourceType });
      setShNotice(`Sync berhasil (${res.mode || 'LIVE'}): ${res.ihsResourceId}`);
    } catch (err) {
      setShNotice(err instanceof Error ? err.message : 'Sync SATUSEHAT gagal');
    }
    await loadAll();
    if (onRefresh) await onRefresh();
  };

  const handleSaveSatusehatConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveConnected) return;
    await api.put('/integrations/satusehat/config', {
      environment: shConfig.environment,
      organizationId: shConfig.organizationId,
      authBaseUrl: shConfig.authBaseUrl,
      fhirBaseUrl: shConfig.fhirBaseUrl,
      clientId: shClientId || null,
      clientSecret: shClientSecret || null,
      isActive: shConfig.isActive,
    });
    setShClientId('');
    setShClientSecret('');
    setShNotice('Konfigurasi OAuth2 SATUSEHAT tersimpan.');
    await loadAll();
  };

  const downloadCsvSample = () => {
    const samples: Record<'SERVICE' | 'PRODUCT' | 'CUSTOMER', { file: string; content: string }> = {
      SERVICE: {
        file: 'template_servis.csv',
        content: 'code,name,service_type,duration_minutes,base_price\nSVC-VAK01,Vaksinasi Kucing Tahunan,SERVICE,30,220000\n',
      },
      PRODUCT: {
        file: 'template_produk.csv',
        content: 'sku,name,unit_name,sell_price,cost_price\nOBT-VIT-01,Vitamin Bulu Kucing,Botol,95000,60000\n',
      },
      CUSTOMER: {
        file: 'template_klien.csv',
        content: 'first_name,last_name\nBudi,Santoso\n',
      },
    };
    const s = samples[importModule];
    const blob = new Blob([s.content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = s.file;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Sweetpew, Booking Online, SATUSEHAT &amp; Impor Massal</h1>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Kelola portal booking online publik, koneksi Sweetpew, kredensial SATUSEHAT FHIR OAuth2, dan impor massal.</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-emerald-50/70 px-5 py-4" style={{ borderColor: 'var(--border-default)' }}>
        <div>
          <div className="text-sm font-bold text-emerald-950">Portal Booking Online Publik (Tanpa Login)</div>
          <div className="text-xs text-emerald-800">Bagikan URL ini ke pasien agar booking masuk otomatis ke tab <strong>Antrean Pasien -&gt; Online</strong>: <code className="rounded bg-white px-2 py-0.5 font-mono">#/Booking/assya-clinic</code></div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/#/Booking/assya-clinic`); setShNotice('Tautan portal booking disalin ke clipboard.'); }}
            className="rounded-xl border border-emerald-700 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800"
          >
            Salin Tautan
          </button>
          <a href="#/Booking/assya-clinic" className="rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white">Buka Portal</a>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
          <div className="border-b px-4 py-3 font-bold text-sm flex items-center gap-2" style={{ borderColor: 'var(--border-default)' }}>
            <Globe className="h-4 w-4 text-teal-700" /> Sweetpew Storefront Connections
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
              <tr><th className="px-4 py-3">Toko</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Progres</th><th className="px-4 py-3">Tautan Halaman Web</th><th className="px-4 py-3 text-right">Aksi</th></tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
              {stores.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-semibold">{s.store_name}</td>
                  <td className="px-4 py-3"><StatusPill status={s.status === 'CONNECTED' ? 'ACTIVE' : 'PENDING'} customLabel={s.status} /></td>
                  <td className="px-4 py-3 tabular-nums text-xs font-bold">{s.progress_percent}%</td>
                  <td className="px-4 py-3 text-xs text-blue-600">{s.web_url || '-'}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/integrations/sweetpew/${s.id}`); await loadAll(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (liveConnected) {
              await api.post('/integrations/sweetpew', { storeName, webUrl, locationId: locationId || locations[0]?.id });
              await loadAll();
              setStoreName('');
            }
          }}
          className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4"
          style={{ borderColor: 'var(--border-default)' }}
        >
          <h2 className="font-bold text-sm flex items-center gap-1.5"><Plus className="h-4 w-4 text-teal-700" /> Hubungkan Toko Sweetpew</h2>
          <input required placeholder="Nama Toko" value={storeName} onChange={(e) => setStoreName(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
          <select value={locationId || locations[0]?.id} onChange={(e) => setLocationId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <input placeholder="URL Storefront" value={webUrl} onChange={(e) => setWebUrl(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
          <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Koneksi</button>
        </form>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border bg-white p-5 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm"><HeartPulse className="h-4 w-4 text-emerald-700" /> Sinkronisasi SATUSEHAT FHIR</div>
            <StatusPill status={shConfig.isActive && shConfig.environment !== 'SIMULATION' ? 'ACTIVE' : 'PENDING'} customLabel={shConfig.environment} />
          </div>
          {shNotice && <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{shNotice}</div>}
          <form onSubmit={handleSaveSatusehatConfig} className="space-y-2 rounded-xl border bg-slate-50/70 p-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
            <div className="font-bold text-slate-700">Konfigurasi OAuth2 SATUSEHAT Kemenkes</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select value={shConfig.environment} onChange={(e) => setShConfig({ ...shConfig, environment: e.target.value as SatusehatConfigState['environment'] })} className="rounded-lg border bg-white px-2.5 py-1.5">
                <option value="SIMULATION">SIMULATION (Sandbox Lokal)</option>
                <option value="STAGING">STAGING (api-satusehat-stg)</option>
                <option value="PRODUCTION">PRODUCTION (api-satusehat)</option>
              </select>
              <input placeholder="Organization ID" value={shConfig.organizationId} onChange={(e) => setShConfig({ ...shConfig, organizationId: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5" />
              <input placeholder="Client ID (isi untuk ubah)" value={shClientId} onChange={(e) => setShClientId(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5" />
              <input type="password" placeholder="Client Secret (isi untuk ubah)" value={shClientSecret} onChange={(e) => setShClientSecret(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                <input type="checkbox" checked={shConfig.isActive} onChange={(e) => setShConfig({ ...shConfig, isActive: e.target.checked })} />
                Aktifkan Live OAuth2 + FHIR ({shConfig.hasCredentials ? 'Kredensial tersimpan' : 'Belum ada kredensial'})
              </label>
              <button type="submit" className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-white">Simpan Konfigurasi</button>
            </div>
          </form>
          <form onSubmit={handleSatusehatSync} className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
            <select value={shSubAccountId || allSubAccounts[0]?.id} onChange={(e) => setShSubAccountId(e.target.value)} className="rounded-xl border px-3 py-2 sm:col-span-2">
              {allSubAccounts.map((sa) => (
                <option key={sa.id} value={sa.id}>{sa.label} {sa.ihs ? `[${sa.ihs}]` : '(Belum Sync)'}</option>
              ))}
            </select>
            <select value={shResourceType} onChange={(e) => setShResourceType(e.target.value as 'PATIENT' | 'PRACTITIONER' | 'ENCOUNTER' | 'CONDITION')} className="rounded-xl border px-3 py-2">
              <option value="PATIENT">PATIENT</option>
              <option value="ENCOUNTER">ENCOUNTER</option>
              <option value="CONDITION">CONDITION</option>
              <option value="PRACTITIONER">PRACTITIONER</option>
            </select>
            <button type="submit" className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-2 font-semibold text-white">
              <RefreshCw className="h-3.5 w-3.5" /> Kirim &amp; Tetapkan IHS ID
            </button>
          </form>
          <div className="max-h-48 overflow-y-auto rounded-xl border" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-xs">
              <thead className="border-b uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-3 py-2">Resource</th><th className="px-3 py-2">IHS ID</th><th className="px-3 py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {shLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-semibold">{l.resource_type}</td>
                    <td className="px-3 py-2 tabular-nums text-teal-700">{l.ihs_resource_id || '-'}</td>
                    <td className="px-3 py-2">
                      <StatusPill status={l.status === 'SYNCED' ? 'ACTIVE' : 'PENDING'} customLabel={l.status} />
                      {l.error_detail && <div className="mt-0.5 text-[10px] text-slate-500">{l.error_detail}</div>}
                    </td>
                  </tr>
                ))}
                {shLogs.length === 0 && <tr><td colSpan={3} className="px-3 py-6 text-center text-slate-400">Belum ada riwayat sinkronisasi SATUSEHAT.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border bg-white p-5 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm"><UploadCloud className="h-4 w-4 text-blue-700" /> Impor Massal CSV (Servis / Produk / Klien)</div>
            <button type="button" onClick={downloadCsvSample} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Download className="h-3.5 w-3.5" /> Contoh CSV ({importModule})
            </button>
          </div>
          <form onSubmit={handleBulkUpload} className="space-y-2 text-xs">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select value={importModule} onChange={(e) => setImportModule(e.target.value as 'SERVICE' | 'PRODUCT' | 'CUSTOMER')} className="rounded-xl border px-3 py-2">
                <option value="SERVICE">Servis (kolom: code,name,base_price)</option>
                <option value="PRODUCT">Produk (kolom: sku,name,sell_price,cost_price)</option>
                <option value="CUSTOMER">Klien (kolom: first_name,last_name)</option>
              </select>
              <input type="file" accept=".csv,text/csv" required onChange={(e) => setCsvFile(e.target.files?.[0] ?? null)} className="rounded-xl border px-2 py-1.5" />
            </div>
            <button type="submit" className="w-full rounded-xl bg-blue-700 py-2 font-semibold text-white">Unggah &amp; Proses CSV</button>
            {importFeedback && <div className="rounded-xl bg-blue-50 px-3 py-2 font-semibold text-blue-800">{importFeedback}</div>}
          </form>
          <div className="max-h-48 overflow-y-auto space-y-2">
            {importJobs.map((j) => (
              <div key={j.id} className="rounded-xl border p-3 text-xs space-y-1" style={{ borderColor: 'var(--border-default)' }}>
                <div className="flex items-center justify-between font-bold">
                  <span>{j.sourceFilename} ({j.moduleKey})</span>
                  <StatusPill status={j.rejectedCount === 0 ? 'ACTIVE' : 'PENDING'} customLabel={`${j.importedCount}/${j.totalRows} OK`} />
                </div>
                {j.errors.length > 0 && (
                  <div className="rounded-lg bg-rose-50 p-2 text-[11px] text-rose-700">
                    {j.errors.map((err) => <div key={err.id}>Baris {err.row_number}: {err.error_message}</div>)}
                  </div>
                )}
              </div>
            ))}
            {importJobs.length === 0 && <div className="rounded-xl border border-dashed p-6 text-center text-xs text-slate-400">Belum ada histori impor CSV.</div>}
          </div>
        </div>
      </div>
    </div>
  );
};
