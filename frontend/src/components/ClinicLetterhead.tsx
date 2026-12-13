import React from 'react';
import type { ClinicBranding } from '../types/erp';

export const DEFAULT_BRANDING: ClinicBranding = {
  clinicName: 'Assya Clinic & Veterinary ERP',
  logoUrl: null,
  tagline: 'Klinik Hewan & Layanan Kesehatan Terpadu',
  phone: '',
  email: '',
  addressLine: '',
  receiptFooter: 'Terima kasih atas kepercayaan Anda merawat hewan kesayangan bersama kami.',
};

interface ClinicLetterheadProps {
  branding?: ClinicBranding;
  subtitle?: string;
}

export const ClinicLetterhead: React.FC<ClinicLetterheadProps> = ({ branding = DEFAULT_BRANDING, subtitle }) => (
  <div className="flex items-start gap-3">
    {branding.logoUrl ? (
      <img src={branding.logoUrl} alt={branding.clinicName} className="h-11 w-11 rounded-xl border object-contain bg-white p-0.5 shrink-0" />
    ) : (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-base font-bold text-white">
        {branding.clinicName.charAt(0).toUpperCase() || 'A'}
      </div>
    )}
    <div className="min-w-0">
      <h2 className="text-base font-bold text-slate-900 leading-tight">{branding.clinicName}</h2>
      {branding.tagline && <div className="text-[11px] text-slate-500">{branding.tagline}</div>}
      {(branding.addressLine || branding.phone || branding.email) && (
        <div className="text-[11px] text-slate-500">
          {[branding.addressLine, branding.phone, branding.email].filter(Boolean).join(' • ')}
        </div>
      )}
      {subtitle && <p className="mt-0.5 text-xs font-semibold text-teal-800">{subtitle}</p>}
    </div>
  </div>
);
