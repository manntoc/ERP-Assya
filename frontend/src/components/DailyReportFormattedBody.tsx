import React, { useState } from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';

export interface DailyReportFormattedSection {
  title: string;
  items: string[];
}

interface DailyReportFormattedBodyProps {
  rawSummaryText: string;
  formattedGreeting?: string | null;
  formattedIntro?: string | null;
  formattedSections?: DailyReportFormattedSection[] | null;
  formattedClosing?: string | null;
  formattedText?: string | null;
  aiModelUsed?: string | null;
  staffMode?: boolean;
}

/**
 * Renders the Pawrents-ready structured sections when AI formatting succeeded,
 * falling back cleanly to the raw clinical summary for legacy/unformatted entries.
 */
export const DailyReportFormattedBody: React.FC<DailyReportFormattedBodyProps> = ({
  rawSummaryText,
  formattedGreeting,
  formattedIntro,
  formattedSections,
  formattedClosing,
  formattedText,
  aiModelUsed,
  staffMode = false,
}) => {
  const [copied, setCopied] = useState(false);
  const hasFormatted = Boolean(formattedSections && formattedSections.length > 0);

  if (!hasFormatted) {
    return <p className="text-slate-800 whitespace-pre-line">{rawSummaryText}</p>;
  }

  return (
    <div className="space-y-2 text-slate-800">
      {staffMode && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
            <Sparkles className="h-3 w-3" /> Dirapikan AI{aiModelUsed ? ` (${aiModelUsed})` : ''}
          </span>
          {formattedText && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(formattedText);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Tersalin' : 'Salin Format WA'}
            </button>
          )}
        </div>
      )}

      {formattedGreeting && <p className="text-slate-700 font-medium">{formattedGreeting}</p>}
      {formattedIntro && <p className="text-slate-800">{formattedIntro}</p>}

      <div className="space-y-2 pt-0.5">
        {formattedSections!.map((sec, idx) => (
          <div key={`${sec.title}-${idx}`} className="space-y-0.5">
            <div className="font-bold text-slate-900">{sec.title}:</div>
            <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
              {sec.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {formattedClosing && <p className="pt-0.5 text-slate-700">{formattedClosing}</p>}

      {staffMode && rawSummaryText && (
        <details className="pt-1 text-[11px] text-slate-500">
          <summary className="cursor-pointer font-semibold hover:text-slate-700">Lihat Catatan Asli Paramedis</summary>
          <p className="mt-1 rounded-lg bg-slate-50 p-2 text-slate-600 whitespace-pre-line border">{rawSummaryText}</p>
        </details>
      )}
    </div>
  );
};
