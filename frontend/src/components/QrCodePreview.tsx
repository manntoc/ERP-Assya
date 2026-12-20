import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

interface QrCodePreviewProps {
  value: string;
  size?: number;
  title?: string;
  downloadFileName?: string;
  className?: string;
}

export const QrCodePreview: React.FC<QrCodePreviewProps> = ({
  value,
  size = 200,
  title = 'QR Code',
  downloadFileName = 'qr-assya.png',
  className = '',
}) => {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl(null);
      return;
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border bg-slate-50 text-xs text-slate-400 ${className}`}
        style={{ width: size, height: size }}
      >
        Memuat QR...
      </div>
    );
  }

  return (
    <div className={`inline-flex flex-col items-center gap-2 ${className}`}>
      <img
        src={dataUrl}
        alt={title}
        width={size}
        height={size}
        className="rounded-xl border bg-white p-1.5 shadow-xs"
      />
      <a
        href={dataUrl}
        download={downloadFileName}
        className="inline-flex items-center gap-1 rounded-lg border bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 print:hidden"
      >
        <Download className="h-3 w-3" /> Unduh PNG QR
      </a>
    </div>
  );
};
