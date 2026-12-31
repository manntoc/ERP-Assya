import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, BedDouble, PawPrint, Plus, RefreshCw, ShieldAlert, Sparkles, Wallet, X } from 'lucide-react';
import type { LocationItem } from '../types/erp';
import { api } from '../services/api';
import { useRealtimePoll } from '../utils/realtimeSync';

interface OccupantFinancial {
  runningBill: number;
  depositBalance: number;
  estimatedCostCeiling: number | null;
  uncoveredAmount: number;
  remainingDeposit: number;
  alertLevel: 'SAFE' | 'DEPOSIT_LOW' | 'DEPOSIT_DEFICIT' | 'OVER_CEILING';
}

interface CageOccupant {
  appointmentId: string;
  customerId: string;
  customerName: string;
  subAccountId: string | null;
  patientName: string;
  species: string | null;
  breed: string | null;
  photoUrl: string | null;
  leadDoctorName: string;
  admittedAt: string;
  dayNumber: number;
  diagnosis: string | null;
  alertFlags: string[];
  pendingTasksCount: number;
  financial: OccupantFinancial;
}

interface CageCardRow {
  id: string;
  locationId: string;
  locationName: string;
  name: string;
  wardZone: 'GENERAL' | 'ICU' | 'ISOLATION' | 'BOARDING';
  capacity: number;
  unitLabel: string;
  dailyRate: number;
  cageStatus: 'AVAILABLE' | 'OCCUPIED' | 'STERILIZATION' | 'MAINTENANCE';
  lastSterilizedAt: string | null;
  occupantsCount: number;
  occupants: CageOccupant[];
}

interface WardBoardResponse {
  kpis: {
    totalCages: number;
    availableCages: number;
    occupiedCages: number;
    sterilizationCages: number;
    isolationOccupied: number;
    billingAlertsCount: number;
  };
  cages: CageCardRow[];
  unassignedPatients: CageOccupant[];
}

interface InpatientWardBoardProps {
  locations: LocationItem[];
  liveConnected: boolean;
  onOpenPatientWorkspace: (appointmentId: string) => void;
}

const ZONE_META: Record<CageCardRow['wardZone'], { label: string; badgeClass: string }> = {
  GENERAL: { label: 'Bangsal Umum / Pasca-Bedah', badgeClass: 'bg-teal-100 text-teal-900 border-teal-200' },
  ICU: { label: 'ICU & Terapi Oksigen', badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-200' },
  ISOLATION: { label: 'Isolasi Menular (Parvo / Panleuko / Calici)', badgeClass: 'bg-rose-100 text-rose-900 border-rose-200' },
  BOARDING: { label: 'Rawat Sehat / Pet Boarding', badgeClass: 'bg-sky-100 text-sky-900 border-sky-200' },
};

const fmtIdr = (v: number) => `Rp ${Math.round(v).toLocaleString('id-ID')}`;

export const InpatientWardBoard: React.FC<InpatientWardBoardProps> = ({
  locations,
  liveConnected,
  onOpenPatientWorkspace,
}) => {
  const [board, setBoard] = useState<WardBoardResponse | null>(null);
  const [zoneFilter, setZoneFilter] = useState<'ALL' | CageCardRow['wardZone']>('ALL');
  const [locFilter, setLocFilter] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const [accruing, setAccruing] = useState(false);

  const [addCageOpen, setAddCageOpen] = useState(false);
  const [cageForm, setCageForm] = useState({
    locationId: locations[0]?.id ?? '',
    name: '',
    wardZone: 'GENERAL' as CageCardRow['wardZone'],
    dailyRate: '125000',
    capacity: '1',
    unitLabel: 'Kandang',
  });

  const [transferModal, setTransferModal] = useState<{ appointmentId: string; patientName: string; currentCageId?: string } | null>(null);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferReason, setTransferReason] = useState('Pindah bangsal / penyesuaian perawatan');
  const [markSteril, setMarkSteril] = useState(true);

  const loadBoard = async (loc = locFilter) => {
    if (!liveConnected) return;
    const qs = loc ? `?locationId=${encodeURIComponent(loc)}` : '';
    const data = await api.get<WardBoardResponse>(`/inpatient/ward-board${qs}`);
    setBoard(data);
  };

  useEffect(() => {
    void loadBoard(locFilter);
  }, [liveConnected, locFilter]);

  useRealtimePoll(() => loadBoard(locFilter), 12000, liveConnected);

  const availableCages = (board?.cages ?? []).filter(
    (c) => c.cageStatus === 'AVAILABLE' || (c.cageStatus === 'OCCUPIED' && c.occupantsCount < c.capacity),
  );

  const visibleCages = (board?.cages ?? []).filter((c) => zoneFilter === 'ALL' || c.wardZone === zoneFilter);

  return (
    <div className="space-y-5">
      {/* KPI CARDS */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs">
        <div className="rounded-2xl border bg-white p-4">
          <div className="text-slate-500">Total Kandang</div>
          <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{board?.kpis.totalCages ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="text-emerald-800 font-semibold">Siap Pakai</div>
          <div className="mt-1 text-xl font-bold text-emerald-800 tabular-nums">{board?.kpis.availableCages ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-4">
          <div className="text-purple-900 font-semibold">Terisi Pasien</div>
          <div className="mt-1 text-xl font-bold text-purple-900 tabular-nums">{board?.kpis.occupiedCages ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-amber-300 bg-amber-50/80 p-4">
          <div className="text-amber-900 font-semibold">Wajib Sterilisasi</div>
          <div className="mt-1 text-xl font-bold text-amber-800 tabular-nums">{board?.kpis.sterilizationCages ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
          <div className="text-rose-900 font-semibold">Isolasi Terisi</div>
          <div className="mt-1 text-xl font-bold text-rose-800 tabular-nums">{board?.kpis.isolationOccupied ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-red-300 bg-red-50/80 p-4">
          <div className="text-red-900 font-semibold">Alert Deposit / Biaya</div>
          <div className="mt-1 text-xl font-bold text-red-800 tabular-nums">{board?.kpis.billingAlertsCount ?? 0}</div>
        </div>
      </div>

      {/* TOOLBAR */}
      <div
        className="flex flex-col gap-2.5 rounded-2xl border bg-white p-3 text-xs xl:flex-row xl:items-center xl:justify-between"
        style={{ borderColor: 'var(--border-default)' }}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select
            value={locFilter}
            onChange={(e) => setLocFilter(e.target.value)}
            className="h-8 max-w-[175px] truncate rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-teal-600"
          >
            <option value="">Semua Cabang</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>

          <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50/90 p-0.5">
            {(['ALL', 'GENERAL', 'ICU', 'ISOLATION', 'BOARDING'] as const).map((z) => {
              const active = zoneFilter === z;
              return (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoneFilter(z)}
                  className={`h-7 whitespace-nowrap rounded-lg px-2.5 font-semibold transition ${
                    active
                      ? 'bg-teal-700 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {z === 'ALL' ? 'Semua Bangsal' : z === 'GENERAL' ? 'Umum/Bedah' : z === 'ICU' ? 'ICU/Oksigen' : z === 'ISOLATION' ? 'Isolasi Virus' : 'Boarding'}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 xl:justify-end">
          <button
            type="button"
            disabled={!liveConnected || accruing}
            title="Tagihkan Sewa Kandang Hari Ini"
            onClick={async () => {
              setAccruing(true);
              try {
                const res = await api.post<{ appointmentsProcessed: number; daysAdded: number; totalAmountAdded: number }>('/inpatient/accrue-daily-charges');
                setNotice(`Auto-billing sewa kandang selesai: ${res.appointmentsProcessed} pasien diperiksa, +${res.daysAdded} hari ditambahkan (${fmtIdr(res.totalAmountAdded)}).`);
                await loadBoard();
              } finally {
                setAccruing(false);
              }
            }}
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl border border-purple-300 bg-purple-50/60 px-3 font-semibold text-purple-800 transition hover:bg-purple-100/70 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${accruing ? 'animate-spin' : ''}`} /> {accruing ? 'Menagih...' : 'Tagih Sewa Hari Ini'}
          </button>
          <button
            type="button"
            onClick={() => setAddCageOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl bg-teal-700 px-3 font-semibold text-white shadow-2xs transition hover:bg-teal-800"
          >
            <Plus className="h-3.5 w-3.5" /> Tambah Kandang
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {notice}
        </div>
      )}

      {/* UNASSIGNED INPATIENTS */}
      {(board?.unassignedPatients.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/70 p-4 space-y-2.5 text-xs">
          <div className="font-bold text-amber-950 flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-700" /> Pasien Rawat Inap Belum Ditempatkan ke Nomor Kandang ({board?.unassignedPatients.length})
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {board?.unassignedPatients.map((up) => (
              <div key={up.appointmentId} className="flex items-center justify-between gap-2 rounded-xl border bg-white p-3">
                <div>
                  <div className="font-bold text-slate-900">{up.patientName} <span className="text-slate-500 font-normal">({up.customerName})</span></div>
                  <div className="text-slate-500">Hari ke-{up.dayNumber} • Tagihan: {fmtIdr(up.financial.runningBill)}</div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTransferTargetId(availableCages[0]?.id ?? '');
                      setTransferModal({ appointmentId: up.appointmentId, patientName: up.patientName });
                    }}
                    className="rounded-lg bg-purple-700 px-2.5 py-1 font-semibold text-white"
                  >
                    Pilih Kandang
                  </button>
                  <button type="button" onClick={() => onOpenPatientWorkspace(up.appointmentId)} className="rounded-lg border px-2 py-1 font-semibold">Detail</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VISUAL CAGE GRID */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibleCages.map((cg) => {
          const zMeta = ZONE_META[cg.wardZone] || ZONE_META.GENERAL;
          const borderStyle = cg.cageStatus === 'STERILIZATION'
            ? 'border-2 border-amber-400 bg-amber-50/30'
            : cg.cageStatus === 'OCCUPIED'
              ? (cg.wardZone === 'ISOLATION' ? 'border-2 border-rose-400 bg-white' : 'border-2 border-purple-300 bg-white')
              : cg.cageStatus === 'MAINTENANCE'
                ? 'border border-slate-300 bg-slate-100/70'
                : 'border border-emerald-200 bg-white';

          return (
            <div key={cg.id} className={`rounded-2xl p-4 shadow-sm space-y-3 text-xs ${borderStyle}`}>
              <div className="flex items-start justify-between gap-2 border-b pb-2.5">
                <div>
                  <div className="flex items-center gap-1.5">
                    <BedDouble className="h-4 w-4 text-teal-700" />
                    <span className="text-sm font-bold text-slate-900">{cg.name}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${zMeta.badgeClass}`}>{zMeta.label}</span>
                    <span className="text-[11px] font-semibold text-slate-600 tabular-nums">{fmtIdr(cg.dailyRate)}/hari</span>
                  </div>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  cg.cageStatus === 'AVAILABLE' ? 'bg-emerald-100 text-emerald-800'
                  : cg.cageStatus === 'OCCUPIED' ? 'bg-purple-100 text-purple-900'
                  : cg.cageStatus === 'STERILIZATION' ? 'bg-amber-200 text-amber-950'
                  : 'bg-slate-200 text-slate-700'
                }`}>
                  {cg.cageStatus === 'AVAILABLE' ? 'TERSEDIA'
                    : cg.cageStatus === 'OCCUPIED' ? `TERISI (${cg.occupantsCount}/${cg.capacity})`
                    : cg.cageStatus === 'STERILIZATION' ? 'WAJIB DISINFEKSI'
                    : 'MAINTENANCE'}
                </span>
              </div>

              {cg.cageStatus === 'STERILIZATION' && (
                <div className="rounded-xl bg-amber-100/80 p-3 space-y-2 text-amber-950">
                  <div className="font-semibold">Kandang bekas rawat inap belum disterilkan. Dilarang memasukkan pasien baru sebelum disinfeksi selesai.</div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.post(`/inpatient/cages/${cg.id}/sterilize`);
                      setNotice(`Kandang ${cg.name} telah disterilisasi & siap dipakai kembali.`);
                      await loadBoard();
                    }}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-2 font-bold text-white hover:bg-emerald-800"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Tandai Selesai Sterilisasi (Siap Pakai)
                  </button>
                </div>
              )}

              {cg.cageStatus === 'AVAILABLE' && (
                <div className="py-5 text-center text-slate-400">
                  Kandang bersih &amp; siap ditempati ({cg.locationName}).
                  {cg.lastSterilizedAt && <div className="mt-1 text-[10px] text-emerald-700">Disinfeksi terakhir: {new Date(cg.lastSterilizedAt).toLocaleString('id-ID')}</div>}
                </div>
              )}

              {cg.occupants.map((occ) => {
                const fin = occ.financial;
                const isFinAlert = fin.alertLevel !== 'SAFE';
                return (
                  <div key={occ.appointmentId} className="rounded-xl border bg-slate-50/70 p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        {occ.photoUrl ? (
                          <img src={occ.photoUrl} alt={occ.patientName} className="h-10 w-10 rounded-xl object-cover border" />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-100 text-purple-800"><PawPrint className="h-5 w-5" /></div>
                        )}
                        <div>
                          <div className="font-bold text-sm text-slate-900">{occ.patientName} <span className="text-[11px] font-normal text-slate-500">({occ.species || 'Pet'})</span></div>
                          <div className="text-[11px] text-slate-600">Pemilik: {occ.customerName} • Drh: {occ.leadDoctorName}</div>
                        </div>
                      </div>
                      <span className="rounded-lg bg-purple-700 px-2 py-0.5 text-[10px] font-bold text-white shrink-0">
                        Hari ke-{occ.dayNumber}
                      </span>
                    </div>

                    {occ.alertFlags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {occ.alertFlags.map((fl) => (
                          <span key={fl} className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            <ShieldAlert className="h-2.5 w-2.5" /> {fl}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="text-slate-700">
                      Diagnosis: <strong>{occ.diagnosis || 'Observasi klinis'}</strong>
                      {occ.pendingTasksCount > 0 && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">{occ.pendingTasksCount} Tugas Pending</span>}
                    </div>

                    <div className={`rounded-lg border p-2 ${isFinAlert ? 'border-rose-300 bg-rose-50 text-rose-950' : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'}`}>
                      <div className="flex items-center justify-between font-semibold">
                        <span className="flex items-center gap-1"><Wallet className="h-3 w-3" /> Bill: {fmtIdr(fin.runningBill)}</span>
                        <span>Deposit: {fmtIdr(fin.depositBalance)}</span>
                      </div>
                      {fin.alertLevel === 'OVER_CEILING' && (
                        <div className="mt-1 text-[11px] font-bold text-rose-700">Melebihi Plafon Estimasi ({fmtIdr(fin.estimatedCostCeiling || 0)})! Hubungi pemilik.</div>
                      )}
                      {fin.alertLevel === 'DEPOSIT_DEFICIT' && (
                        <div className="mt-1 text-[11px] font-bold text-rose-700">Kurang Deposit {fmtIdr(fin.uncoveredAmount)} — minta Top-Up!</div>
                      )}
                      {fin.alertLevel === 'DEPOSIT_LOW' && (
                        <div className="mt-1 text-[11px] font-bold text-amber-800">Deposit menipis (sisa {fmtIdr(fin.remainingDeposit)}).</div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenPatientWorkspace(occ.appointmentId)}
                        className="flex-1 rounded-xl bg-teal-700 py-1.5 font-semibold text-white hover:bg-teal-800"
                      >
                        Treatment Sheet &amp; Detail
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const firstOther = availableCages.find((ac) => ac.id !== cg.id)?.id ?? '';
                          setTransferTargetId(firstOther);
                          setTransferModal({ appointmentId: occ.appointmentId, patientName: occ.patientName, currentCageId: cg.id });
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-white"
                      >
                        <ArrowRightLeft className="h-3 w-3" /> Pindah
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {visibleCages.length === 0 && (
        <div className="rounded-2xl border border-dashed bg-white p-10 text-center text-xs text-slate-400">
          Belum ada fasilitas bertipe <strong>Kandang Rawat Inap (INPATIENT_CAGE)</strong> pada filter ini. Klik <strong>+ Tambah Kandang</strong> untuk membuat denah bangsal klinik Anda.
        </div>
      )}

      {/* MODAL TAMBAH KANDANG BARU */}
      {addCageOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              await api.post('/facilities', {
                locationId: cageForm.locationId || locations[0]?.id,
                name: cageForm.name,
                facilityType: 'INPATIENT_CAGE',
                wardZone: cageForm.wardZone,
                dailyRate: Number(cageForm.dailyRate || 0),
                capacity: Number(cageForm.capacity || 1),
                unitLabel: cageForm.unitLabel || 'Kandang',
              });
              setCageForm({ ...cageForm, name: '' });
              setAddCageOpen(false);
              await loadBoard();
            }}
            className="w-full max-w-md space-y-3 rounded-2xl border bg-white p-6 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold">Tambah Kandang Rawat Inap Baru</h3>
              <button type="button" onClick={() => setAddCageOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <select value={cageForm.locationId || locations[0]?.id} onChange={(e) => setCageForm({ ...cageForm, locationId: e.target.value })} className="w-full rounded-xl border px-3 py-2">
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <input required placeholder="Kode / Nama Kandang (mis. ICU-01 / ISO-PARVO-2 / KDG-A1) *" value={cageForm.name} onChange={(e) => setCageForm({ ...cageForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            <select value={cageForm.wardZone} onChange={(e) => setCageForm({ ...cageForm, wardZone: e.target.value as CageCardRow['wardZone'] })} className="w-full rounded-xl border px-3 py-2">
              <option value="GENERAL">Bangsal Umum / Pasca-Bedah (Non-Infeksius)</option>
              <option value="ICU">ICU &amp; Terapi Oksigen</option>
              <option value="ISOLATION">Isolasi Virus Menular (Parvo / Panleuko / Calici)</option>
              <option value="BOARDING">Rawat Sehat / Pet Boarding</option>
            </select>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="text-[11px] text-slate-500">Tarif Sewa / Hari (Rp) *</span>
                <input type="number" min={0} required value={cageForm.dailyRate} onChange={(e) => setCageForm({ ...cageForm, dailyRate: e.target.value })} className="mt-0.5 w-full rounded-xl border px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500">Kapasitas Slot *</span>
                <input type="number" min={1} required value={cageForm.capacity} onChange={(e) => setCageForm({ ...cageForm, capacity: e.target.value })} className="mt-0.5 w-full rounded-xl border px-3 py-2 tabular-nums" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddCageOpen(false)} className="rounded-xl border px-4 py-2">Batal</button>
              <button type="submit" className="rounded-xl bg-teal-700 px-5 py-2 font-semibold text-white">Simpan Kandang</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL PINDAH KANDANG */}
      {transferModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!transferTargetId) return;
              await api.post(`/appointments/${transferModal.appointmentId}/transfer-cage`, {
                toFacilityId: transferTargetId,
                reason: transferReason,
                markPreviousSterilization: markSteril,
              });
              setNotice(`Pasien ${transferModal.patientName} berhasil dipindahkan & tarif harian disesuaikan.`);
              setTransferModal(null);
              await loadBoard();
            }}
            className="w-full max-w-md space-y-3 rounded-2xl border bg-white p-6 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold">Pindah Kandang: {transferModal.patientName}</h3>
              <button type="button" onClick={() => setTransferModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <label className="block font-semibold">
              Pilih Kandang Tujuan (Tersedia &amp; Sudah Steril) *
              <select required value={transferTargetId} onChange={(e) => setTransferTargetId(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2">
                <option value="">-- Pilih Kandang --</option>
                {availableCages
                  .filter((ac) => ac.id !== transferModal.currentCageId)
                  .map((ac) => (
                    <option key={ac.id} value={ac.id}>
                      {ac.name} [{ac.wardZone}] — {fmtIdr(ac.dailyRate)}/hari
                    </option>
                  ))}
              </select>
            </label>
            <input required value={transferReason} onChange={(e) => setTransferReason(e.target.value)} placeholder="Alasan pindah kandang..." className="w-full rounded-xl border px-3 py-2" />
            {transferModal.currentCageId && (
              <label className="flex items-center gap-2 font-semibold text-amber-900">
                <input type="checkbox" checked={markSteril} onChange={(e) => setMarkSteril(e.target.checked)} />
                Tandai kandang lama wajib Sterilisasi / Disinfeksi
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTransferModal(null)} className="rounded-xl border px-4 py-2">Batal</button>
              <button type="submit" disabled={!transferTargetId} className="rounded-xl bg-purple-700 px-5 py-2 font-semibold text-white disabled:opacity-50">Pindahkan Pasien</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
