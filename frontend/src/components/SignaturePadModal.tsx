import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, X } from 'lucide-react';

interface SignaturePadModalProps {
  title: string;
  defaultSignerName: string;
  onClose: () => void;
  onConfirm: (payload: { signedByName: string; signatureDataUrl: string }) => Promise<void>;
}

export const SignaturePadModal: React.FC<SignaturePadModalProps> = ({
  title,
  defaultSignerName,
  onClose,
  onConfirm,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [signedByName, setSignedByName] = useState(defaultSignerName);
  const [drawing, setDrawing] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  useEffect(() => {
    clearCanvas();
  }, []);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setDrawing(true);
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    setDrawing(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasStroke) {
      setErr('Silakan goreskan tanda tangan pada kotak kanvas terlebih dahulu.');
      return;
    }
    const dataUrl = canvasRef.current?.toDataURL('image/png') || '';
    setSaving(true);
    setErr(null);
    try {
      await onConfirm({ signedByName: signedByName.trim(), signatureDataUrl: dataUrl });
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Gagal menyimpan tanda tangan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
      <form onSubmit={handleSubmit} className="w-full max-w-lg space-y-4 rounded-2xl border bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <PenTool className="h-4 w-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">Tanda Tangan Digital: {title}</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{err}</div>}

        <label className="block text-xs font-semibold text-slate-700">
          Nama Lengkap Penandatangan *
          <input
            required
            value={signedByName}
            onChange={(e) => setSignedByName(e.target.value)}
            className="mt-1 w-full rounded-xl border px-3 py-2 text-sm"
            placeholder="Nama pemilik hewan / wali"
          />
        </label>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">Goreskan Tanda Tangan di Bawah Ini *</span>
            <button
              type="button"
              onClick={clearCanvas}
              className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              <Eraser className="h-3 w-3" /> Bersihkan Kanvas
            </button>
          </div>
          <canvas
            ref={canvasRef}
            width={520}
            height={190}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full touch-none rounded-xl border-2 border-dashed border-slate-300 bg-white cursor-crosshair"
          />
          <p className="text-[11px] text-slate-400">Mendukung layar sentuh (HP/Tablet), stylus, maupun mouse.</p>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-xl border px-4 py-2 text-xs font-semibold">
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {saving ? 'Menyimpan...' : 'Sah & Simpan Tanda Tangan'}
          </button>
        </div>
      </form>
    </div>
  );
};
