export interface HistoryLookupMaps {
  staffById: Map<string, string>;
  facilitiesById: Map<string, string>;
  servicesById: Map<string, string>;
  subAccountsById: Map<string, string>;
}

export interface FormattedHistoryEntry {
  actionLabel: string;
  badgeClass: string;
  details: string[];
}

const ACTION_META: Record<string, { label: string; badgeClass: string }> = {
  CONFIRM: { label: 'Konfirmasi Booking', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' },
  SET_TENTATIVE: { label: 'Terdaftar Sementara', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  MARK_ARRIVED: { label: 'Klien Datang (Check-In)', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  TOGGLE_LATE: { label: 'Ubah Tanda Terlambat', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  START_CONSULT: { label: 'Mulai Konsultasi', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' },
  COMPLETE_CONSULT: { label: 'Selesai Konsultasi', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  DISPENSE_ALL: { label: 'Penyerahan Obat (Apotek)', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  SEND_DISPENSE: { label: 'Kirim ke Apotek', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  SEND_PAYMENT: { label: 'Kirim ke Pembayaran', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  COMPLETE_VISIT: { label: 'Kunjungan Selesai', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CONVERT_INPATIENT_CASE: { label: 'Tandai Kasus Rawat Inap', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  RETURN_TO_RECEPTIONIST: { label: 'Kembalikan ke Resepsionis', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  ASSIGN_TO_ME: { label: 'Tugaskan Dokter / Staf', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  ADMIT_INPATIENT: { label: 'Admisi ke Rawat Inap', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  UPDATE_INPATIENT: { label: 'Perbarui Data Rawat Inap', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  RETURN_SCHEDULED: { label: 'Kembalikan ke Terjadwal', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  RETURN_ARRIVED: { label: 'Kembalikan ke Kedatangan', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  RETURN_STARTED: { label: 'Kembalikan ke Pemeriksaan', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  RETURN_DISPENSE: { label: 'Kembalikan ke Apotek', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  DISCHARGE_INPATIENT: { label: 'Pulangkan Pasien Rawat Inap', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CANCEL_DISCHARGE: { label: 'Batalkan Kepulangan Rawat Inap', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  CANCEL: { label: 'Batalkan Booking', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  APPOINTMENT_UPDATED: { label: 'Perbarui Data Booking', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  CLINICAL_NOTE_ADDED: { label: 'Tambah Catatan SOAP', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' },
  LETTER_CREATED: { label: 'Buat Surat / Formulir', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  LETTER_SIGNED: { label: 'Tanda Tangan Surat', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  SUB_ACCOUNT_SWITCHED: { label: 'Ubah Sub-Akun Hewan', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  INPATIENT_DISCHARGE_PACKAGE: { label: 'Terbitkan Resume Pulang', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CAGE_TRANSFERRED: { label: 'Pindah Kandang', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  BOOKING_EXPORT_EMAILED: { label: 'Kirim Ekspor via Email', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' },
};

const STAGE_LABELS: Record<string, string> = {
  ONLINE: 'Booking Online',
  SCHEDULED: 'Terjadwal',
  ARRIVED: 'Kedatangan',
  STARTED: 'Sedang Diperiksa',
  DISPENSE: 'Apotek / Obat',
  PAYMENT: 'Pembayaran',
  DONE: 'Selesai',
  INPATIENT: 'Rawat Inap',
  CANCELLED: 'Dibatalkan',
};

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Menunggu',
  CONFIRMED: 'Dikonfirmasi',
  IN_PROGRESS: 'Sedang Berjalan',
  COMPLETED: 'Selesai',
  CANCELLED: 'Dibatalkan',
  REJECTED: 'Ditolak',
  SENT: 'Terkirim',
  FAILED: 'Gagal',
};

const REPEAT_SCOPE_LABELS: Record<string, string> = {
  SINGLE: 'Hanya booking ini',
  FUTURE: 'Booking ini & berikutnya',
  ALL: 'Semua booking berulang',
};

const IGNORED_KEYS = new Set(['updated_at', 'created_at', 'inpatient_discharged_at', 'completed_at']);

function formatStage(val: unknown): string {
  const key = String(val ?? '').toUpperCase();
  return STAGE_LABELS[key] || String(val ?? '-');
}

function formatDateValue(val: unknown): string {
  if (!val) return '-';
  const d = new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function resolveName(map: Map<string, string>, val: unknown, fallbackLabel: string): string {
  if (!val) return 'Belum diatur';
  const id = String(val);
  return map.get(id) || `${fallbackLabel} (#${id.slice(0, 6)})`;
}

export function formatHistoryEntry(
  action: string,
  beforeState: Record<string, unknown> | null,
  afterState: Record<string, unknown> | null,
  maps: HistoryLookupMaps,
): FormattedHistoryEntry {
  const meta = ACTION_META[action] ?? {
    label: action.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  if (!afterState || typeof afterState !== 'object') {
    return { actionLabel: meta.label, badgeClass: meta.badgeClass, details: [] };
  }

  const details: string[] = [];
  const beforeStage = beforeState?.stage ?? beforeState?.queueStage;
  const afterStage = afterState.queue_stage ?? afterState.queueStage ?? afterState.nextStage;

  if (afterStage) {
    if (beforeStage && String(beforeStage) !== String(afterStage)) {
      details.push(`Tahap: ${formatStage(beforeStage)} → ${formatStage(afterStage)}`);
    } else {
      details.push(`Tahap: ${formatStage(afterStage)}`);
    }
  }

  if (afterState.status && !afterStage) {
    const stKey = String(afterState.status).toUpperCase();
    details.push(`Status: ${STATUS_LABELS[stKey] || String(afterState.status)}`);
  }

  const staffVal = afterState.lead_doctor_id ?? afterState.leadDoctorId ?? afterState.staff_id ?? afterState.staffId;
  if (staffVal) {
    const labelKey = afterState.lead_doctor_id || afterState.leadDoctorId ? 'Dokter Utama' : 'Staf';
    details.push(`${labelKey}: ${resolveName(maps.staffById, staffVal, 'Staf')}`);
  }

  const afterFacility = afterState.facility_id ?? afterState.facilityId;
  const beforeFacility = beforeState?.facility_id ?? beforeState?.facilityId;
  if (afterFacility !== undefined) {
    const afterName = resolveName(maps.facilitiesById, afterFacility, 'Fasilitas');
    if (beforeFacility && String(beforeFacility) !== String(afterFacility)) {
      details.push(`Kandang: ${resolveName(maps.facilitiesById, beforeFacility, 'Fasilitas')} → ${afterName}`);
    } else {
      details.push(`Kandang: ${afterName}`);
    }
  }

  const afterSub = afterState.sub_account_id ?? afterState.subAccountId;
  const beforeSub = beforeState?.sub_account_id ?? beforeState?.subAccountId;
  if (afterSub !== undefined) {
    const afterPet = resolveName(maps.subAccountsById, afterSub, 'Pasien');
    if (beforeSub && String(beforeSub) !== String(afterSub)) {
      details.push(`Hewan: ${resolveName(maps.subAccountsById, beforeSub, 'Pasien')} → ${afterPet}`);
    } else {
      details.push(`Hewan: ${afterPet}`);
    }
  }

  const afterService = afterState.service_id ?? afterState.serviceId;
  if (afterService) {
    details.push(`Layanan: ${resolveName(maps.servicesById, afterService, 'Layanan')}`);
  }

  if (typeof afterState.is_pending_doctor_decision === 'boolean') {
    details.push(
      afterState.is_pending_doctor_decision
        ? 'Menunggu keputusan dokter rawat inap'
        : 'Keputusan rawat inap selesai',
    );
  }
  if (typeof afterState.is_confirmed === 'boolean' && !afterStage) {
    details.push(afterState.is_confirmed ? 'Booking dikonfirmasi' : 'Belum dikonfirmasi');
  }
  if (typeof afterState.is_running_late === 'boolean') {
    details.push(afterState.is_running_late ? 'Ditandai terlambat' : 'Tanda terlambat dihapus');
  }
  if (typeof afterState.is_no_sale_required === 'boolean') {
    details.push(afterState.is_no_sale_required ? 'Ditandai bebas biaya' : 'Tagihan aktif');
  }
  if (afterState.start_at || afterState.startAt) {
    details.push(`Jadwal: ${formatDateValue(afterState.start_at ?? afterState.startAt)}`);
  }
  if (afterState.inpatient_admitted_at && action === 'ADMIT_INPATIENT') {
    details.push(`Masuk inap: ${formatDateValue(afterState.inpatient_admitted_at)}`);
  }
  if (afterState.inpatient_diagnosis) {
    details.push(`Diagnosis inap: ${String(afterState.inpatient_diagnosis)}`);
  }
  if (afterState.inpatient_treatment) {
    details.push(`Perawatan: ${String(afterState.inpatient_treatment)}`);
  }
  if (afterState.diagnosis) {
    details.push(`Diagnosis: ${String(afterState.diagnosis)}`);
  }
  if (afterState.category) {
    details.push(`Kategori: ${String(afterState.category)}`);
  }
  if (afterState.title) {
    details.push(`Judul: ${String(afterState.title)}`);
  }
  if (afterState.signedByName) {
    details.push(`Ditandatangani oleh: ${String(afterState.signedByName)}`);
  }
  if (afterState.hasDigitalCanvasSignature) {
    details.push('Tanda tangan digital tersimpan');
  }
  if (afterState.summaryNumber) {
    details.push(`No. Resume: ${String(afterState.summaryNumber)}`);
  }
  if (afterState.takeHomeMedsCount !== undefined) {
    details.push(`Obat pulang: ${String(afterState.takeHomeMedsCount)} item`);
  }
  if (afterState.toEmail) {
    details.push(`Email: ${String(afterState.toEmail)}`);
  }
  if (afterState.repeatScope) {
    const scope = String(afterState.repeatScope).toUpperCase();
    details.push(`Cakupan: ${REPEAT_SCOPE_LABELS[scope] || scope}`);
  }
  if (afterState.visit_reason) {
    details.push(`Alasan: ${String(afterState.visit_reason)}`);
  }
  if (afterState.notes) {
    details.push(`Catatan: ${String(afterState.notes)}`);
  }

  const handledKeys = new Set([
    'queue_stage', 'queueStage', 'nextStage', 'status', 'lead_doctor_id', 'leadDoctorId',
    'staff_id', 'staffId', 'facility_id', 'facilityId', 'sub_account_id', 'subAccountId',
    'service_id', 'serviceId', 'is_pending_doctor_decision', 'is_confirmed', 'is_running_late',
    'is_no_sale_required', 'start_at', 'startAt', 'inpatient_admitted_at', 'inpatient_diagnosis',
    'inpatient_treatment', 'diagnosis', 'category', 'title', 'signedByName', 'hasDigitalCanvasSignature',
    'summaryNumber', 'takeHomeMedsCount', 'toEmail', 'repeatScope', 'visit_reason', 'notes',
    'arrived_at', 'started_at', 'end_at', 'duration_minutes', 'is_walk_in', 'is_emergency', 'is_offsite',
  ]);

  for (const [k, v] of Object.entries(afterState)) {
    if (IGNORED_KEYS.has(k) || handledKeys.has(k) || v === null || v === undefined || v === '') continue;
    const label = k
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    details.push(`${label}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
  }

  return { actionLabel: meta.label, badgeClass: meta.badgeClass, details };
}
