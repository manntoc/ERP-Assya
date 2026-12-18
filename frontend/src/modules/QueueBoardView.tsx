import React, { useEffect, useState } from 'react';
import { Monitor, PhoneCall, CheckCircle2, Play, Plus, RefreshCw, SkipForward, CreditCard, X } from 'lucide-react';
import type { CustomerItem, QueueTokenItem } from '../types/erp';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';

interface QueueBoardViewProps {
  tokens: QueueTokenItem[];
  customers?: CustomerItem[];
  activeLocationId?: string;
  liveConnected?: boolean;
  onTransition: (tokenId: string, action: string, counterLabel?: string) => void;
  onRefresh?: () => Promise<void>;
}

const COLUMNS: Array<{ status: QueueTokenItem['status']; title: string }> = [
  { status: 'WAITING', title: 'Menunggu' },
  { status: 'CALLED', title: 'Dipanggil' },
  { status: 'IN_SERVICE', title: 'Sedang Dilayani' },
  { status: 'READY_FOR_PAYMENT', title: 'Siap Bayar' },
];

export const QueueBoardView: React.FC<QueueBoardViewProps> = ({
  tokens,
  customers = [],
  activeLocationId = '',
  liveConnected = false,
  onTransition,
  onRefresh,
}) => {
  const [tvMode, setTvMode] = useState(false);
  const [autoSync, setAutoSync] = useState(true);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkCustId, setWalkCustId] = useState(customers[0]?.id ?? '');
  const [walkSubId, setWalkSubId] = useState(customers[0]?.subAccounts[0]?.id ?? '');
  const [walkLane, setWalkLane] = useState<'CONSULTATION' | 'GROOMING' | 'PAYMENT'>('CONSULTATION');

  useEffect(() => {
    if (!autoSync || !onRefresh) return;
    const timer = window.setInterval(() => {
      void onRefresh();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [autoSync, onRefresh]);

  const activeCalled = tokens.find((t) => t.status === 'CALLED') ?? tokens.find((t) => t.status === 'IN_SERVICE');
  const waitingList = tokens.filter((t) => t.status === 'WAITING').slice(0, 6);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Papan Antrean Real-Time
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Alur antrean deterministik: Menunggu → Dipanggil → Dilayani → Siap Bayar → Selesai.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setWalkCustId(customers[0]?.id ?? '');
              setWalkSubId(customers[0]?.subAccounts[0]?.id ?? '');
              setWalkInOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-3.5 w-3.5" /> Ambil Antrean Walk-In
          </button>
          <button
            type="button"
            onClick={() => setAutoSync((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition"
            style={
              autoSync
                ? { backgroundColor: '#ECFDF5', color: '#047857', borderColor: '#A7F3D0' }
                : { backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', borderColor: 'var(--border-default)' }
            }
          >
            <RefreshCw className={`h-3.5 w-3.5 ${autoSync ? 'animate-spin' : ''}`} />
            {autoSync ? 'Live Sync (3 dtk)' : 'Sync Dijeda'}
          </button>
          <button
            type="button"
            onClick={() => setTvMode((v) => !v)}
            className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition"
            style={
              tvMode
                ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF', borderColor: 'var(--brand-primary)' }
                : { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', borderColor: 'var(--border-default)' }
            }
          >
            <Monitor className="h-4 w-4" />
            {tvMode ? 'Kembali ke Mode Staf' : 'Mode Layar TV Ruang Tunggu'}
          </button>
        </div>
      </div>

      {tvMode ? (
        <div className="grid grid-cols-1 gap-4 rounded-3xl bg-slate-950 p-4 text-white sm:gap-6 sm:p-8 lg:grid-cols-12">
          <div className="flex flex-col justify-between rounded-2xl bg-teal-900/40 p-5 ring-1 ring-teal-500/40 sm:p-8 lg:col-span-7">
            <div className="text-sm font-semibold uppercase tracking-widest text-teal-300">
              Panggilan Saat Ini
            </div>
            {activeCalled ? (
              <div className="my-6 sm:my-8">
                <div className="text-5xl font-bold tracking-tight tabular-nums text-white sm:text-7xl">
                  {activeCalled.displayCode}
                </div>
                <div className="mt-4 text-2xl font-semibold text-teal-100">
                  {activeCalled.patientName ? `${activeCalled.patientName} (${activeCalled.customerName})` : activeCalled.customerName}
                </div>
                <div className="mt-2 inline-flex rounded-full bg-teal-500/20 px-4 py-1 text-lg font-medium text-teal-200">
                  Silakan menuju: {activeCalled.counterLabel ?? activeCalled.laneName}
                </div>
              </div>
            ) : (
              <div className="my-12 text-xl text-slate-400">Belum ada panggilan aktif.</div>
            )}
            <div className="text-xs text-teal-300/80">
              AssyaVetClinic — Display Antrean Otomatis
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900 p-6 ring-1 ring-slate-800 lg:col-span-5">
            <div className="mb-4 text-sm font-semibold uppercase tracking-wider text-slate-400">
              Antrean Berikutnya ({waitingList.length})
            </div>
            <div className="space-y-3">
              {waitingList.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-xl bg-slate-800/80 px-4 py-3"
                >
                  <div>
                    <div className="text-xl font-bold tabular-nums text-white">{item.displayCode}</div>
                    <div className="text-xs text-slate-400">{item.laneName}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-medium text-slate-100">
                      {item.patientName ?? item.customerName}
                    </div>
                    <div className="text-xs text-slate-400">{item.customerName}</div>
                  </div>
                </div>
              ))}
              {waitingList.length === 0 && (
                <div className="py-8 text-center text-sm text-slate-500">Tidak ada antrean menunggu.</div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const items = tokens.filter((t) => t.status === col.status);
            return (
              <div
                key={col.status}
                className="flex flex-col rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--bg-surface-subtle)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    {col.title}
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
                    {items.length}
                  </span>
                </div>

                <div className="space-y-3">
                  {items.map((token) => (
                    <div
                      key={token.id}
                      className="rounded-xl border bg-white p-3.5"
                      style={{ borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-lg font-bold tabular-nums text-teal-700">
                          {token.displayCode}
                        </span>
                        <StatusPill status={token.status} />
                      </div>
                      <div className="mt-1.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {token.patientName ? `${token.patientName}${token.species ? ` (${token.species})` : ''}` : token.customerName}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Pemilik: {token.customerName} • {token.laneName}
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {token.status === 'WAITING' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onTransition(token.id, 'CALL', 'Poli 1')}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
                            >
                              <PhoneCall className="h-3 w-3" /> Panggil
                            </button>
                            <button
                              type="button"
                              onClick={() => onTransition(token.id, 'SKIP')}
                              className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              <SkipForward className="h-3 w-3" /> Lewati
                            </button>
                          </>
                        )}
                        {token.status === 'CALLED' && (
                          <button
                            type="button"
                            onClick={() => onTransition(token.id, 'START_SERVICE')}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                          >
                            <Play className="h-3 w-3" /> Mulai Layani
                          </button>
                        )}
                        {token.status === 'IN_SERVICE' && (
                          <button
                            type="button"
                            onClick={() => onTransition(token.id, 'READY_PAYMENT')}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                          >
                            <CreditCard className="h-3 w-3" /> Siap Bayar
                          </button>
                        )}
                        {token.status === 'READY_FOR_PAYMENT' && (
                          <button
                            type="button"
                            onClick={() => onTransition(token.id, 'COMPLETE')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Selesai
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {items.length === 0 && (
                    <div className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-400">
                      Kosong
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {walkInOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const targetCust = walkCustId || customers[0]?.id;
              if (!targetCust) return;
              if (liveConnected && activeLocationId) {
                await api.post('/queue/tokens', {
                  locationId: activeLocationId,
                  customerId: targetCust,
                  subAccountId: walkSubId || null,
                  laneName: walkLane,
                });
                if (onRefresh) await onRefresh();
              }
              setWalkInOpen(false);
            }}
            className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6"
          >
            <div className="flex items-center justify-between"><h2 className="text-base font-bold">Terbitkan Nomor Antrean Walk-In</h2><button type="button" onClick={() => setWalkInOpen(false)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-3 text-sm">
              <select
                value={walkCustId || customers[0]?.id}
                onChange={(e) => {
                  setWalkCustId(e.target.value);
                  setWalkSubId(customers.find((c) => c.id === e.target.value)?.subAccounts[0]?.id ?? '');
                }}
                className="w-full rounded-xl border px-3 py-2"
              >
                {customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
              </select>
              <select value={walkSubId} onChange={(e) => setWalkSubId(e.target.value)} className="w-full rounded-xl border px-3 py-2">
                <option value="">-- Pasien (Opsional) --</option>
                {(customers.find((c) => c.id === (walkCustId || customers[0]?.id))?.subAccounts ?? []).map((sa) => (
                  <option key={sa.id} value={sa.id}>{sa.name}</option>
                ))}
              </select>
              <select value={walkLane} onChange={(e) => setWalkLane(e.target.value as 'CONSULTATION' | 'GROOMING' | 'PAYMENT')} className="w-full rounded-xl border px-3 py-2">
                <option value="CONSULTATION">Poli Konsultasi (Prefix A)</option>
                <option value="GROOMING">Grooming (Prefix G)</option>
                <option value="PAYMENT">Kasir Pembayaran (Prefix P)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setWalkInOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Cetak Nomor Antrean</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
