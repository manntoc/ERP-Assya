import React, { useEffect, useState } from 'react';
import { BarChart3, Download, Play } from 'lucide-react';
import type { LocationItem } from '../types/erp';
import { exportRowsToCsv } from '../components/KrelosesToolbar';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface ReportsViewProps {
  locations: LocationItem[];
  liveConnected: boolean;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ locations, liveConnected }) => {
  const [catalog, setCatalog] = useState<Record<string, string[]>>({
    'Frequently Used': ['Products - Low stock', 'Sales - Unpaid', 'Customers - Credit balances'],
    Products: ['Products - Low stock', 'Products - Psychotropic substances'],
    Sales: ['Sales - Unpaid'],
    Bookings: ['Bookings - By status'],
  });
  const [selectedReport, setSelectedReport] = useState('Products - Low stock');
  const [locationId, setLocationId] = useState('');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);

  const runSelectedReport = async (key: string, locOverride?: string, silent = false) => {
    setSelectedReport(key);
    if (!liveConnected) return;
    const locParam = locOverride !== undefined ? locOverride : locationId;
    const url = `/reports/run?reportKey=${encodeURIComponent(key)}${locParam ? `&locationId=${encodeURIComponent(locParam)}` : ''}${silent ? '&silent=1' : ''}`;
    const res = await api.get<{ reportKey: string; rows: Array<Record<string, unknown>> }>(url);
    setRows(res.rows);
  };

  useEffect(() => {
    if (!liveConnected) return;
    void api.get<Record<string, string[]>>('/reports/catalog').then(setCatalog);
    void runSelectedReport(selectedReport, locationId, true);
  }, [liveConnected]);

  useRealtimePoll(() => runSelectedReport(selectedReport, locationId, true), 20000, liveConnected);

  const headers = rows[0] ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Katalog Laporan &amp; Ekspor</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>9 kelompok laporan Kreloses dengan eksekusi live &amp; ekspor CSV ber-audit log.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={locationId}
            onChange={(e) => {
              const nextLoc = e.target.value;
              setLocationId(nextLoc);
              void runSelectedReport(selectedReport, nextLoc);
            }}
            className="rounded-xl border bg-white px-3 py-2 text-xs font-semibold"
          >
            <option value="">Semua Cabang / Lokasi</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          {rows.length > 0 && (
            <button
              type="button"
              onClick={() => exportRowsToCsv(`${selectedReport}.csv`, headers, rows.map((r) => headers.map((h) => String(r[h] ?? ''))))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
            >
              <Download className="h-4 w-4" /> Ekspor CSV
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-2xl border bg-white p-4 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
          {Object.entries(catalog).map(([cat, list]) => (
            <div key={cat}>
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">{cat}</div>
              <div className="space-y-1">
                {list.map((rep) => {
                  const fullKey = cat === 'Frequently Used' ? rep : `${cat} - ${rep}`;
                  return (
                    <button
                      key={fullKey}
                      type="button"
                      onClick={() => void runSelectedReport(fullKey)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium hover:bg-slate-50"
                      style={selectedReport === fullKey ? { backgroundColor: 'var(--brand-primary-soft)', color: 'var(--brand-primary)', fontWeight: 700 } : undefined}
                    >
                      <span>{rep}</span>
                      <Play className="h-3 w-3" />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border bg-white p-5 lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
          <div className="mb-4 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-teal-700" />
            <h2 className="font-bold text-sm">Hasil Laporan: {selectedReport}</h2>
          </div>
          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr>{headers.map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {rows.map((r, i) => (
                    <tr key={i}>{headers.map((h) => <td key={h} className="px-3 py-2 tabular-nums">{String(r[h] ?? '-')}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed py-12 text-center text-xs text-slate-400">
              Klik salah satu laporan di panel kiri untuk menjalankan kueri laporan dari MySQL.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
