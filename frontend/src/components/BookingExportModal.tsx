import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Download, FileText, Mail, Printer, X } from 'lucide-react';
import type { ClinicBranding } from '../types/erp';
import { DEFAULT_BRANDING } from './ClinicLetterhead';
import { api } from '../services/api';

export interface BookingExportOverview {
  booking: {
    id: string;
    locationName: string;
    customerName: string;
    patientName: string | null;
    species: string | null;
    breed: string | null;
    facilityName: string;
    leadDoctorName: string;
    startAt: string;
    createdAt?: string;
    status: string;
    queueStage: string;
    isNoSaleRequired: boolean;
    diagnosisText: string | null;
    inpatientDiagnosis?: string | null;
    inpatientTreatment?: string | null;
    notes: string | null;
    inpatientAdmittedAt?: string | null;
    inpatientDischargedAt?: string | null;
  };
  services: Array<{
    id: string;
    serviceName: string;
    staffName: string;
    durationMinutes: number;
    unitPrice: number;
    createdAt?: string;
  }>;
  cartItems: Array<{
    id: string;
    itemKind: 'SERVICE' | 'PRODUCT';
    description: string;
    shortName?: string | null;
    rxDefaultNote?: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    isPrescribed: boolean;
    createdAt?: string;
  }>;
  clinicalNotes: Array<{
    id: string;
    appointmentId: string | null;
    diagnosisCode: string | null;
    diagnosisLabel: string;
    noteCategory: string;
    subjectiveText: string | null;
    objectiveText: string | null;
    assessmentText: string | null;
    planText: string | null;
    anatomicalAnnotations: Array<{ diagram: string; x: number; y: number; label: string }>;
    staffName: string;
    createdAt: string;
  }>;
  medicalAttachments?: Array<{
    id: string;
    category: string;
    title: string;
    fileUrl: string;
    mimeType?: string | null;
  }>;
  clientContext: {
    customerName: string;
    phone: string;
    email: string;
    activePet: {
      name: string;
      species: string | null;
      breed: string | null;
      photoUrl: string | null;
    } | null;
  };
  summary: {
    servicesTotal: number;
    cartTotal: number;
    grandTotal: number;
    customerDeposit: number;
    estimatedBalance: number;
  };
}

interface BookingExportModalProps {
  overview: BookingExportOverview;
  clinicBranding?: ClinicBranding;
  liveConnected: boolean;
  onClose: () => void;
}

interface ExportFlags {
  customer: boolean;
  notes: boolean;
  booking: boolean;
  cart: boolean;
  diagnosis: boolean;
  price: boolean;
  simpleProductNames: boolean;
  drawings: boolean;
  attachedImages: boolean;
}

type ExportFormat = 'PDF_PORTRAIT' | 'PDF_LANDSCAPE';
type ExportMethod = 'DOWNLOAD' | 'EMAIL';

const STORAGE_FORMAT_KEY = 'AssyaBookingExportFormat';

const fmtRp = (v: number) => `Rp ${Number(v || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtDateTime = (iso?: string | null) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const fmtDate = (iso?: string | null) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
};

const fmtTime = (iso?: string | null) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
};

const escHtml = (s: string | null | undefined) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const isImageAttachment = (att: { fileUrl: string; mimeType?: string | null; category?: string }) => {
  if (att.mimeType && att.mimeType.startsWith('image/')) return true;
  if (att.category === 'PHOTO') return true;
  return /\.(png|jpe?g|webp|gif|svg)$/i.test(att.fileUrl.split('?')[0]);
};

export const BookingExportModal: React.FC<BookingExportModalProps> = ({
  overview,
  clinicBranding = DEFAULT_BRANDING,
  liveConnected,
  onClose,
}) => {
  const [flags, setFlags] = useState<ExportFlags>({
    customer: true,
    notes: true,
    booking: true,
    cart: true,
    diagnosis: true,
    price: false,
    simpleProductNames: false,
    drawings: false,
    attachedImages: false,
  });

  const [exportSubModal, setExportSubModal] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>(() => {
    const saved = window.localStorage.getItem(STORAGE_FORMAT_KEY);
    return saved === 'PDF_LANDSCAPE' ? 'PDF_LANDSCAPE' : 'PDF_PORTRAIT';
  });
  const [exportMethod, setExportMethod] = useState<ExportMethod>('DOWNLOAD');
  const [toEmail, setToEmail] = useState(() => (overview.clientContext.email && overview.clientContext.email !== '-' ? overview.clientContext.email : ''));
  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const isInpatient = overview.booking.queueStage === 'INPATIENT' || Boolean(overview.booking.inpatientAdmittedAt);
  const documentTitle = isInpatient ? 'KASUS RAWAT INAP' : 'RINGKASAN BOOKING';

  const statusLabel = useMemo(() => {
    const map: Record<string, string> = {
      ONLINE: 'Online',
      SCHEDULED: 'Terjadwal',
      ARRIVED: 'Kedatangan',
      STARTED: 'Memulai',
      INPATIENT: 'Dirawat Inap',
      DISPENSE: 'Apotek',
      PAYMENT: 'Pembayaran',
      DONE: 'Selesai',
    };
    return map[overview.booking.queueStage] || overview.booking.queueStage;
  }, [overview.booking.queueStage]);

  const diagnosisEntries = useMemo(() => {
    const list: string[] = [];
    if (overview.booking.inpatientDiagnosis) list.push(overview.booking.inpatientDiagnosis);
    if (overview.booking.diagnosisText && !list.includes(overview.booking.diagnosisText)) {
      list.push(overview.booking.diagnosisText);
    }
    overview.clinicalNotes.forEach((n) => {
      if (n.diagnosisLabel) {
        const line = n.diagnosisCode ? `[${n.diagnosisCode}] ${n.diagnosisLabel}` : n.diagnosisLabel;
        if (!list.includes(line)) list.push(line);
      }
    });
    return list;
  }, [overview.booking.diagnosisText, overview.booking.inpatientDiagnosis, overview.clinicalNotes]);

  const drawings = useMemo(
    () =>
      overview.clinicalNotes.flatMap((n) =>
        (n.anatomicalAnnotations || []).map((pin) => ({
          ...pin,
          noteLabel: n.diagnosisLabel,
          createdAt: n.createdAt,
        })),
      ),
    [overview.clinicalNotes],
  );

  const imageAttachments = useMemo(() => {
    const list: Array<{ title: string; fileUrl: string }> = [];
    if (overview.clientContext.activePet?.photoUrl) {
      list.push({ title: `Foto Pasien: ${overview.clientContext.activePet.name}`, fileUrl: overview.clientContext.activePet.photoUrl });
    }
    (overview.medicalAttachments ?? []).forEach((att) => {
      if (isImageAttachment(att)) {
        list.push({ title: `${att.category}: ${att.title}`, fileUrl: att.fileUrl });
      }
    });
    return list;
  }, [overview.clientContext.activePet, overview.medicalAttachments]);

  const getProductName = (item: BookingExportOverview['cartItems'][number]) => {
    if (flags.simpleProductNames && item.itemKind === 'PRODUCT' && item.shortName) {
      return item.shortName;
    }
    return item.description;
  };

  const buildPlainTextSummary = () => {
    const lines: string[] = [
      `${clinicBranding.clinicName} — ${documentTitle}`,
      clinicBranding.addressLine ? `${clinicBranding.addressLine}` : '',
      '====================================',
    ].filter(Boolean);

    if (flags.customer) {
      lines.push(
        '',
        '[KLIEN]',
        `Nama: ${overview.clientContext.customerName}`,
        `Kontak: ${overview.clientContext.phone}`,
        `Sub Akun: ${overview.booking.patientName || '-'}`,
      );
    }
    if (flags.booking) {
      lines.push(
        '',
        '[BOOKING]',
        `Dipesan: ${fmtDateTime(overview.booking.startAt)}`,
        ...(overview.booking.inpatientAdmittedAt ? [`Dirawat Inap: ${fmtDateTime(overview.booking.inpatientAdmittedAt)}`] : []),
        ...(overview.booking.inpatientDischargedAt ? [`Pulangkan Pasien: ${fmtDateTime(overview.booking.inpatientDischargedAt)}`] : []),
        `Lokasi: ${overview.booking.locationName}`,
        `Dokter Utama: ${overview.booking.leadDoctorName}`,
        ...(flags.price ? [`Total: ${fmtRp(overview.summary.grandTotal)}`, `Deposit: ${fmtRp(overview.summary.customerDeposit)} telah diterima`] : []),
        `Status: ${statusLabel}`,
      );
      if (overview.services.length > 0) {
        lines.push('', '[SERVIS]');
        overview.services.forEach((s) => {
          lines.push(`- ${s.serviceName} (${fmtDate(overview.booking.startAt)} ${fmtTime(overview.booking.startAt)}, ${s.durationMinutes} mnt, Staf: ${s.staffName})${flags.price ? ` — ${fmtRp(s.unitPrice)}` : ''}`);
        });
      }
    }
    if (flags.notes) {
      lines.push('', '[CATATAN]');
      if (overview.booking.notes) lines.push(`- Catatan Booking: ${overview.booking.notes}`);
      overview.clinicalNotes.forEach((n) => {
        const soap = [
          n.subjectiveText ? `S: ${n.subjectiveText}` : null,
          n.objectiveText ? `O: ${n.objectiveText}` : null,
          n.assessmentText ? `A: ${n.assessmentText}` : null,
          n.planText ? `P: ${n.planText}` : null,
        ].filter(Boolean).join(' | ');
        lines.push(`- [${fmtDateTime(n.createdAt)} • ${n.staffName}] ${n.diagnosisLabel}${soap ? ` (${soap})` : ''}`);
      });
    }
    if (flags.diagnosis && diagnosisEntries.length > 0) {
      lines.push('', '[DIAGNOSIS]', ...diagnosisEntries.map((d) => `- ${d}`));
    }
    if (flags.cart && overview.cartItems.length > 0) {
      lines.push('', '[KERANJANG PASIEN]');
      overview.cartItems.forEach((ci, idx) => {
        const nm = getProductName(ci);
        lines.push(`${idx + 1}. ${nm} x${ci.quantity}${flags.price ? ` (${fmtRp(ci.unitPrice)} => ${fmtRp(ci.lineTotal)})` : ''}`);
      });
    }
    return lines.join('\n');
  };

  const buildPrintHtml = (orientation: 'portrait' | 'landscape') => {
    const logoSrc = clinicBranding.logoUrl
      ? (clinicBranding.logoUrl.startsWith('http') || clinicBranding.logoUrl.startsWith('data:')
          ? clinicBranding.logoUrl
          : `${window.location.origin}${clinicBranding.logoUrl.startsWith('/') ? '' : '/'}${clinicBranding.logoUrl}`)
      : null;

    const clientHtml = flags.customer
      ? `
        <h2>Klien</h2>
        <table class="kv-table">
          <tr><th>Nama</th><td>${escHtml(overview.clientContext.customerName)}</td></tr>
          <tr><th>Kontak</th><td>${escHtml(overview.clientContext.phone)}${overview.clientContext.email && overview.clientContext.email !== '-' ? ` • ${escHtml(overview.clientContext.email)}` : ''}</td></tr>
          <tr><th>Sub Akun</th><td>${escHtml(overview.booking.patientName || '-')}${overview.booking.species ? ` (${escHtml(overview.booking.species)})` : ''}</td></tr>
        </table>`
      : '';

    const bookingHtml = flags.booking
      ? `
        <h2>Booking</h2>
        <table class="kv-table">
          <tr><th>Dipesan</th><td>${escHtml(fmtDateTime(overview.booking.startAt))}</td></tr>
          ${overview.booking.inpatientAdmittedAt ? `<tr><th>Dirawat Inap</th><td>${escHtml(fmtDateTime(overview.booking.inpatientAdmittedAt))}</td></tr>` : ''}
          ${overview.booking.inpatientDischargedAt ? `<tr><th>Pulangkan Pasien</th><td>${escHtml(fmtDateTime(overview.booking.inpatientDischargedAt))}</td></tr>` : ''}
          <tr><th>Lokasi</th><td>${escHtml(overview.booking.locationName)}</td></tr>
          <tr><th>Dokter Utama</th><td>${escHtml(overview.booking.leadDoctorName)}</td></tr>
          <tr><th>Fasilitas Admisi</th><td>${escHtml(overview.booking.facilityName)}</td></tr>
          ${
            flags.price
              ? `<tr><th>Total</th><td><strong>${escHtml(fmtRp(overview.summary.grandTotal))}</strong></td></tr>
                 <tr><th>Deposit</th><td>${escHtml(fmtRp(overview.summary.customerDeposit))} telah diterima</td></tr>`
              : ''
          }
          <tr><th>Status</th><td>${escHtml(statusLabel)}</td></tr>
        </table>

        <h2>Servis</h2>
        <table class="data-table">
          <thead>
            <tr>
              <th>Servis</th>
              <th>Tanggal</th>
              <th>Waktu</th>
              <th>Durasi</th>
              ${flags.price ? '<th class="num">Harga</th>' : ''}
              <th>Staf</th>
            </tr>
          </thead>
          <tbody>
            ${
              overview.services.length > 0
                ? overview.services
                    .map(
                      (s) => `
                <tr>
                  <td>${escHtml(s.serviceName)}</td>
                  <td>${escHtml(fmtDate(overview.booking.startAt))}</td>
                  <td>${escHtml(fmtTime(overview.booking.startAt))}</td>
                  <td>${s.durationMinutes} menit</td>
                  ${flags.price ? `<td class="num">${escHtml(fmtRp(s.unitPrice))}</td>` : ''}
                  <td>${escHtml(s.staffName)}</td>
                </tr>`,
                    )
                    .join('')
                : `<tr><td colspan="${flags.price ? 6 : 5}" class="muted">Belum ada servis tercatat.</td></tr>`
            }
          </tbody>
        </table>`
      : '';

    const notesHtml = flags.notes
      ? `
        <h2>Catatan</h2>
        <table class="data-table">
          <tbody>
            ${
              overview.booking.notes
                ? `<tr><td>
                    <div class="meta">Tercatat pada booking • Sub Akun: ${escHtml(overview.booking.patientName || '-')}</div>
                    <div>${escHtml(overview.booking.notes)}</div>
                   </td></tr>`
                : ''
            }
            ${overview.clinicalNotes
              .map(
                (n) => `
              <tr><td>
                <div class="meta">Tercatat: ${escHtml(fmtDateTime(n.createdAt))} (${escHtml(n.staffName)}) • Sub Akun: ${escHtml(overview.booking.patientName || '-')}</div>
                <div><strong>[${escHtml(n.noteCategory)}] ${escHtml(n.diagnosisLabel)}</strong></div>
                ${n.subjectiveText ? `<div><strong>S:</strong> ${escHtml(n.subjectiveText)}</div>` : ''}
                ${n.objectiveText ? `<div><strong>O:</strong> ${escHtml(n.objectiveText)}</div>` : ''}
                ${n.assessmentText ? `<div><strong>A:</strong> ${escHtml(n.assessmentText)}</div>` : ''}
                ${n.planText ? `<div><strong>P:</strong> ${escHtml(n.planText)}</div>` : ''}
              </td></tr>`,
              )
              .join('')}
            ${!overview.booking.notes && overview.clinicalNotes.length === 0 ? '<tr><td class="muted">Belum ada catatan klinis.</td></tr>' : ''}
          </tbody>
        </table>`
      : '';

    const diagnosisHtml =
      flags.diagnosis && diagnosisEntries.length > 0
        ? `
        <h2>Diagnosis</h2>
        <table class="data-table">
          <tbody>
            ${diagnosisEntries.map((d) => `<tr><td>${escHtml(d)}</td></tr>`).join('')}
          </tbody>
        </table>`
        : '';

    const cartHtml = flags.cart
      ? `
        <h2>Keranjang Pasien</h2>
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:32px">#</th>
              <th>Nama</th>
              <th>Tanggal</th>
              ${flags.price ? '<th class="num">Harga (RP)</th>' : ''}
              <th class="num">Kuantitas</th>
              ${flags.price ? '<th class="num">Total</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${
              overview.cartItems.length > 0
                ? overview.cartItems
                    .map((ci, idx) => {
                      const prodName = getProductName(ci);
                      return `
                <tr>
                  <td>${idx + 1}</td>
                  <td>
                    <div><strong>${escHtml(prodName)}</strong>${ci.isPrescribed ? ' <span class="badge">Resep</span>' : ''}</div>
                    ${ci.rxDefaultNote ? `<div class="meta">${escHtml(ci.rxDefaultNote)}</div>` : ''}
                  </td>
                  <td>${escHtml(fmtDate(ci.createdAt || overview.booking.startAt))}</td>
                  ${flags.price ? `<td class="num">${escHtml(fmtRp(ci.unitPrice))}</td>` : ''}
                  <td class="num">${ci.quantity}</td>
                  ${flags.price ? `<td class="num"><strong>${escHtml(fmtRp(ci.lineTotal))}</strong></td>` : ''}
                </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="${flags.price ? 6 : 4}" class="muted">Keranjang pasien kosong.</td></tr>`
            }
          </tbody>
        </table>`
      : '';

    const drawingsHtml =
      flags.drawings && drawings.length > 0
        ? `
        <h2>Gambar / Anotasi Diagram Anatomi</h2>
        <table class="data-table">
          <thead><tr><th>Diagram</th><th>Koordinat</th><th>Keterangan Temuan</th></tr></thead>
          <tbody>
            ${drawings.map((d) => `<tr><td>${escHtml(d.diagram)}</td><td>(${d.x}%, ${d.y}%)</td><td>${escHtml(d.label)} — ${escHtml(d.noteLabel)}</td></tr>`).join('')}
          </tbody>
        </table>`
        : '';

    const attachmentsHtml =
      flags.attachedImages && imageAttachments.length > 0
        ? `
        <h2>Lampiran Gambar</h2>
        <div class="att-grid">
          ${imageAttachments
            .map((a) => {
              const abs = a.fileUrl.startsWith('http') || a.fileUrl.startsWith('data:')
                ? a.fileUrl
                : `${window.location.origin}${a.fileUrl.startsWith('/') ? '' : '/'}${a.fileUrl}`;
              return `<div class="att-card"><img src="${escHtml(abs)}" alt="${escHtml(a.title)}" /><div class="meta">${escHtml(a.title)}</div></div>`;
            })
            .join('')}
        </div>`
        : '';

    return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(documentTitle)} - ${escHtml(overview.booking.patientName || overview.clientContext.customerName)}</title>
  <style>
    @page { size: A4 ${orientation}; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #1e293b; font-size: 12px; line-height: 1.45; margin: 0; padding: 16px; background: #fff; }
    .LetterHead { width: 100%; border-collapse: collapse; border-bottom: 2px solid #555; padding-bottom: 10px; margin-bottom: 16px; }
    .LetterHead td { vertical-align: middle; padding-bottom: 10px; }
    .letter-head-logo { max-height: 64px; max-width: 140px; object-fit: contain; }
    .lh-right { text-align: right; font-size: 11px; color: #334155; }
    .lh-name { font-size: 16px; font-weight: 700; color: #0f172a; }
    .main-document-title { text-align: center; font-size: 18px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; margin: 10px 0 18px; }
    h2 { font-size: 13px; font-weight: 700; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin: 16px 0 8px; }
    table.kv-table, table.data-table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
    table.kv-table th { width: 170px; text-align: left; padding: 5px 8px; background: #f8fafc; border: 1px solid #e2e8f0; font-weight: 600; color: #475569; }
    table.kv-table td { padding: 5px 8px; border: 1px solid #e2e8f0; }
    table.data-table th { text-align: left; padding: 6px 8px; background: #f1f5f9; border: 1px solid #cbd5e1; font-size: 11px; color: #334155; }
    table.data-table td { padding: 6px 8px; border: 1px solid #e2e8f0; vertical-align: top; }
    .num { text-align: right; white-space: nowrap; }
    .meta { font-size: 10px; color: #64748b; margin-bottom: 2px; }
    .muted { color: #94a3b8; font-style: italic; text-align: center; }
    .badge { display: inline-block; background: #e0e7ff; color: #3730a3; padding: 1px 5px; border-radius: 4px; font-size: 10px; font-weight: 700; }
    .att-grid { display: flex; flex-wrap: wrap; gap: 10px; }
    .att-card { width: 180px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px; text-align: center; }
    .att-card img { max-width: 100%; max-height: 140px; object-fit: contain; }
  </style>
</head>
<body>
  <table class="LetterHead">
    <tr>
      <td>${logoSrc ? `<img class="letter-head-logo" src="${escHtml(logoSrc)}" alt="${escHtml(clinicBranding.clinicName)}" />` : `<div class="lh-name">${escHtml(clinicBranding.clinicName)}</div>`}</td>
      <td class="lh-right">
        <div class="lh-name">${escHtml(clinicBranding.clinicName)}</div>
        ${clinicBranding.tagline ? `<div>${escHtml(clinicBranding.tagline)}</div>` : ''}
        ${clinicBranding.addressLine ? `<div>${escHtml(clinicBranding.addressLine)}</div>` : ''}
        ${(clinicBranding.email || clinicBranding.phone) ? `<div>${escHtml([clinicBranding.email, clinicBranding.phone].filter(Boolean).join(' • '))}</div>` : ''}
      </td>
    </tr>
  </table>
  <h1 class="main-document-title">${escHtml(documentTitle)}</h1>
  ${clientHtml}
  ${bookingHtml}
  ${notesHtml}
  ${diagnosisHtml}
  ${cartHtml}
  ${drawingsHtml}
  ${attachmentsHtml}
</body>
</html>`;
  };

  const handlePrint = (orientation: 'portrait' | 'landscape' = 'portrait') => {
    const html = buildPrintHtml(orientation);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
      }, 1000);
    }, 250);
  };

  const handleDownloadPdf = () => {
    const orientation = exportFormat === 'PDF_LANDSCAPE' ? 'landscape' : 'portrait';
    const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = 14;

    // Kop Surat (LetterHead)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(clinicBranding.clinicName || 'AssyaVetClinic', 14, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const rightLines = [
      clinicBranding.tagline,
      clinicBranding.addressLine,
      [clinicBranding.email, clinicBranding.phone].filter(Boolean).join(' • '),
    ].filter(Boolean) as string[];
    rightLines.forEach((line, idx) => {
      doc.text(line, pageWidth - 14, y + idx * 4.2, { align: 'right' });
    });
    y += Math.max(8, rightLines.length * 4.5 + 2);
    doc.setDrawColor(85, 85, 85);
    doc.setLineWidth(0.6);
    doc.line(14, y, pageWidth - 14, y);
    y += 8;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(documentTitle, pageWidth / 2, y, { align: 'center' });
    y += 8;

    const addSectionHeader = (title: string) => {
      if (y > doc.internal.pageSize.getHeight() - 28) {
        doc.addPage();
        y = 14;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(title, 14, y);
      y += 2;
    };

    if (flags.customer) {
      addSectionHeader('Klien');
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2 },
        columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold', fillColor: [248, 250, 252] } },
        body: [
          ['Nama', overview.clientContext.customerName],
          ['Kontak', `${overview.clientContext.phone}${overview.clientContext.email && overview.clientContext.email !== '-' ? ` • ${overview.clientContext.email}` : ''}`],
          ['Sub Akun', `${overview.booking.patientName || '-'}${overview.booking.species ? ` (${overview.booking.species})` : ''}`],
        ],
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    }

    if (flags.booking) {
      addSectionHeader('Booking');
      const bRows: string[][] = [
        ['Dipesan', fmtDateTime(overview.booking.startAt)],
        ...(overview.booking.inpatientAdmittedAt ? [['Dirawat Inap', fmtDateTime(overview.booking.inpatientAdmittedAt)]] : []),
        ...(overview.booking.inpatientDischargedAt ? [['Pulangkan Pasien', fmtDateTime(overview.booking.inpatientDischargedAt)]] : []),
        ['Lokasi', overview.booking.locationName],
        ['Dokter Utama', overview.booking.leadDoctorName],
        ['Fasilitas Admisi', overview.booking.facilityName],
        ...(flags.price
          ? [
              ['Total', fmtRp(overview.summary.grandTotal)],
              ['Deposit', `${fmtRp(overview.summary.customerDeposit)} telah diterima`],
            ]
          : []),
        ['Status', statusLabel],
      ];
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2 },
        columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold', fillColor: [248, 250, 252] } },
        body: bRows,
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

      addSectionHeader('Servis');
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2 },
        headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85] },
        head: [[
          'Servis',
          'Tanggal',
          'Waktu',
          'Durasi',
          ...(flags.price ? ['Harga'] : []),
          'Staf',
        ]],
        body: overview.services.map((s) => [
          s.serviceName,
          fmtDate(overview.booking.startAt),
          fmtTime(overview.booking.startAt),
          `${s.durationMinutes} menit`,
          ...(flags.price ? [fmtRp(s.unitPrice)] : []),
          s.staffName,
        ]),
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    }

    if (flags.notes) {
      addSectionHeader('Catatan');
      const noteRows: string[][] = [];
      if (overview.booking.notes) {
        noteRows.push([`Catatan Booking (${overview.booking.patientName || '-'}): ${overview.booking.notes}`]);
      }
      overview.clinicalNotes.forEach((n) => {
        const soap = [
          n.subjectiveText ? `S: ${n.subjectiveText}` : null,
          n.objectiveText ? `O: ${n.objectiveText}` : null,
          n.assessmentText ? `A: ${n.assessmentText}` : null,
          n.planText ? `P: ${n.planText}` : null,
        ].filter(Boolean).join(' | ');
        noteRows.push([`Tercatat: ${fmtDateTime(n.createdAt)} (${n.staffName})\n[${n.noteCategory}] ${n.diagnosisLabel}${soap ? `\n${soap}` : ''}`]);
      });
      if (noteRows.length === 0) noteRows.push(['Belum ada catatan klinis.']);
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        body: noteRows,
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    }

    if (flags.diagnosis && diagnosisEntries.length > 0) {
      addSectionHeader('Diagnosis');
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2 },
        body: diagnosisEntries.map((d) => [d]),
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    }

    if (flags.cart) {
      addSectionHeader('Keranjang Pasien');
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2 },
        headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85] },
        head: [[
          '#',
          'Nama',
          'Tanggal',
          ...(flags.price ? ['Harga (RP)'] : []),
          'Kuantitas',
          ...(flags.price ? ['Total'] : []),
        ]],
        body: overview.cartItems.length > 0
          ? overview.cartItems.map((ci, idx) => [
              String(idx + 1),
              `${getProductName(ci)}${ci.rxDefaultNote ? `\n${ci.rxDefaultNote}` : ''}`,
              fmtDate(ci.createdAt || overview.booking.startAt),
              ...(flags.price ? [fmtRp(ci.unitPrice)] : []),
              String(ci.quantity),
              ...(flags.price ? [fmtRp(ci.lineTotal)] : []),
            ])
          : [['-', 'Keranjang pasien kosong.', '-', ...(flags.price ? ['-'] : []), '-', ...(flags.price ? ['-'] : [])]],
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    }

    if (flags.drawings && drawings.length > 0) {
      addSectionHeader('Gambar / Anotasi Diagram Anatomi');
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2 },
        head: [['Diagram', 'Koordinat', 'Temuan']],
        body: drawings.map((d) => [d.diagram, `(${d.x}%, ${d.y}%)`, `${d.label} — ${d.noteLabel}`]),
      });
    }

    const safeName = (overview.booking.patientName || overview.clientContext.customerName || 'Booking').replace(/[^a-zA-Z0-9_-]+/g, '-');
    doc.save(`${isInpatient ? 'RawatInap' : 'Booking'}-${safeName}-${overview.booking.id.slice(0, 6)}.pdf`);
  };

  const handleConfirmExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportFeedback(null);
    window.localStorage.setItem(STORAGE_FORMAT_KEY, exportFormat);

    if (exportMethod === 'DOWNLOAD') {
      handleDownloadPdf();
      setExportSubModal(false);
      return;
    }

    if (!liveConnected) {
      setExportFeedback({ type: 'err', msg: 'Pengiriman email memerlukan koneksi API Live (MySQL) & konfigurasi SMTP di Pusat Pesan.' });
      return;
    }

    setExporting(true);
    try {
      await api.post(`/appointments/${overview.booking.id}/export-email`, {
        toEmail,
        subject: `${documentTitle} — ${overview.booking.patientName || overview.clientContext.customerName}`,
        textSummary: buildPlainTextSummary(),
      });
      setExportFeedback({ type: 'ok', msg: `Ringkasan berhasil dikirim ke ${toEmail}.` });
      window.setTimeout(() => setExportSubModal(false), 1200);
    } catch (err) {
      setExportFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Gagal mengirim email ekspor.' });
    } finally {
      setExporting(false);
    }
  };

  const flagItems: Array<{ key: keyof ExportFlags; label: string }> = [
    { key: 'customer', label: 'Klien' },
    { key: 'notes', label: 'Catatan' },
    { key: 'booking', label: 'Booking' },
    { key: 'cart', label: 'Keranjang Pasien' },
    { key: 'diagnosis', label: 'Diagnosis' },
    { key: 'price', label: 'Harga' },
    { key: 'simpleProductNames', label: 'Nama pengganti produk' },
    { key: 'drawings', label: 'Ekspor gambar' },
    { key: 'attachedImages', label: 'Ekspor lampiran gambar' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border bg-white shadow-2xl" style={{ borderColor: 'var(--border-default)' }}>
        {/* HEADER MODAL (Biru/Teal Header Bar ala Kreloses) */}
        <div className="flex items-center justify-between bg-teal-700 px-5 py-3 text-white">
          <div className="flex items-center gap-2 font-bold text-base">
            <FileText className="h-4 w-4" /> Booking
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white" aria-label="Tutup">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* PANEL OPSI ATAS: Keterangan yang tercantum */}
        <div className="border-b bg-sky-50/70 px-5 py-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
          <div className="mb-2 font-bold text-slate-700">Keterangan yang tercantum</div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {flagItems.map((it) => (
              <label key={it.key} className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={flags[it.key]}
                  onChange={() => setFlags((prev) => ({ ...prev, [it.key]: !prev[it.key] }))}
                  className="rounded border-slate-300 text-teal-700"
                />
                {it.label}
              </label>
            ))}
          </div>
        </div>

        {/* PANEL PRATINJAU TENGAH */}
        <div className="flex-1 overflow-y-auto bg-slate-100 p-4 sm:p-6">
          <div className="mx-auto max-w-3xl space-y-5 rounded-xl border bg-white p-5 sm:p-7 shadow-xs text-xs text-slate-800">
            <h1 className="text-center text-lg font-bold uppercase tracking-wide text-slate-900">
              {documentTitle}
            </h1>

            {flags.customer && (
              <div className="space-y-1.5">
                <h2 className="border-b pb-1 text-sm font-bold text-slate-900">Klien</h2>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      <tr className="border"><th className="w-40 bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Nama</th><td className="px-3 py-1.5">{overview.clientContext.customerName}</td></tr>
                      <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Kontak</th><td className="px-3 py-1.5">{overview.clientContext.phone}{overview.clientContext.email && overview.clientContext.email !== '-' ? ` • ${overview.clientContext.email}` : ''}</td></tr>
                      <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Sub Akun</th><td className="px-3 py-1.5">{overview.booking.patientName || '-'}{overview.booking.species ? ` (${overview.booking.species})` : ''}</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {flags.booking && (
              <>
                <div className="space-y-1.5">
                  <h2 className="border-b pb-1 text-sm font-bold text-slate-900">Booking</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <tbody>
                        <tr className="border"><th className="w-40 bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Dipesan</th><td className="px-3 py-1.5 tabular-nums">{fmtDateTime(overview.booking.startAt)}</td></tr>
                        {overview.booking.inpatientAdmittedAt && <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Dirawat Inap</th><td className="px-3 py-1.5 tabular-nums">{fmtDateTime(overview.booking.inpatientAdmittedAt)}</td></tr>}
                        {overview.booking.inpatientDischargedAt && <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Pulangkan Pasien</th><td className="px-3 py-1.5 tabular-nums">{fmtDateTime(overview.booking.inpatientDischargedAt)}</td></tr>}
                        <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Lokasi</th><td className="px-3 py-1.5">{overview.booking.locationName}</td></tr>
                        <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Dokter Utama</th><td className="px-3 py-1.5">{overview.booking.leadDoctorName}</td></tr>
                        <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Fasilitas Admisi</th><td className="px-3 py-1.5">{overview.booking.facilityName}</td></tr>
                        {flags.price && (
                          <>
                            <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Total</th><td className="px-3 py-1.5 font-bold tabular-nums text-teal-800">{fmtRp(overview.summary.grandTotal)}</td></tr>
                            <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Deposit</th><td className="px-3 py-1.5 tabular-nums">{fmtRp(overview.summary.customerDeposit)} telah diterima</td></tr>
                          </>
                        )}
                        <tr className="border"><th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r">Status</th><td className="px-3 py-1.5 font-semibold">{statusLabel}</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h2 className="border-b pb-1 text-sm font-bold text-slate-900">Servis</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr className="border">
                          <th className="px-3 py-1.5 text-left border-r">Servis</th>
                          <th className="px-3 py-1.5 text-left border-r">Tanggal</th>
                          <th className="px-3 py-1.5 text-left border-r">Waktu</th>
                          <th className="px-3 py-1.5 text-left border-r">Durasi</th>
                          {flags.price && <th className="px-3 py-1.5 text-right border-r">Harga</th>}
                          <th className="px-3 py-1.5 text-left">Staf</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.services.map((s) => (
                          <tr key={s.id} className="border">
                            <td className="px-3 py-1.5 font-medium border-r">{s.serviceName}</td>
                            <td className="px-3 py-1.5 tabular-nums border-r">{fmtDate(overview.booking.startAt)}</td>
                            <td className="px-3 py-1.5 tabular-nums border-r">{fmtTime(overview.booking.startAt)}</td>
                            <td className="px-3 py-1.5 border-r">{s.durationMinutes} menit</td>
                            {flags.price && <td className="px-3 py-1.5 text-right tabular-nums border-r">{fmtRp(s.unitPrice)}</td>}
                            <td className="px-3 py-1.5">{s.staffName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {flags.notes && (
              <div className="space-y-1.5">
                <h2 className="border-b pb-1 text-sm font-bold text-slate-900">Catatan</h2>
                <div className="divide-y rounded-lg border">
                  {overview.booking.notes && (
                    <div className="p-2.5">
                      <div className="text-[10px] text-slate-500">Catatan Booking • Sub Akun: {overview.booking.patientName || '-'}</div>
                      <div className="mt-0.5">{overview.booking.notes}</div>
                    </div>
                  )}
                  {overview.clinicalNotes.map((n) => (
                    <div key={n.id} className="p-2.5 space-y-0.5">
                      <div className="text-[10px] text-slate-500">Tercatat: {fmtDateTime(n.createdAt)} ({n.staffName}) • Sub Akun: {overview.booking.patientName || '-'}</div>
                      <div className="font-semibold">[{n.noteCategory}] {n.diagnosisLabel}</div>
                      {n.subjectiveText && <div><strong>S:</strong> {n.subjectiveText}</div>}
                      {n.objectiveText && <div><strong>O:</strong> {n.objectiveText}</div>}
                      {n.assessmentText && <div><strong>A:</strong> {n.assessmentText}</div>}
                      {n.planText && <div><strong>P:</strong> {n.planText}</div>}
                    </div>
                  ))}
                  {!overview.booking.notes && overview.clinicalNotes.length === 0 && (
                    <div className="p-3 text-center text-slate-400">Belum ada catatan klinis tercatat.</div>
                  )}
                </div>
              </div>
            )}

            {flags.diagnosis && diagnosisEntries.length > 0 && (
              <div className="space-y-1.5">
                <h2 className="border-b pb-1 text-sm font-bold text-slate-900">Diagnosis</h2>
                <ul className="list-disc pl-5 space-y-0.5">
                  {diagnosisEntries.map((d, idx) => <li key={idx} className="font-semibold text-teal-900">{d}</li>)}
                </ul>
              </div>
            )}

            {flags.cart && (
              <div className="space-y-1.5">
                <h2 className="border-b pb-1 text-sm font-bold text-slate-900">Keranjang Pasien</h2>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr className="border">
                        <th className="w-8 px-2.5 py-1.5 text-left border-r">#</th>
                        <th className="px-2.5 py-1.5 text-left border-r">Nama</th>
                        <th className="px-2.5 py-1.5 text-left border-r">Tanggal</th>
                        {flags.price && <th className="px-2.5 py-1.5 text-right border-r">Harga (RP)</th>}
                        <th className="px-2.5 py-1.5 text-right border-r">Kuantitas</th>
                        {flags.price && <th className="px-2.5 py-1.5 text-right">Total</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {overview.cartItems.map((ci, idx) => (
                        <tr key={ci.id} className="border">
                          <td className="px-2.5 py-1.5 border-r">{idx + 1}</td>
                          <td className="px-2.5 py-1.5 border-r">
                            <div className="font-semibold">
                              {getProductName(ci)}
                              {ci.isPrescribed && <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">Resep</span>}
                            </div>
                            {ci.rxDefaultNote && <div className="text-[10px] text-slate-500">{ci.rxDefaultNote}</div>}
                          </td>
                          <td className="px-2.5 py-1.5 tabular-nums border-r">{fmtDate(ci.createdAt || overview.booking.startAt)}</td>
                          {flags.price && <td className="px-2.5 py-1.5 text-right tabular-nums border-r">{fmtRp(ci.unitPrice)}</td>}
                          <td className="px-2.5 py-1.5 text-right tabular-nums border-r">{ci.quantity}</td>
                          {flags.price && <td className="px-2.5 py-1.5 text-right font-semibold tabular-nums">{fmtRp(ci.lineTotal)}</td>}
                        </tr>
                      ))}
                      {overview.cartItems.length === 0 && (
                        <tr className="border"><td colSpan={flags.price ? 6 : 4} className="px-3 py-4 text-center text-slate-400">Keranjang pasien kosong.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {flags.drawings && (
              <div className="space-y-1.5">
                <h2 className="border-b pb-1 text-sm font-bold text-slate-900">Gambar / Sketsa Diagram Anatomi</h2>
                {drawings.length > 0 ? (
                  <div className="space-y-1">
                    {drawings.map((d, idx) => (
                      <div key={idx} className="rounded-lg border bg-slate-50 px-3 py-1.5">
                        <strong>{d.diagram}</strong> ({d.x}%, {d.y}%): {d.label} <span className="text-slate-500">({d.noteLabel})</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-slate-400 italic">Tidak ada sketsa diagram anatomi tersimpan.</div>
                )}
              </div>
            )}

            {flags.attachedImages && (
              <div className="space-y-1.5">
                <h2 className="border-b pb-1 text-sm font-bold text-slate-900">Lampiran Gambar</h2>
                {imageAttachments.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {imageAttachments.map((att, idx) => (
                      <div key={idx} className="rounded-lg border p-2 text-center">
                        <img src={att.fileUrl} alt={att.title} className="mx-auto max-h-28 object-contain rounded" />
                        <div className="mt-1 text-[10px] font-medium text-slate-600 truncate">{att.title}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-slate-400 italic">Tidak ada lampiran gambar untuk pasien ini.</div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* BARIS AKSI & FOOTER */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-white px-5 py-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handlePrint('portrait')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 font-bold uppercase tracking-wide text-white hover:bg-teal-800"
            >
              <Printer className="h-3.5 w-3.5" /> CETAK
            </button>
            <button
              type="button"
              onClick={() => { setExportFeedback(null); setExportSubModal(true); }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-700 bg-white px-4 py-2 font-bold uppercase tracking-wide text-teal-800 hover:bg-teal-50"
            >
              <Download className="h-3.5 w-3.5" /> EKSPOR
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border px-4 py-2 font-bold uppercase tracking-wide text-slate-700 hover:bg-slate-50"
          >
            TUTUP
          </button>
        </div>
      </div>

      {/* SUB-MODAL: EKSPOR BOOKING */}
      {exportSubModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4">
          <form onSubmit={handleConfirmExport} className="w-full max-w-md space-y-4 overflow-hidden rounded-2xl border bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-teal-700 px-4 py-3 text-white">
              <span className="font-bold text-sm">Ekspor Booking</span>
              <button type="button" onClick={() => setExportSubModal(false)} className="rounded p-0.5 hover:bg-white/15">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-5 pb-5 text-xs">
              {exportFeedback && (
                <div className={`rounded-xl p-2.5 font-semibold ${exportFeedback.type === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
                  {exportFeedback.msg}
                </div>
              )}

              <label className="block font-semibold text-slate-700">
                Format *
                <select
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                  className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
                >
                  <option value="PDF_PORTRAIT">PDF - Potret</option>
                  <option value="PDF_LANDSCAPE">PDF - Lanskap</option>
                </select>
              </label>

              <label className="block font-semibold text-slate-700">
                Metode *
                <select
                  value={exportMethod}
                  onChange={(e) => setExportMethod(e.target.value as ExportMethod)}
                  className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
                >
                  <option value="DOWNLOAD">Unduh</option>
                  <option value="EMAIL">Email</option>
                </select>
              </label>

              {exportMethod === 'EMAIL' && (
                <label className="block font-semibold text-slate-700">
                  <span className="flex items-center gap-1"><Mail className="h-3.5 w-3.5 text-teal-700" /> Kepada (Email Penerima) *</span>
                  <input
                    type="email"
                    required
                    placeholder="nama@email.com"
                    value={toEmail}
                    onChange={(e) => setToEmail(e.target.value)}
                    className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal"
                  />
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button type="button" onClick={() => setExportSubModal(false)} className="rounded-xl border px-4 py-2 font-bold uppercase text-slate-600 hover:bg-slate-50">
                  BATAL
                </button>
                <button type="submit" disabled={exporting} className="rounded-xl bg-teal-700 px-5 py-2 font-bold uppercase text-white hover:bg-teal-800 disabled:opacity-50">
                  {exporting ? 'Mengirim...' : 'EKSPOR'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
