import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowLeftRight,
  BanknoteX,
  BedDouble,
  Bell,
  Calendar as CalendarIcon,
  CalendarPlus,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileCheck2,
  FileText,
  History,
  LayoutGrid,
  LineChart,
  List,
  ListChecks,
  LogOut,
  MessageSquareHeart,
  Mic,
  MicOff,
  MoreHorizontal,
  Pencil,
  Pill,
  Plus,
  Printer,
  ReceiptText,
  Repeat,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShoppingBag,
  Stethoscope,
  Syringe,
  TableProperties,
  Tag,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import type { AppointmentItem, ClinicBranding, CustomerItem, LocationItem, ProductItem, ServiceItem, StaffItem } from '../types/erp';
import { ClinicLetterhead } from '../components/ClinicLetterhead';
import { BookingExportModal } from '../components/BookingExportModal';
import { CameraMultiMediaPicker, DailyReportMediaGallery, type DailyReportMediaItem } from '../components/CameraMultiMediaPicker';
import { DailyReportFormattedBody, type DailyReportFormattedSection } from '../components/DailyReportFormattedBody';
import { EditBookingModal, type EditBookingSeed } from '../components/EditBookingModal';
import { InpatientCalculatorsPanel } from '../components/InpatientCalculatorsPanel';
import { InpatientDischargeModal, type DischargeSummaryRecord } from '../components/InpatientDischargeModal';
import { InpatientNurseStation } from '../components/InpatientNurseStation';
import { InpatientWardBoard } from '../components/InpatientWardBoard';
import { PatientHealthBookModal } from '../components/PatientHealthBookModal';
import { RxSlipModal, type RxSlipItem } from '../components/RxSlipModal';
import { SignaturePadModal } from '../components/SignaturePadModal';
import { StatusPill } from '../components/StatusPill';
import { VitalTrendAndBulkModal } from '../components/VitalTrendAndBulkModal';
import { convertToProductBaseQty, formatProductOptionLabel, formatStockQty, getCompatibleUnits, isProductOutOfStock } from '../utils/unitConversion';
import { useVoiceDictation } from '../hooks/useVoiceDictation';
import { api } from '../services/api';
import { setHashRoute, type ParsedRoute } from '../utils/deepLink';
import { encodeRouteId } from '../utils/routeId';
import { useRealtimePoll } from '../utils/realtimeSync';
import { formatHistoryEntry } from '../utils/historyFormat';

interface CalendarViewProps {
  appointments: AppointmentItem[];
  customers: CustomerItem[];
  services: ServiceItem[];
  products?: ProductItem[];
  staffList: StaffItem[];
  locations: LocationItem[];
  liveConnected: boolean;
  restrictToOwnBookings: boolean;
  currentStaffId?: string | null;
  currentStaffName?: string;
  routeState?: ParsedRoute;
  clinicBranding?: ClinicBranding;
  quickAction?: 'CREATE_BOOKING' | null;
  onClearQuickAction?: () => void;
  onCreateAppointment: (payload: { facilityId?: string | null; customerId: string; subAccountId?: string | null; serviceId: string; staffId?: string | null; startAt: string; endAt: string; notes: string }) => Promise<void>;
  onUpdateAppointment: (appointmentId: string, payload: { facilityId?: string | null; staffId?: string | null; startAt: string; endAt: string; notes: string }) => Promise<void>;
  onDeleteAppointment: (appointmentId: string) => Promise<void>;
  onStatusChange: (appointmentId: string, nextStatus: string) => void;
  onRefresh?: () => Promise<void>;
  onOpenFinance?: () => void;
}

type CalTab = 'schedule' | 'patientQueue' | 'wardBoard' | 'nurseStation' | 'waitlist' | 'soap';
type QueueLane = 'ONLINE' | 'SCHEDULED' | 'ARRIVED' | 'STARTED' | 'DISPENSE' | 'PAYMENT' | 'DONE' | 'INPATIENT';
type OverviewTab = 'overview' | 'inpatientSheet' | 'letters' | 'history' | 'notifications' | 'oldCart' | 'pastBookings';

interface PatientQueueRow {
  id: string;
  locationId: string;
  startAt: string;
  status: string;
  queueStage: QueueLane;
  isConfirmed: boolean;
  isRunningLate: boolean;
  isWalkIn: boolean;
  isNoSaleRequired: boolean;
  isNewCustomer?: boolean;
  isFollowUp?: boolean;
  isEmergency: boolean;
  isOffsite: boolean;
  isPendingDoctorDecision?: boolean;
  inpatientDischargedAt?: string | null;
  arrivedAt?: string | null;
  startedAt?: string | null;
  customerId: string;
  customerName: string;
  subAccountId: string | null;
  patientName: string | null;
  species: string | null;
  breed: string | null;
  serviceId: string;
  serviceName: string;
  serviceColor: string | null;
  servicesCount?: number;
  hasPrescriptionItem?: boolean;
  pendingDispenseCount?: number;
  cartTotal?: number;
  linkedInvoiceId?: string | null;
  linkedInvoiceNo?: string | null;
  linkedInvoiceStatus?: string | null;
  staffId: string | null;
  staffName: string;
  facilityId: string | null;
  facilityName: string;
  leadDoctorId: string | null;
  leadDoctorName: string;
  inpatientAdmittedAt: string | null;
  durationInDays: number;
  inpatientDiagnosis: string | null;
  inpatientTreatment: string | null;
  diagnosisText?: string | null;
  visitReason?: string | null;
  repeatGroupId?: string | null;
  repeatRule?: { period?: string; occurrences?: number; index?: number } | null;
  notes: string | null;
}

interface WaitlistRow { id: string; customerName: string; patientName: string | null; serviceName: string; preferredDate: string; status: string; notes: string | null; }
interface SoapRow { id: string; patient_name: string; first_name: string; last_name: string; diagnosis_code: string | null; diagnosis_label: string; subjective_text?: string | null; objective_text?: string | null; assessment_text: string | null; plan_text: string | null; created_at: string; }
interface FacilityOption { id: string; name: string; locationId: string; capacity: number; facilityType?: string; wardZone?: string; cageStatus?: string; }
interface DiagramPin { diagram: 'CAT_DORSAL' | 'DOG_DORSAL' | 'DENTAL_CANINE'; x: number; y: number; label: string; }

interface BookingOverviewData {
  booking: {
    id: string;
    locationId: string;
    locationName: string;
    customerId: string;
    customerName: string;
    subAccountId: string | null;
    patientName: string | null;
    species: string | null;
    breed: string | null;
    staffId: string | null;
    facilityId: string | null;
    facilityName: string;
    leadDoctorId: string | null;
    leadDoctorName: string;
    startAt: string;
    createdAt?: string;
    status: string;
    queueStage: QueueLane;
    isConfirmed?: boolean;
    isWalkIn?: boolean;
    isNoSaleRequired: boolean;
    isEmergency: boolean;
    isOffsite: boolean;
    isPendingDoctorDecision: boolean;
    visitReason: string | null;
    repeatGroupId?: string | null;
    repeatRule?: { period?: string; occurrences?: number; index?: number } | null;
    diagnosisText: string | null;
    notes: string | null;
    frontDeskInstructions: string | null;
    followUpDate: string | null;
    inpatientAlertFlags?: string | null;
    inpatientAdmittedAt?: string | null;
    inpatientDischargedAt?: string | null;
    estimatedCostCeiling?: number | null;
    cageBilledThroughDate?: string | null;
    overdueInvoicesCount: number;
    linkedInvoiceId: string | null;
    linkedInvoiceNo: string | null;
    linkedInvoiceStatus: string | null;
  };
  services: Array<{ id: string; serviceId: string; serviceName: string; colorHex: string; staffName: string; durationMinutes: number; unitPrice: number; createdAt?: string }>;
  cartItems: Array<{ id: string; itemKind: 'SERVICE' | 'PRODUCT'; description: string; shortName?: string | null; rxDefaultNote?: string | null; quantity: number; unitPrice: number; lineTotal: number; isPrescribed: boolean; isDispensed: boolean; stockQtyAtLocation: number | null; createdAt?: string }>;
  historicalCart: Array<{ id: string; itemKind: 'SERVICE' | 'PRODUCT'; serviceId: string | null; productId: string | null; description: string; quantity: number; unitPrice: number; isPrescribed: boolean; patientName: string | null; date: string }>;
  vitals: Array<{ id: string; temperatureC: number | null; weightKg: number | null; behavior: string | null; bcsScore: number | null; bloodGlucose: number | null; mapBp: number | null; crtSec: number | null; heartRateBpm: number | null; mucousMembrane: string | null; spo2Percent: number | null; respiratoryRateBpm: number | null; recordedAt: string }>;
  vitalComparison: Array<{ key: string; title: string; unit: string; latest: string | number | null; previous: string | number | null; change: number | null; recordedAt: string | null }>;
  clinicalNotes: Array<{ id: string; appointmentId: string | null; subAccountId: string; diagnosisCode: string | null; diagnosisLabel: string; noteCategory: string; subjectiveText: string | null; objectiveText: string | null; assessmentText: string | null; planText: string | null; anatomicalAnnotations: DiagramPin[]; staffName: string; createdAt: string }>;
  letters: Array<{ id: string; letter_type: string; title: string; body: string; is_signed: boolean; signed_by_name: string | null; signature_data_url?: string | null; signed_at: string | null; author_name: string | null; created_at: string }>;
  history: Array<{ id: string; action: string; beforeState: Record<string, unknown> | null; afterState: Record<string, unknown> | null; actorName: string; createdAt: string }>;
  notifications: Array<{ id: string; subject: string | null; channel: string; body: string; sent_at: string; status: string }>;
  pastBookings: Array<{ id: string; startAt: string; serviceName: string; patientName: string | null; queueStage: QueueLane; status: string }>;
  productReminders: Array<{ id: string; name: string; reminder_days: number | null; reminder_message: string | null }>;
  inpatientLogs?: Array<{ id: string; standingOrderId?: string | null; scheduledAt: string; category: string; instruction: string; dosageNotes: string | null; temperatureC: number | null; weightKg: number | null; heartRateBpm: number | null; respRateBpm: number | null; appetiteStatus: string | null; eliminationNotes: string | null; clinicalNotes: string | null; billableKind?: 'PRODUCT' | 'SERVICE' | null; productName?: string | null; serviceName?: string | null; billableQty?: number; billedCartItemId?: string | null; taskStatus: string; completedByName: string | null; completedAt: string | null }>;
  standingOrders?: Array<{ id: string; category: string; instruction: string; dosageNotes: string | null; intervalHours: number; totalDoses: number; startAt: string; status: 'ACTIVE' | 'COMPLETED' | 'STOPPED'; billableKind: 'PRODUCT' | 'SERVICE' | null; productName: string | null; serviceName: string | null; billableQty: number; prescribedByName: string | null; doneCount: number; totalLogCount: number }>;
  shiftHandovers?: Array<{ id: string; handoverDate: string; shiftName: 'PAGI' | 'SIANG' | 'MALAM'; situation: string; background: string | null; assessment: string | null; recommendation: string; outgoingStaffName: string | null; acknowledgedByName: string | null; acknowledgedAt: string | null; createdAt: string }>;
  dailyReports?: Array<{
    id: string;
    reportDate: string;
    reportPeriod: 'PAGI' | 'SORE' | 'MALAM';
    moodStatus: string;
    appetiteStatus: string;
    temperatureC: number | null;
    weightKg: number | null;
    summaryText: string;
    formattedGreeting?: string | null;
    formattedIntro?: string | null;
    formattedSections?: DailyReportFormattedSection[] | null;
    formattedClosing?: string | null;
    formattedText?: string | null;
    aiModelUsed?: string | null;
    photoUrl: string | null;
    mediaItems?: DailyReportMediaItem[];
    sentViaWhatsapp: boolean;
    authorName: string | null;
    createdAt: string;
  }>;
  dischargeSummary?: DischargeSummaryRecord | null;
  cageTransfers?: Array<{ id: string; fromCageName: string | null; toCageName: string; toWardZone: string; reason: string | null; transferredAt: string }>;
  depositAlert?: { runningBill: number; depositBalance: number; estimatedCostCeiling: number | null; uncoveredAmount: number; remainingDeposit: number; alertLevel: 'SAFE' | 'DEPOSIT_LOW' | 'DEPOSIT_DEFICIT' | 'OVER_CEILING' };
  vaccinations?: Array<{ id: string; vaccine_name: string; record_kind: string; administered_date: string; next_due_date: string | null }>;
  medicalAttachments?: Array<{ id: string; category: string; title: string; fileUrl: string; mimeType?: string | null }>;
  clientContext: {
    customerId: string;
    customerName: string;
    phone: string;
    email: string;
    activePet: { id: string; code: string; name: string; species: string | null; breed: string | null; gender: string | null; colorMarkings: string | null; microchipNumber: string | null; allergies: string | null; photoUrl: string | null } | null;
    subAccounts: Array<{ id: string; sub_account_code: string; name: string; species: string | null; breed: string | null; gender: string | null }>;
    overdueInvoices: Array<{ id: string; invoice_no: string; balance_due: number; due_date: string | null }>;
  };
  summary: { servicesTotal: number; cartTotal: number; grandTotal: number; customerDeposit: number; estimatedBalance: number };
}

const formatMinutesSince = (iso?: string | null) => {
  if (!iso) return '-';
  const diffMin = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return `${diffMin} menit`;
};

export const CalendarView: React.FC<CalendarViewProps> = ({
  appointments, customers, services, products = [], staffList, locations, liveConnected, restrictToOwnBookings, currentStaffId = null, currentStaffName = '', routeState, clinicBranding, quickAction, onClearQuickAction, onCreateAppointment, onUpdateAppointment, onDeleteAppointment, onStatusChange, onRefresh, onOpenFinance,
}) => {
  const VALID_LANES: QueueLane[] = ['ONLINE', 'SCHEDULED', 'ARRIVED', 'STARTED', 'DISPENSE', 'PAYMENT', 'DONE', 'INPATIENT'];
  const [tab, setTab] = useState<CalTab>(() => (routeState?.subTab as CalTab) || 'schedule');
  const voice = useVoiceDictation();
  const [viewMode, setViewMode] = useState<'DAY' | 'WEEK' | 'MONTH'>('WEEK');
  const [displayStyle, setDisplayStyle] = useState<'GRID' | 'LIST'>('GRID');
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [staffFilter, setStaffFilter] = useState('ALL');
  const [showCancelled, setShowCancelled] = useState(false);
  const [showSweetpewOnly, setShowSweetpewOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<AppointmentItem | null>(null);
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? '');
  const [subAccountId, setSubAccountId] = useState('');
  const [selectedSubAccountIds, setSelectedSubAccountIds] = useState<string[]>(() => {
    const first = customers[0]?.subAccounts[0]?.id;
    return first ? [first] : [];
  });
  const [showInlinePetAdd, setShowInlinePetAdd] = useState(false);
  const [inlinePetName, setInlinePetName] = useState('');
  const [inlinePetSpecies, setInlinePetSpecies] = useState('Kucing');
  const [followUpPicker, setFollowUpPicker] = useState<{
    customerId: string;
    customerName: string;
    subAccountId: string | null;
    patientName: string | null;
    serviceId?: string;
    staffId?: string | null;
  } | null>(null);
  const [serviceId, setServiceId] = useState(services[0]?.id ?? '');
  const [staffId, setStaffId] = useState(staffList[0]?.id ?? '');
  const [facilityId, setFacilityId] = useState('');
  const [facilities, setFacilities] = useState<FacilityOption[]>([]);
  const [startLocal, setStartLocal] = useState(() => {
    const d = new Date(Date.now() + 2 * 3600 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [visitReason, setVisitReason] = useState('');
  const [notes, setNotes] = useState('');
  const [isWalkInFlag, setIsWalkInFlag] = useState(false);
  const [isEmergencyFlag, setIsEmergencyFlag] = useState(false);
  const [repeatPeriod, setRepeatPeriod] = useState<'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY'>('NONE');
  const [repeatOccurrences, setRepeatOccurrences] = useState(3);
  const [formError, setFormError] = useState<string | null>(null);

  const [waitlist, setWaitlist] = useState<WaitlistRow[]>([]);
  const [waitForm, setWaitForm] = useState({ customerId: customers[0]?.id ?? '', serviceId: services[0]?.id ?? '', preferredDate: new Date().toISOString().slice(0, 10), notes: '' });

  const [soapNotes, setSoapNotes] = useState<SoapRow[]>([]);
  const [soapForm, setSoapForm] = useState({ customerId: customers[0]?.id ?? '', subAccountId: customers[0]?.subAccounts[0]?.id ?? '', diagnosisCode: 'K59.1', diagnosisLabel: '', subjectiveText: '', objectiveText: '', assessmentText: '', planText: '' });

  const [pqTab, setPqTab] = useState<QueueLane>('SCHEDULED');
  const [pqDateFilter, setPqDateFilter] = useState<'TODAY' | 'YESTERDAY' | 'LAST_7_DAYS' | 'LAST_30_DAYS' | 'ALL'>('ALL');
  const [pqOffsiteFilter, setPqOffsiteFilter] = useState<'ALL' | 'IN_CLINIC' | 'OFFSITE'>('ALL');
  const [pqStaffId, setPqStaffId] = useState('');
  const [pqLeadDoctorId, setPqLeadDoctorId] = useState('');
  const [pqFacilityId, setPqFacilityId] = useState('');
  const [pqSearch, setPqSearch] = useState('');
  const [pqItems, setPqItems] = useState<PatientQueueRow[]>([]);
  const [pqTotals, setPqTotals] = useState<Record<QueueLane, number>>({ ONLINE: 0, SCHEDULED: 0, ARRIVED: 0, STARTED: 0, DISPENSE: 0, PAYMENT: 0, DONE: 0, INPATIENT: 0 });
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);

  const [inpatientModal, setInpatientModal] = useState<PatientQueueRow | null>(null);
  const [inpForm, setInpForm] = useState({ facilityId: '', leadDoctorId: '', inpatientDiagnosis: '', inpatientTreatment: '' });
  const [overviewData, setOverviewData] = useState<BookingOverviewData | null>(null);
  const [ovTab, setOvTab] = useState<OverviewTab>('overview');
  const [addSvcForm, setAddSvcForm] = useState({ serviceId: services[0]?.id ?? '', staffId: staffList[0]?.id ?? '' });
  const [addCartForm, setAddCartForm] = useState({ itemKind: 'PRODUCT' as 'PRODUCT' | 'SERVICE', itemRefId: products[0]?.id ?? '', quantity: 1, usageUnit: '', isPrescribed: true });
  const [cartError, setCartError] = useState<string | null>(null);
  const [vitalForm, setVitalForm] = useState({ temperatureC: '38.5', weightKg: '3.2', behavior: 'Aktif / Responsif', bcsScore: '5', bloodGlucose: '5.4', mapBp: '95', crtSec: '1.5', heartRateBpm: '120', mucousMembrane: 'Pink', spo2Percent: '98', respiratoryRateBpm: '28' });
  const [frontDeskForm, setFrontDeskForm] = useState({ frontDeskInstructions: '', followUpDate: '' });
  const [diagnosisInput, setDiagnosisInput] = useState('');

  // Overview Clinical Note + Anatomical Diagram
  const [ovNoteScope, setOvNoteScope] = useState<'BOOKING' | 'ALL'>('BOOKING');
  const [ovNoteForm, setOvNoteForm] = useState({ noteCategory: 'Rajal', diagnosisCode: '', diagnosisLabel: '', subjectiveText: '', objectiveText: '', assessmentText: '', planText: '' });
  const [activeDiagram, setActiveDiagram] = useState<DiagramPin['diagram']>('CAT_DORSAL');
  const [diagramPins, setDiagramPins] = useState<DiagramPin[]>([]);
  const [pinLabel, setPinLabel] = useState('Lesi / Area Pemeriksaan');

  // Overview Letters, Deposit, & Rx Label Print
  const [letterForm, setLetterForm] = useState({ letterType: 'CONSENT' as 'CONSENT' | 'REFERRAL' | 'CERTIFICATE' | 'OTHER', title: 'Surat Persetujuan Tindakan Medis', body: 'Saya selaku pemilik hewan menyetujui tindakan medis & terapi yang direkomendasikan oleh dokter hewan klinik.' });
  const [depositModalOpen, setDepositModalOpen] = useState(false);
  const [depositAmount, setDepositAmount] = useState('100000');
  const [rxLabelModalOpen, setRxLabelModalOpen] = useState(false);
  const [signingLetter, setSigningLetter] = useState<{ id: string; title: string } | null>(null);
  const [healthBookOpen, setHealthBookOpen] = useState(false);
  const [obsForm, setObsForm] = useState({
    category: 'MEDICATION' as 'MEDICATION' | 'FLUID_THERAPY' | 'FEEDING' | 'VITALS' | 'NURSING',
    instruction: '',
    dosageNotes: '',
    temperatureC: '',
    weightKg: '',
    appetiteStatus: 'NORMAL' as 'NORMAL' | 'LOW' | 'NONE' | 'ASSISTED',
    eliminationNotes: '',
    billableKind: '' as '' | 'PRODUCT' | 'SERVICE',
    productId: '',
    serviceId: '',
    billableQty: '1',
    usageUnit: '',
    autoBillOnDone: true,
    taskStatus: 'PENDING' as 'PENDING' | 'DONE',
  });
  const [alertFlagsInput, setAlertFlagsInput] = useState('');
  const [costCeilingInput, setCostCeilingInput] = useState('');
  const [subSearch, setSubSearch] = useState('');
  const [vitalModalState, setVitalModalState] = useState<{ mode: 'CHART' | 'BULK'; metricKey?: string } | null>(null);
  const [rxSlipItems, setRxSlipItems] = useState<RxSlipItem[] | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [overviewMoreOpen, setOverviewMoreOpen] = useState(false);
  const [editBookingSeed, setEditBookingSeed] = useState<EditBookingSeed | null>(null);
  const [switchSubModalOpen, setSwitchSubModalOpen] = useState(false);
  const [switchSubTargetId, setSwitchSubTargetId] = useState('');
  const [switchSubAgree, setSwitchSubAgree] = useState(false);

  const renderGroupedFacilityOptions = (showCapacity = false) => {
    const zoneLabels: Record<string, string> = {
      GENERAL: 'Kandang Umum (General)',
      ICU: 'Ruang ICU / Kritis',
      ISOLATION: 'Ruang Isolasi Infeksius',
      CATTERY: 'Cattery Khusus Kucing',
      SURGERY: 'Ruang Bedah / Pemulihan',
      BOARDING: 'Penitipan / Boarding',
      OTHER: 'Fasilitas Lainnya',
    };
    const grouped = new Map<string, FacilityOption[]>();
    facilities.forEach((f) => {
      const key = f.facilityType === 'INPATIENT_CAGE' ? (f.wardZone || 'GENERAL') : 'OTHER';
      const arr = grouped.get(key) ?? [];
      arr.push(f);
      grouped.set(key, arr);
    });
    return Array.from(grouped.entries()).map(([zoneKey, items]) => (
      <optgroup key={zoneKey} label={zoneLabels[zoneKey] || zoneKey}>
        {items.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}{showCapacity ? ` (Kap. ${f.capacity})` : ''}
          </option>
        ))}
      </optgroup>
    ));
  };
  const [showCalculators, setShowCalculators] = useState(false);
  const [showStandingForm, setShowStandingForm] = useState(false);
  const [standingError, setStandingError] = useState<string | null>(null);
  const [standingForm, setStandingForm] = useState({
    category: 'MEDICATION' as 'MEDICATION' | 'FLUID_THERAPY' | 'FEEDING' | 'VITALS' | 'NURSING',
    instruction: '',
    dosageNotes: '',
    intervalHours: '8',
    totalDoses: '3',
    billableKind: '' as '' | 'PRODUCT' | 'SERVICE',
    productId: '',
    serviceId: '',
    billableQty: '1',
    usageUnit: '',
  });
  const [handoverForm, setHandoverForm] = useState({
    shiftName: 'PAGI' as 'PAGI' | 'SIANG' | 'MALAM',
    situation: '',
    background: '',
    assessment: '',
    recommendation: '',
  });
  const [dailyForm, setDailyForm] = useState({
    reportPeriod: 'PAGI' as 'PAGI' | 'SORE' | 'MALAM',
    moodStatus: 'STABIL' as 'AKTIF' | 'STABIL' | 'LEMAS' | 'KRITIS',
    appetiteStatus: 'NORMAL' as 'NORMAL' | 'LOW' | 'ASSISTED' | 'NONE',
    temperatureC: '',
    weightKg: '',
    summaryText: '',
    sendWhatsApp: true,
    includeRunningBill: true,
  });
  const [dailyMediaFiles, setDailyMediaFiles] = useState<File[]>([]);
  const [dailySubmitting, setDailySubmitting] = useState(false);
  const [dailyReportFeedback, setDailyReportFeedback] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [dailyHistoryOpen, setDailyHistoryOpen] = useState(false);
  const [expandedDailyReportIds, setExpandedDailyReportIds] = useState<Record<string, boolean>>({});
  const [obsError, setObsError] = useState<string | null>(null);
  const [dischargeModalTarget, setDischargeModalTarget] = useState<{
    bookingId: string;
    patientName: string;
    species: string | null;
    customerName: string;
    facilityName: string;
    diagnosisText: string | null;
    existingSummary: DischargeSummaryRecord | null;
  } | null>(null);

  const openBookingOverview = async (appointmentId: string, targetTab: OverviewTab = 'overview', syncUrl = true) => {
    if (!liveConnected) return;
    const res = await api.get<BookingOverviewData>(`/appointments/${appointmentId}/overview`);
    setOverviewData(res);
    setOvTab(targetTab);
    setDiagnosisInput(res.booking.diagnosisText ?? '');
    setFrontDeskForm({
      frontDeskInstructions: res.booking.frontDeskInstructions ?? '',
      followUpDate: res.booking.followUpDate ?? '',
    });
    setAlertFlagsInput(res.booking.inpatientAlertFlags ?? '');
    setCostCeilingInput(res.booking.estimatedCostCeiling != null ? String(res.booking.estimatedCostCeiling) : '');
    if (syncUrl) {
      const encodedId = encodeRouteId(appointmentId);
      setHashRoute(targetTab === 'overview' ? `/Calendar/bookingOverview/${encodedId}` : `/Calendar/bookingOverview/${encodedId}?tab=${targetTab}`);
    }
  };

  const closeBookingOverview = () => {
    voice.stop();
    setOverviewData(null);
    setHashRoute(`/Calendar/patientQueue/${pqTab.toLowerCase()}`);
  };

  const goCalTab = (next: CalTab) => {
    setTab(next);
    if (next === 'schedule') setHashRoute('/Calendar');
    else if (next === 'patientQueue') setHashRoute(`/Calendar/patientQueue/${pqTab.toLowerCase()}`);
    else setHashRoute(`/Calendar/${next}`);
  };

  const goQueueLane = (lane: QueueLane) => {
    setPqTab(lane);
    setHashRoute(`/Calendar/patientQueue/${lane.toLowerCase()}`);
  };

  const goOvTab = (next: OverviewTab) => {
    setOvTab(next);
    if (overviewData) {
      const encodedId = encodeRouteId(overviewData.booking.id);
      setHashRoute(next === 'overview' ? `/Calendar/bookingOverview/${encodedId}` : `/Calendar/bookingOverview/${encodedId}?tab=${next}`);
    }
  };

  useEffect(() => {
    if (!routeState || routeState.nav !== 'calendar') return;
    if (routeState.subTab && (['schedule', 'patientQueue', 'wardBoard', 'nurseStation', 'waitlist', 'soap'] as string[]).includes(routeState.subTab)) {
      setTab(routeState.subTab as CalTab);
    }
    if (routeState.subSection === 'BOOKING_OVERVIEW' && routeState.entityId && liveConnected) {
      const t = (['overview', 'inpatientSheet', 'letters', 'history', 'notifications', 'oldCart', 'pastBookings'].includes(routeState.detailTab || '')
        ? routeState.detailTab
        : 'overview') as OverviewTab;
      if (overviewData?.booking.id !== routeState.entityId) {
        void openBookingOverview(routeState.entityId, t, false);
      } else if (ovTab !== t) {
        setOvTab(t);
      }
      return;
    }
    if (routeState.subSection && VALID_LANES.includes(routeState.subSection as QueueLane)) {
      setPqTab(routeState.subSection as QueueLane);
    }
    if (overviewData && routeState.subSection !== 'BOOKING_OVERVIEW') {
      setOverviewData(null);
    }
  }, [routeState, liveConnected]);

  const openNewBookingModal = (opts?: {
    custId?: string;
    subIds?: string[];
    svcId?: string;
    stfId?: string;
    startLocalStr?: string;
    reason?: string;
    walkIn?: boolean;
    noteText?: string;
  }) => {
    const cid = opts?.custId || customers[0]?.id || '';
    const cust = customers.find((c) => c.id === cid);
    const defaultSubs = cust?.subAccounts[0]?.id ? [cust.subAccounts[0].id] : [];
    const chosenSubs = opts?.subIds ?? defaultSubs;
    setEditingAppt(null);
    setFormError(null);
    setCustomerId(cid);
    setSelectedSubAccountIds(chosenSubs);
    setSubAccountId(chosenSubs[0] ?? '');
    setServiceId(opts?.svcId || services[0]?.id || '');
    setStaffId(opts?.stfId || staffList[0]?.id || '');
    setFacilityId('');
    if (opts?.startLocalStr) setStartLocal(opts.startLocalStr);
    setVisitReason(opts?.reason ?? '');
    setRepeatPeriod('NONE');
    setIsWalkInFlag(opts?.walkIn ?? false);
    setIsEmergencyFlag(false);
    setShowInlinePetAdd(false);
    setNotes(opts?.noteText ?? '');
    setModalOpen(true);
  };

  useEffect(() => {
    if (quickAction === 'CREATE_BOOKING') {
      openNewBookingModal({ walkIn: tab === 'patientQueue' });
      onClearQuickAction?.();
    }
  }, [quickAction]);

  const openFollowUpBooking = (custId: string, subId: string | null, svcId?: string, stfId?: string | null) => {
    const cust = customers.find((c) => c.id === custId);
    const pet = cust?.subAccounts.find((s) => s.id === subId);
    setFollowUpPicker({
      customerId: custId,
      customerName: cust?.fullName || 'Klien',
      subAccountId: subId,
      patientName: pet?.name || null,
      serviceId: svcId,
      staffId: stfId,
    });
    setOverviewData(null);
    setTab('schedule');
    setDisplayStyle('GRID');
    setHashRoute('/Calendar');
  };

  const handleCreateInvoiceFromBooking = async (appointmentId: string, locationId: string, customerIdVal: string, subAccountIdVal: string | null) => {
    if (!liveConnected) return;
    await api.post('/sales-invoices', {
      locationId,
      customerId: customerIdVal,
      subAccountId: subAccountIdVal,
      appointmentId,
      notes: 'Tagihan otomatis dari Booking / Antrean Pasien',
    });
    if (overviewData?.booking.id === appointmentId) {
      await openBookingOverview(appointmentId);
    }
    await loadPatientQueue();
    if (onRefresh) await onRefresh();
    if (onOpenFinance) onOpenFinance();
  };

  const loadPatientQueue = async () => {
    if (!liveConnected) return;
    const params = new URLSearchParams({ tab: pqTab, dateFilter: pqDateFilter, offsiteFilter: pqOffsiteFilter });
    if (locations[0]?.id) params.set('locationId', locations[0].id);
    if (pqStaffId) params.set('staffId', pqStaffId);
    if (pqLeadDoctorId) params.set('leadDoctorId', pqLeadDoctorId);
    if (pqFacilityId) params.set('facilityId', pqFacilityId);
    if (pqSearch.trim()) params.set('search', pqSearch.trim());

    const res = await api.get<{ activeTab: QueueLane; totals: Record<QueueLane, number>; items: PatientQueueRow[] }>(`/patient-queue?${params.toString()}`);
    setPqItems(res.items);
    setPqTotals(res.totals);
  };

  const loadSubmodules = async () => {
    if (!liveConnected) return;
    const [wl, sn, facs] = await Promise.all([
      api.get<WaitlistRow[]>('/waitlist'),
      api.get<SoapRow[]>('/clinical-notes'),
      api.get<FacilityOption[]>('/facilities'),
    ]);
    setWaitlist(wl);
    setSoapNotes(sn);
    setFacilities(facs);
  };

  useEffect(() => {
    void loadSubmodules();
  }, [liveConnected]);

  useEffect(() => {
    void loadPatientQueue();
  }, [liveConnected, pqTab, pqDateFilter, pqOffsiteFilter, pqStaffId, pqLeadDoctorId, pqFacilityId, pqSearch, appointments.length]);

  useRealtimePoll(
    () => loadPatientQueue(),
    10000,
    liveConnected && tab === 'patientQueue' && !overviewData,
  );

  useRealtimePoll(
    async () => {
      if (!overviewData?.booking.id) return;
      const res = await api.get<BookingOverviewData>(`/appointments/${overviewData.booking.id}/overview`);
      setOverviewData(res);
    },
    12000,
    liveConnected && Boolean(overviewData?.booking.id),
  );

  useRealtimePoll(
    () => loadSubmodules(),
    15000,
    liveConnected && (tab === 'waitlist' || tab === 'soap'),
  );

  const handleQueueTransition = async (appointmentId: string, action: string, extra?: Record<string, unknown>) => {
    if (!liveConnected) return;
    setOpenRowMenuId(null);
    await api.post(`/patient-queue/${appointmentId}/transition`, { action, ...(extra ?? {}) });
    await loadPatientQueue();
    if (overviewData?.booking.id === appointmentId) {
      await openBookingOverview(appointmentId);
    }
    if (onRefresh) await onRefresh();
  };

  const selectedCustomer = customers.find((c) => c.id === customerId) ?? customers[0];
  const staffOptions = Array.from(new Set(appointments.map((a) => a.staffName).filter(Boolean))) as string[];

  const visible = appointments.filter((a) => {
    if (!showCancelled && (a.status === 'CANCELLED' || a.status === 'REJECTED')) return false;
    if (showSweetpewOnly && a.externalSource !== 'SWEETPEW') return false;
    if (staffFilter !== 'ALL' && a.staffName !== staffFilter) return false;
    return true;
  });

  const openEditAppt = (appt: AppointmentItem) => {
    setOpenRowMenuId(null);
    setEditBookingSeed({
      id: appt.id,
      locationId: appt.locationId,
      customerId: appt.customerId,
      customerName: appt.customerName,
      subAccountId: appt.subAccountId,
      serviceId: appt.serviceId,
      staffId: appt.staffId,
      facilityId: appt.facilityId ?? null,
      startAt: appt.startAt,
      queueStage: appt.queueStage ?? 'SCHEDULED',
      isConfirmed: appt.isConfirmed ?? (appt.status !== 'PENDING' && appt.status !== 'DRAFT'),
      isWalkIn: appt.isWalkIn ?? false,
      isEmergency: appt.isEmergency ?? false,
      isOffsite: appt.isOffsite ?? false,
      isNoSaleRequired: appt.isNoSaleRequired ?? false,
      visitReason: appt.visitReason ?? null,
      repeatGroupId: appt.repeatGroupId ?? null,
      repeatRule: appt.repeatRule ?? null,
      notes: appt.notes,
    });
  };

  const openEditFromQueueRow = (row: PatientQueueRow) => {
    setOpenRowMenuId(null);
    setEditBookingSeed({
      id: row.id,
      locationId: row.locationId,
      customerId: row.customerId,
      customerName: row.customerName,
      subAccountId: row.subAccountId,
      serviceId: row.serviceId,
      staffId: row.staffId,
      facilityId: row.facilityId,
      startAt: row.startAt,
      queueStage: row.queueStage,
      isConfirmed: row.isConfirmed,
      isWalkIn: row.isWalkIn,
      isEmergency: row.isEmergency,
      isOffsite: row.isOffsite,
      isNoSaleRequired: row.isNoSaleRequired,
      visitReason: row.visitReason ?? null,
      repeatGroupId: row.repeatGroupId ?? null,
      repeatRule: row.repeatRule ?? null,
      notes: row.notes,
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const svc = services.find((s) => s.id === (editingAppt ? editingAppt.serviceId : serviceId));
    const start = new Date(startLocal);
    const end = new Date(start.getTime() + (svc?.durationMinutes ?? 30) * 60000);
    try {
      if (editingAppt) {
        await onUpdateAppointment(editingAppt.id, { facilityId: facilityId || null, staffId: staffId || null, startAt: start.toISOString(), endAt: end.toISOString(), notes });
      } else if (liveConnected && (selectedSubAccountIds.length > 1 || repeatPeriod !== 'NONE' || visitReason || isWalkInFlag || isEmergencyFlag)) {
        await api.post('/appointments', {
          locationId: locations[0]?.id,
          facilityId: facilityId || null,
          customerId,
          subAccountId: selectedSubAccountIds[0] || subAccountId || null,
          subAccountIds: selectedSubAccountIds.length > 0 ? selectedSubAccountIds : undefined,
          serviceId,
          staffId: staffId || null,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
          visitReason: visitReason || null,
          isWalkIn: isWalkInFlag,
          isEmergency: isEmergencyFlag,
          queueStage: isWalkInFlag ? 'ARRIVED' : 'SCHEDULED',
          notes,
          repeatConfig: repeatPeriod !== 'NONE' ? { period: repeatPeriod, occurrences: repeatOccurrences } : undefined,
        });
        await loadPatientQueue();
        if (onRefresh) await onRefresh();
      } else {
        await onCreateAppointment({ facilityId: facilityId || null, customerId, subAccountId: selectedSubAccountIds[0] || subAccountId || null, serviceId, staffId: staffId || null, startAt: start.toISOString(), endAt: end.toISOString(), notes });
      }
      setEditingAppt(null);
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan booking');
    }
  };

  return (
    <div className="space-y-5">
      {!overviewData && (
      <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Kalender, Antrean Pasien 8-Tahap &amp; Rekam Klinis</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Jadwal booking &amp; perulangan, antrean pasien, Booking Overview 2-kolom lengkap, diagram anatomi, surat persetujuan, &amp; korelasi POS.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
          {([
            ['schedule', 'Jadwal Booking', <CalendarIcon className="h-3.5 w-3.5" />],
            ['patientQueue', 'Antrean Pasien', <ClipboardCheck className="h-3.5 w-3.5" />],
            ['wardBoard', 'Peta Kandang Rawat Inap', <BedDouble className="h-3.5 w-3.5" />],
            ['nurseStation', 'Nurse Station (MAR)', <ClipboardList className="h-3.5 w-3.5" />],
            ['waitlist', 'Daftar Tunggu', <ListChecks className="h-3.5 w-3.5" />],
            ['soap', 'Catatan Klinis SOAP', <FileText className="h-3.5 w-3.5" />],
          ] as Array<[CalTab, string, React.ReactNode]>).map(([k, lbl, icon]) => (
            <button key={k} type="button" onClick={() => goCalTab(k)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold" style={tab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              {icon} {lbl}
            </button>
          ))}
        </div>
      </div>

      {restrictToOwnBookings && (
        <div className="flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium" style={{ backgroundColor: 'var(--status-info-bg)', color: 'var(--status-info-fg)', borderColor: 'var(--border-default)' }}>
          <ShieldAlert className="h-4 w-4 shrink-0" /> Kebijakan Kontrol Akses aktif: Anda dibatasi hanya melihat booking milik Anda sendiri.
        </div>
      )}

      {/* TAB 1: JADWAL KALENDER */}
      {tab === 'schedule' && (
        <div className="space-y-4">
          {followUpPicker && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-300 bg-blue-50 px-4 py-3 text-xs text-blue-950">
              <div>
                <strong>Mode Booking-lanjutan:</strong> Pilih tanggal &amp; klik slot jam kosong di Kalender untuk{' '}
                <strong>{followUpPicker.customerName}</strong>
                {followUpPicker.patientName ? ` (${followUpPicker.patientName})` : ''}.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextWeek = new Date(Date.now() + 7 * 86400 * 1000);
                    openNewBookingModal({
                      custId: followUpPicker.customerId,
                      subIds: followUpPicker.subAccountId ? [followUpPicker.subAccountId] : [],
                      svcId: followUpPicker.serviceId,
                      stfId: followUpPicker.staffId ?? undefined,
                      startLocalStr: new Date(nextWeek.getTime() - nextWeek.getTimezoneOffset() * 60000).toISOString().slice(0, 16),
                      reason: 'Kontrol / Booking-lanjutan',
                      noteText: 'Booking lanjutan dari kunjungan sebelumnya',
                    });
                    setFollowUpPicker(null);
                  }}
                  className="rounded-xl bg-blue-700 px-3 py-1.5 font-semibold text-white hover:bg-blue-800"
                >
                  Atau Buka Form (+7 Hari)
                </button>
                <button type="button" onClick={() => setFollowUpPicker(null)} className="rounded-xl border border-blue-300 bg-white p-1.5 text-blue-800 hover:bg-blue-100" title="Tutup Mode Booking-lanjutan">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-3.5" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
              <div className="inline-flex rounded-xl border p-0.5" style={{ borderColor: 'var(--border-default)' }}>
                {(['GRID', 'LIST'] as const).map((s) => (
                  <button key={s} type="button" onClick={() => setDisplayStyle(s)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold" style={displayStyle === s ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>
                    {s === 'GRID' ? <><LayoutGrid className="h-3.5 w-3.5" /> TimeGrid</> : <><List className="h-3.5 w-3.5" /> Daftar</>}
                  </button>
                ))}
              </div>
              {displayStyle === 'GRID' ? (
                <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="rounded-xl border px-2.5 py-1.5 text-xs font-semibold" />
              ) : (
                <div className="inline-flex rounded-xl border p-0.5" style={{ borderColor: 'var(--border-default)' }}>
                  {(['DAY', 'WEEK', 'MONTH'] as const).map((m) => (
                    <button key={m} type="button" onClick={() => setViewMode(m)} className="rounded-lg px-3 py-1 font-semibold" style={viewMode === m ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>
                      {m === 'DAY' ? 'Hari' : m === 'WEEK' ? 'Minggu' : 'Bulan'}
                    </button>
                  ))}
                </div>
              )}
              <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className="rounded-xl border px-2.5 py-1.5" style={{ borderColor: 'var(--border-default)' }}>
                <option value="ALL">Semua Staf</option>
                {staffOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Tampilkan Dibatalkan</label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={showSweetpewOnly} onChange={(e) => setShowSweetpewOnly(e.target.checked)} /> Filter Sweetpew</label>
            </div>
            <button type="button" onClick={() => openNewBookingModal({ walkIn: false })} className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white" style={{ backgroundColor: 'var(--brand-primary)' }}>
              <Plus className="h-3.5 w-3.5" /> Buat Booking
            </button>
          </div>

          {displayStyle === 'GRID' ? (
            <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full min-w-[680px] border-collapse text-xs">
                <thead>
                  <tr className="border-b bg-slate-50 text-left text-slate-600" style={{ borderColor: 'var(--border-default)' }}>
                    <th className="w-20 px-3 py-2.5 font-semibold">Jam</th>
                    {staffList.map((st) => <th key={st.id} className="border-l px-3 py-2.5 font-semibold" style={{ borderColor: 'var(--border-default)' }}>{st.fullName}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 12 }, (_, idx) => 8 + idx).map((hour) => {
                    const hh = String(hour).padStart(2, '0');
                    return (
                      <tr key={hour} className="border-b hover:bg-slate-50/50" style={{ borderColor: 'var(--border-default)' }}>
                        <td className="px-3 py-2.5 font-mono text-slate-500">{hh}:00</td>
                        {staffList.map((st) => {
                          const slotItems = visible.filter((a) => {
                            const d = new Date(a.startAt);
                            return a.staffId === st.id && d.toISOString().slice(0, 10) === selectedDate && d.getHours() === hour;
                          });
                          return (
                            <td
                              key={st.id}
                              onClick={() => {
                                if (slotItems.length === 0) {
                                  if (followUpPicker) {
                                    openNewBookingModal({
                                      custId: followUpPicker.customerId,
                                      subIds: followUpPicker.subAccountId ? [followUpPicker.subAccountId] : [],
                                      svcId: followUpPicker.serviceId,
                                      stfId: st.id,
                                      startLocalStr: `${selectedDate}T${hh}:00`,
                                      reason: 'Kontrol / Booking-lanjutan',
                                      noteText: 'Booking lanjutan dari kunjungan sebelumnya',
                                    });
                                    setFollowUpPicker(null);
                                  } else {
                                    openNewBookingModal({ stfId: st.id, startLocalStr: `${selectedDate}T${hh}:00` });
                                  }
                                }
                              }}
                              className="border-l p-1.5 align-top cursor-pointer hover:bg-teal-50/40"
                              style={{ borderColor: 'var(--border-default)' }}
                            >
                              {slotItems.map((ap) => (
                                <div key={ap.id} onClick={(ev) => { ev.stopPropagation(); void openBookingOverview(ap.id); }} className="mb-1 flex items-start justify-between gap-1 rounded-lg border-l-4 bg-teal-50 px-2 py-1 text-[11px] hover:bg-teal-100" style={{ borderLeftColor: ap.serviceColor || '#0F766E' }}>
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 truncate">{ap.customerName}</div>
                                    <div className="text-slate-600 truncate">{ap.patientName || ap.serviceName}{ap.facilityName ? ` • ${ap.facilityName}` : ''}</div>
                                  </div>
                                  <button type="button" title="Edit Booking" onClick={(ev) => { ev.stopPropagation(); openEditAppt(ap); }} className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-white hover:text-teal-800"><Pencil className="h-3 w-3" /></button>
                                </div>
                              ))}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-3">
              {visible.map((appt) => {
                const start = new Date(appt.startAt);
                return (
                  <div key={appt.id} className="flex flex-col justify-between gap-4 rounded-2xl border bg-white p-4 sm:flex-row sm:items-center" style={{ borderColor: 'var(--border-default)', borderLeftWidth: '5px', borderLeftColor: appt.serviceColor || '#0F766E' }}>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 tabular-nums"><Clock className="h-3 w-3" /> {start.toLocaleString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                        <span className="font-bold text-slate-900">{appt.customerName}</span>
                        {appt.patientName && <span className="text-xs text-slate-500">• {appt.patientName} ({appt.species || 'Pet'})</span>}
                      </div>
                      <div className="text-xs text-slate-600">Servis: <strong>{appt.serviceName}</strong> • Staf: {appt.staffName || 'Belum ditugaskan'}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill status={appt.status} />
                      <button type="button" onClick={() => void openBookingOverview(appt.id)} className="rounded-xl border px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50">Overview</button>
                      <button type="button" onClick={() => openEditAppt(appt)} className="rounded-xl border p-1.5 text-slate-600 hover:bg-slate-50"><Pencil className="h-3.5 w-3.5" /></button>
                      {appt.status === 'CONFIRMED' && <button type="button" onClick={() => onStatusChange(appt.id, 'CHECKED_IN')} className="rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">Check-In</button>}
                      {appt.status === 'CHECKED_IN' && <button type="button" onClick={() => onStatusChange(appt.id, 'IN_PROGRESS')} className="rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700">Mulai</button>}
                      {appt.status === 'IN_PROGRESS' && <button type="button" onClick={() => onStatusChange(appt.id, 'COMPLETED')} className="rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700">Selesai</button>}
                      <button type="button" onClick={() => void onDeleteAppointment(appt.id)} className="rounded-xl border p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB PETA KANDANG VISUAL RAWAT INAP */}
      {tab === 'wardBoard' && (
        <InpatientWardBoard
          locations={locations}
          liveConnected={liveConnected}
          onOpenPatientWorkspace={(apptId) => { void openBookingOverview(apptId, 'inpatientSheet'); }}
        />
      )}

      {/* TAB NURSE STATION / MAR LINTAS PASIEN */}
      {tab === 'nurseStation' && (
        <InpatientNurseStation
          locations={locations}
          liveConnected={liveConnected}
          onOpenPatientWorkspace={(apptId) => { void openBookingOverview(apptId, 'inpatientSheet'); }}
        />
      )}

      {/* TAB 2: ANTREAN PASIEN 8 TAHAP (DENGAN MENU ⋯ KRELOSES PARITY) */}
      {tab === 'patientQueue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-white p-2" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex flex-wrap items-center gap-1">
              {([
                ['ONLINE', 'Online'],
                ['SCHEDULED', 'Terjadwal'],
                ['ARRIVED', 'Kedatangan'],
                ['STARTED', 'Memulai'],
                ['DISPENSE', 'Apotek'],
                ['PAYMENT', 'Pembayaran'],
                ['DONE', 'Selesai'],
              ] as Array<[QueueLane, string]>).map(([lane, label]) => (
                <button key={lane} type="button" onClick={() => goQueueLane(lane)} className="rounded-xl px-3 py-1.5 text-xs font-semibold transition" style={pqTab === lane ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
                  {label} <span className="ml-1 rounded-full bg-black/10 px-1.5 py-0.5 text-[10px] tabular-nums">{pqTotals[lane] ?? 0}</span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => goQueueLane('INPATIENT')} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition" style={pqTab === 'INPATIENT' ? { backgroundColor: '#7C3AED', color: '#FFFFFF' } : { backgroundColor: '#F5F3FF', color: '#5B21B6' }}>
              <BedDouble className="h-3.5 w-3.5" /> Rawat Inap <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-[10px] tabular-nums">{pqTotals.INPATIENT ?? 0}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-white p-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
            {pqTab === 'ONLINE' && (
              <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl bg-teal-50 px-3 py-2 text-xs text-teal-900">
                <span>Portal Publik Booking Online: <code className="font-mono font-semibold">#/Booking/assya-clinic</code></span>
                <a href="#/Booking/assya-clinic" className="rounded-lg bg-teal-700 px-3 py-1 font-semibold text-white">Buka Formulir Publik</a>
              </div>
            )}
            {pqTab !== 'ONLINE' && pqTab !== 'INPATIENT' && (
              <>
                <select value={pqDateFilter} onChange={(e) => setPqDateFilter(e.target.value as typeof pqDateFilter)} className="rounded-lg border px-2.5 py-1.5 font-medium">
                  <option value="ALL">Semua Tanggal</option><option value="TODAY">Hari Ini</option><option value="YESTERDAY">Sejak Kemarin</option><option value="LAST_7_DAYS">Sejak 7 Hari</option><option value="LAST_30_DAYS">Sejak 30 Hari</option>
                </select>
                <select value={pqOffsiteFilter} onChange={(e) => setPqOffsiteFilter(e.target.value as typeof pqOffsiteFilter)} className="rounded-lg border px-2.5 py-1.5 font-medium">
                  <option value="ALL">Semua Booking</option><option value="IN_CLINIC">Di Klinik</option><option value="OFFSITE">Di Luar Lokasi</option>
                </select>
              </>
            )}
            {pqTab === 'INPATIENT' && (
              <>
                <button type="button" onClick={() => goCalTab('wardBoard')} className="rounded-lg bg-purple-700 px-3 py-1.5 font-semibold text-white hover:bg-purple-800">
                  Buka Peta Kandang Visual &amp; Sterilisasi
                </button>
                <button type="button" onClick={() => goCalTab('nurseStation')} className="rounded-lg border border-purple-300 bg-purple-50 px-3 py-1.5 font-semibold text-purple-900 hover:bg-purple-100">
                  Buka Nurse Station (MAR)
                </button>
                <select value={pqFacilityId} onChange={(e) => setPqFacilityId(e.target.value)} className="rounded-lg border px-2.5 py-1.5 font-medium">
                  <option value="">Semua Fasilitas Admisi</option>
                  {renderGroupedFacilityOptions()}
                </select>
                <select value={pqLeadDoctorId} onChange={(e) => setPqLeadDoctorId(e.target.value)} className="rounded-lg border px-2.5 py-1.5 font-medium">
                  <option value="">Semua Dokter Utama</option>
                  {staffList.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}
                </select>
              </>
            )}
            <select value={pqStaffId} onChange={(e) => setPqStaffId(e.target.value)} className="rounded-lg border px-2.5 py-1.5 font-medium">
              <option value="">Semua Staf</option>
              {currentStaffId && <option value={currentStaffId}>Hanya Saya ({currentStaffName || 'Saya'})</option>}
              {staffList.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}
            </select>
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input placeholder="Cari klien, pasien, atau servis..." value={pqSearch} onChange={(e) => setPqSearch(e.target.value)} className="w-full rounded-lg border pl-8 pr-3 py-1.5" />
            </div>
            <button type="button" onClick={() => openNewBookingModal({ walkIn: true })} className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 font-semibold text-white">
              <Plus className="h-3.5 w-3.5" /> Buat Booking
            </button>
          </div>

          {pqTab === 'INPATIENT' ? (
            <div className={`overflow-x-auto rounded-2xl border bg-white ${pqItems.length > 0 ? 'pb-12 -mb-8' : ''}`} style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr><th className="px-4 py-3">Inap</th><th className="px-4 py-3">Hari</th><th className="px-4 py-3">Klien &amp; Pasien</th><th className="px-4 py-3">Fasilitas Admisi</th><th className="px-4 py-3">Dokter Utama</th><th className="px-4 py-3">Diagnosis</th><th className="px-4 py-3">Perawatan</th><th className="px-4 py-3 text-right">Aksi</th></tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {pqItems.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-xs font-semibold tabular-nums text-teal-700"><button type="button" onClick={() => void openBookingOverview(row.id)} className="hover:underline">{new Date(row.inpatientAdmittedAt ?? row.startAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}</button></td>
                      <td className="px-4 py-3 text-xs font-bold tabular-nums">{row.durationInDays} hr</td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center gap-1 font-semibold text-slate-900">
                          <span>{row.customerName}</span>
                          {row.isNoSaleRequired && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">Bebas Biaya</span>}
                          {row.isNewCustomer && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">Klien Baru</span>}
                          {row.isFollowUp && <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">Kontrol</span>}
                        </div>
                        <div className="text-slate-500">{row.patientName ? `${row.patientName}${row.species ? ` (${row.species})` : ''}` : '-'}</div>
                        {row.notes && <div className="mt-0.5 text-[11px] italic text-slate-400 truncate max-w-[220px]">{row.notes}</div>}
                      </td>
                      <td className="px-4 py-3 text-xs">{row.facilityName}</td>
                      <td className="px-4 py-3 text-xs">{row.leadDoctorName}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{row.inpatientDiagnosis || '-'}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{row.inpatientTreatment || '-'}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50/90 p-0.5">
                          <button
                            type="button"
                            aria-label="Paket Pulang"
                            title="Paket Pulang • Resume & pulangkan pasien"
                            onClick={() =>
                              setDischargeModalTarget({
                                bookingId: row.id,
                                patientName: row.patientName || 'Pasien Rawat Inap',
                                species: row.species,
                                customerName: row.customerName,
                                facilityName: row.facilityName,
                                diagnosisText: row.inpatientDiagnosis,
                                existingSummary: null,
                              })
                            }
                            className="group relative inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-2xs transition hover:bg-emerald-800"
                          >
                            <FileCheck2 className="h-4 w-4" />
                            <span className="pointer-events-none absolute right-0 top-full z-50 mt-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-left text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100">
                              <span className="font-bold text-emerald-300">Paket Pulang</span>
                              <span className="mx-1 text-slate-400">•</span>
                              <span>Resume &amp; pulangkan</span>
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-label="Edit Booking"
                            title="Edit Booking • Jadwal, layanan & catatan"
                            onClick={() => openEditFromQueueRow(row)}
                            className="group relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-slate-900 hover:shadow-2xs"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span className="pointer-events-none absolute right-0 top-full z-50 mt-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-left text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100">
                              <span className="font-bold">Edit Booking</span>
                              <span className="mx-1 text-slate-400">•</span>
                              <span>Jadwal &amp; servis</span>
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-label="Edit Inap"
                            title="Edit Inap • Kandang, dokter & diagnosis"
                            onClick={() => { setInpatientModal(row); setInpForm({ facilityId: row.facilityId ?? '', leadDoctorId: row.leadDoctorId ?? row.staffId ?? '', inpatientDiagnosis: row.inpatientDiagnosis ?? '', inpatientTreatment: row.inpatientTreatment ?? '' }); }}
                            className="group relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-purple-700 transition hover:bg-purple-50 hover:text-purple-900 hover:shadow-2xs"
                          >
                            <BedDouble className="h-3.5 w-3.5" />
                            <span className="pointer-events-none absolute right-0 top-full z-50 mt-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-left text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100">
                              <span className="font-bold text-purple-300">Edit Inap</span>
                              <span className="mx-1 text-slate-400">•</span>
                              <span>Kandang &amp; diagnosis</span>
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-label="Ke Kedatangan"
                            title="Ke Kedatangan • Kembalikan ke antrean"
                            onClick={() => void handleQueueTransition(row.id, 'RETURN_ARRIVED')}
                            className="group relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-amber-700 transition hover:bg-amber-50 hover:text-amber-900 hover:shadow-2xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span className="pointer-events-none absolute right-0 top-full z-50 mt-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-left text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100">
                              <span className="font-bold text-amber-300">Ke Kedatangan</span>
                              <span className="mx-1 text-slate-400">•</span>
                              <span>Kembali ke antrean</span>
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {pqItems.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-400">Tidak ada pasien pada daftar Rawat Inap.</td></tr>}
                </tbody>
              </table>
            </div>
          ) : (
            <div className={`overflow-x-auto rounded-2xl border bg-white ${pqItems.length > 0 ? 'pb-36 -mb-32' : ''}`} style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                  <tr>
                    <th className="px-4 py-3">Booking</th>
                    <th className="px-4 py-3">Klien</th>
                    <th className="px-4 py-3">Servis</th>
                    <th className="px-4 py-3">Staf</th>
                    {(pqTab === 'ARRIVED' || pqTab === 'STARTED') ? <th className="px-4 py-3">{pqTab === 'ARRIVED' ? 'Antrean' : 'Durasi'}</th> : <th className="px-4 py-3">Status</th>}
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {pqItems.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 tabular-nums text-xs font-semibold text-teal-700">
                        <button type="button" onClick={() => void openBookingOverview(row.id)} className="text-left hover:underline">
                          <div>{new Date(row.startAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</div>
                          <div className="text-[11px] font-normal text-slate-500">{new Date(row.startAt).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}</div>
                        </button>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {row.isWalkIn && <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-700">langsung datang</span>}
                          {row.isEmergency && <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">Darurat</span>}
                          {row.isPendingDoctorDecision && <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">Kasus Inap</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center gap-1 font-semibold text-slate-900">
                          <span>{row.customerName}</span>
                          {row.isNoSaleRequired && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">Bebas Biaya</span>}
                          {row.isNewCustomer && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">Klien Baru</span>}
                          {row.isFollowUp && <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">Kontrol</span>}
                        </div>
                        {row.patientName && <div className="text-slate-500">{row.patientName}{row.species ? ` (${row.species})` : ''}</div>}
                        {row.notes && <div className="mt-0.5 text-[11px] italic text-amber-700">{row.notes}</div>}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="inline-flex items-center gap-1.5 font-medium">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: row.serviceColor || '#0F766E' }} />
                          {row.serviceName}
                          {(row.servicesCount ?? 1) > 1 && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold">+{Number(row.servicesCount) - 1}</span>}
                        </div>
                        {row.hasPrescriptionItem && <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-700"><Pill className="h-3 w-3" /> Ada Resep</div>}
                      </td>
                      <td className="px-4 py-3 text-xs">{row.staffName}</td>
                      <td className="px-4 py-3 text-xs">
                        {pqTab === 'ARRIVED' ? (
                          <span className="font-semibold tabular-nums text-slate-700">{formatMinutesSince(row.arrivedAt)}</span>
                        ) : pqTab === 'STARTED' ? (
                          <span className="font-semibold tabular-nums text-teal-700">{formatMinutesSince(row.startedAt)}</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            <StatusPill status={row.isConfirmed ? row.queueStage : 'TERDAFTAR SEMENTARA'} />
                            {row.isRunningLate && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Terlambat</span>}
                            {row.isNoSaleRequired && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">Bebas Biaya</span>}
                            {row.linkedInvoiceNo && <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] text-blue-700">{row.linkedInvoiceNo}</span>}
                          </div>
                        )}
                      </td>
                      <td className="relative px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {(pqTab === 'ONLINE' || (pqTab === 'SCHEDULED' && !row.isConfirmed)) && <button type="button" onClick={() => void handleQueueTransition(row.id, 'CONFIRM')} className="rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white">Konfirmasi</button>}
                          {pqTab === 'SCHEDULED' && row.isConfirmed && <button type="button" onClick={() => void handleQueueTransition(row.id, 'MARK_ARRIVED')} className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white">Klien Datang</button>}
                          {pqTab === 'ARRIVED' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'START_CONSULT')} className="rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white">Mulai</button>}
                          {pqTab === 'STARTED' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'COMPLETE_CONSULT')} className="rounded-lg bg-indigo-700 px-2.5 py-1 text-[11px] font-semibold text-white">Selesai</button>}
                          {pqTab === 'DISPENSE' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'DISPENSE_ALL')} className="rounded-lg bg-indigo-700 px-2.5 py-1 text-[11px] font-semibold text-white">Serahkan Obat</button>}
                          {pqTab === 'PAYMENT' && (
                            !row.linkedInvoiceId ? (
                              <button type="button" onClick={() => void handleCreateInvoiceFromBooking(row.id, row.locationId, row.customerId, row.subAccountId)} className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white"><ReceiptText className="inline h-3 w-3 mr-0.5" />Buat Invoice</button>
                            ) : (
                              <button type="button" onClick={() => { if (onOpenFinance) onOpenFinance(); }} className="rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white">Bayar di POS</button>
                            )
                          )}

                          <button type="button" onClick={() => setOpenRowMenuId(openRowMenuId === row.id ? null : row.id)} className="rounded-lg border p-1 text-slate-600 hover:bg-slate-100" title="Aksi Lainnya"><MoreHorizontal className="h-4 w-4" /></button>

                          {openRowMenuId === row.id && (
                            <div className="absolute right-4 top-10 z-30 w-56 rounded-xl border bg-white py-1 text-left text-xs shadow-lg" style={{ borderColor: 'var(--border-default)' }}>
                              <button type="button" onClick={() => { setOpenRowMenuId(null); void openBookingOverview(row.id); }} className="block w-full px-3 py-1.5 hover:bg-slate-50 font-semibold text-teal-700">Buka Booking Overview</button>
                              <button type="button" onClick={() => openEditFromQueueRow(row)} className="block w-full px-3 py-1.5 hover:bg-slate-50 font-semibold text-slate-800">Edit Booking</button>
                              <div className="my-1 border-t" />
                              {pqTab === 'SCHEDULED' && !row.isConfirmed && <button type="button" onClick={() => void handleQueueTransition(row.id, 'CONFIRM')} className="block w-full px-3 py-1.5 hover:bg-slate-50">Konfirmasi</button>}
                              {pqTab === 'SCHEDULED' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'MARK_ARRIVED')} className="block w-full px-3 py-1.5 hover:bg-slate-50">Klien Datang</button>}
                              {pqTab === 'SCHEDULED' && row.isConfirmed && <button type="button" onClick={() => void handleQueueTransition(row.id, 'START_CONSULT')} className="block w-full px-3 py-1.5 hover:bg-slate-50">Mulai</button>}
                              {pqTab === 'SCHEDULED' && row.isConfirmed && <button type="button" onClick={() => void handleQueueTransition(row.id, 'SET_TENTATIVE')} className="block w-full px-3 py-1.5 hover:bg-slate-50 text-amber-700">Atur sebagai Terdaftar Sementara</button>}
                              {(pqTab === 'SCHEDULED' || pqTab === 'ARRIVED') && <button type="button" onClick={() => void handleQueueTransition(row.id, 'TOGGLE_LATE')} className="block w-full px-3 py-1.5 hover:bg-slate-50">{row.isRunningLate ? 'Hapus Tanda Terlambat' : 'Tanda Klien Terlambat'}</button>}
                              {pqTab === 'ARRIVED' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'RETURN_SCHEDULED')} className="block w-full px-3 py-1.5 hover:bg-slate-50 text-amber-700">Kembalikan ke Terjadwal</button>}
                              {pqTab === 'STARTED' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'RETURN_ARRIVED')} className="block w-full px-3 py-1.5 hover:bg-slate-50 text-amber-700">Kembalikan ke Kedatangan</button>}
                              {pqTab === 'DISPENSE' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'RETURN_STARTED')} className="block w-full px-3 py-1.5 hover:bg-slate-50 text-amber-700">Kembali ke Memulai</button>}
                              {pqTab === 'PAYMENT' && !row.linkedInvoiceId && <button type="button" onClick={() => void handleQueueTransition(row.id, 'RETURN_DISPENSE')} className="block w-full px-3 py-1.5 hover:bg-slate-50 text-amber-700">Kembalikan ke Apotek</button>}
                              {(pqTab === 'ARRIVED' || pqTab === 'STARTED') && <button type="button" onClick={() => { setOpenRowMenuId(null); setInpatientModal(row); setInpForm({ facilityId: row.facilityId ?? '', leadDoctorId: row.leadDoctorId ?? row.staffId ?? '', inpatientDiagnosis: row.inpatientDiagnosis ?? '', inpatientTreatment: row.inpatientTreatment ?? '' }); }} className="block w-full px-3 py-1.5 hover:bg-slate-50 text-purple-700">Admisi Rawat Inap</button>}
                              {pqTab === 'PAYMENT' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'COMPLETE_VISIT')} className="block w-full px-3 py-1.5 hover:bg-slate-50 text-emerald-700">Tandai Selesai</button>}
                              {(row.inpatientAdmittedAt || row.inpatientDischargedAt) && (
                                <button type="button" onClick={() => void handleQueueTransition(row.id, 'CANCEL_DISCHARGE')} className="block w-full px-3 py-1.5 hover:bg-purple-50 text-purple-700 font-semibold">Batalkan Rawat Inap</button>
                              )}
                              <div className="my-1 border-t" />
                              <button type="button" onClick={() => { setOpenRowMenuId(null); openFollowUpBooking(row.customerId, row.subAccountId, row.serviceId, row.staffId); }} className="block w-full px-3 py-1.5 hover:bg-slate-50">Booking-lanjutan</button>
                              {pqTab !== 'DONE' && <button type="button" onClick={() => void handleQueueTransition(row.id, 'CANCEL')} className="block w-full px-3 py-1.5 hover:bg-rose-50 text-rose-600">Batalkan Booking</button>}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {pqItems.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">Tidak ada pasien pada tahap antrean ini.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: WAITLIST */}
      {tab === 'waitlist' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr><th className="px-4 py-3">Klien</th><th className="px-4 py-3">Servis</th><th className="px-4 py-3">Tanggal Diinginkan</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {waitlist.map((w) => (
                  <tr key={w.id}>
                    <td className="px-4 py-3 font-semibold">{w.customerName}</td>
                    <td className="px-4 py-3 text-xs">{w.serviceName}</td>
                    <td className="px-4 py-3 tabular-nums text-xs">{w.preferredDate}</td>
                    <td className="px-4 py-3"><StatusPill status={w.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {w.status === 'WAITING' && (
                        <div className="inline-flex gap-1.5">
                          <button type="button" onClick={async () => { if (liveConnected) { await api.post(`/waitlist/${w.id}/convert`, {}); await loadSubmodules(); if (onRefresh) await onRefresh(); } }} className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white">Jadwalkan</button>
                          <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/waitlist/${w.id}`); await loadSubmodules(); } }} className="rounded-lg border p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/waitlist', { locationId: locations[0]?.id, customerId: waitForm.customerId || customers[0]?.id, serviceId: waitForm.serviceId || services[0]?.id, preferredDate: waitForm.preferredDate, notes: waitForm.notes }); await loadSubmodules(); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Tambah ke Daftar Tunggu</h2>
            <select value={waitForm.customerId || customers[0]?.id} onChange={(e) => setWaitForm({ ...waitForm, customerId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">{customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}</select>
            <select value={waitForm.serviceId || services[0]?.id} onChange={(e) => setWaitForm({ ...waitForm, serviceId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <input type="date" value={waitForm.preferredDate} onChange={(e) => setWaitForm({ ...waitForm, preferredDate: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input placeholder="Catatan" value={waitForm.notes} onChange={(e) => setWaitForm({ ...waitForm, notes: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Waitlist</button>
          </form>
        </div>
      )}

      {/* TAB 4: SOAP REKAM MEDIS GLOBAL */}
      {tab === 'soap' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            {soapNotes.map((n) => (
              <div key={n.id} className="rounded-2xl border bg-white p-4 space-y-1.5" style={{ borderColor: 'var(--border-default)' }}>
                <div className="flex justify-between text-xs text-slate-500"><span>Pasien: <strong>{n.patient_name}</strong> ({n.first_name} {n.last_name})</span><span className="tabular-nums font-mono">{n.diagnosis_code || 'SOAP'}</span></div>
                <div className="font-bold text-sm text-teal-800">{n.diagnosis_label}</div>
                <div className="grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
                  {n.subjective_text && <div><strong>S:</strong> {n.subjective_text}</div>}
                  {n.objective_text && <div><strong>O:</strong> {n.objective_text}</div>}
                  {n.assessment_text && <div><strong>A:</strong> {n.assessment_text}</div>}
                  {n.plan_text && <div><strong>P:</strong> {n.plan_text}</div>}
                </div>
              </div>
            ))}
            {soapNotes.length === 0 && <div className="rounded-2xl border border-dashed bg-white p-10 text-center text-xs text-slate-400">Belum ada catatan klinis SOAP.</div>}
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { const c = customers.find((x) => x.id === (soapForm.customerId || customers[0]?.id)); await api.post('/clinical-notes', { ...soapForm, customerId: c?.id, subAccountId: soapForm.subAccountId || c?.subAccounts[0]?.id }); await loadSubmodules(); setSoapForm({ ...soapForm, diagnosisLabel: '', subjectiveText: '', objectiveText: '', assessmentText: '', planText: '' }); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-5" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Tulis Catatan Klinis SOAP</h2>
            <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <select value={soapForm.customerId || customers[0]?.id} onChange={(e) => { const cid = e.target.value; setSoapForm({ ...soapForm, customerId: cid, subAccountId: customers.find((x) => x.id === cid)?.subAccounts[0]?.id ?? '' }); }} className="rounded-xl border px-3 py-2">{customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}</select>
              <select value={soapForm.subAccountId || customers.find((x) => x.id === (soapForm.customerId || customers[0]?.id))?.subAccounts[0]?.id || ''} onChange={(e) => setSoapForm({ ...soapForm, subAccountId: e.target.value })} className="rounded-xl border px-3 py-2">{(customers.find((x) => x.id === (soapForm.customerId || customers[0]?.id))?.subAccounts ?? []).map((sa) => <option key={sa.id} value={sa.id}>{sa.name}</option>)}</select>
            </div>
            <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
              <input placeholder="Kode ICD" value={soapForm.diagnosisCode} onChange={(e) => setSoapForm({ ...soapForm, diagnosisCode: e.target.value })} className="rounded-xl border px-3 py-2 font-mono text-xs" />
              <input required placeholder="Diagnosis Utama *" value={soapForm.diagnosisLabel} onChange={(e) => setSoapForm({ ...soapForm, diagnosisLabel: e.target.value })} className="rounded-xl border px-3 py-2 sm:col-span-2" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600"><span>S (Subjective)</span><button type="button" onClick={() => voice.toggle('soap_s', (txt) => setSoapForm((p) => ({ ...p, subjectiveText: p.subjectiveText ? `${p.subjectiveText} ${txt}` : txt })))} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voice.listeningKey === 'soap_s' ? 'bg-rose-600 text-white' : 'border text-slate-700 hover:bg-slate-50'}`}>{voice.listeningKey === 'soap_s' ? <><MicOff className="h-3 w-3" /> Stop</> : <><Mic className="h-3 w-3" /> Dictate</>}</button></div>
              <textarea rows={2} placeholder="S (Subjective)" value={soapForm.subjectiveText} onChange={(e) => setSoapForm({ ...soapForm, subjectiveText: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-xs" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600"><span>O (Objective)</span><button type="button" onClick={() => voice.toggle('soap_o', (txt) => setSoapForm((p) => ({ ...p, objectiveText: p.objectiveText ? `${p.objectiveText} ${txt}` : txt })))} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voice.listeningKey === 'soap_o' ? 'bg-rose-600 text-white' : 'border text-slate-700 hover:bg-slate-50'}`}>{voice.listeningKey === 'soap_o' ? <><MicOff className="h-3 w-3" /> Stop</> : <><Mic className="h-3 w-3" /> Dictate</>}</button></div>
              <textarea rows={2} placeholder="O (Objective)" value={soapForm.objectiveText} onChange={(e) => setSoapForm({ ...soapForm, objectiveText: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-xs" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600"><span>A (Assessment)</span><button type="button" onClick={() => voice.toggle('soap_a', (txt) => setSoapForm((p) => ({ ...p, assessmentText: p.assessmentText ? `${p.assessmentText} ${txt}` : txt })))} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voice.listeningKey === 'soap_a' ? 'bg-rose-600 text-white' : 'border text-slate-700 hover:bg-slate-50'}`}>{voice.listeningKey === 'soap_a' ? <><MicOff className="h-3 w-3" /> Stop</> : <><Mic className="h-3 w-3" /> Dictate</>}</button></div>
              <textarea rows={2} placeholder="A (Assessment)" value={soapForm.assessmentText} onChange={(e) => setSoapForm({ ...soapForm, assessmentText: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-xs" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600"><span>P (Plan)</span><button type="button" onClick={() => voice.toggle('soap_p', (txt) => setSoapForm((p) => ({ ...p, planText: p.planText ? `${p.planText} ${txt}` : txt })))} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voice.listeningKey === 'soap_p' ? 'bg-rose-600 text-white' : 'border text-slate-700 hover:bg-slate-50'}`}>{voice.listeningKey === 'soap_p' ? <><MicOff className="h-3 w-3" /> Stop</> : <><Mic className="h-3 w-3" /> Dictate</>}</button></div>
              <textarea rows={2} placeholder="P (Plan)" value={soapForm.planText} onChange={(e) => setSoapForm({ ...soapForm, planText: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-xs" />
            </div>
            {voice.listeningKey?.startsWith('soap_') && <div className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] text-rose-700">Merekam suara (id-ID)... {voice.interimText}</div>}
            {voice.dictationError && <div className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] text-amber-800">{voice.dictationError}</div>}
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Catatan SOAP</button>
          </form>
        </div>
      )}
      </>
      )}

      {/* MODAL BUAT / EDIT BOOKING (+ Alasan Kunjungan, Walk-in/Emergency, Perulangan/Repeat) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <form onSubmit={handleCreateSubmit} className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">{editingAppt ? 'Reschedule / Edit Booking' : 'Buat Booking Baru'}</h2><button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button></div>
            {formError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700">{formError}</div>}
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <select
                disabled={Boolean(editingAppt)}
                value={customerId}
                onChange={(e) => {
                  const cid = e.target.value;
                  const firstSub = customers.find((x) => x.id === cid)?.subAccounts[0]?.id;
                  setCustomerId(cid);
                  setSelectedSubAccountIds(firstSub ? [firstSub] : []);
                  setSubAccountId(firstSub ?? '');
                }}
                className="rounded-xl border px-3 py-2 text-sm disabled:bg-slate-100 sm:col-span-2"
              >
                {customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
              </select>

              {!editingAppt && (
                <div className="space-y-2 rounded-xl border bg-slate-50 p-3 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">Sub Akun / Pasien (Bisa Pilih Lebih Dari 1 Hewan)</span>
                    <div className="flex items-center gap-2">
                      {(selectedCustomer?.subAccounts.length ?? 0) > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const allIds = selectedCustomer?.subAccounts.map((sa) => sa.id) ?? [];
                            setSelectedSubAccountIds((prev) => (prev.length === allIds.length ? [] : allIds));
                          }}
                          className="text-[11px] font-semibold text-teal-700 hover:underline"
                        >
                          {selectedSubAccountIds.length === (selectedCustomer?.subAccounts.length ?? 0) ? 'Kosongkan' : 'Pilih Semua'}
                        </button>
                      )}
                      {liveConnected && (
                        <button type="button" onClick={() => setShowInlinePetAdd((p) => !p)} className="rounded bg-white border px-2 py-0.5 text-[11px] font-semibold text-teal-700">
                          + Buat Sub Akun Baru
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(selectedCustomer?.subAccounts ?? []).map((sa) => {
                      const checked = selectedSubAccountIds.includes(sa.id);
                      return (
                        <label key={sa.id} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 cursor-pointer font-semibold ${checked ? 'border-teal-600 bg-teal-50 text-teal-900' : 'bg-white text-slate-700'}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedSubAccountIds((prev) => (prev.includes(sa.id) ? prev.filter((x) => x !== sa.id) : [...prev, sa.id]));
                            }}
                          />
                          {sa.name}{sa.species ? ` (${sa.species})` : ''}
                        </label>
                      );
                    })}
                    {(selectedCustomer?.subAccounts.length ?? 0) === 0 && (
                      <span className="text-slate-400">Klien belum memiliki hewan terdaftar (akan dibuat sebagai booking umum).</span>
                    )}
                  </div>
                  {showInlinePetAdd && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <input placeholder="Nama Hewan Baru *" value={inlinePetName} onChange={(e) => setInlinePetName(e.target.value)} className="min-w-[140px] flex-1 rounded-lg border bg-white px-2.5 py-1" />
                      <select value={inlinePetSpecies} onChange={(e) => setInlinePetSpecies(e.target.value)} className="rounded-lg border bg-white px-2 py-1">
                        <option value="Kucing">Kucing</option><option value="Anjing">Anjing</option><option value="Kelinci">Kelinci</option><option value="Lainnya">Lainnya</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!inlinePetName.trim() || !customerId) return;
                          const createdSub = await api.post<{ id: string }>(`/customers/${customerId}/sub-accounts`, {
                            name: inlinePetName.trim(),
                            subjectKind: 'PET',
                            species: inlinePetSpecies,
                            breed: '',
                          });
                          setInlinePetName('');
                          setShowInlinePetAdd(false);
                          setSelectedSubAccountIds((prev) => [...prev, createdSub.id]);
                          if (onRefresh) await onRefresh();
                        }}
                        className="rounded-lg bg-teal-700 px-3 py-1 font-semibold text-white"
                      >
                        Simpan Hewan
                      </button>
                    </div>
                  )}
                </div>
              )}

              <select disabled={Boolean(editingAppt)} value={serviceId} onChange={(e) => setServiceId(e.target.value)} className="rounded-xl border px-3 py-2 text-sm disabled:bg-slate-100">{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">{staffList.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}</select>
              <select value={facilityId} onChange={(e) => setFacilityId(e.target.value)} className="rounded-xl border px-3 py-2 text-sm sm:col-span-2"><option value="">-- Fasilitas / Ruangan / Kandang (Opsional) --</option>{renderGroupedFacilityOptions(true)}</select>
              <input type="datetime-local" required value={startLocal} onChange={(e) => setStartLocal(e.target.value)} className="rounded-xl border px-3 py-2 text-sm sm:col-span-2" />
              {!editingAppt && (
                <>
                  <input placeholder="Alasan kunjungan (mis. Vaksinasi Tahunan / Kontrol)" value={visitReason} onChange={(e) => setVisitReason(e.target.value)} className="rounded-xl border px-3 py-2 sm:col-span-2" />
                  <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
                    <label className="inline-flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={isWalkInFlag} onChange={(e) => setIsWalkInFlag(e.target.checked)} /> Langsung datang (Walk-in)</label>
                    <label className="inline-flex items-center gap-1.5 font-semibold text-rose-700"><input type="checkbox" checked={isEmergencyFlag} onChange={(e) => setIsEmergencyFlag(e.target.checked)} /> Kasus Darurat</label>
                  </div>
                  <div className="grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-2.5 sm:col-span-2 sm:grid-cols-2">
                    <div>
                      <label className="font-semibold flex items-center gap-1"><Repeat className="h-3 w-3" /> Perulangan</label>
                      <select value={repeatPeriod} onChange={(e) => setRepeatPeriod(e.target.value as typeof repeatPeriod)} className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5">
                        <option value="NONE">Tidak Berulang</option><option value="DAILY">Harian</option><option value="WEEKLY">Mingguan</option><option value="MONTHLY">Bulanan</option>
                      </select>
                    </div>
                    {repeatPeriod !== 'NONE' && (
                      <div>
                        <label className="font-semibold">Jumlah Kunjungan</label>
                        <input type="number" min={2} max={12} value={repeatOccurrences} onChange={(e) => setRepeatOccurrences(Number(e.target.value))} className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5" />
                      </div>
                    )}
                  </div>
                </>
              )}
              <input placeholder="Catatan Booking" value={notes} onChange={(e) => setNotes(e.target.value)} className="rounded-xl border px-3 py-2 text-sm sm:col-span-2" />
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Simpan Booking</button></div>
          </form>
        </div>
      )}

      {/* INPATIENT ADMISSION MODAL */}
      {inpatientModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={async (e) => { e.preventDefault(); await handleQueueTransition(inpatientModal.id, inpatientModal.queueStage === 'INPATIENT' ? 'UPDATE_INPATIENT' : 'ADMIT_INPATIENT', { facilityId: inpForm.facilityId || null, leadDoctorId: inpForm.leadDoctorId || null, inpatientDiagnosis: inpForm.inpatientDiagnosis || null, inpatientTreatment: inpForm.inpatientTreatment || null }); setInpatientModal(null); }} className="w-full max-w-md space-y-3 rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between"><h2 className="text-base font-bold">{inpatientModal.queueStage === 'INPATIENT' ? 'Edit Kasus Rawat Inap' : 'Admisi ke Rawat Inap'}</h2><button type="button" onClick={() => setInpatientModal(null)}><X className="h-4 w-4" /></button></div>
            <div className="rounded-xl bg-purple-50 p-2.5 text-xs font-medium text-purple-900">{inpatientModal.customerName} {inpatientModal.patientName ? `• ${inpatientModal.patientName}` : ''}</div>
            <select value={inpForm.facilityId} onChange={(e) => setInpForm({ ...inpForm, facilityId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm"><option value="">-- Pilih Fasilitas / Kandang Admisi --</option>{renderGroupedFacilityOptions(true)}</select>
            <select value={inpForm.leadDoctorId} onChange={(e) => setInpForm({ ...inpForm, leadDoctorId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm"><option value="">-- Dokter Utama --</option>{staffList.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}</select>
            <textarea rows={2} placeholder="Diagnosis Rawat Inap" value={inpForm.inpatientDiagnosis} onChange={(e) => setInpForm({ ...inpForm, inpatientDiagnosis: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <textarea rows={2} placeholder="Rencana / Tindakan Perawatan" value={inpForm.inpatientTreatment} onChange={(e) => setInpForm({ ...inpForm, inpatientTreatment: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setInpatientModal(null)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-purple-700 px-4 py-2 text-xs font-semibold text-white">Simpan Rawat Inap</button></div>
          </form>
        </div>
      )}

      {/* FULL 2-COLUMN DEDICATED PAGE KRELOSES BOOKING OVERVIEW WORKSPACE */}
      {overviewData && (
        <div className="w-full rounded-2xl border bg-white p-6 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
          <div className="space-y-4">
            {/* TOP BAR */}
            <div className="flex flex-col gap-3 border-b pb-3.5 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <button
                  type="button"
                  onClick={closeBookingOverview}
                  aria-label="Kembali"
                  className="group relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Kembali</span>
                </button>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold leading-tight">{overviewData.booking.patientName ? `${overviewData.booking.patientName} — ` : ''}{overviewData.booking.customerName}</h2>
                    <StatusPill status={overviewData.booking.queueStage} />
                    {overviewData.booking.isNoSaleRequired && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Bebas Biaya</span>}
                    {overviewData.booking.isPendingDoctorDecision && <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-800">Menunggu Keputusan Rawat Inap</span>}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {overviewData.booking.locationName} • {new Date(overviewData.booking.startAt).toLocaleString('id-ID')} • Dokter Utama: {overviewData.booking.leadDoctorName}
                    {overviewData.booking.visitReason ? ` • Alasan: ${overviewData.booking.visitReason}` : ''} •{' '}
                    <span className="font-mono text-[11px] text-teal-700" title={`#/Calendar/bookingOverview/${encodeRouteId(overviewData.booking.id)}`}>
                      #{overviewData.booking.id.slice(0, 8)}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {/* QUICK MEMORABLE ICON BAR */}
                <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50/90 p-0.5">
                  <button
                    type="button"
                    aria-label="Edit Booking"
                    onClick={() =>
                      setEditBookingSeed({
                        id: overviewData.booking.id,
                        locationId: overviewData.booking.locationId,
                        customerId: overviewData.booking.customerId,
                        customerName: overviewData.booking.customerName,
                        subAccountId: overviewData.booking.subAccountId,
                        serviceId: overviewData.services[0]?.serviceId || services[0]?.id || '',
                        staffId: overviewData.booking.staffId,
                        facilityId: overviewData.booking.facilityId,
                        startAt: overviewData.booking.startAt,
                        queueStage: overviewData.booking.queueStage,
                        isConfirmed: overviewData.booking.isConfirmed,
                        isWalkIn: overviewData.booking.isWalkIn,
                        isEmergency: overviewData.booking.isEmergency,
                        isOffsite: overviewData.booking.isOffsite,
                        isNoSaleRequired: overviewData.booking.isNoSaleRequired,
                        visitReason: overviewData.booking.visitReason,
                        repeatGroupId: overviewData.booking.repeatGroupId ?? null,
                        repeatRule: overviewData.booking.repeatRule ?? null,
                        notes: overviewData.booking.notes,
                      })
                    }
                    className="group relative inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-slate-900 hover:shadow-2xs"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span className="pointer-events-none absolute -top-8 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100">
                      Edit Booking
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label="Tugaskan Saya"
                    onClick={() => void handleQueueTransition(overviewData.booking.id, 'ASSIGN_TO_ME')}
                    className="group relative inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-teal-700 hover:shadow-2xs"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    <span className="pointer-events-none absolute -top-8 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100">
                      Tugaskan Saya
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label={overviewData.booking.isNoSaleRequired ? 'Aktifkan Biaya' : 'Bebas Biaya'}
                    onClick={async () => {
                      await api.put(`/appointments/${overviewData.booking.id}/overview`, { isNoSaleRequired: !overviewData.booking.isNoSaleRequired });
                      await openBookingOverview(overviewData.booking.id);
                      await loadPatientQueue();
                    }}
                    className={`group relative inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${
                      overviewData.booking.isNoSaleRequired
                        ? 'bg-amber-100 text-amber-800 shadow-2xs hover:bg-amber-200/80'
                        : 'text-slate-600 hover:bg-white hover:text-amber-700 hover:shadow-2xs'
                    }`}
                  >
                    <BanknoteX className="h-3.5 w-3.5" />
                    <span className="pointer-events-none absolute -top-8 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100">
                      {overviewData.booking.isNoSaleRequired ? 'Aktifkan Biaya' : 'Bebas Biaya'}
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label="Booking-lanjutan"
                    onClick={() => openFollowUpBooking(overviewData.booking.customerId, overviewData.booking.subAccountId, overviewData.services[0]?.serviceId, overviewData.booking.staffId)}
                    className="group relative inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-blue-700 hover:shadow-2xs"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    <span className="pointer-events-none absolute -top-8 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100">
                      Booking-lanjutan
                    </span>
                  </button>

                  {overviewData.booking.queueStage !== 'INPATIENT' && (overviewData.booking.inpatientAdmittedAt || overviewData.booking.inpatientDischargedAt || overviewData.dischargeSummary) && (
                    <button
                      type="button"
                      aria-label="Batalkan Rawat Inap"
                      onClick={() => void handleQueueTransition(overviewData.booking.id, 'CANCEL_DISCHARGE')}
                      className="group relative inline-flex h-7 w-7 items-center justify-center rounded-lg bg-purple-100/80 text-purple-700 transition hover:bg-purple-200/80"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span className="pointer-events-none absolute -top-8 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100">
                        Batalkan Rawat Inap
                      </span>
                    </button>
                  )}
                </div>

                <span className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block" />

                {/* CLINICAL & FINANCIAL PILLS */}
                <button
                  type="button"
                  onClick={() => setDepositModalOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 font-semibold text-emerald-700 transition hover:bg-emerald-100/70"
                >
                  <Wallet className="h-3.5 w-3.5" /> Deposit
                </button>

                {overviewData.booking.queueStage === 'INPATIENT' ? (
                  <button
                    type="button"
                    onClick={() =>
                      setDischargeModalTarget({
                        bookingId: overviewData.booking.id,
                        patientName: overviewData.booking.patientName || 'Pasien Rawat Inap',
                        species: overviewData.booking.species,
                        customerName: overviewData.booking.customerName,
                        facilityName: overviewData.booking.facilityName,
                        diagnosisText: overviewData.booking.diagnosisText,
                        existingSummary: overviewData.dischargeSummary ?? null,
                      })
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/60 px-3 font-semibold text-teal-800 transition hover:bg-teal-100/80"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Pulangkan
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleQueueTransition(overviewData.booking.id, 'CONVERT_INPATIENT_CASE')}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 font-semibold transition ${
                      overviewData.booking.isPendingDoctorDecision
                        ? 'border-purple-400 bg-purple-100 text-purple-800 hover:bg-purple-200/70'
                        : 'border-purple-200 bg-purple-50/50 text-purple-700 hover:bg-purple-100/70'
                    }`}
                  >
                    <BedDouble className="h-3.5 w-3.5" /> Kasus Inap
                  </button>
                )}

                {/* PRIMARY WORKFLOW CTAs */}
                <button
                  type="button"
                  onClick={() => void handleQueueTransition(overviewData.booking.id, 'COMPLETE_CONSULT')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 font-semibold text-white shadow-2xs transition hover:bg-indigo-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Selesai Konsultasi
                </button>

                {!overviewData.booking.isNoSaleRequired && !overviewData.booking.linkedInvoiceId && (
                  <button
                    type="button"
                    onClick={() => void handleCreateInvoiceFromBooking(overviewData.booking.id, overviewData.booking.locationId, overviewData.booking.customerId, overviewData.booking.subAccountId)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-amber-600 px-3 font-semibold text-white shadow-2xs transition hover:bg-amber-700"
                  >
                    <ReceiptText className="h-3.5 w-3.5" /> Buat Invoice POS
                  </button>
                )}

                {/* MORE OVERFLOW MENU (ICON BUTTON) */}
                <div className="relative">
                  <button
                    type="button"
                    aria-label="Menu Lainnya"
                    onClick={() => setOverviewMoreOpen((p) => !p)}
                    className={`group relative inline-flex h-8 w-8 items-center justify-center rounded-xl border transition ${
                      overviewMoreOpen
                        ? 'border-slate-300 bg-slate-100 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                    {!overviewMoreOpen && (
                      <span className="pointer-events-none absolute -top-8 right-0 z-50 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100">
                        Menu Lainnya
                      </span>
                    )}
                  </button>
                  {overviewMoreOpen && (
                    <div className="absolute right-0 top-10 z-40 w-56 rounded-xl border border-slate-200 bg-white py-1.5 text-left shadow-lg">
                      {overviewData.booking.queueStage === 'INPATIENT' && (
                        <button
                          type="button"
                          onClick={() => {
                            setOverviewMoreOpen(false);
                            setDischargeModalTarget({
                              bookingId: overviewData.booking.id,
                              patientName: overviewData.booking.patientName || 'Pasien Rawat Inap',
                              species: overviewData.booking.species,
                              customerName: overviewData.booking.customerName,
                              facilityName: overviewData.booking.facilityName,
                              diagnosisText: overviewData.booking.diagnosisText,
                              existingSummary: overviewData.dischargeSummary ?? null,
                            });
                          }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-50"
                        >
                          <LogOut className="h-3.5 w-3.5 shrink-0" /> Pulangkan Pasien
                        </button>
                      )}
                      {overviewData.booking.queueStage !== 'INPATIENT' && (overviewData.booking.inpatientAdmittedAt || overviewData.booking.inpatientDischargedAt || overviewData.dischargeSummary) && (
                        <button
                          type="button"
                          onClick={() => {
                            setOverviewMoreOpen(false);
                            void handleQueueTransition(overviewData.booking.id, 'CANCEL_DISCHARGE');
                          }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 font-semibold text-purple-700 hover:bg-purple-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" /> Batalkan Rawat Inap
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          setOverviewMoreOpen(false);
                          await api.put(`/appointments/${overviewData.booking.id}/overview`, { isNoSaleRequired: !overviewData.booking.isNoSaleRequired });
                          await openBookingOverview(overviewData.booking.id);
                          await loadPatientQueue();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <BanknoteX className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        {overviewData.booking.isNoSaleRequired ? 'Aktifkan Biaya Tagihan' : 'Tandai Bebas Biaya'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOverviewMoreOpen(false);
                          setSwitchSubTargetId(overviewData.booking.subAccountId || '');
                          setSwitchSubAgree(false);
                          setSwitchSubModalOpen(true);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-slate-500" /> Ubah Sub Akun
                      </button>

                      <div className="my-1 border-t border-slate-100" />

                      <button
                        type="button"
                        onClick={() => {
                          setOverviewMoreOpen(false);
                          setRxLabelModalOpen(true);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Tag className="h-3.5 w-3.5 shrink-0 text-slate-500" /> Cetak Label Resep
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOverviewMoreOpen(false);
                          const rx = overviewData.cartItems.filter((ci) => ci.isPrescribed);
                          setRxSlipItems(rx.length > 0 ? rx : overviewData.cartItems);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50/60"
                      >
                        <Pill className="h-3.5 w-3.5 shrink-0" /> Slip Resep Obat
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOverviewMoreOpen(false);
                          setExportModalOpen(true);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 font-semibold text-teal-800 hover:bg-teal-50/60"
                      >
                        <Printer className="h-3.5 w-3.5 shrink-0" /> Ekspor / Cetak
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {overviewData.booking.overdueInvoicesCount > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 flex flex-wrap justify-between gap-2">
                <span>Peringatan Tagihan Belum Dibayar ({overviewData.booking.overdueInvoicesCount} invoice): {overviewData.clientContext.overdueInvoices.map((iv) => `${iv.invoice_no} (Rp ${Number(iv.balance_due).toLocaleString('id-ID')})`).join(', ')}</span>
              </div>
            )}

            {/* 6 SUB-TABS + FINANCIAL SUMMARY */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap rounded-xl border p-1 text-xs font-semibold">
                {([
                  ['overview', 'Gambaran'],
                  ['inpatientSheet', `Observasi Rawat Inap (${overviewData.inpatientLogs?.length ?? 0})`],
                  ['letters', `Surat & TTD (${overviewData.letters.length})`],
                  ['history', `Histori (${overviewData.history.length})`],
                  ['notifications', `Notifikasi (${overviewData.notifications.length})`],
                  ['oldCart', `Keranjang Lama (${overviewData.historicalCart.length})`],
                  ['pastBookings', `Booking Sebelumnya (${overviewData.pastBookings.length})`],
                ] as const).map(([k, lbl]) => (
                  <button key={k} type="button" onClick={() => goOvTab(k)} className="rounded-lg px-3 py-1.5" style={ovTab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>{lbl}</button>
                ))}
              </div>
              <div className="flex flex-wrap gap-3 text-xs tabular-nums">
                <span>Total: <strong className="text-teal-700">Rp {overviewData.summary.grandTotal.toLocaleString('id-ID')}</strong></span>
                <span>Deposit: <strong className="text-emerald-700">Rp {overviewData.summary.customerDeposit.toLocaleString('id-ID')}</strong></span>
                <span>Saldo: <strong>Rp {overviewData.summary.estimatedBalance.toLocaleString('id-ID')}</strong></span>
              </div>
            </div>

            {/* 2-COLUMN LAYOUT (Kiri = Alur Klinis & Transaksi | Kanan = Konteks Klien & Sub-Akun) */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-8">
                {ovTab === 'overview' && (
                  <>
                    {/* Servis + Diagnosis */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-xl border p-4 space-y-2.5">
                        <h3 className="font-bold text-xs uppercase text-slate-500">Servis dalam Booking</h3>
                        <div className="space-y-1.5 text-xs">
                          {overviewData.services.map((sv) => (
                            <div key={sv.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                              <span><strong>{sv.serviceName}</strong> ({sv.durationMinutes}m)</span>
                              <div className="flex items-center gap-2"><span className="tabular-nums font-semibold">Rp {sv.unitPrice.toLocaleString('id-ID')}</span><button type="button" onClick={async () => { await api.delete(`/appointments/${overviewData.booking.id}/services/${sv.id}`); await openBookingOverview(overviewData.booking.id); }} className="text-rose-600">&times;</button></div>
                            </div>
                          ))}
                        </div>
                        <form onSubmit={async (e) => { e.preventDefault(); await api.post(`/appointments/${overviewData.booking.id}/services`, { serviceId: addSvcForm.serviceId || services[0]?.id, staffId: addSvcForm.staffId || null }); await openBookingOverview(overviewData.booking.id); }} className="flex gap-1.5 text-xs">
                          <select value={addSvcForm.serviceId || services[0]?.id} onChange={(e) => setAddSvcForm({ ...addSvcForm, serviceId: e.target.value })} className="flex-1 rounded-lg border px-2 py-1">{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                          <button type="submit" className="rounded-lg bg-teal-700 px-2.5 py-1 font-semibold text-white">+ Servis</button>
                        </form>
                      </div>

                      <div className="rounded-xl border p-4 space-y-2.5 text-xs">
                        <h3 className="font-bold text-xs uppercase text-slate-500 flex items-center gap-1"><Stethoscope className="h-3.5 w-3.5 text-teal-700" /> Diagnosis &amp; Alasan Kunjungan</h3>
                        <div className="flex gap-1.5">
                          <input placeholder="Diagnosis kunjungan..." value={diagnosisInput} onChange={(e) => setDiagnosisInput(e.target.value)} className="flex-1 rounded-lg border px-2.5 py-1.5" />
                          <button type="button" onClick={async () => { await api.put(`/appointments/${overviewData.booking.id}/overview`, { diagnosisText: diagnosisInput }); await openBookingOverview(overviewData.booking.id); }} className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white">Simpan</button>
                        </div>
                        <div className="text-slate-500">Alasan: {overviewData.booking.visitReason || '-'}</div>
                        <div className="text-slate-500">Catatan: {overviewData.booking.notes || '-'}</div>
                      </div>
                    </div>

                    {/* STATISTIK 11-METRIK VITAL COMPARISON TABLE */}
                    <div className="rounded-xl border p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 font-bold text-sm"><Activity className="h-4 w-4 text-teal-700" /> Statistik Tanda Vital (11 Metrik: Terbaru vs Sebelumnya)</h3>
                        <div className="flex items-center gap-1.5 text-xs">
                          <button type="button" onClick={() => setVitalModalState({ mode: 'CHART', metricKey: 'temperatureC' })} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold text-teal-800 hover:bg-teal-50"><LineChart className="h-3.5 w-3.5" /> Lihat Data Historis</button>
                          <button type="button" onClick={() => setVitalModalState({ mode: 'BULK' })} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"><TableProperties className="h-3.5 w-3.5" /> Entri Massal</button>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b bg-slate-50 text-slate-500"><tr><th className="px-2 py-1.5">Perhitungan</th><th className="px-2 py-1.5">Terbaru</th><th className="px-2 py-1.5">Sebelumnya</th><th className="px-2 py-1.5">Perubahan</th><th className="px-2 py-1.5 text-right">Histori</th></tr></thead>
                          <tbody className="divide-y">
                            {overviewData.vitalComparison.map((vc) => (
                              <tr key={vc.key} onClick={() => setVitalModalState({ mode: 'CHART', metricKey: vc.key })} className="cursor-pointer hover:bg-teal-50/40">
                                <td className="px-2 py-1 font-medium text-teal-900">{vc.title}</td>
                                <td className="px-2 py-1 font-bold tabular-nums text-teal-800">{vc.latest !== null ? `${vc.latest} ${vc.unit}` : '-'}</td>
                                <td className="px-2 py-1 tabular-nums text-slate-500">{vc.previous !== null ? `${vc.previous} ${vc.unit}` : '-'}</td>
                                <td className={`px-2 py-1 tabular-nums font-semibold ${vc.change && vc.change > 0 ? 'text-amber-700' : vc.change && vc.change < 0 ? 'text-sky-700' : 'text-slate-400'}`}>{vc.change !== null ? `${vc.change > 0 ? '+' : ''}${vc.change}` : '-'}</td>
                                <td className="px-2 py-1 text-right"><button type="button" onClick={(e) => { e.stopPropagation(); setVitalModalState({ mode: 'CHART', metricKey: vc.key }); }} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 hover:bg-teal-100"><LineChart className="h-3 w-3" /> Grafik</button></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <form onSubmit={async (e) => { e.preventDefault(); await api.post(`/appointments/${overviewData.booking.id}/vitals`, { temperatureC: Number(vitalForm.temperatureC) || null, weightKg: Number(vitalForm.weightKg) || null, behavior: vitalForm.behavior || null, bcsScore: Number(vitalForm.bcsScore) || null, bloodGlucose: Number(vitalForm.bloodGlucose) || null, mapBp: Number(vitalForm.mapBp) || null, crtSec: Number(vitalForm.crtSec) || null, heartRateBpm: Number(vitalForm.heartRateBpm) || null, mucousMembrane: vitalForm.mucousMembrane || null, spo2Percent: Number(vitalForm.spo2Percent) || null, respiratoryRateBpm: Number(vitalForm.respiratoryRateBpm) || null }); await openBookingOverview(overviewData.booking.id); }} className="grid grid-cols-2 gap-2 border-t pt-2.5 text-[11px] sm:grid-cols-4">
                        <label>Suhu °C<input value={vitalForm.temperatureC} onChange={(e) => setVitalForm({ ...vitalForm, temperatureC: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>Berat kg<input value={vitalForm.weightKg} onChange={(e) => setVitalForm({ ...vitalForm, weightKg: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>HR bpm<input value={vitalForm.heartRateBpm} onChange={(e) => setVitalForm({ ...vitalForm, heartRateBpm: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>RR bpm<input value={vitalForm.respiratoryRateBpm} onChange={(e) => setVitalForm({ ...vitalForm, respiratoryRateBpm: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>BCS (1-9)<input value={vitalForm.bcsScore} onChange={(e) => setVitalForm({ ...vitalForm, bcsScore: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>Gula Darah<input value={vitalForm.bloodGlucose} onChange={(e) => setVitalForm({ ...vitalForm, bloodGlucose: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>MAP mmHg<input value={vitalForm.mapBp} onChange={(e) => setVitalForm({ ...vitalForm, mapBp: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>CRT dtk<input value={vitalForm.crtSec} onChange={(e) => setVitalForm({ ...vitalForm, crtSec: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>MM<input value={vitalForm.mucousMembrane} onChange={(e) => setVitalForm({ ...vitalForm, mucousMembrane: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>SpO2 %<input value={vitalForm.spo2Percent} onChange={(e) => setVitalForm({ ...vitalForm, spo2Percent: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <label>Perilaku<input value={vitalForm.behavior} onChange={(e) => setVitalForm({ ...vitalForm, behavior: e.target.value })} className="mt-0.5 w-full rounded border px-1.5 py-1" /></label>
                        <div className="flex items-end"><button type="submit" className="w-full rounded-lg bg-teal-700 py-1.5 font-semibold text-white">Catat Vital</button></div>
                      </form>
                    </div>

                    {/* KERANJANG PASIEN + CETAK LABEL RESEP + SLIP RESEP OBAT */}
                    <div className="rounded-xl border p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 font-bold text-sm"><ShoppingBag className="h-4 w-4 text-teal-700" /> Keranjang Pasien</h3>
                        {overviewData.cartItems.some((ci) => ci.isPrescribed) && (
                          <div className="flex items-center gap-1.5">
                            <button type="button" onClick={() => setRxSlipItems(overviewData.cartItems.filter((ci) => ci.isPrescribed))} className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-800"><FileText className="h-3 w-3" /> Slip Resep Obat</button>
                            <button type="button" onClick={() => setRxLabelModalOpen(true)} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"><Printer className="h-3 w-3" /> Cetak Label Resep</button>
                          </div>
                        )}
                      </div>
                      <div className="space-y-1 text-xs">
                        {overviewData.cartItems.map((ci) => (
                          <div key={ci.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                            <div><span className="font-semibold">{ci.description}</span> &times;{ci.quantity}{ci.isPrescribed && <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">{ci.isDispensed ? 'Diserahkan' : 'Resep (Apotek)'}</span>}{ci.stockQtyAtLocation !== null && <span className="ml-1.5 text-[10px] text-slate-500">Stok: {ci.stockQtyAtLocation}</span>}</div>
                            <div className="flex items-center gap-2">
                              {ci.isPrescribed && (
                                <button type="button" onClick={() => setRxSlipItems([ci])} className="rounded border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50">Slip Resep</button>
                              )}
                              <span className="tabular-nums font-semibold">Rp {ci.lineTotal.toLocaleString('id-ID')}</span>
                              <button type="button" onClick={async () => { await api.delete(`/appointments/${overviewData.booking.id}/cart-items/${ci.id}`); await openBookingOverview(overviewData.booking.id); }} className="text-rose-600">&times;</button>
                            </div>
                          </div>
                        ))}
                      </div>
                      {cartError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{cartError}</div>}
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setCartError(null);
                          const refId = addCartForm.itemRefId || (addCartForm.itemKind === 'PRODUCT' ? (products.find((p) => !isProductOutOfStock(p))?.id ?? products[0]?.id) : services[0]?.id) || '';
                          if (!refId) return;
                          try {
                            await api.post(`/appointments/${overviewData.booking.id}/cart-items`, {
                              itemKind: addCartForm.itemKind,
                              itemRefId: refId,
                              quantity: addCartForm.quantity,
                              ...(addCartForm.itemKind === 'PRODUCT' && addCartForm.usageUnit ? { usageUnit: addCartForm.usageUnit } : {}),
                              isPrescribed: addCartForm.itemKind === 'PRODUCT' ? addCartForm.isPrescribed : false,
                            });
                            await openBookingOverview(overviewData.booking.id);
                          } catch (err) {
                            setCartError(err instanceof Error ? err.message : 'Gagal menambahkan item ke keranjang.');
                          }
                        }}
                        className="space-y-1.5 text-xs"
                      >
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-12">
                          <select
                            value={addCartForm.itemKind}
                            onChange={(e) => {
                              const k = e.target.value as 'PRODUCT' | 'SERVICE';
                              setCartError(null);
                              const nextPrd = products.find((p) => !isProductOutOfStock(p)) ?? products[0];
                              setAddCartForm({
                                ...addCartForm,
                                itemKind: k,
                                itemRefId: k === 'PRODUCT' ? (nextPrd?.id ?? '') : (services[0]?.id ?? ''),
                                usageUnit: k === 'PRODUCT' ? (nextPrd?.unitName ?? '') : '',
                              });
                            }}
                            className="rounded-lg border px-2 py-1 sm:col-span-3"
                          >
                            <option value="PRODUCT">Produk</option>
                            <option value="SERVICE">Servis</option>
                          </select>
                          <select
                            value={addCartForm.itemRefId}
                            onChange={(e) => {
                              setCartError(null);
                              const prd = products.find((p) => p.id === e.target.value);
                              setAddCartForm({ ...addCartForm, itemRefId: e.target.value, usageUnit: prd?.unitName ?? '' });
                            }}
                            className="col-span-2 rounded-lg border px-2 py-1 sm:col-span-5"
                          >
                            {addCartForm.itemKind === 'PRODUCT'
                              ? products.filter((p) => p.productType !== 'GROUP').map((p) => (
                                  <option key={p.id} value={p.id} disabled={isProductOutOfStock(p)}>
                                    {formatProductOptionLabel(p)}
                                  </option>
                                ))
                              : services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                          <input type="number" min={0.001} step="any" value={addCartForm.quantity} onChange={(e) => setAddCartForm({ ...addCartForm, quantity: Number(e.target.value) })} className="rounded-lg border px-2 py-1 tabular-nums sm:col-span-2" />
                          <button type="submit" className="rounded-lg bg-teal-700 py-1 font-semibold text-white sm:col-span-2">+ Item</button>
                        </div>
                        {addCartForm.itemKind === 'PRODUCT' && (() => {
                          const selPrd = products.find((p) => p.id === (addCartForm.itemRefId || products[0]?.id));
                          const units = selPrd ? getCompatibleUnits(selPrd.unitName) : [];
                          const activeUnit = selPrd ? (addCartForm.usageUnit || selPrd.unitName) : '';
                          const converted = selPrd ? convertToProductBaseQty(addCartForm.quantity || 0, activeUnit, selPrd.unitName) : 0;
                          if (!selPrd || units.length <= 1) return null;
                          return (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-teal-50/70 px-2.5 py-1 text-[11px] text-teal-900">
                              <label className="inline-flex items-center gap-1.5 font-semibold">
                                Satuan:
                                <select value={activeUnit} onChange={(e) => setAddCartForm({ ...addCartForm, usageUnit: e.target.value })} className="rounded border border-teal-300 bg-white px-1.5 py-0.5 font-semibold">
                                  {units.map((u) => <option key={u} value={u}>{u}</option>)}
                                </select>
                              </label>
                              {activeUnit.toLowerCase() !== selPrd.unitName.toLowerCase() && (
                                <span className="tabular-nums">
                                  Setara <strong>{formatStockQty(converted)} {selPrd.unitName}</strong>
                                </span>
                              )}
                            </div>
                          );
                        })()}
                        {addCartForm.itemKind === 'PRODUCT' && <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={addCartForm.isPrescribed} onChange={(e) => setAddCartForm({ ...addCartForm, isPrescribed: e.target.checked })} /> Item Resep Obat (auto-route ke Apotek)</label>}
                      </form>
                    </div>

                    {/* CATATAN KLINIS & DIAGRAM ANATOMI INTERAKTIF */}
                    <div className="rounded-xl border p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-bold text-sm">Catatan Klinis &amp; Diagram Anatomi</h3>
                        <div className="inline-flex rounded-lg border p-0.5">
                          <button type="button" onClick={() => setOvNoteScope('BOOKING')} className={`rounded px-2 py-0.5 ${ovNoteScope === 'BOOKING' ? 'bg-teal-700 text-white' : ''}`}>Booking Ini</button>
                          <button type="button" onClick={() => setOvNoteScope('ALL')} className={`rounded px-2 py-0.5 ${ovNoteScope === 'ALL' ? 'bg-teal-700 text-white' : ''}`}>Semua Booking</button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <form onSubmit={async (e) => { e.preventDefault(); if (!overviewData.booking.subAccountId) return; await api.post('/clinical-notes', { customerId: overviewData.booking.customerId, subAccountId: overviewData.booking.subAccountId, appointmentId: overviewData.booking.id, noteCategory: ovNoteForm.noteCategory, diagnosisCode: ovNoteForm.diagnosisCode || null, diagnosisLabel: ovNoteForm.diagnosisLabel, subjectiveText: ovNoteForm.subjectiveText, objectiveText: ovNoteForm.objectiveText, assessmentText: ovNoteForm.assessmentText, planText: ovNoteForm.planText, anatomicalAnnotations: diagramPins }); setOvNoteForm({ noteCategory: 'Rajal', diagnosisCode: '', diagnosisLabel: '', subjectiveText: '', objectiveText: '', assessmentText: '', planText: '' }); setDiagramPins([]); await openBookingOverview(overviewData.booking.id); }} className="space-y-2">
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            <select value={ovNoteForm.noteCategory} onChange={(e) => setOvNoteForm({ ...ovNoteForm, noteCategory: e.target.value })} className="rounded-lg border px-2 py-1"><option value="Rajal">Rajal</option><option value="Observasi">Observasi</option><option value="Operasi">Operasi</option><option value="Opname">Opname</option><option value="Grooming">Grooming</option></select>
                            <input required placeholder="Judul / Diagnosis *" value={ovNoteForm.diagnosisLabel} onChange={(e) => setOvNoteForm({ ...ovNoteForm, diagnosisLabel: e.target.value })} className="rounded-lg border px-2 py-1" />
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                            <span>S / O (Keluhan &amp; Pemeriksaan)</span>
                            <button type="button" onClick={() => voice.toggle('ov_so', (txt) => setOvNoteForm((p) => ({ ...p, subjectiveText: p.subjectiveText ? `${p.subjectiveText} ${txt}` : txt })))} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voice.listeningKey === 'ov_so' ? 'bg-rose-600 text-white' : 'border text-slate-700 hover:bg-slate-50'}`}>
                              {voice.listeningKey === 'ov_so' ? <><MicOff className="h-3 w-3" /> Stop</> : <><Mic className="h-3 w-3" /> Dictate</>}
                            </button>
                          </div>
                          <textarea rows={2} placeholder="S / O (Keluhan & Pemeriksaan Fisik)" value={ovNoteForm.subjectiveText} onChange={(e) => setOvNoteForm({ ...ovNoteForm, subjectiveText: e.target.value })} className="w-full rounded-lg border px-2 py-1" />
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                            <span>A / P (Assessment &amp; Terapi)</span>
                            <button type="button" onClick={() => voice.toggle('ov_ap', (txt) => setOvNoteForm((p) => ({ ...p, planText: p.planText ? `${p.planText} ${txt}` : txt })))} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voice.listeningKey === 'ov_ap' ? 'bg-rose-600 text-white' : 'border text-slate-700 hover:bg-slate-50'}`}>
                              {voice.listeningKey === 'ov_ap' ? <><MicOff className="h-3 w-3" /> Stop</> : <><Mic className="h-3 w-3" /> Dictate</>}
                            </button>
                          </div>
                          <textarea rows={2} placeholder="A / P (Assessment & Terapi)" value={ovNoteForm.planText} onChange={(e) => setOvNoteForm({ ...ovNoteForm, planText: e.target.value })} className="w-full rounded-lg border px-2 py-1" />
                          {voice.listeningKey?.startsWith('ov_') && <div className="rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">Merekam suara (id-ID)... {voice.interimText}</div>}
                          {voice.dictationError && <div className="rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-800">{voice.dictationError}</div>}
                          <button type="submit" className="w-full rounded-lg bg-teal-700 py-1.5 font-semibold text-white">Simpan Catatan &amp; Pin Anatomi</button>
                        </form>
                        <div className="space-y-1.5 rounded-lg border bg-slate-50 p-2.5">
                          <div className="flex items-center justify-between gap-1">
                            <select value={activeDiagram} onChange={(e) => setActiveDiagram(e.target.value as DiagramPin['diagram'])} className="rounded border bg-white px-2 py-1 text-[11px] font-semibold"><option value="CAT_DORSAL">Diagram Kucing (Dorsal)</option><option value="DOG_DORSAL">Diagram Anjing (Dorsal)</option><option value="DENTAL_CANINE">Dental Chart</option></select>
                            <input placeholder="Label pin..." value={pinLabel} onChange={(e) => setPinLabel(e.target.value)} className="flex-1 rounded border bg-white px-2 py-1 text-[11px]" />
                          </div>
                          <div onClick={(e) => { const rect = e.currentTarget.getBoundingClientRect(); const x = Math.round(((e.clientX - rect.left) / rect.width) * 100); const y = Math.round(((e.clientY - rect.top) / rect.height) * 100); setDiagramPins((p) => [...p, { diagram: activeDiagram, x, y, label: pinLabel || `Pin ${p.length + 1}` }]); }} className="relative h-28 cursor-crosshair rounded-lg border bg-white flex items-center justify-center text-slate-400">
                            <span className="text-[11px] select-none">Klik area [{activeDiagram}] untuk menandai lokasi klinis ({diagramPins.length} pin)</span>
                            {diagramPins.filter((p) => p.diagram === activeDiagram).map((p, idx) => (
                              <span key={idx} style={{ left: `${p.x}%`, top: `${p.y}%` }} title={p.label} className="absolute -translate-x-1/2 -translate-y-1/2 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white shadow">{idx + 1}</span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {overviewData.clinicalNotes.filter((cn) => ovNoteScope === 'ALL' || cn.appointmentId === overviewData.booking.id).map((cn) => (
                          <div key={cn.id} className="rounded-lg bg-slate-50 p-2">
                            <div className="flex justify-between text-[11px] text-slate-500"><span><strong>[{cn.noteCategory}]</strong> {cn.diagnosisLabel} • {cn.staffName}</span><span>{new Date(cn.createdAt).toLocaleDateString('id-ID')}</span></div>
                            {(cn.subjectiveText || cn.planText) && <div className="text-slate-700 mt-0.5">{cn.subjectiveText} {cn.planText ? `| Plan: ${cn.planText}` : ''}</div>}
                            {cn.anatomicalAnnotations.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{cn.anatomicalAnnotations.map((a, i) => <span key={i} className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-800">{a.diagram}: {a.label} ({a.x}%,{a.y}%)</span>)}</div>}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* RESEPSIONIS & PENGINGAT PRODUK */}
                    <form onSubmit={async (e) => { e.preventDefault(); await api.put(`/appointments/${overviewData.booking.id}/overview`, frontDeskForm); await openBookingOverview(overviewData.booking.id); }} className="rounded-xl border p-4 space-y-2 text-xs">
                      <h3 className="font-bold text-sm">Resepsionis &amp; Tindak Lanjut</h3>
                      <textarea rows={2} placeholder="Pesan untuk resepsionis..." value={frontDeskForm.frontDeskInstructions} onChange={(e) => setFrontDeskForm({ ...frontDeskForm, frontDeskInstructions: e.target.value })} className="w-full rounded-lg border px-3 py-1.5" />
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="font-semibold">Tindak Lanjut:</label>
                        <input type="date" value={frontDeskForm.followUpDate} onChange={(e) => setFrontDeskForm({ ...frontDeskForm, followUpDate: e.target.value })} className="rounded-lg border px-2.5 py-1" />
                        <button type="submit" className="ml-auto rounded-lg bg-teal-700 px-4 py-1.5 font-semibold text-white">Simpan Instruksi</button>
                      </div>
                      {overviewData.productReminders.length > 0 && (
                        <div className="pt-2 border-t text-amber-800">Pengingat Produk: {overviewData.productReminders.map((pr) => `${pr.name} (+${pr.reminder_days ?? 30} hr)`).join(', ')}</div>
                      )}
                    </form>
                  </>
                )}

                {ovTab === 'inpatientSheet' && (
                  <div className="space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 bg-purple-50/70 p-3.5">
                      <div>
                        <div className="font-bold text-sm text-purple-950 flex items-center gap-1.5"><BedDouble className="h-4 w-4 text-purple-700" /> Observasi Rawat Inap</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-purple-800">
                          <span>Kandang: <strong>{overviewData.booking.facilityName}</strong></span>
                          {overviewData.booking.cageBilledThroughDate && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-[11px] font-medium text-purple-700 border border-purple-200">
                              <Clock className="h-3 w-3" /> Sewa s/d {overviewData.booking.cageBilledThroughDate}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          title="Kalkulator Infus, Kalori & Dosis"
                          onClick={() => setShowCalculators((prev) => !prev)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold transition ${showCalculators ? 'border-teal-700 bg-teal-700 text-white' : 'border-teal-300 bg-white text-teal-800 hover:bg-teal-50'}`}
                        >
                          <Calculator className="h-3.5 w-3.5" /> Kalkulator
                        </button>
                        <button
                          type="button"
                          title={overviewData.dischargeSummary ? 'Lihat Resume Pulang' : 'Paket Pulang & Resume Medis'}
                          onClick={() =>
                            setDischargeModalTarget({
                              bookingId: overviewData.booking.id,
                              patientName: overviewData.booking.patientName || 'Pasien Rawat Inap',
                              species: overviewData.booking.species,
                              customerName: overviewData.booking.customerName,
                              facilityName: overviewData.booking.facilityName,
                              diagnosisText: overviewData.booking.diagnosisText,
                              existingSummary: overviewData.dischargeSummary ?? null,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800 transition"
                        >
                          <FileCheck2 className="h-3.5 w-3.5" /> {overviewData.dischargeSummary ? 'Resume Pulang' : 'Paket Pulang'}
                        </button>
                        <button
                          type="button"
                          title="Tagihkan Sewa Kandang Hari Ini"
                          onClick={async () => {
                            await api.post(`/appointments/${overviewData.booking.id}/accrue-cage-charges`);
                            await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-purple-700 px-2.5 py-1.5 font-semibold text-white hover:bg-purple-800 transition"
                        >
                          <ReceiptText className="h-3.5 w-3.5" /> Tagih Kandang
                        </button>
                        <span
                          title="Progres tugas observasi selesai"
                          className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-bold text-purple-900 border border-purple-200 tabular-nums"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5 text-purple-700" /> {(overviewData.inpatientLogs ?? []).filter((l) => l.taskStatus === 'DONE').length}/{(overviewData.inpatientLogs ?? []).length}
                        </span>
                      </div>
                    </div>

                    {showCalculators && (
                      <InpatientCalculatorsPanel
                        patientName={overviewData.booking.patientName}
                        species={overviewData.booking.species}
                        initialWeightKg={overviewData.vitals[0]?.weightKg ?? null}
                        onApplyToTask={(payload) => {
                          setObsForm((prev) => ({
                            ...prev,
                            category: payload.category,
                            instruction: payload.instruction,
                            dosageNotes: payload.dosageNotes,
                          }));
                          setStandingForm((prev) => ({
                            ...prev,
                            category: payload.category,
                            instruction: payload.instruction,
                            dosageNotes: payload.dosageNotes,
                            intervalHours: String(payload.intervalHours ?? 12),
                          }));
                        }}
                      />
                    )}

                    {/* RUNNING BILL VS DEPOSIT & PLAFON ESTIMASI ALERT */}
                    {overviewData.depositAlert && (
                      <div className={`rounded-xl border p-3.5 space-y-2.5 ${overviewData.depositAlert.alertLevel !== 'SAFE' ? 'border-rose-300 bg-rose-50/80 text-rose-950' : 'border-emerald-200 bg-emerald-50/60 text-emerald-950'}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="inline-flex items-center gap-1.5">
                              <Wallet className="h-4 w-4 shrink-0" />
                              Tagihan: Rp {overviewData.depositAlert.runningBill.toLocaleString('id-ID')}
                            </span>
                            <span className="text-slate-400">•</span>
                            <span>Deposit: Rp {overviewData.depositAlert.depositBalance.toLocaleString('id-ID')}</span>
                            {overviewData.depositAlert.estimatedCostCeiling ? (
                              <>
                                <span className="text-slate-400">•</span>
                                <span>Plafon: Rp {overviewData.depositAlert.estimatedCostCeiling.toLocaleString('id-ID')}</span>
                              </>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2">
                            <button type="button" title="Top-Up Deposit" onClick={() => setDepositModalOpen(true)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800 transition">
                              <Plus className="h-3.5 w-3.5" /> Top-Up
                            </button>
                            <button
                              type="button"
                              title="Kirim Info Tagihan & Deposit via WhatsApp"
                              onClick={async () => {
                                await api.post('/messages/threads', {
                                  category: 'CUSTOMER',
                                  customerId: overviewData.booking.customerId,
                                  channel: 'WHATSAPP',
                                  subject: `Update Biaya Rawat Inap ${overviewData.booking.patientName || ''}`,
                                  bodyText: `Halo ${overviewData.booking.customerName}, tagihan berjalan rawat inap ${overviewData.booking.patientName || 'pasien'} saat ini Rp ${overviewData.depositAlert?.runningBill.toLocaleString('id-ID')} dengan deposit Rp ${overviewData.depositAlert?.depositBalance.toLocaleString('id-ID')}. Mohon konfirmasi/top-up deposit bila diperlukan.`,
                                });
                                await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 transition"
                            >
                              <Send className="h-3.5 w-3.5 text-emerald-700" /> Kirim WA
                            </button>
                          </div>
                        </div>
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            await api.put(`/appointments/${overviewData.booking.id}/overview`, {
                              inpatientAlertFlags: alertFlagsInput || null,
                              estimatedCostCeiling: costCeilingInput ? Number(costCeilingInput) : null,
                            });
                            await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                          }}
                          className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1"
                        >
                          <input placeholder="Tag alert (mis. INFECTIOUS, OXYGEN)" value={alertFlagsInput} onChange={(e) => setAlertFlagsInput(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5 text-slate-800" />
                          <input type="number" min={0} placeholder="Plafon biaya (Rp)" value={costCeilingInput} onChange={(e) => setCostCeilingInput(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5 text-slate-800 tabular-nums" />
                          <button type="submit" title="Simpan Alert & Plafon Biaya" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-white hover:bg-slate-900 transition">
                            <ShieldAlert className="h-3.5 w-3.5" /> Simpan Alert
                          </button>
                        </form>
                      </div>
                    )}

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setObsError(null);
                        try {
                          await api.post(`/appointments/${overviewData.booking.id}/inpatient-logs`, {
                            ...obsForm,
                            temperatureC: obsForm.temperatureC.trim() ? Number(obsForm.temperatureC) : null,
                            weightKg: obsForm.weightKg.trim() ? Number(obsForm.weightKg) : null,
                            billableKind: obsForm.billableKind || null,
                            productId: obsForm.billableKind === 'PRODUCT' ? (obsForm.productId || products.find((p) => !isProductOutOfStock(p))?.id || products[0]?.id || null) : null,
                            serviceId: obsForm.billableKind === 'SERVICE' ? (obsForm.serviceId || services[0]?.id || null) : null,
                            billableQty: Number(obsForm.billableQty || 1),
                            usageUnit: obsForm.billableKind === 'PRODUCT' && obsForm.usageUnit ? obsForm.usageUnit : null,
                            autoBillOnDone: obsForm.autoBillOnDone,
                          });
                          setObsForm({ ...obsForm, instruction: '', dosageNotes: '', temperatureC: '', weightKg: '', eliminationNotes: '', billableKind: '', usageUnit: '' });
                          await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                        } catch (err) {
                          setObsError(err instanceof Error ? err.message : 'Gagal menyimpan tugas perawatan.');
                        }
                      }}
                      className="rounded-xl border p-4 space-y-2.5"
                    >
                      <h3 className="font-bold text-sm flex items-center gap-1.5 text-slate-900">
                        <Syringe className="h-4 w-4 text-purple-700" /> Tugas Perawatan &amp; Obat
                      </h3>
                      {obsError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{obsError}</div>}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <select value={obsForm.category} onChange={(e) => setObsForm({ ...obsForm, category: e.target.value as typeof obsForm.category })} className="rounded-lg border px-2.5 py-1.5">
                          <option value="MEDICATION">Pemberian Obat / Injeksi</option>
                          <option value="FLUID_THERAPY">Terapi Cairan / Infus</option>
                          <option value="FEEDING">Pemberian Pakan / Nutrisi</option>
                          <option value="VITALS">Cek Suhu &amp; Berat Badan</option>
                          <option value="NURSING">Perawatan Kandang / Luka</option>
                        </select>
                        <input required placeholder="Instruksi tindakan / nama obat *" value={obsForm.instruction} onChange={(e) => setObsForm({ ...obsForm, instruction: e.target.value })} className="sm:col-span-2 rounded-lg border px-2.5 py-1.5" />
                        <input placeholder="Dosis / kecepatan infus" value={obsForm.dosageNotes} onChange={(e) => setObsForm({ ...obsForm, dosageNotes: e.target.value })} className="rounded-lg border px-2.5 py-1.5" />
                        <input type="number" min={10} max={50} step="0.1" onWheel={(ev) => ev.currentTarget.blur()} placeholder="Suhu (°C, mis. 38.5)" value={obsForm.temperatureC} onChange={(e) => setObsForm({ ...obsForm, temperatureC: e.target.value })} className="rounded-lg border px-2.5 py-1.5" />
                        <input type="number" min={0} max={999} step="0.01" onWheel={(ev) => ev.currentTarget.blur()} placeholder="Berat (kg)" value={obsForm.weightKg} onChange={(e) => setObsForm({ ...obsForm, weightKg: e.target.value })} className="rounded-lg border px-2.5 py-1.5" />
                        <select value={obsForm.appetiteStatus} onChange={(e) => setObsForm({ ...obsForm, appetiteStatus: e.target.value as typeof obsForm.appetiteStatus })} className="rounded-lg border px-2.5 py-1.5">
                          <option value="NORMAL">Nafsu Makan: Normal</option>
                          <option value="LOW">Nafsu Makan: Menurun</option>
                          <option value="ASSISTED">Suap / Force Feed</option>
                          <option value="NONE">Tidak Mau Makan</option>
                        </select>
                        <input placeholder="Urin / Feses (mis. Normal / Diare)" value={obsForm.eliminationNotes} onChange={(e) => setObsForm({ ...obsForm, eliminationNotes: e.target.value })} className="rounded-lg border px-2.5 py-1.5" />
                        <select value={obsForm.taskStatus} onChange={(e) => setObsForm({ ...obsForm, taskStatus: e.target.value as typeof obsForm.taskStatus })} className="rounded-lg border px-2.5 py-1.5">
                          <option value="PENDING">Jadwalkan (PENDING)</option>
                          <option value="DONE">Selesai (DONE)</option>
                        </select>
                        <select
                          value={obsForm.billableKind}
                          onChange={(e) => {
                            const kind = e.target.value as typeof obsForm.billableKind;
                            const firstAvail = products.find((p) => p.productType !== 'GROUP' && !isProductOutOfStock(p)) ?? products[0];
                            setObsForm({
                              ...obsForm,
                              billableKind: kind,
                              productId: kind === 'PRODUCT' ? (obsForm.productId || firstAvail?.id || '') : obsForm.productId,
                              usageUnit: kind === 'PRODUCT' ? (firstAvail?.unitName ?? '') : '',
                            });
                          }}
                          className="rounded-lg border bg-teal-50/50 px-2.5 py-1.5 font-semibold"
                        >
                          <option value="">Tanpa Tagihan</option>
                          <option value="PRODUCT">Produk / Obat (FEFO)</option>
                          <option value="SERVICE">Tindakan / Servis</option>
                        </select>
                        {obsForm.billableKind === 'PRODUCT' && (
                          <select
                            value={obsForm.productId || products.find((p) => p.productType !== 'GROUP' && !isProductOutOfStock(p))?.id || products[0]?.id}
                            onChange={(e) => {
                              const prd = products.find((p) => p.id === e.target.value);
                              setObsForm({ ...obsForm, productId: e.target.value, usageUnit: prd?.unitName ?? '' });
                            }}
                            className="rounded-lg border px-2.5 py-1.5"
                          >
                            {products.filter((p) => p.productType !== 'GROUP').map((p) => (
                              <option key={p.id} value={p.id} disabled={isProductOutOfStock(p)}>
                                {formatProductOptionLabel(p, true)}
                              </option>
                            ))}
                          </select>
                        )}
                        {obsForm.billableKind === 'SERVICE' && (
                          <select value={obsForm.serviceId || services[0]?.id} onChange={(e) => setObsForm({ ...obsForm, serviceId: e.target.value })} className="rounded-lg border px-2.5 py-1.5">
                            {services.map((s) => <option key={s.id} value={s.id}>{s.name} (Rp {s.basePrice.toLocaleString('id-ID')})</option>)}
                          </select>
                        )}
                        {obsForm.billableKind !== '' && (
                          <div className="flex gap-1.5">
                            <input type="number" min={0.001} step="any" value={obsForm.billableQty} onChange={(e) => setObsForm({ ...obsForm, billableQty: e.target.value })} placeholder="Qty Tagih/Stok" className="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 tabular-nums" />
                            {obsForm.billableKind === 'PRODUCT' && (() => {
                              const selPrd = products.find((p) => p.id === (obsForm.productId || products[0]?.id));
                              const units = selPrd ? getCompatibleUnits(selPrd.unitName) : [];
                              if (!selPrd || units.length <= 1) return null;
                              const activeUnit = obsForm.usageUnit || selPrd.unitName;
                              return (
                                <select value={activeUnit} onChange={(e) => setObsForm({ ...obsForm, usageUnit: e.target.value })} className="rounded-lg border bg-white px-2 py-1.5 font-semibold">
                                  {units.map((u) => <option key={u} value={u}>{u}</option>)}
                                </select>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                      <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-purple-700 px-3.5 py-1.5 font-semibold text-white hover:bg-purple-800 transition">
                        <Plus className="h-3.5 w-3.5" /> Simpan Tugas
                      </button>
                    </form>

                    {(overviewData.inpatientLogs ?? []).some((l) => l.temperatureC !== null || l.weightKg !== null) && (
                      <div className="rounded-xl border bg-slate-50/70 p-3.5 space-y-2">
                        <div className="font-bold text-slate-800">Tren Tanda Vital Rawat Inap (Suhu &amp; Berat)</div>
                        <div className="flex flex-wrap gap-2">
                          {(overviewData.inpatientLogs ?? []).filter((l) => l.temperatureC !== null || l.weightKg !== null).map((pt) => (
                            <div key={pt.id} className="rounded-lg border bg-white px-2.5 py-1.5">
                              <div className="text-[10px] text-slate-400">{new Date(pt.scheduledAt).toLocaleString('id-ID')}</div>
                              <div className="font-bold text-teal-800">
                                {pt.temperatureC !== null ? `${pt.temperatureC}°C` : '-'} • {pt.weightKg !== null ? `${pt.weightKg} kg` : '-'}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      {(overviewData.inpatientLogs ?? []).map((lg) => (
                        <div key={lg.id} className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${lg.taskStatus === 'DONE' ? 'bg-emerald-50/40 border-emerald-200' : 'bg-white'}`}>
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-900">{lg.category}</span>
                              <span className="font-bold text-sm">{lg.instruction}</span>
                              {lg.dosageNotes && <span className="text-slate-500">({lg.dosageNotes})</span>}
                              {(lg.productName || lg.serviceName) && (
                                <span className="rounded bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-900">
                                  {lg.productName || lg.serviceName} &times;{lg.billableQty ?? 1} • {lg.billedCartItemId ? 'Tertagih' : 'Auto-Tagih'}
                                </span>
                              )}
                            </div>
                            <div className="text-slate-600">
                              Jadwal: {new Date(lg.scheduledAt).toLocaleString('id-ID')}
                              {lg.temperatureC !== null ? ` • Suhu: ${lg.temperatureC}°C` : ''}
                              {lg.weightKg !== null ? ` • Berat: ${lg.weightKg} kg` : ''}
                              {lg.appetiteStatus ? ` • Makan: ${lg.appetiteStatus}` : ''}
                              {lg.eliminationNotes ? ` • Eliminasi: ${lg.eliminationNotes}` : ''}
                            </div>
                            {lg.completedByName && <div className="text-[11px] text-emerald-700 font-semibold">Pelaksana: {lg.completedByName}</div>}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {lg.taskStatus !== 'DONE' && (
                              <button type="button" title="Tandai tugas selesai" onClick={async () => { await api.patch(`/appointments/${overviewData.booking.id}/inpatient-logs/${lg.id}`, { taskStatus: 'DONE' }); await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false); }} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800 transition">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Selesai
                              </button>
                            )}
                            <StatusPill status={lg.taskStatus === 'DONE' ? 'ACTIVE' : 'PENDING'} customLabel={lg.taskStatus} />
                            <button type="button" title="Hapus tugas" onClick={async () => { await api.delete(`/appointments/${overviewData.booking.id}/inpatient-logs/${lg.id}`); await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false); }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                          </div>
                        </div>
                      ))}
                      {(overviewData.inpatientLogs ?? []).length === 0 && (
                        <div className="rounded-xl border border-dashed p-8 text-center text-slate-400">Belum ada jadwal observasi atau pemberian obat rawat inap.</div>
                      )}
                    </div>

                    {(overviewData.cageTransfers?.length ?? 0) > 0 && (
                      <div className="rounded-xl border bg-slate-50/70 p-3.5 space-y-1.5">
                        <div className="font-bold text-slate-800">Riwayat Penempatan &amp; Pindah Kandang</div>
                        {overviewData.cageTransfers?.map((ct) => (
                          <div key={ct.id} className="flex items-center justify-between text-[11px] text-slate-600">
                            <span>{ct.fromCageName ? `${ct.fromCageName} -> ` : 'Admisi -> '}<strong>{ct.toCageName} ({ct.toWardZone})</strong> • {ct.reason || '-'}</span>
                            <span className="text-slate-400">{new Date(ct.transferredAt).toLocaleString('id-ID')}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* STANDING ORDERS / MAR JADWAL TERAPI BERULANG */}
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-sm text-indigo-950 flex items-center gap-1.5">
                          <Repeat className="h-4 w-4 text-indigo-700" /> Jadwal Terapi MAR ({overviewData.standingOrders?.length ?? 0})
                        </div>
                        <button
                          type="button"
                          title={showStandingForm ? 'Tutup Form Jadwal MAR' : 'Buat Jadwal Terapi Berulang (MAR)'}
                          onClick={() => setShowStandingForm((p) => !p)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-1.5 font-semibold text-white hover:bg-indigo-800 transition"
                        >
                          {showStandingForm ? <><X className="h-3.5 w-3.5" /> Tutup</> : <><Plus className="h-3.5 w-3.5" /> Jadwal MAR</>}
                        </button>
                      </div>

                      {standingError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{standingError}</div>}
                      {showStandingForm && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            setStandingError(null);
                            try {
                              await api.post(`/appointments/${overviewData.booking.id}/standing-orders`, {
                                category: standingForm.category,
                                instruction: standingForm.instruction,
                                dosageNotes: standingForm.dosageNotes || null,
                                intervalHours: Number(standingForm.intervalHours || 8),
                                totalDoses: Number(standingForm.totalDoses || 3),
                                billableKind: standingForm.billableKind || null,
                                productId: standingForm.billableKind === 'PRODUCT' ? (standingForm.productId || products.find((p) => !isProductOutOfStock(p))?.id || products[0]?.id || null) : null,
                                serviceId: standingForm.billableKind === 'SERVICE' ? (standingForm.serviceId || services[0]?.id || null) : null,
                                billableQty: Number(standingForm.billableQty || 1),
                                usageUnit: standingForm.billableKind === 'PRODUCT' && standingForm.usageUnit ? standingForm.usageUnit : null,
                              });
                              setStandingForm({ ...standingForm, instruction: '', dosageNotes: '', billableKind: '', usageUnit: '' });
                              setShowStandingForm(false);
                              await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                            } catch (err) {
                              setStandingError(err instanceof Error ? err.message : 'Gagal membuat jadwal terapi MAR.');
                            }
                          }}
                          className="grid grid-cols-1 gap-2 rounded-xl border bg-white p-3 sm:grid-cols-4"
                        >
                          <select value={standingForm.category} onChange={(e) => setStandingForm({ ...standingForm, category: e.target.value as typeof standingForm.category })} className="rounded-lg border px-2.5 py-1.5">
                            <option value="MEDICATION">Pemberian Obat / Injeksi</option>
                            <option value="FLUID_THERAPY">Terapi Cairan / Infus</option>
                            <option value="FEEDING">Pemberian Pakan</option>
                            <option value="VITALS">Cek Vital Berkala</option>
                            <option value="NURSING">Perawatan Luka / Kandang</option>
                          </select>
                          <input required placeholder="Nama obat / tindakan berulang *" value={standingForm.instruction} onChange={(e) => setStandingForm({ ...standingForm, instruction: e.target.value })} className="sm:col-span-2 rounded-lg border px-2.5 py-1.5" />
                          <input placeholder="Dosis / aturan (q8h dll)" value={standingForm.dosageNotes} onChange={(e) => setStandingForm({ ...standingForm, dosageNotes: e.target.value })} className="rounded-lg border px-2.5 py-1.5" />
                          <label className="flex items-center gap-1.5">
                            Setiap (Jam)
                            <input type="number" min={1} max={72} value={standingForm.intervalHours} onChange={(e) => setStandingForm({ ...standingForm, intervalHours: e.target.value })} className="w-20 rounded-lg border px-2 py-1 tabular-nums" />
                          </label>
                          <label className="flex items-center gap-1.5">
                            Jumlah Dosis
                            <input type="number" min={1} max={24} value={standingForm.totalDoses} onChange={(e) => setStandingForm({ ...standingForm, totalDoses: e.target.value })} className="w-20 rounded-lg border px-2 py-1 tabular-nums" />
                          </label>
                          <select
                            value={standingForm.billableKind}
                            onChange={(e) => {
                              const kind = e.target.value as typeof standingForm.billableKind;
                              const firstAvail = products.find((p) => p.productType !== 'GROUP' && !isProductOutOfStock(p)) ?? products[0];
                              setStandingForm({
                                ...standingForm,
                                billableKind: kind,
                                productId: kind === 'PRODUCT' ? (standingForm.productId || firstAvail?.id || '') : standingForm.productId,
                                usageUnit: kind === 'PRODUCT' ? (firstAvail?.unitName ?? '') : '',
                              });
                            }}
                            className="rounded-lg border px-2 py-1"
                          >
                            <option value="">Tanpa Auto-Tagih</option>
                            <option value="PRODUCT">Auto-Tagih Produk (FEFO)</option>
                            <option value="SERVICE">Auto-Tagih Servis</option>
                          </select>
                          {standingForm.billableKind === 'PRODUCT' && (
                            <div className="flex flex-wrap gap-1.5">
                              <select
                                value={standingForm.productId || products.find((p) => p.productType !== 'GROUP' && !isProductOutOfStock(p))?.id || products[0]?.id}
                                onChange={(e) => {
                                  const prd = products.find((p) => p.id === e.target.value);
                                  setStandingForm({ ...standingForm, productId: e.target.value, usageUnit: prd?.unitName ?? '' });
                                }}
                                className="min-w-0 flex-1 rounded-lg border px-2 py-1"
                              >
                                {products.filter((p) => p.productType !== 'GROUP').map((p) => (
                                  <option key={p.id} value={p.id} disabled={isProductOutOfStock(p)}>
                                    {formatProductOptionLabel(p)}
                                  </option>
                                ))}
                              </select>
                              <input type="number" min={0.001} step="any" value={standingForm.billableQty} onChange={(e) => setStandingForm({ ...standingForm, billableQty: e.target.value })} placeholder="Qty" className="w-16 rounded-lg border px-2 py-1 tabular-nums" />
                              {(() => {
                                const selPrd = products.find((p) => p.id === (standingForm.productId || products[0]?.id));
                                const units = selPrd ? getCompatibleUnits(selPrd.unitName) : [];
                                if (!selPrd || units.length <= 1) return null;
                                return (
                                  <select value={standingForm.usageUnit || selPrd.unitName} onChange={(e) => setStandingForm({ ...standingForm, usageUnit: e.target.value })} className="rounded-lg border px-1.5 py-1 font-semibold">
                                    {units.map((u) => <option key={u} value={u}>{u}</option>)}
                                  </select>
                                );
                              })()}
                            </div>
                          )}
                          {standingForm.billableKind === 'SERVICE' && (
                            <select value={standingForm.serviceId || services[0]?.id} onChange={(e) => setStandingForm({ ...standingForm, serviceId: e.target.value })} className="rounded-lg border px-2 py-1">
                              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                          )}
                          <div className="sm:col-span-4 flex justify-end">
                            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-800 transition">
                              <CalendarPlus className="h-3.5 w-3.5" /> Buat Jadwal
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="space-y-1.5">
                        {(overviewData.standingOrders ?? []).map((so) => (
                          <div key={so.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2">
                            <div>
                              <span className="mr-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">{so.category}</span>
                              <strong>{so.instruction}</strong> {so.dosageNotes ? `(${so.dosageNotes})` : ''} • Setiap {so.intervalHours} jam • Progres: {so.doneCount}/{so.totalLogCount} dosis
                              {(so.productName || so.serviceName) && <span className="ml-1.5 text-teal-700 font-semibold">[Auto: {so.productName || so.serviceName}]</span>}
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusPill status={so.status === 'ACTIVE' ? 'ACTIVE' : 'PENDING'} customLabel={so.status} />
                              {so.status === 'ACTIVE' && (
                                <button
                                  type="button"
                                  title="Hentikan jadwal berulang"
                                  onClick={async () => {
                                    await api.post(`/appointments/${overviewData.booking.id}/standing-orders/${so.id}/stop`, {});
                                    await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 transition"
                                >
                                  <X className="h-3 w-3" /> Hentikan
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                        {(overviewData.standingOrders?.length ?? 0) === 0 && (
                          <div className="text-slate-500">Belum ada jadwal terapi MAR berulang.</div>
                        )}
                      </div>
                    </div>

                    {/* OPERAN SHIFT SBAR + LAPORAN HARIAN PEMILIK WA 1-KLIK */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-xl border p-4 space-y-3">
                        <h3 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                          <ArrowLeftRight className="h-4 w-4 text-slate-700" /> Operan Shift (SBAR)
                        </h3>
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            await api.post(`/appointments/${overviewData.booking.id}/shift-handovers`, handoverForm);
                            setHandoverForm({ ...handoverForm, situation: '', background: '', assessment: '', recommendation: '' });
                            await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                          }}
                          className="space-y-2"
                        >
                          <select value={handoverForm.shiftName} onChange={(e) => setHandoverForm({ ...handoverForm, shiftName: e.target.value as typeof handoverForm.shiftName })} className="w-full rounded-lg border px-2.5 py-1.5 font-semibold">
                            <option value="PAGI">Shift Pagi</option>
                            <option value="SIANG">Shift Siang</option>
                            <option value="MALAM">Shift Malam</option>
                          </select>
                          <input required placeholder="S — Situasi terkini pasien *" value={handoverForm.situation} onChange={(e) => setHandoverForm({ ...handoverForm, situation: e.target.value })} className="w-full rounded-lg border px-2.5 py-1.5" />
                          <input placeholder="B — Riwayat / latar belakang" value={handoverForm.background} onChange={(e) => setHandoverForm({ ...handoverForm, background: e.target.value })} className="w-full rounded-lg border px-2.5 py-1.5" />
                          <input placeholder="A — Asesmen dokter / perawat" value={handoverForm.assessment} onChange={(e) => setHandoverForm({ ...handoverForm, assessment: e.target.value })} className="w-full rounded-lg border px-2.5 py-1.5" />
                          <textarea required rows={2} placeholder="R — Rekomendasi / fokus untuk shift berikutnya *" value={handoverForm.recommendation} onChange={(e) => setHandoverForm({ ...handoverForm, recommendation: e.target.value })} className="w-full rounded-lg border px-2.5 py-1.5" />
                          <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 py-1.5 font-semibold text-white hover:bg-slate-900 transition">
                            <ClipboardCheck className="h-3.5 w-3.5" /> Simpan SBAR
                          </button>
                        </form>
                        <div className="space-y-2 max-h-56 overflow-y-auto">
                          {(overviewData.shiftHandovers ?? []).map((sh) => (
                            <div key={sh.id} className="rounded-lg border bg-slate-50 p-2.5 space-y-1">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-slate-900">Shift {sh.shiftName} ({sh.handoverDate})</span>
                                {sh.acknowledgedByName ? (
                                  <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                    <CheckCircle2 className="h-3 w-3" /> Diterima: {sh.acknowledgedByName}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    title="Konfirmasi terima operan shift"
                                    onClick={async () => {
                                      await api.post(`/appointments/${overviewData.booking.id}/shift-handovers/${sh.id}/ack`, {});
                                      await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                                    }}
                                    className="inline-flex items-center gap-1 rounded bg-teal-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-teal-800 transition"
                                  >
                                    <UserCheck className="h-3 w-3" /> Terima Shift
                                  </button>
                                )}
                              </div>
                              <div><strong>S:</strong> {sh.situation}</div>
                              {sh.assessment && <div><strong>A:</strong> {sh.assessment}</div>}
                              <div><strong>R:</strong> {sh.recommendation}</div>
                              <div className="text-[10px] text-slate-400">Oleh: {sh.outgoingStaffName || 'Staf'}</div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/20 p-4 space-y-3">
                        <h3 className="font-bold text-sm text-emerald-950 flex items-center gap-1.5">
                          <MessageSquareHeart className="h-4 w-4 text-emerald-700" /> Laporan Harian Pemilik
                        </h3>
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            setDailyReportFeedback(null);
                            const tempTrimmed = dailyForm.temperatureC.trim();
                            const weightTrimmed = dailyForm.weightKg.trim();
                            if (tempTrimmed !== '' && (Number(tempTrimmed) < 10 || Number(tempTrimmed) > 50 || Number.isNaN(Number(tempTrimmed)))) {
                              setDailyReportFeedback({ kind: 'error', text: 'Suhu tubuh (°C) harus antara 10°C – 50°C (atau kosongkan jika tidak diukur).' });
                              return;
                            }
                            setDailySubmitting(true);
                            try {
                              let savedResp: { id?: string; usedAi?: boolean; aiModelUsed?: string | null } = {};
                              if (dailyMediaFiles.length > 0) {
                                const fd = new FormData();
                                fd.append('reportPeriod', dailyForm.reportPeriod);
                                fd.append('moodStatus', dailyForm.moodStatus);
                                fd.append('appetiteStatus', dailyForm.appetiteStatus);
                                if (tempTrimmed !== '') fd.append('temperatureC', tempTrimmed);
                                if (weightTrimmed !== '') fd.append('weightKg', weightTrimmed);
                                fd.append('summaryText', dailyForm.summaryText);
                                fd.append('sendWhatsApp', dailyForm.sendWhatsApp ? '1' : '0');
                                fd.append('includeRunningBill', dailyForm.includeRunningBill ? '1' : '0');
                                dailyMediaFiles.forEach((f) => fd.append('photos[]', f));
                                savedResp = await api.upload<{ id?: string; usedAi?: boolean; aiModelUsed?: string | null }>(`/appointments/${overviewData.booking.id}/daily-reports`, fd);
                              } else {
                                savedResp = await api.post<{ id?: string; usedAi?: boolean; aiModelUsed?: string | null }>(`/appointments/${overviewData.booking.id}/daily-reports`, {
                                  reportPeriod: dailyForm.reportPeriod,
                                  moodStatus: dailyForm.moodStatus,
                                  appetiteStatus: dailyForm.appetiteStatus,
                                  temperatureC: tempTrimmed !== '' ? Number(tempTrimmed) : null,
                                  weightKg: weightTrimmed !== '' ? Number(weightTrimmed) : null,
                                  summaryText: dailyForm.summaryText,
                                  sendWhatsApp: dailyForm.sendWhatsApp,
                                  includeRunningBill: dailyForm.includeRunningBill,
                                });
                              }
                              setDailyForm({ ...dailyForm, summaryText: '', temperatureC: '', weightKg: '' });
                              setDailyMediaFiles([]);
                              setDailyHistoryOpen(true);
                              if (savedResp.id) {
                                setExpandedDailyReportIds((prev) => ({ ...prev, [savedResp.id!]: true }));
                              }
                              setDailyReportFeedback({
                                kind: 'success',
                                text: savedResp.usedAi
                                  ? `Laporan harian berhasil dirapikan AI (${savedResp.aiModelUsed || 'Geraikita'}) & dibagikan ke Portal Pemilik.`
                                  : 'Laporan harian berhasil disimpan & dibagikan ke Portal Pemilik.',
                              });
                              await openBookingOverview(overviewData.booking.id, 'inpatientSheet', false);
                            } catch (err) {
                              setDailyReportFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Gagal menyimpan laporan harian.' });
                            } finally {
                              setDailySubmitting(false);
                            }
                          }}
                          className="space-y-2"
                        >
                          {dailyReportFeedback && (
                            <div className={`rounded-lg border px-3 py-2 text-xs font-medium ${dailyReportFeedback.kind === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-100/70 text-emerald-900'}`}>
                              {dailyReportFeedback.text}
                            </div>
                          )}
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                            <select value={dailyForm.reportPeriod} onChange={(e) => setDailyForm({ ...dailyForm, reportPeriod: e.target.value as 'PAGI' | 'SORE' | 'MALAM' })} className="rounded-lg border bg-white px-2 py-1.5">
                              <option value="PAGI">Laporan Pagi</option>
                              <option value="SORE">Laporan Sore</option>
                              <option value="MALAM">Laporan Malam</option>
                            </select>
                            <select value={dailyForm.moodStatus} onChange={(e) => setDailyForm({ ...dailyForm, moodStatus: e.target.value as typeof dailyForm.moodStatus })} className="rounded-lg border bg-white px-2 py-1.5">
                              <option value="AKTIF">Mood: Aktif</option>
                              <option value="STABIL">Mood: Stabil</option>
                              <option value="LEMAS">Mood: Lemas</option>
                              <option value="KRITIS">Mood: Kritis</option>
                            </select>
                            <select value={dailyForm.appetiteStatus} onChange={(e) => setDailyForm({ ...dailyForm, appetiteStatus: e.target.value as typeof dailyForm.appetiteStatus })} className="rounded-lg border bg-white px-2 py-1.5">
                              <option value="NORMAL">Makan: Lahap</option>
                              <option value="LOW">Makan: Menurun</option>
                              <option value="ASSISTED">Makan: Disuap</option>
                              <option value="NONE">Tidak Makan</option>
                            </select>
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            <input type="number" min={10} max={50} step="0.1" onWheel={(ev) => ev.currentTarget.blur()} placeholder="Suhu °C (10–50, mis. 38.5)" value={dailyForm.temperatureC} onChange={(e) => setDailyForm({ ...dailyForm, temperatureC: e.target.value })} className="rounded-lg border bg-white px-2 py-1.5" />
                            <input type="number" min={0} max={999} step="0.01" onWheel={(ev) => ev.currentTarget.blur()} placeholder="Berat kg" value={dailyForm.weightKg} onChange={(e) => setDailyForm({ ...dailyForm, weightKg: e.target.value })} className="rounded-lg border bg-white px-2 py-1.5" />
                          </div>
                          <textarea required rows={2} placeholder="Ringkasan kondisi untuk pemilik hewan *" value={dailyForm.summaryText} onChange={(e) => setDailyForm({ ...dailyForm, summaryText: e.target.value })} className="w-full rounded-lg border bg-white px-2.5 py-1.5" />
                          <CameraMultiMediaPicker
                            files={dailyMediaFiles}
                            onChange={setDailyMediaFiles}
                            disabled={dailySubmitting}
                          />
                          <div className="flex flex-wrap items-center gap-4">
                            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={dailyForm.sendWhatsApp} onChange={(e) => setDailyForm({ ...dailyForm, sendWhatsApp: e.target.checked })} /> Kirim WA</label>
                            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={dailyForm.includeRunningBill} onChange={(e) => setDailyForm({ ...dailyForm, includeRunningBill: e.target.checked })} /> Lampirkan Tagihan</label>
                          </div>
                          <button type="submit" disabled={dailySubmitting} className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition">
                            <Send className="h-3.5 w-3.5" /> {dailySubmitting ? 'Mengirim...' : 'Simpan & Kirim'}
                          </button>
                        </form>
                        {(overviewData.dailyReports?.length ?? 0) > 0 && (() => {
                          const reportsList = overviewData.dailyReports ?? [];
                          const latestDr = reportsList[0];
                          return (
                            <div className="rounded-xl border border-emerald-200 bg-white overflow-hidden">
                              <button
                                type="button"
                                onClick={() => setDailyHistoryOpen((o) => !o)}
                                className="flex w-full items-center justify-between gap-2 bg-emerald-50/70 px-3 py-2.5 text-left hover:bg-emerald-100/50 transition"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                                    <History className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                                    <span>Histori Laporan ({reportsList.length})</span>
                                  </div>
                                  {!dailyHistoryOpen && latestDr && (
                                    <div className="mt-0.5 truncate text-[11px] text-emerald-900/75">
                                      Terbaru: {latestDr.reportDate} ({latestDr.reportPeriod}) • {latestDr.summaryText}
                                    </div>
                                  )}
                                </div>
                                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800 shrink-0">
                                  {dailyHistoryOpen ? 'Tutup' : 'Buka'}
                                  {dailyHistoryOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                </span>
                              </button>

                              {dailyHistoryOpen && (
                                <div className="divide-y max-h-96 overflow-y-auto border-t border-emerald-100">
                                  {reportsList.map((dr) => {
                                    const itemOpen = Boolean(expandedDailyReportIds[dr.id]);
                                    const mediaCount = dr.mediaItems?.length || (dr.photoUrl ? 1 : 0);
                                    const hasAi = Boolean(dr.formattedSections && dr.formattedSections.length > 0);
                                    return (
                                      <div key={dr.id} className="bg-white">
                                        <button
                                          type="button"
                                          onClick={() => setExpandedDailyReportIds((prev) => ({ ...prev, [dr.id]: !itemOpen }))}
                                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50 transition"
                                        >
                                          <div className="min-w-0 flex-1 space-y-0.5">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <span className="font-bold text-xs text-emerald-900">{dr.reportDate} ({dr.reportPeriod})</span>
                                              {hasAi && <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">AI</span>}
                                              {dr.sentViaWhatsapp && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">WA</span>}
                                              {mediaCount > 0 && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{mediaCount} file</span>}
                                            </div>
                                            <div className="truncate text-[11px] text-slate-500">
                                              Mood: {dr.moodStatus} • Makan: {dr.appetiteStatus} — {dr.summaryText}
                                            </div>
                                          </div>
                                          {itemOpen ? <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" /> : <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />}
                                        </button>

                                        {itemOpen && (
                                          <div className="border-t border-slate-100 bg-slate-50/40 px-3 py-2.5 space-y-1.5">
                                            <div className="text-[11px] text-slate-500">
                                              Mood: <strong>{dr.moodStatus}</strong> • Makan: <strong>{dr.appetiteStatus}</strong>
                                              {dr.temperatureC !== null ? ` • Suhu: ${dr.temperatureC}°C` : ''}
                                              {dr.weightKg !== null ? ` • Berat: ${dr.weightKg} kg` : ''}
                                            </div>
                                            <DailyReportFormattedBody
                                              rawSummaryText={dr.summaryText}
                                              formattedGreeting={dr.formattedGreeting}
                                              formattedIntro={dr.formattedIntro}
                                              formattedSections={dr.formattedSections}
                                              formattedClosing={dr.formattedClosing}
                                              formattedText={dr.formattedText}
                                              aiModelUsed={dr.aiModelUsed}
                                              staffMode
                                            />
                                            <DailyReportMediaGallery mediaItems={dr.mediaItems} fallbackPhotoUrl={dr.photoUrl} compact />
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                )}

                {ovTab === 'letters' && (
                  <div className="space-y-4 text-xs">
                    <form onSubmit={async (e) => { e.preventDefault(); await api.post(`/appointments/${overviewData.booking.id}/letters`, letterForm); await openBookingOverview(overviewData.booking.id); }} className="rounded-xl border p-4 space-y-2.5">
                      <h3 className="font-bold text-sm flex items-center gap-1.5"><FileCheck2 className="h-4 w-4 text-teal-700" /> Buat Surat / Formulir Persetujuan (Consent)</h3>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <select value={letterForm.letterType} onChange={(e) => setLetterForm({ ...letterForm, letterType: e.target.value as typeof letterForm.letterType })} className="rounded-lg border px-2.5 py-1.5"><option value="CONSENT">Surat Persetujuan (Consent)</option><option value="REFERRAL">Surat Rujukan</option><option value="CERTIFICATE">Surat Keterangan Sehat</option><option value="OTHER">Lainnya</option></select>
                        <input required value={letterForm.title} onChange={(e) => setLetterForm({ ...letterForm, title: e.target.value })} className="rounded-lg border px-2.5 py-1.5 sm:col-span-2" />
                      </div>
                      <textarea required rows={3} value={letterForm.body} onChange={(e) => setLetterForm({ ...letterForm, body: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
                      <button type="submit" className="rounded-lg bg-teal-700 px-4 py-1.5 font-semibold text-white">Simpan Surat</button>
                    </form>
                    {overviewData.letters.map((lt) => (
                      <div key={lt.id} className="rounded-xl border p-3.5 space-y-2">
                        <div className="border-b pb-2">
                          <ClinicLetterhead branding={clinicBranding} subtitle={`${lt.letter_type} • ${lt.title}`} />
                        </div>
                        <div className="flex items-center justify-between"><span className="font-bold text-sm">{lt.title}</span><span className={`rounded-full px-2 py-0.5 font-semibold ${lt.is_signed ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{lt.is_signed ? `Ditandatangani: ${lt.signed_by_name}` : 'Belum Ditandatangani'}</span></div>
                        <p className="text-slate-700">{lt.body}</p>
                        {lt.signature_data_url && (
                          <div className="inline-block rounded-xl border bg-slate-50 p-2.5">
                            <div className="text-[10px] font-semibold text-slate-500">Tanda Tangan Digital Pemilik / Wali:</div>
                            <img src={lt.signature_data_url} alt={`Tanda tangan ${lt.signed_by_name || ''}`} className="mt-1 h-16 object-contain bg-white rounded border" />
                            <div className="mt-1 text-[11px] font-bold text-slate-800">{lt.signed_by_name}</div>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {!lt.is_signed && <button type="button" onClick={() => setSigningLetter({ id: lt.id, title: lt.title })} className="rounded-lg bg-emerald-700 px-3 py-1 font-semibold text-white">Tandatangani Kanvas Digital</button>}
                          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"><Printer className="h-3 w-3" /> Cetak Surat</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {ovTab === 'history' && (() => {
                  const historyMaps = {
                    staffById: new Map(staffList.map((st) => [st.id, st.fullName])),
                    facilitiesById: new Map(facilities.map((fc) => [fc.id, fc.name])),
                    servicesById: new Map(services.map((sv) => [sv.id, sv.name])),
                    subAccountsById: new Map(overviewData.clientContext.subAccounts.map((sa) => [sa.id, sa.name])),
                  };
                  return (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b bg-slate-50 uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2 whitespace-nowrap">Tanggal</th>
                            <th className="px-3 py-2 whitespace-nowrap">Staf</th>
                            <th className="px-3 py-2 whitespace-nowrap">Aktivitas</th>
                            <th className="px-3 py-2">Detail Perubahan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {overviewData.history.map((h) => {
                            const formatted = formatHistoryEntry(h.action, h.beforeState, h.afterState, historyMaps);
                            return (
                              <tr key={h.id} className="align-top hover:bg-slate-50/70">
                                <td className="px-3 py-2.5 text-slate-500 whitespace-nowrap tabular-nums">
                                  {new Date(h.createdAt).toLocaleString('id-ID')}
                                </td>
                                <td className="px-3 py-2.5 font-medium text-slate-800 whitespace-nowrap">{h.actorName}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${formatted.badgeClass}`}>
                                    <History className="h-3 w-3 shrink-0" />
                                    {formatted.actionLabel}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5">
                                  {formatted.details.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {formatted.details.map((item, idx) => (
                                        <span key={idx} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                                          {item}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">-</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                          {overviewData.history.length === 0 && (
                            <tr>
                              <td colSpan={4} className="px-3 py-6 text-center text-slate-400">Belum ada catatan histori aktivitas.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}

                {ovTab === 'notifications' && (
                  <div className="space-y-2 text-xs">
                    {overviewData.notifications.map((nf) => (
                      <div key={nf.id} className="rounded-xl border p-3 flex justify-between gap-3">
                        <div><div className="font-bold flex items-center gap-1"><Bell className="h-3.5 w-3.5 text-teal-700" /> {nf.channel} • {nf.subject || 'Notifikasi'}</div><div className="text-slate-600 mt-0.5">{nf.body}</div></div>
                        <span className="text-[11px] text-slate-400 shrink-0">{new Date(nf.sent_at).toLocaleString('id-ID')}</span>
                      </div>
                    ))}
                    {overviewData.notifications.length === 0 && <div className="rounded-xl border p-6 text-center text-slate-400">Belum ada log notifikasi untuk klien ini.</div>}
                  </div>
                )}

                {ovTab === 'oldCart' && (
                  <div className="rounded-xl border overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b bg-slate-50 uppercase text-slate-500"><tr><th className="px-3 py-2">Tanggal</th><th className="px-3 py-2">Pasien</th><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Harga</th><th className="px-3 py-2 text-right">Aksi</th></tr></thead>
                      <tbody className="divide-y">
                        {overviewData.historicalCart.map((hc) => (
                          <tr key={hc.id}><td className="px-3 py-2 tabular-nums">{hc.date}</td><td className="px-3 py-2">{hc.patientName || '-'}</td><td className="px-3 py-2 font-semibold">{hc.description} &times;{hc.quantity}</td><td className="px-3 py-2 text-right tabular-nums">Rp {hc.unitPrice.toLocaleString('id-ID')}</td><td className="px-3 py-2 text-right"><button type="button" onClick={async () => { const refId = hc.itemKind === 'PRODUCT' ? hc.productId : hc.serviceId; if (!refId) return; await api.post(`/appointments/${overviewData.booking.id}/cart-items`, { itemKind: hc.itemKind, itemRefId: refId, quantity: hc.quantity, isPrescribed: hc.isPrescribed }); await openBookingOverview(overviewData.booking.id); setOvTab('overview'); }} className="rounded bg-teal-700 px-2 py-1 font-semibold text-white">+ Tambahkan</button></td></tr>
                        ))}
                        {overviewData.historicalCart.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">Belum ada item keranjang lama.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                )}

                {ovTab === 'pastBookings' && (
                  <div className="space-y-2 text-xs">
                    {overviewData.pastBookings.map((pb) => (
                      <div key={pb.id} className="rounded-xl border p-3 flex items-center justify-between">
                        <div><div className="font-bold">{pb.serviceName} ({pb.patientName || '-'})</div><div className="text-slate-500">{new Date(pb.startAt).toLocaleString('id-ID')}</div></div>
                        <StatusPill status={pb.queueStage} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* RIGHT COLUMN: PERMANENT KLIEN, INFO HEWAN, SUB AKUN SWITCHER & PAST BOOKINGS */}
              <div className="space-y-4 lg:col-span-4">
                <div className="rounded-xl border bg-slate-50/70 p-4 space-y-2 text-xs">
                  <div className="font-bold text-sm text-teal-800">{overviewData.clientContext.customerName}</div>
                  <div className="text-slate-600">Tel: {overviewData.clientContext.phone} • {overviewData.clientContext.email}</div>
                  {overviewData.clientContext.activePet && (
                    <div className="mt-2 rounded-lg bg-white p-3 border space-y-1.5">
                      <div className="font-bold text-slate-900">{overviewData.clientContext.activePet.name} <span className="font-mono text-[10px] text-slate-500">({overviewData.clientContext.activePet.code})</span></div>
                      <div className="text-slate-600">{overviewData.clientContext.activePet.species || '-'} • {overviewData.clientContext.activePet.breed || '-'} • {overviewData.clientContext.activePet.gender || '-'}</div>
                      {overviewData.clientContext.activePet.allergies && <div className="text-rose-700 font-semibold">Alergi: {overviewData.clientContext.activePet.allergies}</div>}
                      <button
                        type="button"
                        onClick={() => setHealthBookOpen(true)}
                        className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        <Syringe className="h-3.5 w-3.5" /> Buku Vaksin ({overviewData.vaccinations?.length ?? 0}) &amp; Lab ({overviewData.medicalAttachments?.length ?? 0})
                      </button>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border p-4 space-y-2 text-xs">
                  <div className="font-bold text-sm">Sub Akun Peliharaan</div>
                  <input placeholder="Cari sub akun..." value={subSearch} onChange={(e) => setSubSearch(e.target.value)} className="w-full rounded-lg border px-2.5 py-1.5" />
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {overviewData.clientContext.subAccounts.filter((sa) => sa.name.toLowerCase().includes(subSearch.toLowerCase())).map((sa) => (
                      <button key={sa.id} type="button" onClick={async () => { await api.post(`/appointments/${overviewData.booking.id}/switch-patient`, { subAccountId: sa.id }); await openBookingOverview(overviewData.booking.id); }} className={`w-full rounded-lg px-2.5 py-1.5 text-left flex justify-between ${sa.id === overviewData.booking.subAccountId ? 'bg-teal-50 font-bold text-teal-800 border border-teal-200' : 'hover:bg-slate-50'}`}>
                        <span>{sa.name}</span><span className="text-slate-400">{sa.species || '-'}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border p-4 space-y-2 text-xs">
                  <div className="font-bold text-sm">Booking Sebelumnya</div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {overviewData.pastBookings.slice(0, 5).map((pb) => (
                      <div key={pb.id} className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <div className="font-semibold">{new Date(pb.startAt).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })}</div>
                        <div className="text-slate-600">{pb.patientName || '-'}, {pb.serviceName}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DEPOSIT TOP-UP MODAL DI DALAM BOOKING */}
      {depositModalOpen && overviewData && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={async (e) => { e.preventDefault(); await api.post(`/customers/${overviewData.booking.customerId}/credit-topup`, { amount: Number(depositAmount), notes: `Deposit Booking ${overviewData.booking.patientName || ''}` }); setDepositModalOpen(false); await openBookingOverview(overviewData.booking.id); }} className="w-full max-w-sm space-y-3 rounded-2xl border bg-white p-5 text-xs">
            <div className="flex items-center justify-between"><h3 className="font-bold text-sm">Tambah Deposit Klien</h3><button type="button" onClick={() => setDepositModalOpen(false)}><X className="h-4 w-4" /></button></div>
            <input type="number" min={1000} required value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-emerald-700 py-2 font-semibold text-white">Simpan Deposit</button>
          </form>
        </div>
      )}

      {/* CETAK LABEL RESEP DARI KERANJANG PASIEN */}
      {rxLabelModalOpen && overviewData && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl border bg-white p-5 text-xs">
            <div className="flex items-center justify-between border-b pb-2"><h3 className="font-bold text-sm">Label Etiket Resep Obat</h3><button type="button" onClick={() => setRxLabelModalOpen(false)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-2">
              {overviewData.cartItems.filter((ci) => ci.isPrescribed).map((ci) => (
                <div key={ci.id} className="rounded-xl border border-dashed border-slate-400 p-3 space-y-1">
                  <div className="font-bold text-teal-900">{clinicBranding?.clinicName || overviewData.booking.locationName} ({overviewData.booking.locationName})</div>
                  <div>Pemilik: <strong>{overviewData.booking.customerName}</strong> • Pasien: <strong>{overviewData.booking.patientName || '-'}</strong></div>
                  <div className="text-sm font-bold">{ci.description} (&times;{ci.quantity})</div>
                  <div className="text-slate-500">Tanggal: {new Date().toLocaleDateString('id-ID')}{clinicBranding?.phone ? ` • Tel: ${clinicBranding.phone}` : ''}</div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setRxLabelModalOpen(false)} className="rounded-lg border px-3 py-1.5">Tutup</button><button type="button" onClick={() => window.print()} className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white"><Printer className="inline h-3.5 w-3.5 mr-1" /> Cetak</button></div>
          </div>
        </div>
      )}

      {signingLetter && overviewData && (
        <SignaturePadModal
          title={signingLetter.title}
          defaultSignerName={overviewData.clientContext.customerName}
          onClose={() => setSigningLetter(null)}
          onConfirm={async ({ signedByName, signatureDataUrl }) => {
            await api.post(`/appointments/${overviewData.booking.id}/letters/${signingLetter.id}/sign`, {
              signedByName,
              signatureDataUrl,
            });
            await openBookingOverview(overviewData.booking.id, 'letters', false);
          }}
        />
      )}

      {healthBookOpen && overviewData?.clientContext.activePet && (
        <PatientHealthBookModal
          subAccountId={overviewData.clientContext.activePet.id}
          patientName={overviewData.clientContext.activePet.name}
          ownerName={overviewData.clientContext.customerName}
          species={overviewData.clientContext.activePet.species}
          breed={overviewData.clientContext.activePet.breed}
          appointmentId={overviewData.booking.id}
          clinicBranding={clinicBranding}
          liveConnected={liveConnected}
          onClose={() => setHealthBookOpen(false)}
          onUpdated={() => openBookingOverview(overviewData.booking.id, ovTab, false)}
        />
      )}

      {dischargeModalTarget && (
        <InpatientDischargeModal
          bookingId={dischargeModalTarget.bookingId}
          patientName={dischargeModalTarget.patientName}
          species={dischargeModalTarget.species}
          customerName={dischargeModalTarget.customerName}
          facilityName={dischargeModalTarget.facilityName}
          diagnosisText={dischargeModalTarget.diagnosisText}
          clinicBranding={clinicBranding}
          products={products}
          existingSummary={dischargeModalTarget.existingSummary}
          onClose={() => setDischargeModalTarget(null)}
          onCompleted={async () => {
            await loadPatientQueue();
            if (overviewData?.booking.id === dischargeModalTarget.bookingId) {
              await openBookingOverview(dischargeModalTarget.bookingId, 'inpatientSheet', false);
            }
            if (onRefresh) await onRefresh();
          }}
        />
      )}

      {vitalModalState && overviewData && (
        <VitalTrendAndBulkModal
          bookingId={overviewData.booking.id}
          patientName={overviewData.booking.patientName || overviewData.booking.customerName}
          vitals={overviewData.vitals}
          metrics={overviewData.vitalComparison.map((v) => ({ key: v.key, title: v.title, unit: v.unit }))}
          initialMode={vitalModalState.mode}
          initialMetricKey={vitalModalState.metricKey}
          onClose={() => setVitalModalState(null)}
          onSaved={async () => {
            await openBookingOverview(overviewData.booking.id, ovTab, false);
          }}
        />
      )}

      {rxSlipItems && overviewData && (
        <RxSlipModal
          bookingId={overviewData.booking.id}
          locationName={overviewData.booking.locationName}
          customerName={overviewData.booking.customerName}
          patientName={overviewData.booking.patientName || 'Pasien'}
          species={overviewData.booking.species}
          doctorName={overviewData.booking.leadDoctorName}
          diagnosisText={overviewData.booking.diagnosisText}
          items={rxSlipItems}
          clinicBranding={clinicBranding}
          onClose={() => setRxSlipItems(null)}
        />
      )}

      {editBookingSeed && (
        <EditBookingModal
          seed={editBookingSeed}
          locations={locations}
          customers={customers}
          services={services}
          staffList={staffList}
          facilities={facilities}
          liveConnected={liveConnected}
          onFallbackOfflineUpdate={onUpdateAppointment}
          onClose={() => setEditBookingSeed(null)}
          onSaved={async () => {
            await loadPatientQueue();
            if (overviewData?.booking.id === editBookingSeed.id) {
              await openBookingOverview(editBookingSeed.id, ovTab, false);
            }
            if (onRefresh) await onRefresh();
          }}
        />
      )}

      {exportModalOpen && overviewData && (
        <BookingExportModal
          overview={overviewData}
          clinicBranding={clinicBranding}
          liveConnected={liveConnected}
          onClose={() => setExportModalOpen(false)}
        />
      )}

      {switchSubModalOpen && overviewData && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!switchSubAgree) return;
              await api.post(`/appointments/${overviewData.booking.id}/switch-patient`, {
                subAccountId: switchSubTargetId || null,
              });
              setSwitchSubModalOpen(false);
              await loadPatientQueue();
              await openBookingOverview(overviewData.booking.id, ovTab, false);
              if (onRefresh) await onRefresh();
            }}
            className="w-full max-w-md space-y-3 rounded-2xl border bg-white p-6 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b pb-2.5">
              <h3 className="text-base font-bold text-slate-900">Ubah Sub Akun (Pasien Booking)</h3>
              <button type="button" onClick={() => setSwitchSubModalOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900 space-y-1">
              <div className="font-bold">Perhatian sebelum mengubah Sub Akun:</div>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>Catatan klinis, rekaman tanda vital, dan riwayat booking ini akan ditautkan ke hewan baru yang dipilih.</li>
                <li>Anda dapat memilih &ldquo;Tidak ada (Lepaskan)&rdquo; untuk melepaskan keterkaitan hewan.</li>
              </ul>
            </div>
            <div>
              <div className="font-semibold text-slate-500">Sub Akun Saat Ini:</div>
              <div className="mt-1 rounded-xl border bg-slate-100 px-3 py-2 font-semibold text-slate-700">{overviewData.booking.patientName || 'Tidak ada'}</div>
            </div>
            <label className="block font-semibold text-slate-800">
              Pilih Sub Akun Baru *
              <select value={switchSubTargetId} onChange={(e) => setSwitchSubTargetId(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 font-normal">
                <option value="">Tidak ada (Lepaskan Sub Akun)</option>
                {overviewData.clientContext.subAccounts.map((sa) => (
                  <option key={sa.id} value={sa.id}>{sa.name}{sa.species ? ` (${sa.species})` : ''}</option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
              <input type="checkbox" required checked={switchSubAgree} onChange={(e) => setSwitchSubAgree(e.target.checked)} />
              Saya setuju ingin mengubah sub akun untuk booking ini.
            </label>
            <div className="flex justify-end gap-2 border-t pt-3">
              <button type="button" onClick={() => setSwitchSubModalOpen(false)} className="rounded-xl border px-4 py-1.5 font-semibold">Batal</button>
              <button type="submit" disabled={!switchSubAgree} className="rounded-xl bg-teal-700 px-4 py-1.5 font-semibold text-white disabled:opacity-50">Ubah Sub Akun</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
