export type NavModuleKey =
  | 'dashboard'
  | 'calendar'
  | 'queue'
  | 'messages'
  | 'customers'
  | 'services'
  | 'products'
  | 'promotions'
  | 'finance'
  | 'reports'
  | 'staff'
  | 'locations'
  | 'integrations';

export interface SessionContext {
  userId: string;
  tenantId: string;
  isTenantOwner?: boolean;
  isParamedic?: boolean;
  securityGroups?: string[];
  staffId: string | null;
  staffName: string;
  roleLabel: string;
  restrictToOwnBookings: boolean;
  assignedLocationIds: string[];
  permissions: string[];
}

export interface LocationItem {
  id: string;
  code: string;
  name: string;
  locationType: 'CLINIC' | 'BRANCH' | 'MOBILE_OFFSITE' | 'WAREHOUSE';
  city: string;
  phone: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface KpiMetric {
  key: string;
  label: string;
  value: number;
  formattedValue: string;
  deltaPercent: number;
  trend: 'UP' | 'DOWN' | 'FLAT';
  comparisonLabel: string;
  restricted?: boolean;
}

export interface DashboardOverviewData {
  kpis: KpiMetric[];
  salesComparison: Array<{
    label: string;
    previous: number;
    current: number;
  }>;
  bookingsByCategory: Array<{
    category: string;
    count: number;
    color: string;
  }>;
  salesByReportingGroup: Array<{
    segment: string;
    amount: number;
    color: string;
  }>;
  upcomingBookings?: Array<{
    id: string;
    startAt: string;
    status: string;
    clientLabel: string;
    serviceName: string;
    staffName: string;
  }>;
  recentActivities?: Array<{
    id: string;
    actorName: string;
    moduleKey: string;
    entityType: string;
    action: string;
    createdAt: string;
  }>;
}

export interface QueueTokenItem {
  id: string;
  displayCode: string;
  laneName: string;
  customerName: string;
  patientName: string | null;
  species: string | null;
  counterLabel: string | null;
  status:
    | 'WAITING'
    | 'CALLED'
    | 'IN_SERVICE'
    | 'READY_FOR_PAYMENT'
    | 'COMPLETED'
    | 'SKIPPED'
    | 'CANCELLED';
  checkedInAt: string;
  calledAt: string | null;
}

export interface AppointmentItem {
  id: string;
  locationId: string;
  facilityId?: string | null;
  facilityName: string | null;
  customerId: string;
  customerName: string;
  subAccountId: string | null;
  patientName: string | null;
  species: string | null;
  serviceId: string;
  serviceName: string;
  serviceColor: string;
  staffId: string | null;
  staffName: string | null;
  queueStage?: string;
  isConfirmed?: boolean;
  isWalkIn?: boolean;
  isEmergency?: boolean;
  isOffsite?: boolean;
  isNoSaleRequired?: boolean;
  visitReason?: string | null;
  repeatGroupId?: string | null;
  repeatRule?: { period?: string; occurrences?: number; index?: number } | null;
  status:
    | 'DRAFT'
    | 'PENDING'
    | 'CONFIRMED'
    | 'CHECKED_IN'
    | 'IN_PROGRESS'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'NO_SHOW'
    | 'REJECTED';
  startAt: string;
  endAt: string;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  externalSource: 'INTERNAL' | 'ONLINE_SELF' | 'SWEETPEW';
  notes: string | null;
}

export interface CustomerItem {
  id: string;
  recordNumber: string;
  customerType: 'INDIVIDUAL' | 'BUSINESS';
  fullName: string;
  groupName: string;
  reportingSegment: string;
  phone: string;
  email: string;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  creditBalance: number;
  status: 'ACTIVE' | 'INACTIVE' | 'MERGED';
  reminders?: Array<{
    id: string;
    title: string;
    dueDate: string;
    channel: string;
    status: string;
  }>;
  subAccounts: Array<{
    id: string;
    subAccountCode: string;
    name: string;
    subjectKind: string;
    species: string | null;
    breed: string | null;
    gender: string | null;
    allergies?: string | null;
    vaccineStatus?: string | null;
    dewormedStatus?: string | null;
    dietHabit?: string | null;
    temperament?: string | null;
    satusehatIhsId: string | null;
    photoUrl?: string | null;
  }>;
}

export interface ProductItem {
  id: string;
  sku: string;
  barcode: string | null;
  supplierSku?: string | null;
  name: string;
  shortName?: string | null;
  description?: string | null;
  introText?: string | null;
  highlights?: string[];
  categoryId?: string | null;
  categoryName: string;
  defaultSupplierId?: string | null;
  supplierName?: string | null;
  brandStaticId?: string | null;
  brandName?: string | null;
  taxRateId?: string | null;
  productType: 'STANDARD' | 'GROUP';
  productGroupName?: string | null;
  variantOptions?: Array<{ name: string; options: string[] }>;
  unitName: string;
  unitsPerPackage?: number;
  concentration?: string | null;
  dosageRules?: Array<{ min: number; max: number; unit: string; title: string }>;
  pricingMode: 'FIXED' | 'TIERED' | 'MANUAL' | 'CLIENT' | 'LOCATION' | 'QUANTITY';
  basePricingMode?: string;
  hasVolumePricing?: boolean;
  sellPrice: number;
  marketPrice?: number | null;
  costPrice: number | null;
  costMasked: boolean;
  trackInventory?: boolean;
  qtyOnHand: number;
  qtyAvailable: number;
  reorderPoint: number;
  prescriptionMode?: 'NONE' | 'BASIC' | 'DOSAGE';
  isPrescriptionRequired: boolean;
  isPsychotropic: boolean;
  rxAutoAppear?: boolean;
  rxRoundWhole?: boolean;
  rxExcludeFromBook?: boolean;
  rxNotesAsDosage?: boolean;
  rxDefaultNote?: string | null;
  isShippable?: boolean;
  weightKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  allowClientBuy?: boolean;
  allowOnlineBuy?: boolean;
  allowBackorder?: boolean;
  checkStockOnCart?: boolean;
  allowReviews?: boolean;
  isNoCharge?: boolean;
  createBookingReminder?: boolean;
  reminderDays?: number | null;
  reminderMessage?: string | null;
  images?: string[];
  videoUrl?: string | null;
  parentProductId?: string | null;
  altSupplierIds?: string[];
  status: 'ACTIVE' | 'INACTIVE';
}

export interface SalesInvoiceItem {
  id: string;
  invoiceNo: string;
  customerId: string;
  customerRecordNumber?: string | null;
  customerName: string;
  patientName: string | null;
  locationName?: string | null;
  issueDate: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  totalAmount: number;
  paidAmount: number;
  creditApplied: number;
  balanceDue: number;
  paymentStatus: 'DRAFT' | 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERPAID' | 'VOID';
  notes?: string | null;
  items?: Array<{
    id: string;
    itemKind: string;
    description: string;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    taxRatePercent: number;
    taxAmount: number;
    lineTotal: number;
  }>;
  payments?: Array<{
    id: string;
    paymentNo: string;
    paymentMethod: string;
    amount: number;
    paidAt: string;
    referenceNo?: string | null;
  }>;
}

export interface ServiceItem {
  id: string;
  code: string;
  name: string;
  categoryId?: string | null;
  categoryName: string;
  policyId?: string | null;
  serviceType: 'SERVICE' | 'CLASS';
  colorHex: string;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  maxCapacity: number;
  basePrice: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface StaffItem {
  id: string;
  userId?: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  jobTitle: string;
  registrationNumber: string | null;
  phone: string | null;
  email: string | null;
  defaultLocationId: string | null;
  locationName: string;
  dailyBookingLimit: number | null;
  serviceIds?: string[];
  locationIds?: string[];
  securityGroupIds?: string[];
  status: 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE' | 'TERMINATED';
}

export interface ClinicBranding {
  clinicName: string;
  logoUrl: string | null;
  tagline: string;
  phone: string;
  email: string;
  addressLine: string;
  receiptFooter: string;
}
