import React, { useState } from 'react';
import { Columns3, Download, Filter, Plus, Search, Trash2 } from 'lucide-react';

interface ColumnOption {
  key: string;
  label: string;
}

interface KrelosesToolbarProps {
  search: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  createLabel?: string;
  onCreate?: () => void;
  selectedCount?: number;
  onBulkDelete?: () => void;
  onExportCsv?: () => void;
  columns?: ColumnOption[];
  hiddenColumns?: string[];
  onToggleColumn?: (key: string) => void;
  filterContent?: React.ReactNode;
}

export const KrelosesToolbar: React.FC<KrelosesToolbarProps> = ({
  search,
  onSearchChange,
  searchPlaceholder = 'Cari...',
  createLabel = 'Baru',
  onCreate,
  selectedCount = 0,
  onBulkDelete,
  onExportCsv,
  columns,
  hiddenColumns = [],
  onToggleColumn,
  filterContent,
}) => {
  const [filterOpen, setFilterOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);

  return (
    <div className="space-y-3">
      <div
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border p-3"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {onCreate && (
            <button
              type="button"
              onClick={onCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" /> {createLabel}
            </button>
          )}

          {filterContent && (
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition"
              style={
                filterOpen
                  ? { backgroundColor: 'var(--brand-primary-soft)', color: 'var(--brand-primary)', borderColor: 'var(--brand-primary)' }
                  : { borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }
              }
            >
              <Filter className="h-3.5 w-3.5" /> Filter
            </button>
          )}

          {selectedCount > 0 && onBulkDelete && (
            <button
              type="button"
              onClick={onBulkDelete}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" /> Hapus ({selectedCount})
            </button>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full rounded-xl border bg-slate-50 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-teal-600 focus:bg-white"
              style={{ borderColor: 'var(--border-default)' }}
            />
          </div>

          {columns && onToggleColumn && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setConfigOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                style={{ borderColor: 'var(--border-default)' }}
              >
                <Columns3 className="h-3.5 w-3.5" /> Konfig
              </button>
              {configOpen && (
                <div
                  className="absolute right-0 z-30 mt-1.5 max-w-[calc(100vw-2rem)] w-48 rounded-xl border bg-white p-2.5"
                  style={{ borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-popover)' }}
                >
                  <div className="mb-1.5 text-[11px] font-bold uppercase text-slate-400">Kolom Tabel</div>
                  {columns.map((col) => (
                    <label key={col.key} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={!hiddenColumns.includes(col.key)}
                        onChange={() => onToggleColumn(col.key)}
                      />
                      {col.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {onExportCsv && (
            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              style={{ borderColor: 'var(--border-default)' }}
            >
              <Download className="h-3.5 w-3.5" /> Ekspor
            </button>
          )}
        </div>
      </div>

      {filterOpen && filterContent && (
        <div
          className="rounded-2xl border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
        >
          {filterContent}
        </div>
      )}
    </div>
  );
};

export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escape = (v: string | number | null | undefined) => {
    const s = String(v ?? '');
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
