import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, FileScan, Loader2, RefreshCw, Upload, UserCheck, X } from 'lucide-react';
import type { LocationItem } from '../types/erp';
import { api } from '../services/api';

interface ParsedCardFields {
  idType: string;
  detectedCardKind: string;
  idNumber: string | null;
  firstName: string;
  lastName: string;
  gender: 'MALE' | 'FEMALE' | 'UNSPECIFIED';
  phone: string;
  email: string;
  occupation: string;
  religion: string;
  maritalStatus: string;
  streetLine: string;
  city: string;
  province: string;
  postalCode: string;
  rawText: string;
}

interface DuplicateCandidate {
  id: string;
  recordNumber: string;
  fullName: string;
  idNumber: string | null;
  phone: string;
}

interface ScanCardResponse {
  parsed: ParsedCardFields;
  cardPhotoUrl: string | null;
  duplicateCandidates: DuplicateCandidate[];
}

interface ScanCardOcrModalProps {
  locations: LocationItem[];
  liveConnected: boolean;
  onClose: () => void;
  onSelectExistingCustomer: (customerId: string) => void;
  onCustomerCreated: (newCustomerId: string) => Promise<void>;
}

/**
 * Kreloses-style "Pelanggan (Scan Card OCR)" modal supporting webcam capture, image upload,
 * lazy-loaded in-browser Tesseract OCR (ind+eng), backend ID/Card parser, duplicate detection,
 * and one-click customer + initial pet creation.
 */
export const ScanCardOcrModal: React.FC<ScanCardOcrModalProps> = ({
  locations,
  liveConnected,
  onClose,
  onSelectExistingCustomer,
  onCustomerCreated,
}) => {
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [ocrProgress, setOcrProgress] = useState<string | null>(null);
  const [rawText, setRawText] = useState('');
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[]>([]);
  const [cardPhotoUrl, setCardPhotoUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    idType: 'KTP',
    idNumber: '',
    firstName: '',
    lastName: '',
    gender: 'UNSPECIFIED' as 'MALE' | 'FEMALE' | 'UNSPECIFIED',
    phone: '',
    email: '',
    occupation: '',
    religion: '',
    maritalStatus: '',
    streetLine: '',
    city: '',
    province: '',
    postalCode: '',
    branchLocationId: locations[0]?.id ?? '',
    notes: '',
  });

  const [createPet, setCreatePet] = useState(false);
  const [petName, setPetName] = useState('');
  const [petSpecies, setPetSpecies] = useState('Kucing');

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Browser/perangkat tidak mendukung akses kamera langsung. Silakan gunakan unggah foto.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 60);
    } catch {
      setError('Izin kamera ditolak atau kamera tidak tersedia.');
    }
  };

  const runServerParse = async (textToParse: string, fileToUpload: File | null) => {
    if (!liveConnected) return;
    let res: ScanCardResponse;
    if (fileToUpload) {
      const fd = new FormData();
      fd.append('rawText', textToParse);
      fd.append('image', fileToUpload);
      res = await api.upload<ScanCardResponse>('/customers/scan-card', fd);
    } else {
      res = await api.post<ScanCardResponse>('/customers/scan-card', { rawText: textToParse });
    }

    const p = res.parsed;
    setCardPhotoUrl(res.cardPhotoUrl);
    setDuplicates(res.duplicateCandidates ?? []);
    setForm((prev) => ({
      ...prev,
      idType: p.idType || prev.idType,
      idNumber: p.idNumber || prev.idNumber,
      firstName: p.firstName || prev.firstName,
      lastName: p.lastName || prev.lastName,
      gender: p.gender || prev.gender,
      phone: p.phone || prev.phone,
      email: p.email || prev.email,
      occupation: p.occupation || prev.occupation,
      religion: p.religion || prev.religion,
      maritalStatus: p.maritalStatus || prev.maritalStatus,
      streetLine: p.streetLine || prev.streetLine,
      city: p.city || prev.city,
      province: p.province || prev.province,
      postalCode: p.postalCode || prev.postalCode,
      notes: res.cardPhotoUrl ? `Foto Kartu ID/KTP: ${res.cardPhotoUrl}` : prev.notes,
    }));
  };

  const processImageFile = async (file: File) => {
    setError(null);
    setImageFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setOcrProgress('Memuat mesin OCR browser...');

    try {
      const tesseract = await import('tesseract.js');
      const worker = await tesseract.createWorker('ind+eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            setOcrProgress(`Membaca teks kartu... ${Math.round(m.progress * 100)}%`);
          }
        },
      });
      const result = await worker.recognize(file);
      await worker.terminate();

      const text = result.data.text || '';
      setRawText(text);
      setOcrProgress('Mengekstrak data KTP/Kartu...');
      await runServerParse(text, file);
    } catch {
      setError('OCR otomatis gagal memuat model bahasa (cek koneksi internet). Anda tetap dapat menempel/mengisi teks mentah atau mengetik manual.');
      try {
        await runServerParse(rawText, file);
      } catch {
        // Ignore secondary parse failure
      }
    } finally {
      setOcrProgress(null);
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 600;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCamera();
    canvas.toBlob((blob) => {
      if (!blob) return;
      const capturedFile = new File([blob], `scan-card-${Date.now()}.jpg`, { type: 'image/jpeg' });
      void processImageFile(capturedFile);
    }, 'image/jpeg', 0.92);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim()) {
      setError('Nama depan klien wajib diisi.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.post<{ id: string }>('/customers', {
        customerType: 'INDIVIDUAL',
        ...form,
      });
      if (createPet && petName.trim()) {
        await api.post(`/customers/${created.id}/sub-accounts`, {
          name: petName.trim(),
          subjectKind: 'PET',
          species: petSpecies,
          breed: '',
        });
      }
      await onCustomerCreated(created.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan klien dari hasil Scan Card');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border bg-white p-6 text-xs shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
              <FileScan className="h-5 w-5 text-teal-700" /> Klien Baru — Scan Card OCR (KTP / SIM / Kartu Nama)
            </h2>
            <p className="text-slate-500">Foto lewat kamera atau unggah gambar kartu untuk mengisi profil klien otomatis &amp; mengecek duplikat.</p>
          </div>
          <button type="button" onClick={() => { stopCamera(); onClose(); }} className="rounded-lg p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        {error && <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 font-semibold text-amber-900">{error}</div>}

        {duplicates.length > 0 && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 space-y-2 text-rose-950">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-4 w-4 text-rose-600" /> Terdeteksi Kemungkinan Klien Sudah Terdaftar!
            </div>
            <div className="flex flex-wrap gap-2">
              {duplicates.map((dup) => (
                <button
                  key={dup.id}
                  type="button"
                  onClick={() => { stopCamera(); onSelectExistingCustomer(dup.id); onClose(); }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-800 hover:bg-rose-100"
                >
                  <UserCheck className="h-3.5 w-3.5" /> {dup.fullName} ({dup.recordNumber} • {dup.phone}) — Buka Profil
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* KOLOM KIRI: KAMERA / UPLOAD / TEKS OCR MENTAH */}
          <div className="space-y-3 lg:col-span-5">
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800">
                <Upload className="h-3.5 w-3.5" /> Unggah Foto Kartu
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void processImageFile(f);
                  }}
                />
              </label>
              {!cameraActive ? (
                <button type="button" onClick={() => void startCamera()} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50">
                  <Camera className="h-3.5 w-3.5 text-teal-700" /> Buka Kamera
                </button>
              ) : (
                <button type="button" onClick={captureFromCamera} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 font-semibold text-white">
                  <Camera className="h-3.5 w-3.5" /> Ambil Foto Sekarang
                </button>
              )}
            </div>

            {ocrProgress && (
              <div className="flex items-center gap-2 rounded-xl bg-teal-50 px-3 py-2 font-semibold text-teal-900">
                <Loader2 className="h-4 w-4 animate-spin" /> {ocrProgress}
              </div>
            )}

            {cameraActive && (
              <div className="overflow-hidden rounded-xl border bg-black">
                <video ref={videoRef} autoPlay playsInline className="w-full max-h-52 object-cover" />
              </div>
            )}

            {previewUrl && !cameraActive && (
              <div className="overflow-hidden rounded-xl border bg-slate-50 p-1.5">
                <img src={previewUrl} alt="Preview Kartu" className="max-h-48 w-full rounded-lg object-contain" />
                {cardPhotoUrl && (
                  <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Gambar tersimpan aman ke sistem
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-semibold text-slate-700">
                <span>Teks Hasil OCR Mentah (Bisa Diedit / Tempel)</span>
                <button
                  type="button"
                  onClick={() => void runServerParse(rawText, imageFile)}
                  className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-50"
                >
                  <RefreshCw className="h-3 w-3" /> Ekstrak Ulang
                </button>
              </div>
              <textarea
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'Tempel teks atau biarkan OCR mengisi otomatis:\nNIK : 3275011203900004\nNama : BUDI SANTOSO\nJenis Kelamin : LAKI-LAKI\nAlamat : JL MERDEKA NO 10'}
                className="w-full rounded-xl border px-3 py-2 font-mono text-[11px]"
              />
            </div>
          </div>

          {/* KOLOM KANAN: FORM HASIL PARSING SIAP SIMPAN */}
          <form onSubmit={handleSave} className="space-y-2.5 lg:col-span-7">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="font-semibold">
                Jenis Kartu ID
                <select value={form.idType} onChange={(e) => setForm({ ...form, idType: e.target.value })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal">
                  <option value="KTP">KTP / e-KTP</option>
                  <option value="SIM">SIM</option>
                  <option value="PASPOR">Paspor</option>
                </select>
              </label>
              <label className="font-semibold">
                Nomor NIK / ID
                <input value={form.idNumber} onChange={(e) => setForm({ ...form, idNumber: e.target.value })} placeholder="16 digit NIK" className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal font-mono" />
              </label>
              <label className="font-semibold">
                Nama Depan *
                <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal" />
              </label>
              <label className="font-semibold">
                Nama Belakang
                <input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal" />
              </label>
              <label className="font-semibold">
                No. Telepon / WhatsApp
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="08..." className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal" />
              </label>
              <label className="font-semibold">
                Email
                <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal" />
              </label>
              <label className="font-semibold">
                Jenis Kelamin
                <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as typeof form.gender })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal">
                  <option value="UNSPECIFIED">-</option>
                  <option value="MALE">Laki-laki</option>
                  <option value="FEMALE">Perempuan</option>
                </select>
              </label>
              <label className="font-semibold">
                Pekerjaan
                <input value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal" />
              </label>
              <label className="font-semibold sm:col-span-2">
                Alamat Jalan
                <input value={form.streetLine} onChange={(e) => setForm({ ...form, streetLine: e.target.value })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal" />
              </label>
              <label className="font-semibold">
                Kota / Kabupaten
                <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal" />
              </label>
              <label className="font-semibold">
                Provinsi
                <input value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} className="mt-1 w-full rounded-xl border px-2.5 py-1.5 font-normal" />
              </label>
            </div>

            <div className="rounded-xl border bg-slate-50 p-3 space-y-2">
              <label className="inline-flex items-center gap-2 font-bold text-teal-900">
                <input type="checkbox" checked={createPet} onChange={(e) => setCreatePet(e.target.checked)} />
                Sekaligus Daftarkan Hewan Peliharaan Pertama (Sub-Akun)
              </label>
              {createPet && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input required={createPet} placeholder="Nama Hewan *" value={petName} onChange={(e) => setPetName(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5" />
                  <select value={petSpecies} onChange={(e) => setPetSpecies(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5">
                    <option value="Kucing">Kucing</option>
                    <option value="Anjing">Anjing</option>
                    <option value="Kelinci">Kelinci</option>
                    <option value="Burung">Burung</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button type="button" onClick={() => { stopCamera(); onClose(); }} className="rounded-xl border px-4 py-2 font-semibold">Batal</button>
              <button type="submit" disabled={saving} className="rounded-xl bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
                {saving ? 'Menyimpan...' : 'Simpan Klien Baru'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
