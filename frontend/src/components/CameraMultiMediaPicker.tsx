import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, FileText, Film, SwitchCamera, Upload, X } from 'lucide-react';
import { compressImageFile } from '../utils/imageCompress';

export interface DailyReportMediaItem {
  url: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
}

interface CameraMultiMediaPickerProps {
  files: File[];
  onChange: (nextFiles: File[]) => void;
  maxFiles?: number;
  disabled?: boolean;
}

/**
 * Camera-first multi-photo & multi-file picker for ward staff:
 * supports direct live camera viewfinder capture (multiple shots in one session),
 * native mobile camera fallback, and optional multi-file upload.
 */
export const CameraMultiMediaPicker: React.FC<CameraMultiMediaPickerProps> = ({
  files,
  onChange,
  maxFiles = 10,
  disabled = false,
}) => {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureFlash, setCaptureFlash] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCamInputRef = useRef<HTMLInputElement | null>(null);

  const previews = useMemo(
    () =>
      files.map((file) => ({
        file,
        isImage: file.type.startsWith('image/'),
        isVideo: file.type.startsWith('video/'),
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      })),
    [files],
  );

  useEffect(() => {
    return () => {
      previews.forEach((p) => {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      });
    };
  }, [previews]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const startCamera = async (nextFacing: 'environment' | 'user' = facingMode) => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser tidak mendukung kamera live (mis. non-HTTPS). Gunakan tombol "Kamera HP" atau "Pilih Multi File".');
      return;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 40);
    } catch {
      setCameraError('Izin kamera ditolak atau perangkat tidak memiliki kamera aktif.');
    }
  };

  const appendFiles = async (incoming: File[]) => {
    if (incoming.length === 0) return;
    const room = Math.max(0, maxFiles - files.length);
    if (room === 0) {
      setCameraError(`Maksimal ${maxFiles} foto/file per laporan.`);
      return;
    }
    setCameraError(null);
    const slice = incoming.slice(0, room);
    const hasCompressibleImg = slice.some((f) => f.type.startsWith('image/') && f.size > 250 * 1024);
    if (hasCompressibleImg) setCompressing(true);
    try {
      const processed = await Promise.all(slice.map((f) => compressImageFile(f)));
      onChange([...files, ...processed]);
    } finally {
      setCompressing(false);
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const shotNum = files.length + 1;
        const file = new File([blob], `foto-pasien-${Date.now()}-${shotNum}.jpg`, { type: 'image/jpeg' });
        void appendFiles([file]);
        setCaptureFlash(`Foto #${shotNum} ditambahkan`);
        window.setTimeout(() => setCaptureFlash(null), 1500);
      },
      'image/jpeg',
      0.85,
    );
  };

  const removeAt = (idx: number) => {
    onChange(files.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-2 rounded-xl border border-emerald-200/80 bg-white/80 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {!cameraOpen ? (
          <button
            type="button"
            disabled={disabled || files.length >= maxFiles}
            onClick={() => void startCamera(facingMode)}
            className="inline-flex flex-1 min-w-[160px] items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Camera className="h-4 w-4" /> Buka Kamera / Foto Langsung
          </button>
        ) : (
          <button
            type="button"
            onClick={stopCamera}
            className="inline-flex flex-1 min-w-[160px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200"
          >
            <X className="h-4 w-4" /> Tutup Kamera
          </button>
        )}

        <button
          type="button"
          disabled={disabled || files.length >= maxFiles}
          onClick={() => nativeCamInputRef.current?.click()}
          className="inline-flex items-center gap-1 rounded-lg border border-emerald-700 bg-emerald-50 px-2.5 py-2 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 sm:hidden"
          title="Ambil Foto via Aplikasi Kamera HP"
        >
          <Camera className="h-3.5 w-3.5" /> Kamera HP
        </button>

        <button
          type="button"
          disabled={disabled || compressing || files.length >= maxFiles}
          onClick={() => multiInputRef.current?.click()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          title="Pilih banyak foto, video, atau PDF sekaligus"
        >
          <Upload className="h-3.5 w-3.5" /> {compressing ? 'Mengompresi...' : 'Upload Multi File'}
        </button>

        <input
          ref={nativeCamInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void appendFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <input
          ref={multiInputRef}
          type="file"
          multiple
          accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf"
          className="hidden"
          onChange={(e) => {
            void appendFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </div>

      {cameraError && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
          {cameraError}
        </div>
      )}

      {cameraOpen && (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-2 space-y-2">
          <div className="relative overflow-hidden rounded-lg bg-black">
            <video ref={videoRef} autoPlay playsInline muted className="max-h-60 w-full object-cover" />
            {captureFlash && (
              <div className="absolute bottom-2 left-2 rounded-full bg-emerald-600/95 px-2.5 py-1 text-[11px] font-bold text-white shadow">
                {captureFlash}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                const next = facingMode === 'environment' ? 'user' : 'environment';
                setFacingMode(next);
                void startCamera(next);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
            >
              <SwitchCamera className="h-3.5 w-3.5" /> Ganti Kamera
            </button>
            <button
              type="button"
              disabled={files.length >= maxFiles}
              onClick={capturePhoto}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Camera className="h-4 w-4" /> Jepret Foto ({files.length}/{maxFiles})
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-white"
            >
              Selesai
            </button>
          </div>
        </div>
      )}

      {previews.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-900">
            <span>{previews.length} lampiran siap dikirim (maks. {maxFiles})</span>
            <button type="button" onClick={() => onChange([])} className="text-rose-600 hover:underline">
              Hapus Semua
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {previews.map((item, idx) => (
              <div key={`${item.file.name}-${item.file.lastModified}-${idx}`} className="relative h-16 w-16 overflow-hidden rounded-lg border bg-slate-50 shrink-0">
                {item.previewUrl ? (
                  <img src={item.previewUrl} alt={item.file.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center p-1 text-center text-[9px] font-semibold text-slate-600">
                    {item.isVideo ? <Film className="h-4 w-4 text-purple-700 mb-0.5" /> : <FileText className="h-4 w-4 text-blue-700 mb-0.5" />}
                    <span className="line-clamp-2 break-all">{item.file.name}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => removeAt(idx)}
                  aria-label="Hapus lampiran"
                  className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-rose-600"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Renders single or multiple photos, videos, or PDF attachments attached to a daily progress report.
 */
export const DailyReportMediaGallery: React.FC<{
  mediaItems?: DailyReportMediaItem[] | null;
  fallbackPhotoUrl?: string | null;
  compact?: boolean;
}> = ({ mediaItems, fallbackPhotoUrl, compact = false }) => {
  const items: DailyReportMediaItem[] =
    mediaItems && mediaItems.length > 0
      ? mediaItems
      : fallbackPhotoUrl
        ? [{ url: fallbackPhotoUrl, name: 'Foto Kondisi', mimeType: 'image/jpeg' }]
        : [];

  if (items.length === 0) return null;

  const sizeClass = compact ? 'h-12 w-12' : 'h-16 w-16';

  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {items.map((m, idx) => {
        const cleanUrl = m.url.split('?')[0];
        const isImg = m.mimeType.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic)$/i.test(cleanUrl);
        const isVid = m.mimeType.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(cleanUrl);
        if (isImg) {
          return (
            <a key={`${m.url}-${idx}`} href={m.url} target="_blank" rel="noreferrer" title={m.name} className={`block ${sizeClass} overflow-hidden rounded-lg border bg-slate-50 shrink-0 hover:opacity-90`}>
              <img src={m.url} alt={m.name || 'Foto Kondisi Pasien'} className="h-full w-full object-cover" />
            </a>
          );
        }
        return (
          <a
            key={`${m.url}-${idx}`}
            href={m.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            {isVid ? <Film className="h-3.5 w-3.5 text-purple-700" /> : <FileText className="h-3.5 w-3.5 text-blue-700" />}
            <span className="max-w-[110px] truncate">{m.name || 'Lampiran'}</span>
          </a>
        );
      })}
    </div>
  );
};
