import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, KeyRound, MapPin, PawPrint, Plus, Stethoscope, Trash2, User, UserCheck } from 'lucide-react';
import { emitRealtimeMutation } from '../utils/realtimeSync';

interface PublicBookingViewProps {
  slug: string;
}

interface PortalMeta {
  slug: string;
  clinic: {
    name: string;
    logoUrl: string | null;
    tagline: string | null;
    phone: string | null;
    addressLine: string | null;
  };
  defaultLocationId: string | null;
  locations: Array<{ id: string; name: string; addressLine: string | null; city: string | null; phone: string | null }>;
  services: Array<{ id: string; name: string; description: string | null; serviceType: string; durationMinutes: number; basePrice: number; colorHex: string }>;
  staff: Array<{ id: string; fullName: string; jobTitle: string; defaultLocationId: string | null }>;
  registerPath?: string;
  portalPath?: string;
}

interface VerifiedOwner {
  customerId: string;
  fullName: string;
  recordNumber: string;
  phone: string;
  email: string;
  pets: Array<{ id: string; name: string; species: string | null; breed: string | null }>;
}

interface BookingReceipt {
  appointmentId: string;
  appointmentIds?: string[];
  queueStage: string;
  locationName: string;
  serviceName: string;
  patientName: string;
  patientNames?: string[];
  startAt: string;
}

const fmtIdr = (v: number) => `Rp ${Math.round(v).toLocaleString('id-ID')}`;

export const PublicBookingView: React.FC<PublicBookingViewProps> = ({ slug }) => {
  const [meta, setMeta] = useState<PortalMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [locationId, setLocationId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [bookingDate, setBookingDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [bookingTime, setBookingTime] = useState('10:00');

  const [ownerMode, setOwnerMode] = useState<'NEW' | 'RETURNING'>('NEW');
  const [lookupContact, setLookupContact] = useState('');
  const [lookupSecret, setLookupSecret] = useState('');
  const [verifyingOwner, setVerifyingOwner] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifiedOwner, setVerifiedOwner] = useState<VerifiedOwner | null>(null);
  const [selectedSubIds, setSelectedSubIds] = useState<string[]>([]);
  const [showAddPetInReturning, setShowAddPetInReturning] = useState(false);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [newPets, setNewPets] = useState<Array<{ name: string; species: string }>>([{ name: '', species: 'Kucing' }]);
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    fetch(`/api/v1/public/online-booking/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.data) {
          throw new Error(json?.error?.message || 'Portal booking online tidak tersedia.');
        }
        const data = json.data as PortalMeta;
        setMeta(data);
        setLocationId(data.defaultLocationId || data.locations[0]?.id || '');
        setServiceId(data.services[0]?.id || '');
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Gagal memuat portal booking.');
      })
      .finally(() => setLoading(false));
  }, [slug]);

  const selectedService = meta?.services.find((s) => s.id === serviceId);

  const handleVerifyOwner = async () => {
    if (!lookupContact.trim() || !lookupSecret.trim()) {
      setVerifyError('Masukkan Nomor WhatsApp/Email dan PIN Portal atau Nomor Rekam Klien (ASSYA-...).');
      return;
    }
    setVerifyingOwner(true);
    setVerifyError(null);
    try {
      const res = await fetch(`/api/v1/public/online-booking/${encodeURIComponent(slug)}/verify-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ contact: lookupContact, secret: lookupSecret }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message || 'Data pemilik tidak ditemukan atau PIN tidak cocok.');
      }
      const owner = json.data as VerifiedOwner;
      setVerifiedOwner(owner);
      setSelectedSubIds(owner.pets[0] ? [owner.pets[0].id] : []);
      if (owner.pets.length === 0) {
        setShowAddPetInReturning(true);
      }
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Gagal memverifikasi pemilik.');
    } finally {
      setVerifyingOwner(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const cleanNewPets = newPets.filter((p) => p.name.trim().length > 0);

    if (ownerMode === 'RETURNING') {
      if (!verifiedOwner) {
        setSubmitError('Silakan verifikasi profil klien Anda terlebih dahulu.');
        return;
      }
      if (selectedSubIds.length === 0 && cleanNewPets.length === 0) {
        setSubmitError('Pilih minimal 1 hewan terdaftar atau tambahkan hewan baru.');
        return;
      }
    } else if (cleanNewPets.length === 0) {
      setSubmitError('Isi minimal 1 nama hewan / pasien.');
      return;
    }

    setSubmitting(true);
    try {
      const startAt = `${bookingDate}T${bookingTime}:00`;
      const payload =
        ownerMode === 'RETURNING' && verifiedOwner
          ? {
              locationId,
              serviceId,
              staffId: staffId || null,
              startAt,
              existingCustomerId: verifiedOwner.customerId,
              verificationSecret: lookupSecret.trim(),
              selectedSubAccountIds: selectedSubIds,
              newPets: cleanNewPets,
              notes: notes || null,
            }
          : {
              locationId,
              serviceId,
              staffId: staffId || null,
              startAt,
              firstName,
              lastName,
              phone,
              email: email || null,
              newPets: cleanNewPets,
              notes: notes || null,
            };

      const res = await fetch(`/api/v1/public/online-booking/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message || 'Booking gagal dikirim.');
      }
      emitRealtimeMutation('public-booking');
      setReceipt(json.data as BookingReceipt);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Terjadi kesalahan saat mengirim booking.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6" style={{ backgroundColor: 'var(--bg-canvas)' }}>
        <div className="rounded-2xl border bg-white px-6 py-4 text-sm font-semibold text-slate-600 shadow-sm">
          Memuat Portal Booking Klinik...
        </div>
      </div>
    );
  }

  if (loadError || !meta) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6" style={{ backgroundColor: 'var(--bg-canvas)' }}>
        <div className="max-w-md rounded-2xl border bg-white p-6 text-center shadow-sm space-y-3">
          <div className="text-base font-bold text-rose-700">Portal Tidak Ditemukan</div>
          <p className="text-xs text-slate-600">{loadError || 'Periksa kembali tautan booking klinik Anda.'}</p>
          <a href="#/Home" className="inline-block rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Kembali ke Beranda</a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen py-8 px-4" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-6 shadow-sm" style={{ borderColor: 'var(--border-default)' }}>
          <div className="flex items-center gap-3">
            {meta.clinic.logoUrl ? (
              <img src={meta.clinic.logoUrl} alt={meta.clinic.name} className="h-12 w-12 rounded-xl border object-contain bg-white p-1" />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-700 text-lg font-bold text-white">
                {meta.clinic.name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="text-xl font-bold text-slate-900">{meta.clinic.name}</h1>
              <p className="text-xs text-slate-500">{meta.clinic.tagline || 'Booking Kunjungan Online'}</p>
              {(meta.clinic.addressLine || meta.clinic.phone) && (
                <p className="mt-1 text-[11px] text-slate-400">
                  {[meta.clinic.addressLine, meta.clinic.phone].filter(Boolean).join(' • ')}
                </p>
              )}
            </div>
          </div>
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">Booking Online 24/7</span>
        </div>

        {receipt ? (
          <div className="rounded-2xl border bg-white p-8 text-center shadow-sm space-y-4" style={{ borderColor: 'var(--border-default)' }}>
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="text-xl font-bold text-slate-900">Permintaan Booking Diterima!</h2>
            <p className="text-sm text-slate-600">
              Booking Anda telah masuk ke antrean <strong>Online</strong> klinik ({receipt.locationName}). Tim resepsionis kami akan segera mengonfirmasi jadwal Anda.
            </p>
            <div className="mx-auto max-w-md rounded-xl bg-slate-50 p-4 text-left text-xs space-y-1.5">
              <div><span className="text-slate-500">ID Referensi:</span> <span className="font-mono font-bold">{receipt.appointmentId.slice(0, 8).toUpperCase()}</span></div>
              <div><span className="text-slate-500">Pasien / Hewan:</span> <span className="font-semibold">{receipt.patientName}</span></div>
              <div><span className="text-slate-500">Layanan:</span> <span className="font-semibold">{receipt.serviceName}</span></div>
              <div><span className="text-slate-500">Waktu Permintaan:</span> <span className="font-semibold">{new Date(receipt.startAt).toLocaleString('id-ID')}</span></div>
              {(receipt.appointmentIds?.length ?? 1) > 1 && (
                <div className="text-[11px] font-semibold text-teal-800">Total {receipt.appointmentIds?.length} jadwal berurutan dibuat untuk seluruh hewan terpilih.</div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button type="button" onClick={() => setReceipt(null)} className="rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white">
                Buat Booking Lainnya
              </button>
              {meta.portalPath && (
                <a href={meta.portalPath} className="rounded-xl border border-teal-700 px-4 py-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-50">
                  Buka Portal Pemilik
                </a>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="rounded-2xl border bg-white p-6 shadow-sm space-y-5" style={{ borderColor: 'var(--border-default)' }}>
            {submitError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{submitError}</div>}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                <span className="mb-1 flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-teal-700" /> Pilih Cabang Klinik *</span>
                <select required value={locationId} onChange={(e) => setLocationId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm">
                  {meta.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>{loc.name}{loc.city ? ` — ${loc.city}` : ''}</option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                <span className="mb-1 flex items-center gap-1.5"><Stethoscope className="h-3.5 w-3.5 text-teal-700" /> Layanan *</span>
                <select required value={serviceId} onChange={(e) => setServiceId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm">
                  {meta.services.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.durationMinutes} mnt • {fmtIdr(s.basePrice)})</option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                <span className="mb-1 flex items-center gap-1.5"><User className="h-3.5 w-3.5 text-teal-700" /> Dokter Pilihan (Opsional)</span>
                <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm">
                  <option value="">Dokter Tersedia (Acak)</option>
                  {meta.staff.map((st) => (
                    <option key={st.id} value={st.id}>{st.fullName} — {st.jobTitle}</option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  <span className="mb-1 flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5 text-teal-700" /> Tanggal *</span>
                  <input type="date" required value={bookingDate} onChange={(e) => setBookingDate(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  <span className="mb-1 flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-teal-700" /> Jam *</span>
                  <input type="time" required value={bookingTime} onChange={(e) => setBookingTime(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
                </label>
              </div>
            </div>

            {selectedService && (
              <div className="rounded-xl bg-teal-50/70 px-4 py-3 text-xs text-teal-900">
                Estimasi Durasi: <strong>{selectedService.durationMinutes} menit</strong> • Estimasi Biaya: <strong>{fmtIdr(selectedService.basePrice)}</strong>
                {selectedService.description ? <div className="mt-0.5 text-teal-700">{selectedService.description}</div> : null}
              </div>
            )}

            <div className="border-t pt-4 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                  <PawPrint className="h-4 w-4 text-teal-700" /> Data Pemilik &amp; Pasien
                </h2>
                <div className="inline-flex rounded-xl border bg-slate-50 p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setOwnerMode('NEW');
                      setVerifyError(null);
                    }}
                    className="rounded-lg px-3 py-1 transition"
                    style={ownerMode === 'NEW' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : { color: 'var(--text-secondary)' }}
                  >
                    Klien Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOwnerMode('RETURNING');
                      setSubmitError(null);
                    }}
                    className="rounded-lg px-3 py-1 transition"
                    style={ownerMode === 'RETURNING' ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : { color: 'var(--text-secondary)' }}
                  >
                    Sudah Pernah Berkunjung?
                  </button>
                </div>
              </div>

              {ownerMode === 'RETURNING' ? (
                <div className="space-y-3">
                  {!verifiedOwner ? (
                    <div className="rounded-xl border bg-slate-50 p-4 space-y-3 text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-slate-800">
                        <KeyRound className="h-4 w-4 text-teal-700" /> Masuk Cepat Pemilik Hewan Terdaftar
                      </div>
                      <p className="text-slate-600">
                        Cukup masukkan Nomor WA / Email dan PIN Portal (atau Nomor Rekam <code>ASSYA-...</code>) agar data hewan Anda langsung muncul.
                      </p>
                      {verifyError && <div className="rounded-lg bg-rose-50 p-2.5 font-semibold text-rose-700">{verifyError}</div>}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          placeholder="No. WA / Email Terdaftar *"
                          value={lookupContact}
                          onChange={(e) => setLookupContact(e.target.value)}
                          className="rounded-xl border bg-white px-3 py-2 text-sm"
                        />
                        <input
                          placeholder="PIN 6 Digit / ASSYA-..."
                          value={lookupSecret}
                          onChange={(e) => setLookupSecret(e.target.value)}
                          className="rounded-xl border bg-white px-3 py-2 text-sm"
                        />
                        <button
                          type="button"
                          disabled={verifyingOwner}
                          onClick={() => void handleVerifyOwner()}
                          className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                        >
                          {verifyingOwner ? 'Mencari...' : 'Tampilkan Hewan Saya'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <UserCheck className="h-4 w-4 text-emerald-700" />
                          <div>
                            <div className="font-bold text-sm text-emerald-950">{verifiedOwner.fullName}</div>
                            <div className="text-emerald-800">No. Rekam: <code className="font-mono font-bold">{verifiedOwner.recordNumber}</code> • {verifiedOwner.phone}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setVerifiedOwner(null);
                            setSelectedSubIds([]);
                          }}
                          className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          Ganti Akun
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <div className="font-bold text-slate-800">Centang Hewan yang Akan Berkunjung ({selectedSubIds.length} dipilih):</div>
                        <div className="flex flex-wrap gap-2">
                          {verifiedOwner.pets.map((pet) => {
                            const checked = selectedSubIds.includes(pet.id);
                            return (
                              <label
                                key={pet.id}
                                className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 font-semibold ${checked ? 'border-teal-600 bg-white text-teal-900 ring-1 ring-teal-500' : 'bg-white/70 text-slate-700'}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedSubIds((prev) =>
                                      prev.includes(pet.id) ? prev.filter((x) => x !== pet.id) : [...prev, pet.id],
                                    )
                                  }
                                />
                                <span>{pet.name}</span>
                                <span className="text-[11px] font-normal text-slate-500">({pet.species || 'Hewan'}{pet.breed ? ` • ${pet.breed}` : ''})</span>
                              </label>
                            );
                          })}
                          {verifiedOwner.pets.length === 0 && (
                            <span className="text-slate-500">Belum ada hewan terdaftar pada akun ini.</span>
                          )}
                        </div>
                      </div>

                      <div>
                        <button
                          type="button"
                          onClick={() => setShowAddPetInReturning((v) => !v)}
                          className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:underline"
                        >
                          <Plus className="h-3.5 w-3.5" /> {showAddPetInReturning ? 'Sembunyikan Tambah Hewan Baru' : 'Bawa Hewan Baru yang Belum Terdaftar?'}
                        </button>
                        {showAddPetInReturning && (
                          <div className="mt-2 space-y-2">
                            {newPets.map((np, idx) => (
                              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                <input placeholder="Nama Hewan Baru" value={np.name} onChange={(e) => setNewPets((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} className="rounded-xl border bg-white px-3 py-1.5 sm:col-span-6" />
                                <input placeholder="Spesies (Kucing/Anjing)" value={np.species} onChange={(e) => setNewPets((prev) => prev.map((x, i) => (i === idx ? { ...x, species: e.target.value } : x)))} className="rounded-xl border bg-white px-3 py-1.5 sm:col-span-4" />
                                {newPets.length > 1 && (
                                  <button type="button" onClick={() => setNewPets((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-600 sm:col-span-2">Hapus</button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm">
                    <input required placeholder="Nama Depan Pemilik *" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="rounded-xl border px-3 py-2" />
                    <input placeholder="Nama Belakang" value={lastName} onChange={(e) => setLastName(e.target.value)} className="rounded-xl border px-3 py-2" />
                    <input required placeholder="No. WhatsApp / HP Aktif *" value={phone} onChange={(e) => setPhone(e.target.value)} className="rounded-xl border px-3 py-2" />
                    <input type="email" placeholder="Email (Opsional)" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded-xl border px-3 py-2" />
                  </div>
                  <div className="space-y-2 rounded-xl border bg-slate-50 p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-700">Daftar Hewan yang Dibawa ({newPets.length})</span>
                      <button
                        type="button"
                        onClick={() => setNewPets((prev) => [...prev, { name: '', species: 'Kucing' }])}
                        className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                      >
                        <Plus className="h-3 w-3" /> Tambah Hewan
                      </button>
                    </div>
                    {newPets.map((np, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-12">
                        <input
                          required={idx === 0}
                          placeholder={`Nama Hewan #${idx + 1} *`}
                          value={np.name}
                          onChange={(e) => setNewPets((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                          className="rounded-xl border bg-white px-3 py-2 sm:col-span-6"
                        />
                        <input
                          placeholder="Spesies (Kucing/Anjing)"
                          value={np.species}
                          onChange={(e) => setNewPets((prev) => prev.map((x, i) => (i === idx ? { ...x, species: e.target.value } : x)))}
                          className="rounded-xl border bg-white px-3 py-2 sm:col-span-5"
                        />
                        {newPets.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setNewPets((prev) => prev.filter((_, i) => i !== idx))}
                            className="inline-flex items-center justify-center rounded-xl border bg-white p-2 text-rose-600 hover:bg-rose-50 sm:col-span-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {meta.registerPath && (
                    <div className="text-[11px] text-slate-500">
                      Ingin sekalian isi alamat lengkap &amp; formulir syarat Pet Hotel?{' '}
                      <a href={meta.registerPath} className="font-semibold text-teal-700 hover:underline">
                        Daftar Akun Mandiri di sini
                      </a>
                    </div>
                  )}
                </div>
              )}

              <textarea rows={2} placeholder="Keluhan atau catatan tambahan..." value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            </div>

            <div className="flex items-center justify-end gap-3">
              <button type="submit" disabled={submitting} className="rounded-xl bg-teal-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
                {submitting ? 'Mengirim Booking...' : 'Kirim Permintaan Booking'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
