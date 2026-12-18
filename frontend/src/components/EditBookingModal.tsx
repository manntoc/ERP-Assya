import React, { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Trash2, X } from 'lucide-react';
import type { CustomerItem, LocationItem, ServiceItem, StaffItem } from '../types/erp';
import { api } from '../services/api';

export interface FacilityItemOption {
  id: string;
  name: string;
  locationId: string;
  capacity: number;
  facilityType?: string;
  wardZone?: string;
}

export interface EditBookingSeed {
  id: string;
  locationId: string;
  customerId: string;
  customerName: string;
  subAccountId: string | null;
  serviceId: string;
  staffId: string | null;
  facilityId?: string | null;
  startAt: string;
  queueStage?: string;
  isConfirmed?: boolean;
  isWalkIn?: boolean;
  isEmergency?: boolean;
  isOffsite?: boolean;
  isNoSaleRequired?: boolean;
  visitReason?: string | null;
  repeatGroupId?: string | null;
  repeatRule?: { period?: string; occurrences?: number; index?: number } | null;
  notes: string | null;
}

interface EditBookingModalProps {
  seed: EditBookingSeed;
  locations: LocationItem[];
  customers: CustomerItem[];
  services: ServiceItem[];
  staffList: StaffItem[];
  facilities: FacilityItemOption[];
  liveConnected: boolean;
  onFallbackOfflineUpdate?: (appointmentId: string, payload: { facilityId?: string | null; staffId?: string | null; startAt: string; endAt: string; notes: string }) => Promise<void>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

interface ServiceEditRow {
  serviceId: string;
  staffId: string;
  durationMinutes: number;
  unitPrice: number;
}

interface OverviewSubset {
  booking: {
    id: string;
    locationId: string;
    customerId: string;
    customerName: string;
    subAccountId: string | null;
    staffId: string | null;
    facilityId: string | null;
    startAt: string;
    queueStage: string;
    isConfirmed: boolean;
    isWalkIn: boolean;
    isEmergency: boolean;
    isOffsite: boolean;
    isNoSaleRequired: boolean;
    visitReason: string | null;
    repeatGroupId?: string | null;
    repeatRule?: { period?: string; occurrences?: number; index?: number } | null;
    notes: string | null;
    overdueInvoicesCount: number;
  };
  services: Array<{ id: string; serviceId: string; staffName: string; durationMinutes: number; unitPrice: number }>;
  clientContext: {
    subAccounts: Array<{ id: string; name: string; species: string | null }>;
    overdueInvoices: Array<{ id: string; invoice_no: string; balance_due: number }>;
  };
}

const toLocalDatetimeInput = (iso: string) => {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

/**
 * Full Kreloses-style Edit Booking modal accessible from every Patient Queue stage
 * (Scheduled, Arrived, Started, Dispense, Payment, Inpatient, Done), Calendar Grid/List,
 * and Booking Overview header.
 */
export const EditBookingModal: React.FC<EditBookingModalProps> = ({
  seed,
  locations,
  customers,
  services,
  staffList,
  facilities,
  liveConnected,
  onFallbackOfflineUpdate,
  onClose,
  onSaved,
}) => {
  const [loadingOverview, setLoadingOverview] = useState(liveConnected);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [locationId, setLocationId] = useState(seed.locationId || locations[0]?.id || '');
  const [subAccountId, setSubAccountId] = useState(seed.subAccountId || '');
  const [facilityId, setFacilityId] = useState(seed.facilityId || '');
  const [startLocal, setStartLocal] = useState(() => toLocalDatetimeInput(seed.startAt));
  const [queueStage, setQueueStage] = useState(seed.queueStage || 'SCHEDULED');
  const [isConfirmed, setIsConfirmed] = useState(seed.isConfirmed ?? true);
  const [isNoSaleRequired, setIsNoSaleRequired] = useState(Boolean(seed.isNoSaleRequired));
  const [isWalkIn, setIsWalkIn] = useState(Boolean(seed.isWalkIn));
  const [isOffsite, setIsOffsite] = useState(Boolean(seed.isOffsite));
  const [isEmergency, setIsEmergency] = useState(Boolean(seed.isEmergency));
  const [visitReason, setVisitReason] = useState(seed.visitReason || '');
  const [repeatGroupId, setRepeatGroupId] = useState<string | null>(seed.repeatGroupId ?? null);
  const [repeatScope, setRepeatScope] = useState<'THIS_ONLY' | 'THIS_AND_FOLLOWING' | 'ALL'>('THIS_ONLY');
  const [notes, setNotes] = useState(seed.notes || '');

  const defaultSvc = services.find((s) => s.id === seed.serviceId) ?? services[0];
  const [serviceRows, setServiceRows] = useState<ServiceEditRow[]>([
    {
      serviceId: defaultSvc?.id ?? seed.serviceId,
      staffId: seed.staffId || staffList[0]?.id || '',
      durationMinutes: defaultSvc?.durationMinutes ?? 30,
      unitPrice: defaultSvc?.basePrice ?? 0,
    },
  ]);

  const [subAccounts, setSubAccounts] = useState<Array<{ id: string; name: string; species: string | null }>>(() => {
    const cust = customers.find((c) => c.id === seed.customerId);
    return (cust?.subAccounts ?? []).map((sa) => ({ id: sa.id, name: sa.name, species: sa.species }));
  });
  const [overdueInvoices, setOverdueInvoices] = useState<Array<{ id: string; invoice_no: string; balance_due: number }>>([]);

  useEffect(() => {
    if (!liveConnected) return;
    let active = true;
    (async () => {
      try {
        const res = await api.get<OverviewSubset>(`/appointments/${seed.id}/overview`);
        if (!active) return;
        const b = res.booking;
        setLocationId(b.locationId);
        setSubAccountId(b.subAccountId || '');
        setFacilityId(b.facilityId || '');
        setStartLocal(toLocalDatetimeInput(b.startAt));
        setQueueStage(b.queueStage);
        setIsConfirmed(b.isConfirmed);
        setIsNoSaleRequired(b.isNoSaleRequired);
        setIsWalkIn(b.isWalkIn);
        setIsOffsite(b.isOffsite);
        setIsEmergency(b.isEmergency);
        setVisitReason(b.visitReason || '');
        setRepeatGroupId(b.repeatGroupId ?? null);
        setNotes(b.notes || '');
        if (res.services.length > 0) {
          setServiceRows(
            res.services.map((sv) => {
              const matchedStaff = staffList.find((st) => st.fullName === sv.staffName);
              return {
                serviceId: sv.serviceId,
                staffId: matchedStaff?.id || b.staffId || '',
                durationMinutes: sv.durationMinutes || 30,
                unitPrice: sv.unitPrice,
              };
            }),
          );
        }
        if (res.clientContext?.subAccounts?.length) {
          setSubAccounts(res.clientContext.subAccounts);
        }
        setOverdueInvoices(res.clientContext?.overdueInvoices ?? []);
      } catch {
        // Keep seed fallback values if overview fetch fails
      } finally {
        if (active) setLoadingOverview(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [seed.id, liveConnected]);

  const groupedFacilities = () => {
    const labels: Record<string, string> = {
      GENERAL: 'Kandang Umum (General)',
      ICU: 'Ruang ICU / Kritis',
      ISOLATION: 'Ruang Isolasi Infeksius',
      CATTERY: 'Cattery Khusus Kucing',
      SURGERY: 'Ruang Bedah / Pemulihan',
      BOARDING: 'Penitipan / Boarding',
      OTHER: 'Fasilitas / Ruangan Lainnya',
    };
    const grouped = new Map<string, FacilityItemOption[]>();
    facilities.forEach((f) => {
      const k = f.facilityType === 'INPATIENT_CAGE' ? (f.wardZone || 'GENERAL') : 'OTHER';
      const arr = grouped.get(k) ?? [];
      arr.push(f);
      grouped.set(k, arr);
    });
    return Array.from(grouped.entries()).map(([k, list]) => (
      <optgroup key={k} label={labels[k] || k}>
        {list.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name} (Kap. {f.capacity})
          </option>
        ))}
      </optgroup>
    ));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const totalMinutes = Math.max(15, serviceRows.reduce((sum, r) => sum + (Number(r.durationMinutes) || 30), 0));
    const start = new Date(startLocal);
    const end = new Date(start.getTime() + totalMinutes * 60000);
    const primaryStaff = serviceRows[0]?.staffId || null;

    setSaving(true);
    try {
      if (liveConnected) {
        await api.put(`/appointments/${seed.id}`, {
          locationId: locationId || null,
          facilityId: facilityId || null,
          subAccountId: subAccountId || null,
          serviceId: serviceRows[0]?.serviceId || seed.serviceId,
          staffId: primaryStaff,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
          queueStage,
          isConfirmed,
          isWalkIn,
          isEmergency,
          isOffsite,
          isNoSaleRequired,
          visitReason: visitReason || null,
          notes: notes || null,
          repeatScope: repeatGroupId ? repeatScope : 'THIS_ONLY',
          services: serviceRows.map((r) => ({
            serviceId: r.serviceId,
            staffId: r.staffId || null,
            durationMinutes: Number(r.durationMinutes) || 30,
            unitPrice: Number(r.unitPrice) || 0,
          })),
        });
      } else if (onFallbackOfflineUpdate) {
        await onFallbackOfflineUpdate(seed.id, {
          facilityId: facilityId || null,
          staffId: primaryStaff,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
          notes,
        });
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui booking');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
      <form onSubmit={handleSubmit} className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border bg-white p-6 text-xs shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Edit Booking</h2>
            <p className="text-slate-500">
              Klien: <strong>{seed.customerName}</strong> {loadingOverview ? '• Memuat rincian...' : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        {repeatGroupId && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-2 text-indigo-950">
            <div className="font-bold">Anda sedang membuat perubahan pada booking perulangan. Cakupan mana yang dipilih?</div>
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-1.5 font-semibold">
                <input type="radio" name="repeatScope" checked={repeatScope === 'THIS_ONLY'} onChange={() => setRepeatScope('THIS_ONLY')} />
                Hanya booking ini
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold">
                <input type="radio" name="repeatScope" checked={repeatScope === 'THIS_AND_FOLLOWING'} onChange={() => setRepeatScope('THIS_AND_FOLLOWING')} />
                Booking ini dan berikutnya
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold">
                <input type="radio" name="repeatScope" checked={repeatScope === 'ALL'} onChange={() => setRepeatScope('ALL')} />
                Semua booking dalam seri ini
              </label>
            </div>
          </div>
        )}

        {overdueInvoices.length > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <strong>Peringatan Tagihan Belum Dibayar:</strong>{' '}
              {overdueInvoices.map((iv) => `${iv.invoice_no} (Rp ${Number(iv.balance_due).toLocaleString('id-ID')})`).join(', ')}
            </div>
          </div>
        )}

        {error && <div className="rounded-xl bg-rose-50 p-3 font-semibold text-rose-700">{error}</div>}

        {/* SEKSI 1: PENJADWALAN */}
        <div className="rounded-xl border p-4 space-y-3">
          <div className="font-bold text-slate-800 uppercase text-[11px]">Penjadwalan &amp; Sub Akun</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="font-semibold">
              Pasien / Sub Akun Hewan
              <select value={subAccountId} onChange={(e) => setSubAccountId(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal">
                <option value="">-- Tidak ada / Umum --</option>
                {subAccounts.map((sa) => (
                  <option key={sa.id} value={sa.id}>{sa.name}{sa.species ? ` (${sa.species})` : ''}</option>
                ))}
              </select>
            </label>
            <label className="font-semibold">
              Cabang / Lokasi
              <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal">
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>{loc.name}</option>
                ))}
              </select>
            </label>
            <label className="font-semibold">
              Tanggal &amp; Jam Mulai *
              <input type="datetime-local" required value={startLocal} onChange={(e) => setStartLocal(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal" />
            </label>
            <label className="font-semibold">
              Tahap Antrean / Status
              <select value={queueStage} onChange={(e) => setQueueStage(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal">
                <option value="ONLINE">Online</option>
                <option value="SCHEDULED">Terjadwal</option>
                <option value="ARRIVED">Kedatangan</option>
                <option value="STARTED">Memulai</option>
                <option value="DISPENSE">Apotek</option>
                <option value="PAYMENT">Pembayaran</option>
                <option value="INPATIENT">Rawat Inap</option>
                <option value="DONE">Selesai</option>
              </select>
            </label>
            <label className="font-semibold">
              Fasilitas / Ruangan / Kandang
              <select value={facilityId} onChange={(e) => setFacilityId(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal">
                <option value="">-- Tidak dipilih / Umum --</option>
                {groupedFacilities()}
              </select>
            </label>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-800">
                <input type="checkbox" checked={isConfirmed} onChange={(e) => setIsConfirmed(e.target.checked)} />
                Booking Terkonfirmasi (centang jika bukan Terdaftar Sementara)
              </label>
            </div>
          </div>
        </div>

        {/* SEKSI 2: SERVIS & FLAG BOOKING */}
        <div className="rounded-xl border p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800 uppercase text-[11px]">Servis &amp; Jenis Kunjungan</span>
            <button
              type="button"
              onClick={() => {
                const s0 = services[0];
                if (!s0) return;
                setServiceRows((prev) => [...prev, { serviceId: s0.id, staffId: staffList[0]?.id || '', durationMinutes: s0.durationMinutes ?? 30, unitPrice: s0.basePrice ?? 0 }]);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 font-semibold text-teal-800 hover:bg-teal-100"
            >
              <Plus className="h-3 w-3" /> Tambahkan Servis
            </button>
          </div>

          <div className="flex flex-wrap gap-4 rounded-xl bg-slate-50 px-3 py-2">
            <label className="inline-flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={isNoSaleRequired} onChange={(e) => setIsNoSaleRequired(e.target.checked)} /> Tidak dikenakan biaya</label>
            <label className="inline-flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={isWalkIn} onChange={(e) => setIsWalkIn(e.target.checked)} /> Langsung datang (Walk-in)</label>
            <label className="inline-flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={isOffsite} onChange={(e) => setIsOffsite(e.target.checked)} /> Di luar lokasi (House Call)</label>
            <label className="inline-flex items-center gap-1.5 font-semibold text-rose-700"><input type="checkbox" checked={isEmergency} onChange={(e) => setIsEmergency(e.target.checked)} /> Darurat</label>
          </div>

          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left">
              <thead className="border-b bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-2.5 py-2">Servis</th>
                  <th className="px-2.5 py-2">Durasi (Mnt)</th>
                  <th className="px-2.5 py-2">Staf / Dokter</th>
                  <th className="px-2.5 py-2">Harga (Rp)</th>
                  <th className="px-2.5 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {serviceRows.map((row, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        value={row.serviceId}
                        onChange={(e) => {
                          const nextSvc = services.find((s) => s.id === e.target.value);
                          setServiceRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    serviceId: e.target.value,
                                    durationMinutes: nextSvc?.durationMinutes ?? r.durationMinutes,
                                    unitPrice: nextSvc?.basePrice ?? r.unitPrice,
                                  }
                                : r,
                            ),
                          );
                        }}
                        className="w-full rounded-lg border px-2 py-1.5"
                      >
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={5}
                        max={1440}
                        step={5}
                        value={row.durationMinutes}
                        onChange={(e) => setServiceRows((prev) => prev.map((r, i) => (i === idx ? { ...r, durationMinutes: Number(e.target.value) || 30 } : r)))}
                        className="w-20 rounded-lg border px-2 py-1.5 tabular-nums"
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={row.staffId}
                        onChange={(e) => setServiceRows((prev) => prev.map((r, i) => (i === idx ? { ...r, staffId: e.target.value } : r)))}
                        className="w-full rounded-lg border px-2 py-1.5"
                      >
                        <option value="">-- Pilih Staf --</option>
                        {staffList.map((st) => (
                          <option key={st.id} value={st.id}>{st.fullName}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={0}
                        value={row.unitPrice}
                        onChange={(e) => setServiceRows((prev) => prev.map((r, i) => (i === idx ? { ...r, unitPrice: Number(e.target.value) || 0 } : r)))}
                        className="w-28 rounded-lg border px-2 py-1.5 tabular-nums"
                      />
                    </td>
                    <td className="p-2 text-right">
                      {serviceRows.length > 1 && (
                        <button type="button" onClick={() => setServiceRows((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-600 hover:bg-rose-50 rounded p-1">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <input
            placeholder="Alasan kunjungan (mis. Kontrol / Vaksinasi / Grooming)"
            value={visitReason}
            onChange={(e) => setVisitReason(e.target.value)}
            className="w-full rounded-xl border px-3 py-2"
          />
        </div>

        {/* SEKSI 3: CATATAN */}
        <label className="block font-semibold">
          Catatan Booking
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Catatan tambahan..." className="mt-1 w-full rounded-xl border px-3 py-2 font-normal" />
        </label>

        <div className="flex justify-end gap-2 border-t pt-3">
          <button type="button" onClick={onClose} className="rounded-xl border px-4 py-2 font-semibold">Batal</button>
          <button type="submit" disabled={saving} className="rounded-xl bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
            {saving ? 'Menyimpan...' : 'Simpan Perubahan Booking'}
          </button>
        </div>
      </form>
    </div>
  );
};
