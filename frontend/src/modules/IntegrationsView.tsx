import React, { useEffect, useState } from 'react';
import { Cloud, Download, Globe, HeartPulse, Play, Plus, RefreshCw, Sparkles, Trash2, UploadCloud } from 'lucide-react';
import type { CustomerItem, LocationItem } from '../types/erp';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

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
interface MediaStorageConfigState { driver: 'PUBLIC_LOCAL' | 'S3_COMPATIBLE'; endpointUrl: string; region: string; bucketName: string; publicBaseUrl: string; pathPrefix: string; isActive: boolean; hasCredentials: boolean; }
interface AiFormatterConfigState { provider: 'GERAIKITA' | 'OPENAI_COMPATIBLE'; baseUrl: string; modelId: string; greetingText: string; closingText: string; isActive: boolean; hasApiKey: boolean; }
interface AiFormatterTestResult {
  usedAi: boolean;
  modelUsed: string | null;
  billingMode: string | null;
  formattedText: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  estimatedGp: number | null;
}

const GERAIKITA_PRESET_MODELS: Array<{ id: string; label: string }> = [
  { id: 'gemini-3.8-flash-token', label: 'Gemini 3.8 Flash — Per Token (Min 10 GP • Rekomendasi)' },
  { id: 'deepseek-v4-flash-token', label: 'DeepSeek V4 Flash — Per Token (Min 10 GP)' },
  { id: 'gpt-6-sol-token', label: 'GPT-6 Sol — Per Token (Min 10 GP)' },
  { id: 'gpt-6-luna-token', label: 'GPT-6 Luna — Per Token (Min 13 GP)' },
  { id: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash — Per Request Flat (20 GP)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — Per Request Flat (27 GP)' },
  { id: 'claude-sonnet-5', label: 'Claude Sonnet 5 — Per Request Flat (50 GP)' },
  { id: 'claude-sonnet-5-token', label: 'Claude Sonnet 5 — Per Token (Min 25 GP)' },
];

const SAMPLE_RAW_NOTE = 'Pemeriksaan : Suhu 38.5, bb 6.5 kg, Kondisi mata normal, kondisi telinga kotor sedikit berminyak, kondisi hidung lembab normal tidak ada ingus, kondisi mulut ada karang gigi dan radang gusi, tidak radang tenggorokan, kondidi paw dan kaki normal tidak ada luka, kantung kemih kecil normal. Bulu sedikit rontok, Ada spot jamur di badannya, kemerahan di sekitar telinga membaik, swab anus tidak ada pup menempel, kaki tidak ada yang bengkak';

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
  const [showSatusehat, setShowSatusehat] = useState(false);

  const [storageCfg, setStorageCfg] = useState<MediaStorageConfigState>({
    driver: 'PUBLIC_LOCAL',
    endpointUrl: '',
    region: 'auto',
    bucketName: '',
    publicBaseUrl: '',
    pathPrefix: 'assya-media',
    isActive: false,
    hasCredentials: false,
  });
  const [s3AccessKey, setS3AccessKey] = useState('');
  const [s3SecretKey, setS3SecretKey] = useState('');
  const [storageNotice, setStorageNotice] = useState<string | null>(null);

  const [aiCfg, setAiCfg] = useState<AiFormatterConfigState>({
    provider: 'GERAIKITA',
    baseUrl: 'https://ai.geraikita.com/v1',
    modelId: 'gemini-3.8-flash-token',
    greetingText: 'Halo pawrents,',
    closingText: 'Terima kasih atas perhatian dan kepercayaannya 🙏💙🐱✨',
    isActive: false,
    hasApiKey: false,
  });
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiNotice, setAiNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [aiModels, setAiModels] = useState<Array<{ id: string; billingMode: string }>>([]);
  const [aiTestModel, setAiTestModel] = useState('gemini-3.8-flash-token');
  const [aiTestNote, setAiTestNote] = useState(SAMPLE_RAW_NOTE);
  const [aiTestLoading, setAiTestLoading] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<AiFormatterTestResult | null>(null);

  const allSubAccounts = customers.flatMap((c) => c.subAccounts.map((sa) => ({ id: sa.id, label: `${sa.name} (${c.fullName})`, ihs: sa.satusehatIhsId })));

  const loadAll = async (listsOnly = false) => {
    if (!liveConnected) return;
    const [rows, jobs, logs, cfg, mCfg, aCfg] = await Promise.all([
      api.get<SweetpewRow[]>('/integrations/sweetpew'),
      api.get<BulkImportJobRow[]>('/bulk-imports'),
      api.get<SatusehatLogRow[]>('/integrations/satusehat'),
      listsOnly ? Promise.resolve(null) : api.get<SatusehatConfigState>('/integrations/satusehat/config'),
      listsOnly ? Promise.resolve(null) : api.get<MediaStorageConfigState>('/integrations/media-storage/config'),
      listsOnly ? Promise.resolve(null) : api.get<AiFormatterConfigState>('/integrations/ai-formatter/config'),
    ]);
    setStores(rows);
    setImportJobs(jobs);
    setShLogs(logs);
    if (cfg) setShConfig(cfg);
    if (mCfg) setStorageCfg(mCfg);
    if (aCfg) {
      setAiCfg(aCfg);
      setAiTestModel(aCfg.modelId || 'gemini-3.8-flash-token');
    }
  };

  useEffect(() => {
    void loadAll();
  }, [liveConnected]);

  useRealtimePoll(() => loadAll(true), 20000, liveConnected);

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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-emerald-50/70 px-5 py-4" style={{ borderColor: 'var(--border-default)' }}>
          <div>
            <div className="text-sm font-bold text-emerald-950">Portal Booking Online Publik</div>
            <div className="text-xs text-emerald-800">Masuk otomatis ke tab <strong>Antrean Pasien -&gt; Online</strong>: <code className="rounded bg-white px-2 py-0.5 font-mono">#/Booking/assya-clinic</code></div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/#/Booking/assya-clinic`); setShNotice('Tautan portal booking disalin.'); }} className="rounded-xl border border-emerald-700 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800">Salin</button>
            <a href="#/Booking/assya-clinic" className="rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white">Buka</a>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-teal-50/70 px-5 py-4" style={{ borderColor: 'var(--border-default)' }}>
          <div>
            <div className="text-sm font-bold text-teal-950">Portal Pemilik Hewan Mandiri (Buku Vaksin &amp; Rawat Inap)</div>
            <div className="text-xs text-teal-800">Pemilik melihat vaksin, hasil lab, rawat inap &amp; kwitansi: <code className="rounded bg-white px-2 py-0.5 font-mono">#/Portal/assya-clinic</code></div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/#/Portal/assya-clinic`); setShNotice('Tautan portal pemilik hewan disalin.'); }} className="rounded-xl border border-teal-700 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800">Salin</button>
            <a href="#/Portal/assya-clinic" className="rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white">Buka Portal</a>
          </div>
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
            <div className="flex items-center gap-2 font-bold text-sm"><Cloud className="h-4 w-4 text-teal-700" /> Penyimpanan Media Cloud (S3 / Cloudflare R2)</div>
            <StatusPill status={storageCfg.isActive && storageCfg.driver === 'S3_COMPATIBLE' ? 'ACTIVE' : 'PENDING'} customLabel={storageCfg.isActive && storageCfg.driver === 'S3_COMPATIBLE' ? 'S3 / R2 AKTIF' : 'DISK LOKAL'} />
          </div>
          <p className="text-xs text-slate-500">Alihkan penyimpanan foto pasien, logo, struk &amp; lampiran hasil lab/rontgen ke <strong>Cloudflare R2 / AWS S3</strong> agar kuota disk shared hosting tetap hemat.</p>
          {storageNotice && <div className="rounded-xl bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800">{storageNotice}</div>}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              await api.put('/integrations/media-storage/config', {
                ...storageCfg,
                endpointUrl: storageCfg.endpointUrl || null,
                publicBaseUrl: storageCfg.publicBaseUrl || null,
                accessKey: s3AccessKey || null,
                secretKey: s3SecretKey || null,
              });
              setS3AccessKey('');
              setS3SecretKey('');
              setStorageNotice('Konfigurasi penyimpanan media tersimpan.');
              await loadAll();
            }}
            className="space-y-2.5 text-xs"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select value={storageCfg.driver} onChange={(e) => setStorageCfg({ ...storageCfg, driver: e.target.value as MediaStorageConfigState['driver'] })} className="rounded-xl border px-3 py-2">
                <option value="PUBLIC_LOCAL">Disk Lokal Hosting (/storage/uploads)</option>
                <option value="S3_COMPATIBLE">Cloudflare R2 / AWS S3 Compatible</option>
              </select>
              <input placeholder="Nama Bucket (mis. assya-clinic-media)" value={storageCfg.bucketName} onChange={(e) => setStorageCfg({ ...storageCfg, bucketName: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input placeholder="Endpoint S3/R2 (https://<id>.r2.cloudflarestorage.com)" value={storageCfg.endpointUrl} onChange={(e) => setStorageCfg({ ...storageCfg, endpointUrl: e.target.value })} className="rounded-xl border px-3 py-2 sm:col-span-2" />
              <input placeholder="Public CDN URL (https://cdn.assyavetclinic.com)" value={storageCfg.publicBaseUrl} onChange={(e) => setStorageCfg({ ...storageCfg, publicBaseUrl: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input placeholder="Region (auto / ap-southeast-1)" value={storageCfg.region} onChange={(e) => setStorageCfg({ ...storageCfg, region: e.target.value })} className="rounded-xl border px-3 py-2" />
              <input placeholder="Access Key ID (isi untuk ubah)" value={s3AccessKey} onChange={(e) => setS3AccessKey(e.target.value)} className="rounded-xl border px-3 py-2" />
              <input type="password" placeholder="Secret Access Key (isi untuk ubah)" value={s3SecretKey} onChange={(e) => setS3SecretKey(e.target.value)} className="rounded-xl border px-3 py-2" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 font-semibold text-slate-700">
                <input type="checkbox" checked={storageCfg.isActive} onChange={(e) => setStorageCfg({ ...storageCfg, isActive: e.target.checked })} />
                Aktifkan Upload S3 / Cloudflare R2 ({storageCfg.hasCredentials ? 'Key tersimpan' : 'Belum ada key'})
              </label>
              <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">Simpan Storage</button>
            </div>
          </form>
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

      {/* AI REPORT FORMATTER (GERAIKITA AI) + A/B TESTER */}
      <div className="rounded-2xl border bg-white p-5 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Sparkles className="h-4 w-4 text-teal-700" /> AI Formatter Laporan Pawrents (Geraikita AI)
          </div>
          <StatusPill status={aiCfg.isActive && aiCfg.hasApiKey ? 'ACTIVE' : 'PENDING'} customLabel={aiCfg.isActive && aiCfg.hasApiKey ? `AKTIF (${aiCfg.modelId})` : 'BELUM AKTIF'} />
        </div>
        <p className="text-xs text-slate-500">
          Otomatis merapikan catatan singkat paramedis di menu Observasi Rawat Inap menjadi laporan terstruktur (Data Pemeriksaan, Pemeriksaan Fisik, Kondisi Kulit &amp; Bulu, Kondisi Umum) untuk Portal Pemilik dan WhatsApp.
        </p>
        {aiNotice && (
          <div className={`rounded-xl px-3 py-2 text-xs font-semibold ${aiNotice.kind === 'ok' ? 'bg-teal-50 text-teal-800' : 'bg-rose-50 text-rose-700'}`}>
            {aiNotice.text}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              setAiNotice(null);
              try {
                const saved = await api.put<AiFormatterConfigState>('/integrations/ai-formatter/config', {
                  provider: aiCfg.provider,
                  baseUrl: aiCfg.baseUrl,
                  modelId: aiCfg.modelId,
                  apiKey: aiApiKey.trim() || null,
                  greetingText: aiCfg.greetingText,
                  closingText: aiCfg.closingText,
                  isActive: aiCfg.isActive,
                });
                setAiCfg(saved);
                setAiTestModel(saved.modelId);
                setAiApiKey('');
                setAiNotice({ kind: 'ok', text: 'Konfigurasi Geraikita AI tersimpan & terenkripsi.' });
              } catch (err) {
                setAiNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi AI.' });
              }
            }}
            className="space-y-2.5 text-xs lg:col-span-6"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Provider Gateway</span>
                <select value={aiCfg.provider} onChange={(e) => setAiCfg({ ...aiCfg, provider: e.target.value as AiFormatterConfigState['provider'] })} className="w-full rounded-xl border px-3 py-2">
                  <option value="GERAIKITA">Geraikita AI (ai.geraikita.com)</option>
                  <option value="OPENAI_COMPATIBLE">OpenAI-Compatible Gateway</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Base URL API</span>
                <input required type="url" value={aiCfg.baseUrl} onChange={(e) => setAiCfg({ ...aiCfg, baseUrl: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-slate-600">API Key (`gk-...`) {aiCfg.hasApiKey ? '— sudah tersimpan (isi hanya jika ingin ganti)' : ''}</span>
                <input type="password" placeholder={aiCfg.hasApiKey ? '•••••••••••••••••••• (tersimpan)' : 'Tempel API Key gk-... dari dashboard Geraikita'} value={aiApiKey} onChange={(e) => setAiApiKey(e.target.value)} className="w-full rounded-xl border px-3 py-2" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-slate-600">Preset Model (Per Token vs Per Request)</span>
                <select
                  value={GERAIKITA_PRESET_MODELS.some((m) => m.id === aiCfg.modelId) ? aiCfg.modelId : '__CUSTOM__'}
                  onChange={(e) => {
                    if (e.target.value !== '__CUSTOM__') setAiCfg({ ...aiCfg, modelId: e.target.value });
                  }}
                  className="w-full rounded-xl border px-3 py-2"
                >
                  {GERAIKITA_PRESET_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                  <option value="__CUSTOM__">Model Kustom / Dari Allowlist Key...</option>
                </select>
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-slate-600">Model ID Aktif (ketik manual atau pilih hasil cek key)</span>
                <div className="flex gap-1.5">
                  <input required placeholder="mis. gemini-3.8-flash-token" value={aiCfg.modelId} onChange={(e) => setAiCfg({ ...aiCfg, modelId: e.target.value })} className="flex-1 rounded-xl border px-3 py-2 font-mono" />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!liveConnected) return;
                      setAiNotice(null);
                      try {
                        const list = await api.get<Array<{ id: string; billingMode: string }>>('/integrations/ai-formatter/models');
                        setAiModels(list);
                        setAiNotice({ kind: 'ok', text: `Ditemukan ${list.length} model aktif pada API Key Anda.` });
                      } catch (err) {
                        setAiNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal cek allowlist model.' });
                      }
                    }}
                    className="rounded-xl border px-3 py-2 font-semibold text-teal-800 hover:bg-teal-50 shrink-0"
                  >
                    Cek Model Key
                  </button>
                </div>
              </label>
              {aiModels.length > 0 && (
                <div className="sm:col-span-2 flex flex-wrap gap-1.5 rounded-xl bg-slate-50 p-2">
                  {aiModels.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setAiCfg({ ...aiCfg, modelId: m.id });
                        setAiTestModel(m.id);
                      }}
                      className={`rounded-lg border px-2 py-1 text-[10px] font-mono font-semibold ${aiCfg.modelId === m.id ? 'border-teal-700 bg-teal-700 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'}`}
                    >
                      {m.id} ({m.billingMode === 'PER_TOKEN' ? 'Token' : 'Req'})
                    </button>
                  ))}
                </div>
              )}
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Salam Pembuka</span>
                <input value={aiCfg.greetingText} onChange={(e) => setAiCfg({ ...aiCfg, greetingText: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Salam Penutup</span>
                <input value={aiCfg.closingText} onChange={(e) => setAiCfg({ ...aiCfg, closingText: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 font-semibold text-slate-700">
                <input type="checkbox" checked={aiCfg.isActive} onChange={(e) => setAiCfg({ ...aiCfg, isActive: e.target.checked })} />
                Aktifkan Auto-Format AI saat Simpan Laporan Harian
              </label>
              <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800">Simpan Konfigurasi AI</button>
            </div>
          </form>

          {/* A/B TEST PANEL */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs lg:col-span-6">
            <div className="font-bold text-slate-800 flex items-center justify-between gap-2">
              <span>Uji Coba A/B Format (Per Token vs Per Request)</span>
              <span className="font-normal text-[11px] text-slate-500">1 GP = Rp1</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={aiTestModel}
                onChange={(e) => setAiTestModel(e.target.value)}
                placeholder="Model uji (mis. gemini-3.8-flash-token atau deepseek-v4-flash)"
                className="flex-1 min-w-[180px] rounded-xl border bg-white px-3 py-1.5 font-mono"
              />
              <button
                type="button"
                disabled={aiTestLoading || !liveConnected}
                onClick={async () => {
                  setAiNotice(null);
                  setAiTestLoading(true);
                  try {
                    const res = await api.post<AiFormatterTestResult>('/integrations/ai-formatter/test', {
                      modelId: aiTestModel.trim() || aiCfg.modelId,
                      petName: 'Ming',
                      species: 'kucing',
                      serviceName: 'pemeriksaan grooming dan kontrol',
                      rawNote: aiTestNote,
                    });
                    setAiTestResult(res);
                  } catch (err) {
                    setAiNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Uji coba format AI gagal.' });
                  } finally {
                    setAiTestLoading(false);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-1.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> {aiTestLoading ? 'Memproses...' : 'Uji Format Sekarang'}
              </button>
            </div>
            <textarea rows={4} value={aiTestNote} onChange={(e) => setAiTestNote(e.target.value)} className="w-full rounded-xl border bg-white p-2.5 text-[11px]" />
            {aiTestResult && (
              <div className="space-y-2 rounded-xl border bg-white p-3">
                <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                  <span className="rounded bg-teal-50 px-2 py-0.5 text-teal-800">Model: {aiTestResult.modelUsed}</span>
                  <span className="rounded bg-sky-50 px-2 py-0.5 text-sky-800">Skema: {aiTestResult.billingMode}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">In: {aiTestResult.promptTokens} • Out: {aiTestResult.completionTokens} • Total: {aiTestResult.totalTokens} tok</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">{(aiTestResult.latencyMs / 1000).toFixed(2)} dtk</span>
                  {aiTestResult.estimatedGp !== null && (
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-900">Estimasi: {aiTestResult.estimatedGp} GP (Rp{aiTestResult.estimatedGp})</span>
                  )}
                </div>
                <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-800">{aiTestResult.formattedText}</pre>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* OPSIONAL SATUSEHAT (DISEMBUNYIKAN DEFAULT UNTUK KLINIK HEWAN) */}
      <div className="rounded-2xl border bg-white p-4" style={{ borderColor: 'var(--border-default)' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <HeartPulse className="h-4 w-4 text-slate-500" />
            Modul SATUSEHAT FHIR Kemenkes <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">Opsional — Khusus Fasyankes Manusia (Nonaktif untuk Klinik Hewan)</span>
          </div>
          <button type="button" onClick={() => setShowSatusehat((v) => !v)} className="rounded-lg border px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            {showSatusehat ? 'Sembunyikan' : 'Tampilkan Konfigurasi'}
          </button>
        </div>
        {showSatusehat && (
          <div className="mt-4 space-y-3 border-t pt-4 text-xs">
            {shNotice && <div className="rounded-xl bg-emerald-50 px-3 py-2 font-semibold text-emerald-800">{shNotice}</div>}
            <form onSubmit={handleSaveSatusehatConfig} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <select value={shConfig.environment} onChange={(e) => setShConfig({ ...shConfig, environment: e.target.value as SatusehatConfigState['environment'] })} className="rounded-lg border px-2.5 py-1.5">
                <option value="SIMULATION">SIMULATION</option><option value="STAGING">STAGING</option><option value="PRODUCTION">PRODUCTION</option>
              </select>
              <input placeholder="Organization ID" value={shConfig.organizationId} onChange={(e) => setShConfig({ ...shConfig, organizationId: e.target.value })} className="rounded-lg border px-2.5 py-1.5" />
              <input placeholder="Client ID" value={shClientId} onChange={(e) => setShClientId(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
              <input type="password" placeholder="Client Secret" value={shClientSecret} onChange={(e) => setShClientSecret(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
              <div className="sm:col-span-4 flex items-center justify-between">
                <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={shConfig.isActive} onChange={(e) => setShConfig({ ...shConfig, isActive: e.target.checked })} /> Aktifkan Live OAuth2</label>
                <button type="submit" className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-white">Simpan SATUSEHAT</button>
              </div>
            </form>
            <form onSubmit={handleSatusehatSync} className="flex flex-wrap gap-2">
              <select value={shSubAccountId || allSubAccounts[0]?.id} onChange={(e) => setShSubAccountId(e.target.value)} className="flex-1 rounded-lg border px-2.5 py-1.5">
                {allSubAccounts.map((sa) => <option key={sa.id} value={sa.id}>{sa.label}</option>)}
              </select>
              <select value={shResourceType} onChange={(e) => setShResourceType(e.target.value as 'PATIENT' | 'PRACTITIONER' | 'ENCOUNTER' | 'CONDITION')} className="rounded-lg border px-2.5 py-1.5">
                <option value="PATIENT">PATIENT</option><option value="ENCOUNTER">ENCOUNTER</option><option value="CONDITION">CONDITION</option><option value="PRACTITIONER">PRACTITIONER</option>
              </select>
              <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white"><RefreshCw className="h-3.5 w-3.5" /> Sync</button>
            </form>
            {shLogs.length > 0 && <div className="text-[11px] text-slate-500">Log terakhir: {shLogs[0].resource_type} • {shLogs[0].ihs_resource_id || '-'} ({shLogs[0].status})</div>}
          </div>
        )}
      </div>
    </div>
  );
};
