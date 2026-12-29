import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileScan,
  GitMerge,
  Globe,
  Home,
  KeyRound,
  LayoutList,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Plus,
  Search,
  Sparkles,
  Stethoscope,
  Tag,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { DEFAULT_BRANDING } from './components/ClinicLetterhead';
import { DashboardView } from './modules/DashboardView';
const CalendarView = lazy(() => import('./modules/CalendarView').then((m) => ({ default: m.CalendarView })));
const CustomersView = lazy(() => import('./modules/CustomersView').then((m) => ({ default: m.CustomersView })));
const FinancePosView = lazy(() => import('./modules/FinancePosView').then((m) => ({ default: m.FinancePosView })));
const IntegrationsView = lazy(() => import('./modules/IntegrationsView').then((m) => ({ default: m.IntegrationsView })));
const LocationsView = lazy(() => import('./modules/LocationsView').then((m) => ({ default: m.LocationsView })));
const MessageHubView = lazy(() => import('./modules/MessageHubView').then((m) => ({ default: m.MessageHubView })));
const ParamedicPwaView = lazy(() => import('./modules/ParamedicPwaView').then((m) => ({ default: m.ParamedicPwaView })));
const ProductsView = lazy(() => import('./modules/ProductsView').then((m) => ({ default: m.ProductsView })));
const PublicBookingView = lazy(() => import('./modules/PublicBookingView').then((m) => ({ default: m.PublicBookingView })));
const PublicOwnerPortalView = lazy(() => import('./modules/PublicOwnerPortalView').then((m) => ({ default: m.PublicOwnerPortalView })));
const PublicSelfRegisterView = lazy(() => import('./modules/PublicSelfRegisterView').then((m) => ({ default: m.PublicSelfRegisterView })));
const PromotionsView = lazy(() => import('./modules/PromotionsView').then((m) => ({ default: m.PromotionsView })));
const QueueBoardView = lazy(() => import('./modules/QueueBoardView').then((m) => ({ default: m.QueueBoardView })));
const ReportsView = lazy(() => import('./modules/ReportsView').then((m) => ({ default: m.ReportsView })));
const ServicesView = lazy(() => import('./modules/ServicesView').then((m) => ({ default: m.ServicesView })));
const StaffView = lazy(() => import('./modules/StaffView').then((m) => ({ default: m.StaffView })));
import { api } from './services/api';
import { getNavBaseHash, parseHashRoute, setHashRoute, type ParsedRoute } from './utils/deepLink';
import { useRealtimePoll } from './utils/realtimeSync';
import type {
  AppointmentItem,
  ClinicBranding,
  CustomerItem,
  DashboardOverviewData,
  LocationItem,
  NavModuleKey,
  ProductItem,
  QueueTokenItem,
  SalesInvoiceItem,
  ServiceItem,
  SessionContext,
  StaffItem,
} from './types/erp';

const DEMO_LOCATIONS: LocationItem[] = [
  { id: 'loc-pusat', code: 'KLN-JKT01', name: 'Klinik Assya Pusat (Kemang)', locationType: 'CLINIC', city: 'Jakarta Selatan', phone: '021-7190011', status: 'ACTIVE' },
  { id: 'loc-bsd', code: 'KLN-BSD02', name: 'Cabang Assya BSD', locationType: 'BRANCH', city: 'Tangerang Selatan', phone: '021-5310022', status: 'ACTIVE' },
];

const DEMO_SERVICES: ServiceItem[] = [
  { id: 'svc-1', code: 'SVC-KONSUL', name: 'Konsultasi Umum', categoryName: 'Konsultasi', serviceType: 'SERVICE', colorHex: '#0F766E', durationMinutes: 30, bufferBeforeMinutes: 5, bufferAfterMinutes: 10, maxCapacity: 1, basePrice: 150000, status: 'ACTIVE' },
  { id: 'svc-2', code: 'SVC-FRAKTUR', name: 'Operasi Fraktur', categoryName: 'Operasi', serviceType: 'SERVICE', colorHex: '#DC2626', durationMinutes: 90, bufferBeforeMinutes: 15, bufferAfterMinutes: 15, maxCapacity: 1, basePrice: 1200000, status: 'ACTIVE' },
];

const DEMO_STAFF: StaffItem[] = [
  { id: 'stf-1', firstName: 'Dr. Rina', lastName: 'Kusuma', fullName: 'Dr. Rina Kusuma', jobTitle: 'Veterinarian', registrationNumber: 'STR-VET-2026-881', phone: '0812-1111-2222', email: 'rina@assya.id', defaultLocationId: 'loc-pusat', locationName: 'Klinik Assya Pusat (Kemang)', dailyBookingLimit: 12, status: 'ACTIVE' },
  { id: 'stf-2', firstName: 'Dr. Budi', lastName: 'Hartono', fullName: 'Dr. Budi Hartono', jobTitle: 'Senior Surgeon', registrationNumber: 'STR-VET-2026-440', phone: '0812-3333-4444', email: 'budi@assya.id', defaultLocationId: 'loc-pusat', locationName: 'Klinik Assya Pusat (Kemang)', dailyBookingLimit: 8, status: 'ACTIVE' },
];

const EMPTY_DASHBOARD: DashboardOverviewData = {
  kpis: [],
  salesComparison: [
    { label: 'Mgg 1', previous: 0, current: 0 },
    { label: 'Mgg 2', previous: 0, current: 0 },
    { label: 'Mgg 3', previous: 0, current: 0 },
    { label: 'Mgg 4', previous: 0, current: 0 },
  ],
  bookingsByCategory: [],
  salesByReportingGroup: [],
};

const DEMO_DASHBOARD: DashboardOverviewData = {
  kpis: [
    { key: 'bookings', label: 'Booking', value: 412, formattedValue: '412', deltaPercent: 12.4, trend: 'UP', comparisonLabel: 'vs 30 hari sebelumnya' },
    { key: 'total_sales', label: 'Total Nilai Penjualan', value: 148500000, formattedValue: 'Rp 148.500.000', deltaPercent: 15.1, trend: 'UP', comparisonLabel: 'vs 30 hari sebelumnya' },
    { key: 'new_clients', label: 'Klien Baru', value: 58, formattedValue: '58', deltaPercent: 8.2, trend: 'UP', comparisonLabel: 'vs 30 hari sebelumnya' },
    { key: 'rebook_rate', label: 'Tingkat Booking Ulang', value: 64.2, formattedValue: '64,2%', deltaPercent: 3.5, trend: 'UP', comparisonLabel: 'vs 30 hari sebelumnya' },
    { key: 'retention', label: 'Retensi Klien', value: 78.4, formattedValue: '78,4%', deltaPercent: 1.8, trend: 'UP', comparisonLabel: 'vs 30 hari sebelumnya' },
    { key: 'avg_sale', label: 'Rata-rata Nilai Penjualan', value: 360436, formattedValue: 'Rp 360.436', deltaPercent: 2.4, trend: 'UP', comparisonLabel: 'vs 30 hari sebelumnya' },
  ],
  salesComparison: [
    { label: 'Mgg 1', previous: 28000000, current: 34000000 },
    { label: 'Mgg 2', previous: 31000000, current: 36500000 },
    { label: 'Mgg 3', previous: 29500000, current: 38200000 },
    { label: 'Mgg 4', previous: 33000000, current: 39800000 },
  ],
  bookingsByCategory: [
    { category: 'Konsultasi', count: 215, color: '#0F766E' },
    { category: 'Grooming', count: 112, color: '#2563EB' },
    { category: 'Penginapan', count: 52, color: '#D97706' },
    { category: 'Operasi', count: 33, color: '#DC2626' },
  ],
  salesByReportingGroup: [
    { segment: 'VVIP', amount: 54000000, color: '#0F766E' },
    { segment: 'VIP', amount: 46500000, color: '#2563EB' },
    { segment: 'Standard', amount: 39000000, color: '#64748B' },
    { segment: 'Belum Teridentifikasi', amount: 9000000, color: '#CBD5E1' },
  ],
};

const DEMO_QUEUE: QueueTokenItem[] = [
  { id: 'qt-1', displayCode: 'A-012', laneName: 'CONSULTATION', customerName: 'Andi Wijaya', patientName: 'Milo', species: 'Kucing', counterLabel: null, status: 'WAITING', checkedInAt: new Date().toISOString(), calledAt: null },
  { id: 'qt-2', displayCode: 'A-013', laneName: 'CONSULTATION', customerName: 'Siti Rahma', patientName: 'Rocky', species: 'Anjing', counterLabel: 'Poli 1', status: 'CALLED', checkedInAt: new Date().toISOString(), calledAt: new Date().toISOString() },
];

const DEMO_APPOINTMENTS: AppointmentItem[] = [
  { id: 'apt-1', locationId: 'loc-pusat', facilityName: 'Poli Konsultasi 1', customerId: 'cust-1', customerName: 'Andi Wijaya', subAccountId: 'sub-1', patientName: 'Milo', species: 'Kucing', serviceId: 'svc-1', serviceName: 'Konsultasi Umum', serviceColor: '#0F766E', staffId: 'stf-1', staffName: 'Dr. Rina Kusuma', status: 'CONFIRMED', startAt: new Date().toISOString(), endAt: new Date(Date.now() + 30 * 60000).toISOString(), bufferBeforeMin: 5, bufferAfterMin: 10, externalSource: 'INTERNAL', notes: 'Kontrol pasca vaksinasi' },
];

const DEMO_CUSTOMERS: CustomerItem[] = [
  {
    id: 'cust-1',
    recordNumber: 'ASSYA-000142',
    customerType: 'INDIVIDUAL',
    fullName: 'Andi Wijaya',
    groupName: 'VIP',
    reportingSegment: 'VIP',
    phone: '0812-8899-1122',
    email: 'andi.wijaya@example.id',
    creditBalance: 450000,
    status: 'ACTIVE',
    subAccounts: [{ id: 'sub-1', subAccountCode: 'PET-00142-A', name: 'Milo', subjectKind: 'PET', species: 'Kucing', breed: 'British Shorthair', gender: 'NEUTERED_MALE', satusehatIhsId: null }],
  },
];

const DEMO_PRODUCTS: ProductItem[] = [
  { id: 'prd-1', sku: 'OBT-AMX-250', barcode: '899123456001', name: 'Amoxicillin Veterinary 250mg', categoryName: 'Antibiotik', productType: 'STANDARD', unitName: 'Strip', pricingMode: 'FIXED', sellPrice: 100000, costPrice: null, costMasked: true, qtyOnHand: 48, qtyAvailable: 46, reorderPoint: 15, isPrescriptionRequired: true, isPsychotropic: false, status: 'ACTIVE' },
  { id: 'prd-2', sku: 'PSI-DIA-005', barcode: '899123456099', name: 'Diazepam Inj 5mg/ml (Terkendali)', categoryName: 'Psikotropika', productType: 'STANDARD', unitName: 'Ampul', pricingMode: 'FIXED', sellPrice: 175000, costPrice: null, costMasked: true, qtyOnHand: 8, qtyAvailable: 8, reorderPoint: 10, isPrescriptionRequired: true, isPsychotropic: true, status: 'ACTIVE' },
];

const DEMO_INVOICES: SalesInvoiceItem[] = [
  {
    id: 'inv-1',
    invoiceNo: 'INV-2026-0891',
    customerId: 'cust-1',
    customerRecordNumber: 'ASSYA-00142',
    customerName: 'Andi Wijaya',
    patientName: 'Milo',
    locationName: 'Klinik Assya Pusat (Kemang)',
    issueDate: new Date().toISOString(),
    subtotal: 250000,
    discountTotal: 0,
    taxTotal: 27500,
    totalAmount: 277500,
    paidAmount: 0,
    creditApplied: 0,
    balanceDue: 277500,
    paymentStatus: 'UNPAID',
    items: [
      { id: 'd-it-1', itemKind: 'SERVICE', description: 'Konsultasi Umum & Pemeriksaan Fisik', quantity: 1, unitPrice: 150000, discountAmount: 0, taxRatePercent: 11, taxAmount: 16500, lineTotal: 166500 },
      { id: 'd-it-2', itemKind: 'PRODUCT', description: 'Amoxicillin Veterinary 250mg', quantity: 1, unitPrice: 100000, discountAmount: 0, taxRatePercent: 11, taxAmount: 11000, lineTotal: 111000 },
    ],
    payments: [],
  },
];

const NAV_GROUPS: Array<{ groupLabel: string; items: Array<{ key: NavModuleKey; label: string; icon: React.ReactNode }> }> = [
  {
    groupLabel: 'Operasional',
    items: [
      { key: 'dashboard', label: 'Beranda', icon: <Home className="h-4 w-4" /> },
      { key: 'calendar', label: 'Kalender', icon: <Calendar className="h-4 w-4" /> },
      { key: 'queue', label: 'Antrean Live', icon: <LayoutList className="h-4 w-4" /> },
      { key: 'messages', label: 'Pusat Pesan', icon: <MessageSquare className="h-4 w-4" /> },
    ],
  },
  {
    groupLabel: 'Klinis & CRM',
    items: [
      { key: 'customers', label: 'Klien & Pasien', icon: <Users className="h-4 w-4" /> },
      { key: 'services', label: 'Servis & Klinis', icon: <Stethoscope className="h-4 w-4" /> },
    ],
  },
  {
    groupLabel: 'Inventaris',
    items: [
      { key: 'products', label: 'Produk & Batch', icon: <Package className="h-4 w-4" /> },
      { key: 'promotions', label: 'Promosi & Paket', icon: <Tag className="h-4 w-4" /> },
    ],
  },
  {
    groupLabel: 'Bisnis & Sistem',
    items: [
      { key: 'finance', label: 'Keuangan & POS', icon: <CreditCard className="h-4 w-4" /> },
      { key: 'reports', label: 'Laporan', icon: <BarChart3 className="h-4 w-4" /> },
      { key: 'staff', label: 'Staf & RBAC', icon: <Activity className="h-4 w-4" /> },
      { key: 'locations', label: 'Lokasi & Fasilitas', icon: <Building2 className="h-4 w-4" /> },
      { key: 'integrations', label: 'Sweetpew & Sync', icon: <Globe className="h-4 w-4" /> },
    ],
  },
];

export function App() {
  const [routeState, setRouteState] = useState<ParsedRoute>(() => parseHashRoute());
  const [activeNav, setActiveNav] = useState<NavModuleKey>(() => parseHashRoute().nav);
  const prevUnreadRef = useRef(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [session, setSession] = useState<SessionContext | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [authChecking, setAuthChecking] = useState<boolean>(() => api.hasToken());
  const [toast, setToast] = useState<string | null>(null);

  const [locations, setLocations] = useState<LocationItem[]>(() => (import.meta.env.PROD ? [] : DEMO_LOCATIONS));
  const [activeLocationId, setActiveLocationId] = useState<string>(() => (import.meta.env.PROD ? '' : DEMO_LOCATIONS[0].id));
  const [dashboard, setDashboard] = useState<DashboardOverviewData>(() => (import.meta.env.PROD ? EMPTY_DASHBOARD : DEMO_DASHBOARD));
  const [queueTokens, setQueueTokens] = useState<QueueTokenItem[]>(() => (import.meta.env.PROD ? [] : DEMO_QUEUE));
  const [appointments, setAppointments] = useState<AppointmentItem[]>(() => (import.meta.env.PROD ? [] : DEMO_APPOINTMENTS));
  const [customers, setCustomers] = useState<CustomerItem[]>(() => (import.meta.env.PROD ? [] : DEMO_CUSTOMERS));
  const [services, setServices] = useState<ServiceItem[]>(() => (import.meta.env.PROD ? [] : DEMO_SERVICES));
  const [staffList, setStaffList] = useState<StaffItem[]>(() => (import.meta.env.PROD ? [] : DEMO_STAFF));
  const [products, setProducts] = useState<ProductItem[]>(() => (import.meta.env.PROD ? [] : DEMO_PRODUCTS));
  const [invoices, setInvoices] = useState<SalesInvoiceItem[]>(() => (import.meta.env.PROD ? [] : DEMO_INVOICES));
  const [clinicBranding, setClinicBranding] = useState<ClinicBranding>(DEFAULT_BRANDING);
  const [notifOpen, setNotifOpen] = useState(false);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [notifItems, setNotifItems] = useState<Array<{ id: string; title: string; body: string; linkPath: string | null; isRead: boolean; createdAt: string }>>([]);

  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [tenantCode, setTenantCode] = useState(import.meta.env.DEV ? 'assya-clinic' : '');
  const [identifier, setIdentifier] = useState(import.meta.env.DEV ? 'admin@assya.id' : '');
  const [password, setPassword] = useState(import.meta.env.DEV ? 'AssyaDemo!2026' : '');
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', newPassword_confirmation: '' });
  const [pwStatus, setPwStatus] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [customerQuickAction, setCustomerQuickAction] = useState<'NEW_CLIENT' | 'SCAN_CARD' | 'MERGE_CUSTOMERS' | null>(null);
  const [calendarQuickAction, setCalendarQuickAction] = useState<'CREATE_BOOKING' | null>(null);
  const [financeQuickAction, setFinanceQuickAction] = useState<'CREATE_INVOICE' | null>(null);
  const [productQuickAction, setProductQuickAction] = useState<'CREATE_PRODUCT' | null>(null);
  const [serviceQuickAction, setServiceQuickAction] = useState<'CREATE_SERVICE' | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  const refreshQueueOnly = async (locId?: string) => {
    const targetLoc = locId || activeLocationId || locations[0]?.id;
    if (!targetLoc) return;
    try {
      const q = await api.getQueueBoard(targetLoc);
      setQueueTokens(q);
    } catch {
      // Non-fatal background queue refresh
    }
  };

  const syncModuleSlice = async (mod: NavModuleKey, locId?: string) => {
    if (!liveConnected) return;
    const targetLoc = locId ?? (activeLocationId || locations[0]?.id || undefined);
    try {
      switch (mod) {
        case 'dashboard': {
          const [dash, appts] = await Promise.all([
            api.getDashboardOverview(targetLoc),
            api.getAppointments(targetLoc),
          ]);
          setDashboard(dash);
          setAppointments(appts);
          break;
        }
        case 'calendar': {
          const [appts, custs] = await Promise.all([
            api.getAppointments(targetLoc),
            api.getCustomers(),
          ]);
          setAppointments(appts);
          setCustomers(custs);
          break;
        }
        case 'queue': {
          const [q, custs] = await Promise.all([
            targetLoc ? api.getQueueBoard(targetLoc) : Promise.resolve(queueTokens),
            api.getCustomers(),
          ]);
          if (targetLoc) setQueueTokens(q);
          setCustomers(custs);
          break;
        }
        case 'customers': {
          const [custs, appts, invs] = await Promise.all([
            api.getCustomers(),
            api.getAppointments(targetLoc),
            api.getSalesInvoices(targetLoc),
          ]);
          setCustomers(custs);
          setAppointments(appts);
          setInvoices(invs);
          break;
        }
        case 'finance': {
          const [invs, prods, custs] = await Promise.all([
            api.getSalesInvoices(targetLoc),
            api.getProducts(targetLoc),
            api.getCustomers(),
          ]);
          setInvoices(invs);
          setProducts(prods);
          setCustomers(custs);
          break;
        }
        case 'products': {
          const prods = await api.getProducts(targetLoc);
          setProducts(prods);
          break;
        }
        case 'services': {
          const svcs = await api.getServices();
          setServices(svcs);
          break;
        }
        case 'staff': {
          const stfs = await api.getStaff();
          setStaffList(stfs);
          break;
        }
        case 'locations': {
          const [locs, branding] = await Promise.all([
            api.getLocations(),
            api.getClinicBranding().catch(() => clinicBranding),
          ]);
          setLocations(locs);
          setClinicBranding(branding);
          break;
        }
        case 'messages':
        case 'promotions':
        case 'integrations': {
          const custs = await api.getCustomers();
          setCustomers(custs);
          break;
        }
        default:
          break;
      }
    } catch {
      // Non-fatal background slice refresh
    }
  };

  const navigateTo = (mod: NavModuleKey) => {
    setActiveNav(mod);
    setHashRoute(getNavBaseHash(mod));
    if (liveConnected) {
      void syncModuleSlice(mod, activeLocationId);
    }
  };

  const refreshNotifications = async () => {
    try {
      const res = await api.get<{ unreadCount: number; items: Array<{ id: string; title: string; body: string; linkPath: string | null; isRead: boolean; createdAt: string }> }>('/notifications');
      const hadNew = res.unreadCount > prevUnreadRef.current;
      prevUnreadRef.current = res.unreadCount;
      setUnreadNotifs(res.unreadCount);
      setNotifItems(res.items);
      if (hadNew && liveConnected) {
        void syncModuleSlice(activeNav, activeLocationId);
      }
    } catch {
      // Non-fatal background poll
    }
  };

  const syncFromApi = async (locId?: string) => {
    try {
      const [me, locs, branding] = await Promise.all([
        api.getMe(),
        api.getLocations(),
        api.getClinicBranding().catch(() => DEFAULT_BRANDING),
      ]);
      setSession(me);
      setLocations(locs);
      const targetLoc = locId ?? locs[0]?.id ?? activeLocationId;
      setActiveLocationId(targetLoc);
      setClinicBranding(branding);

      if (me.isParamedic) {
        setLiveConnected(true);
        setHashRoute('/Paramedis');
        return;
      }

      const [dash, custs, svcs, stfs, prods, appts, invs, notifRes] = await Promise.all([
        api.getDashboardOverview(locId).catch(() => DEMO_DASHBOARD),
        api.getCustomers().catch(() => []),
        api.getServices().catch(() => []),
        api.getStaff().catch(() => []),
        api.getProducts(locId).catch(() => []),
        api.getAppointments(locId).catch(() => []),
        api.getSalesInvoices(locId).catch(() => []),
        api.get<{ unreadCount: number; items: Array<{ id: string; title: string; body: string; linkPath: string | null; isRead: boolean; createdAt: string }> }>('/notifications').catch(() => ({ unreadCount: 0, items: [] })),
      ]);
      setDashboard(dash);
      setCustomers(custs);
      setServices(svcs);
      setStaffList(stfs);
      setProducts(prods);
      setAppointments(appts);
      setInvoices(invs);
      prevUnreadRef.current = notifRes.unreadCount;
      setUnreadNotifs(notifRes.unreadCount);
      setNotifItems(notifRes.items);
      if (targetLoc) {
        const q = await api.getQueueBoard(targetLoc).catch(() => []);
        setQueueTokens(q);
      }
      setLiveConnected(true);
    } catch {
      setLiveConnected(false);
    }
  };

  useEffect(() => {
    if (api.hasToken()) {
      void syncFromApi().finally(() => setAuthChecking(false));
    } else {
      setAuthChecking(false);
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    const onHash = () => {
      const parsed = parseHashRoute();
      setRouteState(parsed);
      setActiveNav(parsed.nav);
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useRealtimePoll(() => refreshNotifications(), 15000, liveConnected && !session?.isParamedic && routeState.subSection !== 'PARAMEDIC_PWA');
  useRealtimePoll(() => syncModuleSlice(activeNav, activeLocationId), 12000, liveConnected && !session?.isParamedic && routeState.subSection !== 'PARAMEDIC_PWA' && activeNav !== 'queue');

  useEffect(() => {
    if (!liveConnected || session?.isParamedic || routeState.subSection === 'PARAMEDIC_PWA') return;
    void syncModuleSlice(activeNav, activeLocationId);
  }, [activeNav]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    try {
      await api.login(tenantCode, identifier, password);
      await syncFromApi();
      setLoginModalOpen(false);
      notify('Terhubung ke API Live & MySQL');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal terhubung ke API backend');
    }
  };

  const handleCreateCustomer = async (payload: Record<string, unknown>) => {
    if (liveConnected) {
      await api.post('/customers', payload);
      await syncFromApi(activeLocationId);
      notify('Klien baru tersimpan ke MySQL');
      return;
    }
    setCustomers((prev) => [
      { id: `cust-${Date.now()}`, recordNumber: `ASSYA-${Math.floor(1000 + Math.random() * 9000)}`, customerType: (payload.customerType as 'INDIVIDUAL' | 'BUSINESS') || 'INDIVIDUAL', fullName: `${payload.firstName} ${payload.lastName}`, groupName: 'Standard', reportingSegment: 'STANDARD', phone: String(payload.phone || '-'), email: String(payload.email || '-'), creditBalance: 0, status: 'ACTIVE', subAccounts: [] },
      ...prev,
    ]);
  };

  const handleUpdateCustomer = async (id: string, payload: Record<string, unknown>) => {
    if (liveConnected) {
      await api.put(`/customers/${id}`, payload);
      await syncFromApi(activeLocationId);
      notify('Data klien diperbarui');
      return;
    }
    setCustomers((prev) => prev.map((c) => (c.id === id ? { ...c, fullName: `${payload.firstName} ${payload.lastName}`, phone: String(payload.phone || '-'), email: String(payload.email || '-') } : c)));
  };

  const handleDeleteCustomer = async (id: string) => {
    if (liveConnected) {
      await api.deleteCustomer(id);
      await syncFromApi(activeLocationId);
      notify('Klien dihapus');
      return;
    }
    setCustomers((prev) => prev.filter((c) => c.id !== id));
  };

  const handleCreateSubAccount = async (customerId: string, payload: { name: string; subjectKind: 'PET' | 'HUMAN_DEPENDENT' | 'OTHER'; species: string; breed: string }) => {
    if (liveConnected) {
      await api.createSubAccount(customerId, payload);
      await syncFromApi(activeLocationId);
      notify('Pasien sub-akun ditambahkan');
      return;
    }
    setCustomers((prev) => prev.map((c) => c.id === customerId ? { ...c, subAccounts: [...c.subAccounts, { id: `sub-${Date.now()}`, subAccountCode: `PET-${Math.floor(100 + Math.random() * 900)}`, name: payload.name, subjectKind: payload.subjectKind, species: payload.species, breed: payload.breed || null, gender: 'UNKNOWN', satusehatIhsId: null }] } : c));
  };

  const handleDeleteSubAccount = async (customerId: string, subAccountId: string) => {
    if (liveConnected) {
      await api.deleteSubAccount(customerId, subAccountId);
      await syncFromApi(activeLocationId);
      return;
    }
    setCustomers((prev) => prev.map((c) => (c.id === customerId ? { ...c, subAccounts: c.subAccounts.filter((s) => s.id !== subAccountId) } : c)));
  };

  const handleCreateService = async (payload: Omit<ServiceItem, 'id' | 'categoryName'>) => {
    if (liveConnected) {
      await api.createService(payload);
      await syncFromApi(activeLocationId);
      notify('Servis baru tersimpan');
      return;
    }
    setServices((prev) => [...prev, { ...payload, id: `svc-${Date.now()}`, code: payload.code || `SVC-${Date.now()}`, categoryName: 'Umum' }]);
  };

  const handleUpdateService = async (id: string, payload: Omit<ServiceItem, 'id' | 'categoryName'>) => {
    if (liveConnected) {
      await api.updateService(id, payload);
      await syncFromApi(activeLocationId);
      notify('Servis diperbarui');
      return;
    }
    setServices((prev) => prev.map((s) => (s.id === id ? { ...s, ...payload } : s)));
  };

  const handleDeleteService = async (id: string) => {
    if (liveConnected) {
      await api.deleteService(id);
      await syncFromApi(activeLocationId);
      return;
    }
    setServices((prev) => prev.filter((s) => s.id !== id));
  };

  const handleCreateProduct = async (payload: Record<string, unknown>) => {
    if (liveConnected) {
      await api.createProduct({ ...payload, locationId: activeLocationId });
      await syncFromApi(activeLocationId);
      notify('Produk baru tersimpan');
      return;
    }
    setProducts((prev) => [...prev, { id: `prd-${Date.now()}`, sku: String(payload.sku), barcode: null, name: String(payload.name), categoryName: 'Umum', productType: 'STANDARD', unitName: String(payload.unitName || 'Pcs'), pricingMode: 'FIXED', sellPrice: Number(payload.sellPrice), costPrice: Number(payload.costPrice || 0), costMasked: true, qtyOnHand: Number(payload.initialStock || 0), qtyAvailable: Number(payload.initialStock || 0), reorderPoint: Number(payload.reorderPoint || 5), isPrescriptionRequired: Boolean(payload.isPrescriptionRequired), isPsychotropic: Boolean(payload.isPsychotropic), status: 'ACTIVE' }]);
  };

  const handleUpdateProduct = async (id: string, payload: Record<string, unknown>) => {
    if (liveConnected) {
      await api.updateProduct(id, payload);
      await syncFromApi(activeLocationId);
      notify('Produk diperbarui');
      return;
    }
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, sku: String(payload.sku), name: String(payload.name), unitName: String(payload.unitName), sellPrice: Number(payload.sellPrice) } : p)));
  };

  const handleDeleteProduct = async (id: string) => {
    if (liveConnected) {
      await api.deleteProduct(id);
      await syncFromApi(activeLocationId);
      return;
    }
    setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  const handleCreateLocation = async (payload: Omit<LocationItem, 'id'>) => {
    if (liveConnected) {
      await api.createLocation(payload);
      await syncFromApi(activeLocationId);
      notify('Lokasi baru tersimpan');
      return;
    }
    setLocations((prev) => [...prev, { ...payload, id: `loc-${Date.now()}` }]);
  };

  const handleUpdateLocation = async (id: string, payload: Omit<LocationItem, 'id'>) => {
    if (liveConnected) {
      await api.updateLocation(id, payload);
      await syncFromApi(activeLocationId);
      return;
    }
    setLocations((prev) => prev.map((l) => (l.id === id ? { ...l, ...payload } : l)));
  };

  const handleDeleteLocation = async (id: string) => {
    if (liveConnected) {
      await api.deleteLocation(id);
      await syncFromApi();
      return;
    }
    setLocations((prev) => prev.filter((l) => l.id !== id));
  };

  const handleCreateStaff = async (payload: Record<string, unknown>) => {
    if (liveConnected) {
      await api.post('/staff', payload);
      await syncFromApi(activeLocationId);
      notify('Staf baru ditambahkan');
      return;
    }
    setStaffList((prev) => [...prev, { id: `stf-${Date.now()}`, firstName: String(payload.firstName || ''), lastName: String(payload.lastName || ''), fullName: `${payload.firstName} ${payload.lastName ?? ''}`.trim(), jobTitle: String(payload.jobTitle || ''), registrationNumber: null, phone: null, email: null, defaultLocationId: null, locationName: '-', dailyBookingLimit: null, status: 'ACTIVE' }]);
  };

  const handleUpdateStaff = async (id: string, payload: Record<string, unknown>) => {
    if (liveConnected) {
      await api.put(`/staff/${id}`, payload);
      await syncFromApi(activeLocationId);
      notify('Profil staf diperbarui');
      return;
    }
    setStaffList((prev) => prev.map((s) => (s.id === id ? { ...s, fullName: `${payload.firstName ?? s.firstName} ${payload.lastName ?? s.lastName}`.trim() } : s)));
  };

  const handleDeleteStaff = async (id: string) => {
    if (liveConnected) {
      await api.deleteStaff(id);
      await syncFromApi(activeLocationId);
      return;
    }
    setStaffList((prev) => prev.filter((s) => s.id !== id));
  };

  const handleCreateAppointment = async (payload: { facilityId?: string | null; customerId: string; subAccountId?: string | null; serviceId: string; staffId?: string | null; startAt: string; endAt: string; notes: string }) => {
    if (liveConnected) {
      await api.createAppointment({ ...payload, locationId: activeLocationId });
      await syncFromApi(activeLocationId);
      notify('Booking berhasil dibuat');
      return;
    }
    setAppointments((prev) => [...prev, { id: `apt-${Date.now()}`, locationId: activeLocationId, facilityName: null, customerId: payload.customerId, customerName: customers.find((c) => c.id === payload.customerId)?.fullName ?? 'Klien', subAccountId: payload.subAccountId ?? null, patientName: null, species: null, serviceId: payload.serviceId, serviceName: services.find((s) => s.id === payload.serviceId)?.name ?? 'Servis', serviceColor: '#0F766E', staffId: payload.staffId ?? null, staffName: staffList.find((s) => s.id === payload.staffId)?.fullName ?? null, status: 'CONFIRMED', startAt: payload.startAt, endAt: payload.endAt, bufferBeforeMin: 0, bufferAfterMin: 0, externalSource: 'INTERNAL', notes: payload.notes }]);
  };

  const handleUpdateAppointment = async (appointmentId: string, payload: { facilityId?: string | null; staffId?: string | null; startAt: string; endAt: string; notes: string }) => {
    if (liveConnected) {
      await api.updateAppointment(appointmentId, payload);
      await syncFromApi(activeLocationId);
      notify('Jadwal booking diperbarui');
      return;
    }
    setAppointments((prev) => prev.map((a) => (a.id === appointmentId ? { ...a, staffId: payload.staffId ?? null, staffName: staffList.find((s) => s.id === payload.staffId)?.fullName ?? null, startAt: payload.startAt, endAt: payload.endAt, notes: payload.notes } : a)));
  };

  const handleDeleteAppointment = async (appointmentId: string) => {
    if (liveConnected) {
      await api.deleteAppointment(appointmentId);
      await syncFromApi(activeLocationId);
      return;
    }
    setAppointments((prev) => prev.filter((a) => a.id !== appointmentId));
  };

  const handleCreateInvoice = async (payload: { customerId: string; subAccountId?: string | null; discountId?: string | null; taxRateId?: string | null; staffId?: string | null; notes?: string; items: Array<{ itemKind: 'SERVICE' | 'PRODUCT'; itemRefId: string; quantity: number; usageUnit?: string }> }) => {
    if (liveConnected) {
      await api.createSalesInvoice({ ...payload, locationId: activeLocationId });
      await syncFromApi(activeLocationId);
      notify('Invoice baru diterbitkan');
      return;
    }
    setInvoices((prev) => [{ id: `inv-${Date.now()}`, invoiceNo: `INV-2026-${Math.floor(1000 + Math.random() * 9000)}`, customerId: payload.customerId, customerName: customers.find((c) => c.id === payload.customerId)?.fullName ?? 'Klien', patientName: null, issueDate: new Date().toISOString(), subtotal: 150000, discountTotal: 0, taxTotal: 16500, totalAmount: 166500, paidAmount: 0, creditApplied: 0, balanceDue: 166500, paymentStatus: 'UNPAID' }, ...prev]);
  };

  const handleDeleteInvoice = async (invoiceId: string) => {
    if (liveConnected) {
      await api.deleteSalesInvoice(invoiceId);
      await syncFromApi(activeLocationId);
      return;
    }
    setInvoices((prev) => prev.filter((i) => i.id !== invoiceId));
  };

  const handleQueueTransition = async (tokenId: string, action: string, counterLabel?: string) => {
    const actionMap: Record<string, QueueTokenItem['status']> = { CALL: 'CALLED', START_SERVICE: 'IN_SERVICE', READY_PAYMENT: 'READY_FOR_PAYMENT', COMPLETE: 'COMPLETED', SKIP: 'SKIPPED' };
    if (liveConnected) {
      const updated = await api.transitionQueueToken(tokenId, action, counterLabel);
      setQueueTokens((prev) => prev.map((t) => (t.id === tokenId ? updated : t)));
      return;
    }
    setQueueTokens((prev) => prev.map((t) => (t.id === tokenId ? { ...t, status: actionMap[action] ?? t.status, counterLabel: counterLabel ?? t.counterLabel } : t)));
  };

  const handleAppointmentStatus = async (appointmentId: string, nextStatus: string) => {
    if (liveConnected) {
      await api.transitionAppointmentStatus(appointmentId, nextStatus);
      await syncFromApi(activeLocationId);
      notify(`Status booking diperbarui: ${nextStatus}`);
      return;
    }
    setAppointments((prev) => prev.map((a) => (a.id === appointmentId ? { ...a, status: nextStatus as AppointmentItem['status'] } : a)));
  };

  const handlePayInvoice = async (invoiceId: string, method: string, amount: number) => {
    if (liveConnected) {
      await api.recordPayment(invoiceId, method, amount);
      await syncFromApi(activeLocationId);
      notify('Pembayaran berhasil diposting');
      return;
    }
    setInvoices((prev) =>
      prev.map((inv) => {
        if (inv.id !== invoiceId) return inv;
        const nextPaid = inv.paidAmount + amount;
        const nextBalance = Math.max(0, inv.totalAmount - nextPaid - inv.creditApplied);
        return { ...inv, paidAmount: nextPaid, balanceDue: nextBalance, paymentStatus: nextBalance === 0 ? 'PAID' : 'PARTIALLY_PAID' };
      })
    );
  };

  if (routeState.subSection === 'PUBLIC_BOOKING' && routeState.entityId) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center p-6 text-sm text-slate-500">Memuat Portal Booking Online...</div>}>
        <PublicBookingView slug={routeState.entityId} />
      </Suspense>
    );
  }

  if (routeState.subSection === 'PUBLIC_OWNER_PORTAL' && routeState.entityId) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center p-6 text-sm text-slate-500">Memuat Portal Pemilik Hewan...</div>}>
        <PublicOwnerPortalView slug={routeState.entityId} />
      </Suspense>
    );
  }

  if (routeState.subSection === 'PUBLIC_SELF_REGISTER' && routeState.entityId) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center p-6 text-sm text-slate-500">Memuat Formulir Pendaftaran Pasien...</div>}>
        <PublicSelfRegisterView slug={routeState.entityId} />
      </Suspense>
    );
  }

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6" style={{ backgroundColor: 'var(--bg-canvas)' }}>
        <div className="rounded-2xl border bg-white px-6 py-4 text-sm font-semibold text-slate-600 shadow-sm">
          Memuat sesi AssyaVetClinic...
        </div>
      </div>
    );
  }

  if (routeState.subSection === 'PARAMEDIC_PWA' || (liveConnected && session?.isParamedic)) {
    return (
      <Suspense fallback={<div className="flex min-h-screen items-center justify-center p-6 text-sm text-slate-500">Memuat Assya Paramedis PWA...</div>}>
        <ParamedicPwaView
          liveConnected={liveConnected}
          session={session}
          locations={locations}
          activeLocationId={activeLocationId}
          clinicBranding={clinicBranding}
          onChangeLocation={(locId) => setActiveLocationId(locId)}
          onLoginSuccess={() => syncFromApi()}
          onLogout={async () => {
            api.logout();
            setSession(null);
            setLiveConnected(false);
          }}
          onOpenFullErp={
            session?.isParamedic
              ? undefined
              : () => {
                  setActiveNav('dashboard');
                  setHashRoute('/Home');
                }
          }
        />
      </Suspense>
    );
  }

  if (import.meta.env.PROD && !liveConnected) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4" style={{ backgroundColor: 'var(--bg-canvas)' }}>
        <form onSubmit={handleLogin} className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6 shadow-lg" style={{ borderColor: 'var(--border-default)' }}>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-lg font-bold text-white">A</div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">AssyaVetClinic</h1>
              <p className="text-xs text-slate-500">Masuk untuk mengakses data klinik live.</p>
            </div>
          </div>
          {loginError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700">{loginError}</div>}
          <div className="space-y-3 text-sm">
            <label className="block"><span className="text-xs font-semibold text-slate-600">Kode Tenant</span><input name="tenantCode" required placeholder="contoh: assya-clinic" autoComplete="organization" value={tenantCode} onChange={(e) => setTenantCode(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
            <label className="block"><span className="text-xs font-semibold text-slate-600">Email / Username</span><input name="identifier" required placeholder="email@klinik.id" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
            <label className="block"><span className="text-xs font-semibold text-slate-600">Password</span><input name="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
          </div>
          <button type="submit" className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">
            <LogIn className="h-4 w-4" /> Masuk ke Sistem
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b bg-white px-3 sm:px-4 lg:px-6" style={{ borderColor: 'var(--border-default)' }}>
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3 lg:flex-initial">
          <button type="button" onClick={() => setMobileNavOpen((v) => !v)} className="shrink-0 rounded-xl border p-2 text-slate-600 lg:hidden" style={{ borderColor: 'var(--border-default)' }} aria-label="Menu">
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
            {clinicBranding.logoUrl ? (
              <img src={clinicBranding.logoUrl} alt={clinicBranding.clinicName} className="h-9 w-9 shrink-0 rounded-xl border bg-white object-contain p-0.5" />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 font-bold text-white">A</div>
            )}
            <div className="min-w-0 max-w-[190px] xl:max-w-[240px]">
              <div className="truncate text-sm font-bold leading-tight tracking-tight">{clinicBranding.clinicName}</div>
              <div className="truncate text-[11px] font-medium text-slate-500">{clinicBranding.tagline}</div>
            </div>
          </div>

          <select
            value={activeLocationId}
            onChange={(e) => {
              setActiveLocationId(e.target.value);
              if (liveConnected) void syncFromApi(e.target.value);
            }}
            className="hidden min-w-0 max-w-[180px] truncate rounded-xl border bg-slate-50 px-2.5 py-1.5 text-xs font-semibold outline-none sm:block xl:max-w-[220px]"
            style={{ borderColor: 'var(--border-default)' }}
          >
            {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
          </select>
        </div>

        <button type="button" onClick={() => setPaletteOpen(true)} className="hidden w-56 shrink-0 items-center justify-between whitespace-nowrap rounded-xl border bg-slate-50 px-3 py-1.5 text-xs text-slate-500 transition hover:border-teal-600 lg:flex xl:w-80" style={{ borderColor: 'var(--border-default)' }}>
          <span className="flex items-center gap-2 truncate"><Search className="h-3.5 w-3.5 shrink-0" /> Cari atau Quick Create...</span>
          <kbd className="ml-2 shrink-0 rounded border bg-white px-1.5 py-0.5 text-[10px] font-semibold">Ctrl+K</kbd>
        </button>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="rounded-xl border p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
            style={{ borderColor: 'var(--border-default)' }}
            aria-label="Cari Cepat"
            title="Cari atau Quick Create (Ctrl+K)"
          >
            <Search className="h-4 w-4" />
          </button>
          <span className="hidden items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold sm:inline-flex" style={liveConnected ? { backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success-fg)' } : { backgroundColor: 'var(--status-warning-bg)', color: 'var(--status-warning-fg)' }}>
            <Sparkles className="h-3 w-3 shrink-0" />
            <span className="xl:hidden">{liveConnected ? 'Live' : 'Pratinjau'}</span>
            <span className="hidden xl:inline">{liveConnected ? 'API Live • Real-Time' : 'Mode Pratinjau'}</span>
          </span>
          <div className="relative">
            <button
              type="button"
              onClick={() => { setQuickMenuOpen((v) => !v); setNotifOpen(false); }}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              style={{ borderColor: 'var(--border-default)' }}
              title="Menu Cepat (Klien, Scan Card OCR, Gabungkan Klien, Booking, POS)"
            >
              <Zap className="h-3.5 w-3.5 shrink-0 text-amber-600" /> <span className="hidden sm:inline">Menu Cepat</span>
            </button>
            {quickMenuOpen && (
              <div className="fixed inset-x-3 top-[4.25rem] z-50 rounded-2xl border bg-white py-1.5 text-xs shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-60" style={{ borderColor: 'var(--border-default)' }}>
                <div className="px-3 py-1 text-[10px] font-bold uppercase text-slate-400">Menu Cepat Klien</div>
                <button type="button" onClick={() => { setQuickMenuOpen(false); navigateTo('customers'); setCustomerQuickAction('NEW_CLIENT'); }} className="flex w-full items-center gap-2 px-3 py-2 text-left font-semibold text-slate-800 hover:bg-slate-50">
                  <Plus className="h-3.5 w-3.5 text-teal-700" /> Klien Baru
                </button>
                <button type="button" onClick={() => { setQuickMenuOpen(false); navigateTo('customers'); setCustomerQuickAction('SCAN_CARD'); }} className="flex w-full items-center gap-2 px-3 py-2 text-left font-semibold text-teal-800 hover:bg-teal-50">
                  <FileScan className="h-3.5 w-3.5 text-teal-700" /> Klien (Scan Card OCR)
                </button>
                <button type="button" onClick={() => { setQuickMenuOpen(false); navigateTo('customers'); setCustomerQuickAction('MERGE_CUSTOMERS'); }} className="flex w-full items-center gap-2 px-3 py-2 text-left font-semibold text-indigo-800 hover:bg-indigo-50">
                  <GitMerge className="h-3.5 w-3.5 text-indigo-700" /> Gabungkan Klien (Merge)
                </button>
                <div className="my-1 border-t" />
                <div className="px-3 py-1 text-[10px] font-bold uppercase text-slate-400">Buat Cepat (Quick Create)</div>
                <button type="button" onClick={() => { setQuickMenuOpen(false); navigateTo('calendar'); setCalendarQuickAction('CREATE_BOOKING'); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-semibold text-teal-800 hover:bg-teal-50">
                  <Calendar className="h-3.5 w-3.5 text-teal-700" /> Buat Booking Baru
                </button>
                <button type="button" onClick={() => { setQuickMenuOpen(false); navigateTo('finance'); setFinanceQuickAction('CREATE_INVOICE'); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-semibold text-emerald-800 hover:bg-emerald-50">
                  <CreditCard className="h-3.5 w-3.5 text-emerald-700" /> Buat Invoice POS Baru
                </button>
                <button type="button" onClick={() => { setQuickMenuOpen(false); navigateTo('products'); setProductQuickAction('CREATE_PRODUCT'); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50">
                  <Package className="h-3.5 w-3.5 text-slate-600" /> Tambah Produk Baru
                </button>
                <button type="button" onClick={() => { setQuickMenuOpen(false); navigateTo('services'); setServiceQuickAction('CREATE_SERVICE'); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50">
                  <Stethoscope className="h-3.5 w-3.5 text-slate-600" /> Tambah Servis Baru
                </button>
              </div>
            )}
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              className="relative rounded-xl border p-2 text-slate-600 hover:bg-slate-50"
              style={{ borderColor: 'var(--border-default)' }}
              aria-label="Pusat Notifikasi"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifs > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {unreadNotifs > 9 ? '9+' : unreadNotifs}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="fixed inset-x-3 top-[4.25rem] z-50 rounded-2xl border bg-white p-3 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80" style={{ borderColor: 'var(--border-default)' }}>
                <div className="mb-2 flex items-center justify-between border-b pb-2" style={{ borderColor: 'var(--border-default)' }}>
                  <span className="text-xs font-bold text-slate-800">Notifikasi ({unreadNotifs} baru)</span>
                  <div className="flex items-center gap-2">
                    {unreadNotifs > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!liveConnected) return;
                          await api.post('/notifications/read-all');
                          await refreshNotifications();
                        }}
                        className="text-[11px] font-semibold text-teal-700 hover:underline"
                      >
                        Tandai Dibaca
                      </button>
                    )}
                    <button type="button" onClick={() => { setNotifOpen(false); navigateTo('messages'); }} className="text-[11px] font-semibold text-slate-500 hover:underline">
                      Message Hub
                    </button>
                  </div>
                </div>
                <div className="max-h-72 space-y-1.5 overflow-y-auto">
                  {notifItems.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={async () => {
                        if (liveConnected && !n.isRead) {
                          await api.post(`/notifications/${n.id}/read`);
                          await refreshNotifications();
                        }
                        setNotifOpen(false);
                        if (n.linkPath) {
                          window.location.hash = n.linkPath.startsWith('#') ? n.linkPath : `#${n.linkPath}`;
                        }
                      }}
                      className={`w-full rounded-xl p-2.5 text-left text-xs transition ${n.isRead ? 'bg-slate-50/70 text-slate-600' : 'bg-teal-50/70 text-slate-900 font-medium'}`}
                    >
                      <div className="font-bold">{n.title}</div>
                      <div className="mt-0.5 text-[11px] text-slate-600">{n.body}</div>
                      <div className="mt-1 text-[10px] text-slate-400">{new Date(n.createdAt).toLocaleString('id-ID')}</div>
                    </button>
                  ))}
                  {notifItems.length === 0 && (
                    <div className="py-6 text-center text-xs text-slate-400">Tidak ada notifikasi baru.</div>
                  )}
                </div>
              </div>
            )}
          </div>
          <button type="button" onClick={() => setLoginModalOpen(true)} className="inline-flex max-w-[110px] items-center gap-1.5 rounded-xl bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 sm:max-w-none sm:px-3">
            <LogIn className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{session ? session.staffName : 'Masuk API'}</span>
          </button>
          {session && (
            <>
              <button
                type="button"
                onClick={() => { setPwStatus(null); setPwForm({ currentPassword: '', newPassword: '', newPassword_confirmation: '' }); setPwModalOpen(true); }}
                className="rounded-xl border p-2 text-slate-600 hover:bg-slate-50"
                style={{ borderColor: 'var(--border-default)' }}
                title="Ubah Password Saya"
              >
                <KeyRound className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  api.logout();
                  setSession(null);
                  setLiveConnected(false);
                  notify('Sesi API ditutup');
                }}
                className="rounded-xl border p-2 text-slate-600 hover:bg-slate-50"
                style={{ borderColor: 'var(--border-default)' }}
                title="Keluar Sesi JWT"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </header>

      <div className="flex flex-1">
        {mobileNavOpen && (
          <div
            className="fixed inset-0 top-16 z-30 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
            onClick={() => setMobileNavOpen(false)}
          />
        )}
        <aside className={`${mobileNavOpen ? 'fixed inset-y-0 left-0 top-16 z-40 block w-64 overflow-y-auto shadow-xl' : 'hidden'} w-60 shrink-0 border-r bg-white p-4 lg:static lg:block lg:shadow-none`} style={{ borderColor: 'var(--border-default)' }}>
          <div className="mb-4 space-y-3 border-b pb-3 lg:hidden" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex items-center gap-2.5">
              {clinicBranding.logoUrl ? (
                <img src={clinicBranding.logoUrl} alt={clinicBranding.clinicName} className="h-9 w-9 shrink-0 rounded-xl border bg-white object-contain p-0.5" />
              ) : (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 font-bold text-white">A</div>
              )}
              <div className="min-w-0">
                <div className="truncate text-sm font-bold leading-tight tracking-tight text-slate-900">{clinicBranding.clinicName}</div>
                <div className="truncate text-[11px] font-medium text-slate-500">{clinicBranding.tagline}</div>
              </div>
            </div>
            <div className="space-y-2 sm:hidden">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Cabang Klinik</span>
                <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold" style={liveConnected ? { backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success-fg)' } : { backgroundColor: 'var(--status-warning-bg)', color: 'var(--status-warning-fg)' }}>
                  {liveConnected ? 'Live' : 'Pratinjau'}
                </span>
              </div>
              <select
                value={activeLocationId}
                onChange={(e) => {
                  setActiveLocationId(e.target.value);
                  if (liveConnected) void syncFromApi(e.target.value);
                }}
                className="w-full rounded-xl border bg-slate-50 px-3 py-1.5 text-xs font-semibold outline-none"
                style={{ borderColor: 'var(--border-default)' }}
              >
                {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
              </select>
            </div>
          </div>
          <nav className="space-y-5">
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                setHashRoute('/Paramedis');
              }}
              className="flex w-full items-center justify-between rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-left text-xs font-bold text-teal-800 transition hover:bg-teal-100/70"
            >
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4" /> Mode Paramedis (PWA)
              </span>
              <span className="rounded bg-teal-700 px-1.5 py-0.5 text-[10px] text-white">Mobile</span>
            </button>
            {NAV_GROUPS.map((grp) => (
              <div key={grp.groupLabel}>
                <div className="mb-1.5 px-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">{grp.groupLabel}</div>
                <div className="space-y-0.5">
                  {grp.items.map((item) => {
                    const active = activeNav === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => { navigateTo(item.key); setMobileNavOpen(false); }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition"
                        style={active ? { backgroundColor: 'var(--brand-primary-soft)', color: 'var(--brand-primary)' } : { color: 'var(--text-secondary)' }}
                      >
                        {item.icon}<span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 p-3 sm:p-5 lg:p-8">
          <Suspense fallback={<div className="rounded-2xl border bg-white p-8 text-center text-xs text-slate-500">Memuat modul...</div>}>
          {activeNav === 'dashboard' && <DashboardView data={dashboard} appointments={appointments} liveConnected={liveConnected} onNavigate={navigateTo} />}
          {activeNav === 'calendar' && (
            <CalendarView
              appointments={appointments}
              customers={customers}
              services={services}
              products={products}
              staffList={staffList}
              locations={locations}
              liveConnected={liveConnected}
              restrictToOwnBookings={session?.restrictToOwnBookings ?? false}
              currentStaffId={session?.staffId ?? null}
              currentStaffName={session?.staffName ?? ''}
              routeState={routeState}
              clinicBranding={clinicBranding}
              quickAction={calendarQuickAction}
              onClearQuickAction={() => setCalendarQuickAction(null)}
              onCreateAppointment={handleCreateAppointment}
              onUpdateAppointment={handleUpdateAppointment}
              onDeleteAppointment={handleDeleteAppointment}
              onStatusChange={handleAppointmentStatus}
              onRefresh={() => syncFromApi(activeLocationId)}
              onOpenFinance={() => navigateTo('finance')}
            />
          )}
          {activeNav === 'queue' && <QueueBoardView tokens={queueTokens} customers={customers} activeLocationId={activeLocationId} liveConnected={liveConnected} onTransition={handleQueueTransition} onRefresh={() => refreshQueueOnly(activeLocationId)} />}
          {activeNav === 'messages' && <MessageHubView customers={customers} liveConnected={liveConnected} />}
          {activeNav === 'customers' && (
            <CustomersView
              customers={customers}
              locations={locations}
              appointments={appointments}
              invoices={invoices}
              clinicBranding={clinicBranding}
              liveConnected={liveConnected}
              quickAction={customerQuickAction}
              onClearQuickAction={() => setCustomerQuickAction(null)}
              onRefresh={() => syncFromApi(activeLocationId)}
              onCreateCustomer={handleCreateCustomer}
              onUpdateCustomer={handleUpdateCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onCreateSubAccount={handleCreateSubAccount}
              onDeleteSubAccount={handleDeleteSubAccount}
            />
          )}
          {activeNav === 'services' && (
            <ServicesView
              services={services}
              locations={locations}
              liveConnected={liveConnected}
              quickAction={serviceQuickAction}
              onClearQuickAction={() => setServiceQuickAction(null)}
              onCreate={handleCreateService}
              onUpdate={handleUpdateService}
              onDelete={handleDeleteService}
            />
          )}
          {activeNav === 'products' && (
            <ProductsView
              products={products}
              locations={locations}
              customers={customers}
              staffList={staffList}
              liveConnected={liveConnected}
              routeState={routeState}
              clinicBranding={clinicBranding}
              quickAction={productQuickAction}
              onClearQuickAction={() => setProductQuickAction(null)}
              onRefresh={() => syncFromApi(activeLocationId)}
              onCreate={handleCreateProduct}
              onUpdate={handleUpdateProduct}
              onDelete={handleDeleteProduct}
            />
          )}
          {activeNav === 'promotions' && <PromotionsView locations={locations} services={services} customers={customers} liveConnected={liveConnected} />}
          {activeNav === 'finance' && (
            <FinancePosView
              invoices={invoices}
              customers={customers}
              services={services}
              products={products}
              locations={locations}
              liveConnected={liveConnected}
              clinicBranding={clinicBranding}
              quickAction={financeQuickAction}
              onClearQuickAction={() => setFinanceQuickAction(null)}
              onRefresh={() => syncFromApi(activeLocationId)}
              onCreateInvoice={handleCreateInvoice}
              onDeleteInvoice={handleDeleteInvoice}
              onPayInvoice={handlePayInvoice}
            />
          )}
          {activeNav === 'reports' && <ReportsView locations={locations} liveConnected={liveConnected} />}
          {activeNav === 'staff' && (
            <StaffView
              staffList={staffList}
              locations={locations}
              services={services}
              liveConnected={liveConnected}
              onCreate={handleCreateStaff}
              onUpdate={handleUpdateStaff}
              onDelete={handleDeleteStaff}
              onRefresh={() => syncFromApi(activeLocationId)}
            />
          )}
          {activeNav === 'locations' && (
            <LocationsView
              locations={locations}
              liveConnected={liveConnected}
              clinicBranding={clinicBranding}
              onBrandingUpdated={setClinicBranding}
              onCreate={handleCreateLocation}
              onUpdate={handleUpdateLocation}
              onDelete={handleDeleteLocation}
            />
          )}
          {activeNav === 'integrations' && <IntegrationsView locations={locations} customers={customers} liveConnected={liveConnected} onRefresh={() => syncFromApi(activeLocationId)} />}
          </Suspense>
        </main>
      </div>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" /> {toast}
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={(mod) => navigateTo(mod)}
        customers={customers}
        products={products}
        services={services}
        invoices={invoices}
      />

      {loginModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleLogin} className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6" style={{ borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-popover)' }}>
            <h2 className="text-lg font-bold">Autentikasi API Backend (JWT)</h2>
            <p className="text-xs text-slate-500">Masuk ke backend Laravel 11 + MySQL untuk sinkronisasi CRUD langsung.</p>
            {loginError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700">{loginError}</div>}
            <div className="space-y-3 text-sm">
              <label className="block"><span className="text-xs font-semibold text-slate-600">Kode Tenant</span><input name="tenantCode" autoComplete="organization" value={tenantCode} onChange={(e) => setTenantCode(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
              <label className="block"><span className="text-xs font-semibold text-slate-600">Email / Username</span><input name="identifier" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
              <label className="block"><span className="text-xs font-semibold text-slate-600">Password</span><input name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setLoginModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs font-semibold">Batal</button>
              <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">Masuk &amp; Sinkronkan</button>
            </div>
          </form>
        </div>
      )}

      {pwModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPwStatus(null);
              try {
                await api.post('/auth/change-password', pwForm);
                setPwStatus({ type: 'ok', msg: 'Password berhasil diubah.' });
                window.setTimeout(() => setPwModalOpen(false), 1200);
              } catch (err) {
                setPwStatus({ type: 'err', msg: err instanceof Error ? err.message : 'Gagal mengubah password' });
              }
            }}
            className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6"
            style={{ borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-popover)' }}
          >
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Ubah Password Saya</h2><button type="button" onClick={() => setPwModalOpen(false)}><X className="h-4 w-4" /></button></div>
            {pwStatus && <div className={`rounded-xl p-3 text-xs font-medium ${pwStatus.type === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{pwStatus.msg}</div>}
            <div className="space-y-3 text-sm">
              <label className="block"><span className="text-xs font-semibold text-slate-600">Password Saat Ini</span><input type="password" required value={pwForm.currentPassword} onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
              <label className="block"><span className="text-xs font-semibold text-slate-600">Password Baru (min. 8–10 karakter)</span><input type="password" required minLength={8} value={pwForm.newPassword} onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
              <label className="block"><span className="text-xs font-semibold text-slate-600">Konfirmasi Password Baru</span><input type="password" required minLength={8} value={pwForm.newPassword_confirmation} onChange={(e) => setPwForm({ ...pwForm, newPassword_confirmation: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPwModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs font-semibold">Batal</button>
              <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">Simpan Password</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default App;
