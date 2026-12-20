import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BedDouble,
  Calendar,
  CheckCircle2,
  Copy,
  KeyRound,
  PawPrint,
  Plus,
  ShieldAlert,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { emitRealtimeMutation } from '../utils/realtimeSync';

interface PublicSelfRegisterViewProps {
  slug: string;
  embedded?: boolean;
  onPortalAccessReady?: (portalPath: string) => void;
}

interface SelfRegMeta {
  publicSlug: string;
  requireApproval: boolean;
  tenantName: string;
  locationName: string | null;
  defaultLocationId: string | null;
  clinic: {
    name: string;
    logoUrl: string | null;
    tagline: string | null;
    phone: string | null;
    addressLine: string | null;
  };
  locations: Array<{ id: string; name: string; addressLine: string | null; city: string | null }>;
  portalPath: string;
  bookingPath: string;
}

interface PetDraft {
  name: string;
  species: string;
  breed: string;
  gender: 'UNKNOWN' | 'MALE' | 'FEMALE';
  dateOfBirth: string;
  colorMarkings: string;
  allergies: string;
  vaccineStatus: string;
  dewormedStatus: string;
  dietHabit: string;
  temperament: string;
}

interface DuplicateInfo {
  recordNumber: string;
  maskedName: string;
  petCount: number;
}

interface SubmitResult {
  id: string;
  status: 'APPROVED' | 'PENDING';
  customerId: string | null;
  linkedToExisting: boolean;
  recordNumber: string | null;
  portalPin: string | null;
  accessToken: string | null;
  pets: Array<{ id: string; name: string; species: string }>;
  whatsappDispatched: boolean;
  portalPath: string;
  bookingPath: string;
}

const emptyPet = (): PetDraft => ({
  name: '',
  species: 'Kucing',
  breed: '',
  gender: 'UNKNOWN',
  dateOfBirth: '',
  colorMarkings: '',
  allergies: '',
  vaccineStatus: '',
  dewormedStatus: '',
  dietHabit: '',
  temperament: '',
});

export const PublicSelfRegisterView: React.FC<PublicSelfRegisterViewProps> = ({
  slug,
  embedded = false,
  onPortalAccessReady,
}) => {
  const [meta, setMeta] = useState<SelfRegMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [locationId, setLocationId] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [streetLine, setStreetLine] = useState('');
  const [city, setCity] = useState('');
  const [portalPin, setPortalPin] = useState('');

  const [pets, setPets] = useState<PetDraft[]>([emptyPet()]);
  const [isPetHotelIntake, setIsPetHotelIntake] = useState(false);
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');

  const [duplicateInfo, setDuplicateInfo] = useState<DuplicateInfo | null>(null);
  const [duplicateAction, setDuplicateAction] = useState<'CHECK' | 'LINK_EXISTING' | 'SUBMIT_FOR_REVIEW'>('CHECK');
  const [verificationSecret, setVerificationSecret] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    fetch(`/api/v1/public/self-register/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.data) {
          throw new Error(json?.error?.message || 'Portal pendaftaran mandiri tidak ditemukan atau sedang nonaktif.');
        }
        const data = json.data as SelfRegMeta;
        setMeta(data);
        setLocationId(data.defaultLocationId || data.locations[0]?.id || '');
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Gagal memuat formulir pendaftaran.');
      })
      .finally(() => setLoading(false));
  }, [slug]);

  const checkDuplicatePhone = async (rawPhone: string) => {
    const clean = rawPhone.trim();
    if (clean.length < 8) {
      setDuplicateInfo(null);
      setDuplicateAction('CHECK');
      return;
    }
    try {
      const res = await fetch(`/api/v1/public/self-register/${encodeURIComponent(slug)}/check-phone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ phone: clean }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.data?.exists) {
        setDuplicateInfo({
          recordNumber: json.data.recordNumber,
          maskedName: json.data.maskedName,
          petCount: Number(json.data.petCount ?? 0),
        });
        if (duplicateAction === 'CHECK') {
          setDuplicateAction('LINK_EXISTING');
        }
      } else {
        setDuplicateInfo(null);
        setDuplicateAction('CHECK');
      }
    } catch {
      // Ignore silent pre-check failure
    }
  };

  const updatePet = (idx: number, patch: Partial<PetDraft>) => {
    setPets((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const validPets = pets.filter((p) => p.name.trim().length > 0);
    if (validPets.length === 0) {
      setSubmitError('Mohon isi minimal 1 data hewan peliharaan / pasien.');
      return;
    }
    if (duplicateInfo && duplicateAction === 'LINK_EXISTING' && !verificationSecret.trim()) {
      setSubmitError('Masukkan PIN Portal 6 digit atau Nomor Rekam Klien (ASSYA-...) untuk menghubungkan hewan ke profil lama, atau pilih "Ajukan ke Resepsionis".');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/public/self-register/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          locationId: locationId || null,
          firstName,
          lastName,
          phone,
          email: email || null,
          streetLine: streetLine || null,
          city: city || null,
          portalPin: portalPin.trim() || null,
          isPetHotelIntake,
          emergencyContactName: emergencyContactName || null,
          emergencyContactPhone: emergencyContactPhone || null,
          pets: validPets.map((p) => ({
            ...p,
            dateOfBirth: p.dateOfBirth || null,
            breed: p.breed || null,
            colorMarkings: p.colorMarkings || null,
            allergies: p.allergies || null,
            vaccineStatus: p.vaccineStatus || null,
            dewormedStatus: p.dewormedStatus || null,
            dietHabit: p.dietHabit || null,
            temperament: p.temperament || null,
          })),
          duplicateAction: duplicateInfo ? duplicateAction : 'CHECK',
          verificationSecret: verificationSecret.trim() || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json?.data?.existingCustomer) {
        setDuplicateInfo(json.data.existingCustomer as DuplicateInfo);
        setDuplicateAction('LINK_EXISTING');
        setSubmitError(json?.error?.message || 'Nomor HP sudah terdaftar di klinik.');
        return;
      }
      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message || 'Pendaftaran gagal dikirim.');
      }
      emitRealtimeMutation('public-self-reg');
      setResult(json.data as SubmitResult);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Terjadi kesalahan saat mengirim pendaftaran.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className={embedded ? 'p-4 text-center text-xs text-slate-500' : 'flex min-h-screen items-center justify-center p-6'} style={embedded ? undefined : { backgroundColor: 'var(--bg-canvas)' }}>
        <div className="rounded-2xl border bg-white px-6 py-4 text-sm font-semibold text-slate-600 shadow-sm">
          Memuat Formulir Pendaftaran Pasien Baru...
        </div>
      </div>
    );
  }

  if (loadError || !meta) {
    return (
      <div className={embedded ? 'p-4 text-center text-xs text-rose-700' : 'flex min-h-screen items-center justify-center p-6'} style={embedded ? undefined : { backgroundColor: 'var(--bg-canvas)' }}>
        <div className="max-w-md space-y-3 rounded-2xl border bg-white p-6 text-center shadow-sm">
          <div className="text-base font-bold text-rose-700">Portal Pendaftaran Tidak Aktif</div>
          <p className="text-xs text-slate-600">{loadError || 'Hubungi resepsionis klinik untuk mendaftar secara langsung.'}</p>
        </div>
      </div>
    );
  }

  const formBody = result ? (
    <div className="space-y-5 rounded-2xl border bg-white p-5 sm:p-7 shadow-sm" style={{ borderColor: 'var(--border-default)' }}>
      <div className="text-center space-y-2">
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
        <h2 className="text-xl font-bold text-slate-900">
          {result.status === 'APPROVED'
            ? result.linkedToExisting
              ? 'Hewan Baru Berhasil Terhubung ke Profil Anda!'
              : 'Pendaftaran Berhasil & Akun Aktif!'
            : 'Pengajuan Pendaftaran Terkirim!'}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600">
          {result.status === 'APPROVED'
            ? 'Data pemilik dan hewan peliharaan Anda sudah tercatat di sistem klinik kami.'
            : 'Data Anda masuk ke antrean resepsionis. Staf kami akan memverifikasi & mengaktifkan akun Anda sebentar lagi.'}
        </p>
      </div>

      {result.status === 'APPROVED' && (
        <div className="mx-auto max-w-md space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Nomor Rekam Klien</span>
            <span className="font-mono text-sm font-bold text-teal-900">{result.recordNumber}</span>
          </div>
          {result.portalPin && (
            <div className="flex items-center justify-between border-t border-emerald-200 pt-2">
              <span className="text-slate-600">PIN Portal 6-Digit</span>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-sm font-bold text-emerald-800 ring-1 ring-emerald-300">
                  {result.portalPin}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`No. Rekam: ${result.recordNumber}\nPIN Portal: ${result.portalPin}`);
                    setCopiedPin(true);
                    setTimeout(() => setCopiedPin(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3 w-3" /> {copiedPin ? 'Tersalin' : 'Salin'}
                </button>
              </div>
            </div>
          )}
          {result.pets.length > 0 && (
            <div className="border-t border-emerald-200 pt-2">
              <div className="font-semibold text-slate-700 mb-1">Hewan Terdaftar ({result.pets.length}):</div>
              <div className="flex flex-wrap gap-1.5">
                {result.pets.map((p) => (
                  <span key={p.id} className="rounded-lg bg-white px-2 py-0.5 font-semibold text-teal-800 ring-1 ring-emerald-200">
                    {p.name} ({p.species})
                  </span>
                ))}
              </div>
            </div>
          )}
          {result.whatsappDispatched && (
            <div className="rounded-lg bg-emerald-100 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800">
              Ringkasan Nomor Rekam &amp; PIN juga telah dikirim ke WhatsApp Anda.
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
        {result.status === 'APPROVED' && (
          onPortalAccessReady ? (
            <button
              type="button"
              onClick={() => onPortalAccessReady(result.portalPath)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <KeyRound className="h-3.5 w-3.5" /> Masuk Buku Kesehatan Digital
            </button>
          ) : (
            <a href={result.portalPath} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800">
              <KeyRound className="h-3.5 w-3.5" /> Masuk Buku Kesehatan Digital
            </a>
          )
        )}
        <a href={result.bookingPath} className="inline-flex items-center gap-1.5 rounded-xl border border-teal-700 bg-white px-4 py-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-50">
          <Calendar className="h-3.5 w-3.5" /> + Booking Kunjungan
        </a>
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setPets([emptyPet()]);
            setFirstName('');
            setLastName('');
            setPhone('');
            setEmail('');
            setStreetLine('');
            setCity('');
            setPortalPin('');
            setDuplicateInfo(null);
            setVerificationSecret('');
          }}
          className="rounded-xl border px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          Daftarkan Klien Lain
        </button>
      </div>
    </div>
  ) : (
    <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl border bg-white p-4 sm:p-6 shadow-sm" style={{ borderColor: 'var(--border-default)' }}>
      {submitError && (
        <div className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">
          {submitError}
        </div>
      )}

      {/* DATA PEMILIK */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <UserPlus className="h-4 w-4 text-teal-700" /> Data Pemilik / Wali Hewan
          </h2>
          {meta.requireApproval && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
              Verifikasi Resepsionis Aktif
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">
            Nama Depan *
            <input required placeholder="Nama depan Anda" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Nama Belakang
            <input placeholder="Opsional" value={lastName} onChange={(e) => setLastName(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            No. WhatsApp / HP Aktif *
            <input
              required
              placeholder="0812xxxxxxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              onBlur={(e) => void checkDuplicatePhone(e.target.value)}
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Email (Opsional)
            <input type="email" placeholder="email@domain.com" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
          </label>
          <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
            Alamat Rumah
            <input placeholder="Nama jalan, nomor rumah, RT/RW" value={streetLine} onChange={(e) => setStreetLine(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Kota / Kecamatan
            <input placeholder="Mis. Jakarta Selatan" value={city} onChange={(e) => setCity(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal" />
          </label>
          {meta.locations.length > 1 && (
            <label className="block text-xs font-semibold text-slate-700">
              Cabang Pilihan
              <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal">
                {meta.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>{loc.name}</option>
                ))}
              </select>
            </label>
          )}
          {!duplicateInfo && (
            <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
              Buat PIN Portal (4–6 digit, opsional — kosongkan untuk PIN acak otomatis)
              <input
                type="text"
                inputMode="numeric"
                maxLength={12}
                placeholder="Mis. 123456 (dipakai untuk cek Buku Kesehatan & Booking cepat)"
                value={portalPin}
                onChange={(e) => setPortalPin(e.target.value)}
                className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-mono font-normal"
              />
            </label>
          )}
        </div>

        {/* ANTI-DUPLIKAT NOMOR HP */}
        {duplicateInfo && (
          <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
              <div>
                <div className="font-bold">Nomor WhatsApp Sudah Terdaftar di Klinik!</div>
                <div className="mt-0.5 text-amber-900">
                  Terhubung ke profil <strong>{duplicateInfo.maskedName}</strong> (No. Rekam: <code className="rounded bg-white px-1 font-mono font-bold">{duplicateInfo.recordNumber}</code> • {duplicateInfo.petCount} hewan). Supaya data tidak ganda, pilih tindakan berikut:
                </div>
              </div>
            </div>
            <div className="space-y-1.5 pl-6">
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input type="radio" name="dupAction" checked={duplicateAction === 'LINK_EXISTING'} onChange={() => setDuplicateAction('LINK_EXISTING')} />
                Hubungkan hewan baru ini ke profil lama saya (langsung aktif dengan verifikasi PIN / No. Rekam)
              </label>
              {duplicateAction === 'LINK_EXISTING' && (
                <input
                  placeholder={`Masukkan PIN Portal atau No. Rekam (${duplicateInfo.recordNumber})`}
                  value={verificationSecret}
                  onChange={(e) => setVerificationSecret(e.target.value)}
                  className="w-full rounded-lg border bg-white px-3 py-1.5 text-xs"
                />
              )}
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input type="radio" name="dupAction" checked={duplicateAction === 'SUBMIT_FOR_REVIEW'} onChange={() => setDuplicateAction('SUBMIT_FOR_REVIEW')} />
                Saya lupa PIN — Ajukan ke resepsionis untuk ditinjau &amp; digabung
              </label>
            </div>
          </div>
        )}
      </div>

      {/* DATA MULTI-HEWAN */}
      <div className="border-t pt-4 space-y-3" style={{ borderColor: 'var(--border-default)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <PawPrint className="h-4 w-4 text-teal-700" /> Data Hewan / Pasien ({pets.length})
          </h2>
          <button
            type="button"
            onClick={() => setPets((prev) => [...prev, emptyPet()])}
            className="inline-flex items-center gap-1 rounded-xl border border-teal-700 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            <Plus className="h-3.5 w-3.5" /> Tambah Hewan Lain
          </button>
        </div>

        <div className="space-y-3">
          {pets.map((pet, idx) => (
            <div key={idx} className="rounded-xl border bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-teal-900">Hewan #{idx + 1}</span>
                {pets.length > 1 && (
                  <button type="button" onClick={() => setPets((prev) => prev.filter((_, i) => i !== idx))} className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline">
                    <Trash2 className="h-3 w-3" /> Hapus
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-3">
                <input required placeholder="Nama Hewan *" value={pet.name} onChange={(e) => updatePet(idx, { name: e.target.value })} className="rounded-xl border bg-white px-3 py-2 text-sm" />
                <select value={pet.species} onChange={(e) => updatePet(idx, { species: e.target.value })} className="rounded-xl border bg-white px-3 py-2 text-sm">
                  <option value="Kucing">Kucing</option>
                  <option value="Anjing">Anjing</option>
                  <option value="Kelinci">Kelinci</option>
                  <option value="Burung">Burung</option>
                  <option value="Hamster / Sugar Glider">Hamster / Sugar Glider</option>
                  <option value="Lainnya">Lainnya</option>
                </select>
                <input placeholder="Ras (Breed, mis. Persia / Golden)" value={pet.breed} onChange={(e) => updatePet(idx, { breed: e.target.value })} className="rounded-xl border bg-white px-3 py-2 text-sm" />
                <select value={pet.gender} onChange={(e) => updatePet(idx, { gender: e.target.value as PetDraft['gender'] })} className="rounded-xl border bg-white px-3 py-2">
                  <option value="UNKNOWN">Kelamin (Opsional)</option>
                  <option value="MALE">Jantan</option>
                  <option value="FEMALE">Betina</option>
                </select>
                <input placeholder="Warna / Ciri Khusus" value={pet.colorMarkings} onChange={(e) => updatePet(idx, { colorMarkings: e.target.value })} className="rounded-xl border bg-white px-3 py-2" />
                <label className="flex items-center gap-2 rounded-xl border bg-white px-3 py-1.5 text-slate-600">
                  <span className="shrink-0">Lahir:</span>
                  <input type="date" value={pet.dateOfBirth} onChange={(e) => updatePet(idx, { dateOfBirth: e.target.value })} className="min-w-0 flex-1 outline-none" />
                </label>
                <input placeholder="Riwayat Alergi Obat / Makanan (jika ada)" value={pet.allergies} onChange={(e) => updatePet(idx, { allergies: e.target.value })} className="rounded-xl border bg-white px-3 py-2 sm:col-span-3" />
              </div>

              {isPetHotelIntake && (
                <div className="mt-2 space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-xs">
                  <div className="font-bold text-indigo-900">Info Syarat Pet Hotel / Boarding — {pet.name || `Hewan #${idx + 1}`}</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select value={pet.vaccineStatus} onChange={(e) => updatePet(idx, { vaccineStatus: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5">
                      <option value="">-- Status Vaksinasi Terakhir --</option>
                      <option value="Vaksin Lengkap & Aktif">Vaksin Lengkap &amp; Aktif</option>
                      <option value="Vaksin Sebagian / Belum Booster">Vaksin Sebagian / Belum Booster</option>
                      <option value="Belum Pernah Vaksin">Belum Pernah Vaksin</option>
                    </select>
                    <select value={pet.dewormedStatus} onChange={(e) => updatePet(idx, { dewormedStatus: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5">
                      <option value="">-- Status Obat Cacing &amp; Kutu --</option>
                      <option value="Rutin < 3 Bulan Terakhir">Rutin (&lt; 3 bulan terakhir)</option>
                      <option value="Lebih dari 3 Bulan Lalu">Sudah &gt; 3 bulan lalu</option>
                      <option value="Belum / Perlu di Klinik">Belum / Minta Diberikan di Klinik</option>
                    </select>
                    <select value={pet.temperament} onChange={(e) => updatePet(idx, { temperament: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5">
                      <option value="">-- Sifat / Temperamen Hewan --</option>
                      <option value="Jinak & Ramah">Jinak &amp; Ramah</option>
                      <option value="Pemalu / Mudah Stres Kandang">Pemalu / Mudah Stres Kandang</option>
                      <option value="Sensitif / Galak ke Orang Asing">Sensitif / Galak ke Orang Asing</option>
                    </select>
                    <input placeholder="Kebiasaan Pakan &amp; Jadwal Makan (mis. RC 2x/hari)" value={pet.dietHabit} onChange={(e) => updatePet(idx, { dietHabit: e.target.value })} className="rounded-lg border bg-white px-2.5 py-1.5" />
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* SECTION KHUSUS PET HOTEL / BOARDING */}
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={isPetHotelIntake}
            onChange={(e) => setIsPetHotelIntake(e.target.checked)}
            className="mt-1"
          />
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
              <BedDouble className="h-4 w-4 text-indigo-700" /> Sekaligus Lengkapi Formulir Syarat Pet Hotel / Boarding
            </div>
            <p className="text-[11px] text-indigo-800/80">
              Isi status vaksinasi, obat cacing, jadwal makan, sifat hewan, &amp; kontak darurat jika berencana menginapkan hewan.
            </p>
          </div>
        </label>

        {isPetHotelIntake && (
          <div className="grid grid-cols-1 gap-2.5 border-t border-indigo-200 pt-3 text-xs sm:grid-cols-2">
            <label className="font-semibold text-indigo-950">
              <span className="flex items-center gap-1"><ShieldAlert className="h-3.5 w-3.5 text-indigo-700" /> Nama Kontak Darurat (Keluarga/Kerabat)</span>
              <input placeholder="Mis. Ibu Siti (Adik)" value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} className="mt-1 w-full rounded-xl border bg-white px-3 py-2 font-normal" />
            </label>
            <label className="font-semibold text-indigo-950">
              No. HP Kontak Darurat
              <input placeholder="08xxxxxxxx" value={emergencyContactPhone} onChange={(e) => setEmergencyContactPhone(e.target.value)} className="mt-1 w-full rounded-xl border bg-white px-3 py-2 font-normal" />
            </label>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="flex flex-wrap gap-3 text-xs">
          {!embedded && (
            <a href={meta.portalPath} className="font-semibold text-teal-700 hover:underline">
              Sudah punya akun? Masuk Portal Pemilik
            </a>
          )}
          <a href={meta.bookingPath} className="font-semibold text-slate-500 hover:underline">
            Langsung Booking Jadwal
          </a>
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-xl bg-teal-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {submitting ? 'Memproses Pendaftaran...' : duplicateInfo && duplicateAction === 'LINK_EXISTING' ? 'Tambahkan Hewan ke Profil' : 'Kirim Pendaftaran Pasien'}
        </button>
      </div>
    </form>
  );

  if (embedded) {
    return formBody;
  }

  return (
    <div className="min-h-screen py-6 px-3 sm:py-8 sm:px-4" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-5 sm:p-6 shadow-sm" style={{ borderColor: 'var(--border-default)' }}>
          <div className="flex items-center gap-3">
            {meta.clinic.logoUrl ? (
              <img src={meta.clinic.logoUrl} alt={meta.clinic.name} className="h-12 w-12 rounded-xl border bg-white object-contain p-1" />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-700 text-lg font-bold text-white">
                {meta.clinic.name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900">{meta.clinic.name}</h1>
              <p className="text-xs text-slate-500">{meta.clinic.tagline || 'Pendaftaran Mandiri Pasien & Pemilik Hewan'}</p>
              {(meta.clinic.addressLine || meta.clinic.phone) && (
                <p className="mt-1 text-[11px] text-slate-400">
                  {[meta.clinic.addressLine, meta.clinic.phone].filter(Boolean).join(' • ')}
                </p>
              )}
            </div>
          </div>
          <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">Registrasi Mandiri Pasien</span>
        </div>

        {formBody}
      </div>
    </div>
  );
};
