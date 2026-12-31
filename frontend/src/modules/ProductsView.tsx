import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  BookOpenCheck,
  Boxes,
  Columns3,
  FileSignature,
  Filter,
  FolderTree,
  History,
  Image as ImageIcon,
  Layers,
  Package,
  Pencil,
  Plus,
  Printer,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Split,
  StickyNote,
  Trash2,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';
import type { ClinicBranding, CustomerItem, LocationItem, ProductItem, StaffItem } from '../types/erp';
import { ClinicLetterhead } from '../components/ClinicLetterhead';
import { KrelosesToolbar, exportRowsToCsv } from '../components/KrelosesToolbar';
import { MaskedCostCell } from '../components/MaskedCostCell';
import { StatusPill } from '../components/StatusPill';
import { api } from '../services/api';
import { getProductSubmoduleSegment, setHashRoute, type ParsedRoute } from '../utils/deepLink';
import { encodeRouteId } from '../utils/routeId';
import { convertToProductBaseQty, formatStockQty, getCompatibleUnits } from '../utils/unitConversion';
import { useRealtimePoll } from '../utils/realtimeSync';

interface ProductsViewProps {
  products: ProductItem[];
  locations: LocationItem[];
  customers: CustomerItem[];
  staffList: StaffItem[];
  liveConnected: boolean;
  routeState?: ParsedRoute;
  clinicBranding?: ClinicBranding;
  quickAction?: 'CREATE_PRODUCT' | null;
  onClearQuickAction?: () => void;
  onRefresh: () => Promise<void>;
  onCreate: (payload: Record<string, unknown>) => Promise<void>;
  onUpdate: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

type ProdTab = 'catalog' | 'categories' | 'bundles' | 'pricing' | 'restock' | 'opname' | 'transfers' | 'batches' | 'ledger' | 'suppliers' | 'rx' | 'settings';
type OverviewTab = 'overview' | 'notes' | 'lots' | 'ledger' | 'history';
type FormModalTab = 'detail' | 'rx' | 'desc' | 'media' | 'shipping';

interface ProductCatRow { id: string; parentId: string | null; name: string; }
interface DeliveryAgentRow { id: string; name: string; contactPhone: string | null; trackingUrlTpl: string | null; }
interface SupplierRow { id: string; name: string; contact_person: string | null; phone: string | null; email: string | null; address: string | null; notes: string | null; status: string; }
interface BundleItemRow { item_kind: 'PRODUCT' | 'SERVICE'; product_id: string | null; service_id: string | null; product_name: string | null; service_name: string | null; quantity: number; }
interface BundlePriceGroupRow { groupName: string; customerGroupId: string; locationId: string; minQty: number; price: number; }
interface BundleRow { id: string; name: string; bundleType: string; categoryId: string | null; locationId: string | null; bundlePrice: number; additionalPriceGroups?: BundlePriceGroupRow[]; status: string; items: BundleItemRow[]; }
interface RestockSuggestionRow { productId: string; sku: string; name: string; supplierId: string | null; stockOnHand: number; reorderPoint: number; soldLast30Days: number; avgDailySales: number; daysOfStockLeft: number | null; costPrice: number; sellPrice: number; grossMarginPercent: number; suggestedOrderQty: number; }
interface VolumeTierRow { id?: string; min_qty: number; max_qty: number | null; discount_percent: number | null; unit_price: number; }
interface VolumeRuleRow { id: string; name: string; productId: string | null; productIds: string[]; productName: string; applyToAllProducts: boolean; roundingMode: string; customerGroupName: string; status: string; tiers: VolumeTierRow[]; }
interface RestockItemRow { id: string; product_id: string; product_name: string; product_sku?: string; ordered_qty: number; received_qty: number; rejected_qty?: number; cancelled_qty?: number; unit_cost: number; current_cost_price?: number; batch_number?: string | null; expiry_date?: string | null; }
interface RestockRow { id: string; restockNumber: string; locationId: string; locationName: string; supplierId: string | null; supplierName: string; deliveryAgentId: string | null; deliveryAgentName: string | null; trackingNumber: string | null; reasonType: string; totalCost: number; status: string; notes: string | null; items: RestockItemRow[]; }
interface BatchRow { id: string; product_name: string; sku: string; location_name: string; batch_number: string; expiry_date: string | null; unit_cost?: number; qty_remaining: number; }
interface LedgerRow { id: string; product_name: string; sku: string; location_name: string; batch_number: string | null; movement_type: string; qty_delta: number; qty_after: number; notes?: string | null; created_at: string; actor_name?: string | null; }
interface RxRow { id: string; rxNumber: string; customerName: string; patientName: string; prescriberName: string; status: string; signedAt: string | null; items: Array<{ product_name: string; quantity: number; dosage_instruction: string; is_psychotropic: boolean }>; }
interface ProductNoteRow { id: string; category: string; content: string; author_name: string | null; created_at: string; }
interface HistoryRow { id: string; action: string; entityType: string; beforeState: Record<string, unknown> | null; afterState: Record<string, unknown> | null; actorName: string; createdAt: string; }
interface CustomerGroupOption { id: string; name: string; }
interface StockOpnameItemRow { id: string; productId: string; productName: string; sku: string; unitName: string; systemQty: number; countedQty: number | null; varianceQty: number; unitCost: number; reasonNotes: string | null; }
interface StockOpnameSessionRow { id: string; opnameNumber: string; locationId: string; locationName: string; title: string; scheduledDate: string; status: string; notes: string | null; finalizedAt: string | null; itemsCount: number; varianceItemsCount: number; items: StockOpnameItemRow[]; }
interface StockTransferOrderRow { id: string; transferNumber: string; sourceLocationId: string; sourceLocationName: string; targetLocationId: string; targetLocationName: string; status: string; notes: string | null; shippedAt: string | null; receivedAt: string | null; createdAt: string; items: Array<{ id: string; productId: string; productName: string; sku: string; unitName: string; requestedQty: number; shippedQty: number; receivedQty: number; batchNumber: string | null }>; }

interface ProductOverviewData {
  locationStocks: Array<{ id: string; location_id: string; location_name: string; qty_on_hand: number; qty_reserved: number }>;
  batches: Array<{ id: string; location_name: string; batch_number: string; expiry_date: string | null; unit_cost: number; qty_remaining: number }>;
  ledger: LedgerRow[];
  volumeRules: Array<{ id: string; name: string; status: string; tiers: Array<{ id: string; minQty: number; maxQty: number | null; discountPercent: number | null; unitPrice: number; computedUnitPrice: number }> }>;
  priceRules: Array<{ id: string; rule_kind: 'LOCATION' | 'CLIENT_GROUP' | 'QUANTITY'; location_name: string | null; customer_group_name: string | null; min_qty: number | null; price: number }>;
  childVariants: Array<{ id: string; sku: string; name: string; sell_price: number; cost_price: number; status: string }>;
  notes: ProductNoteRow[];
  history: HistoryRow[];
}

interface RestockOverviewData {
  order: RestockRow & { restock_number: string; location_name: string; supplier_name: string | null; delivery_agent_name: string | null; tracking_number: string | null; reason_type: string; total_cost: number };
  items: RestockItemRow[];
  notes: ProductNoteRow[];
  history: HistoryRow[];
}

interface ProductSettingsState {
  requireClickToViewCost: boolean;
  restrictCostToSecurityGroups: boolean;
  requireStaffSignatureOnRx: boolean;
  allowNegativeStock: boolean;
}

const emptyProductForm = (locationId: string) => ({
  productType: 'STANDARD' as 'STANDARD' | 'GROUP',
  sku: '',
  barcode: '',
  supplierSku: '',
  name: '',
  shortName: '',
  categoryId: '',
  defaultSupplierId: '',
  altSupplierIds: [] as string[],
  unitName: 'Pcs',
  unitsPerPackage: '1',
  concentration: '',
  pricingMode: 'FIXED' as ProductItem['pricingMode'],
  sellPrice: '50000',
  costPrice: '30000',
  marketPrice: '',
  trackInventory: true,
  initialStock: '10',
  reorderPoint: '5',
  locationId,
  prescriptionMode: 'NONE' as 'NONE' | 'BASIC' | 'DOSAGE',
  isPsychotropic: false,
  rxAutoAppear: true,
  rxRoundWhole: false,
  rxExcludeFromBook: false,
  rxNotesAsDosage: false,
  rxDefaultNote: '',
  dosageRules: [{ min: 0, max: 0, unit: 'mg per kg', title: '' }],
  introText: '',
  description: '',
  highlights: ['', '', ''],
  imagesText: '',
  videoUrl: '',
  isShippable: true,
  weightKg: '',
  lengthCm: '',
  widthCm: '',
  heightCm: '',
  allowClientBuy: true,
  allowOnlineBuy: false,
  allowBackorder: false,
  checkStockOnCart: true,
  allowReviews: true,
  isNoCharge: false,
  createBookingReminder: false,
  reminderDays: '30',
  reminderMessage: '',
  variantOptionsText: '',
  generateVariants: true,
  status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
});

export const ProductsView: React.FC<ProductsViewProps> = ({ products, locations, customers, staffList, liveConnected, routeState, clinicBranding, quickAction, onClearQuickAction, onRefresh, onCreate, onUpdate, onDelete }) => {
  const [tab, setTab] = useState<ProdTab>(() => (routeState?.subTab as ProdTab) || 'catalog');
  const [search, setSearch] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [filters, setFilters] = useState({ status: 'ALL', productType: 'ALL', categoryId: 'ALL', supplierId: 'ALL', stockStatus: 'ALL' });

  // Bulk Selection, Pembaruan Massal, & Konfig Kolom
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState({ status: '', categoryId: '', defaultSupplierId: '', priceAdjustPercent: '' });
  const [showColConfig, setShowColConfig] = useState(false);
  const [visibleCols, setVisibleCols] = useState({ catSupplier: true, pricing: true, sellPrice: true, costPrice: true, stock: true });

  // Product Add/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<FormModalTab>('detail');
  const [editing, setEditing] = useState<ProductItem | null>(null);
  const [form, setForm] = useState(() => emptyProductForm(locations[0]?.id ?? ''));
  const [softWarning, setSoftWarning] = useState<string | null>(null);

  // Product Overview Workspace
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [overviewTab, setOverviewTab] = useState<OverviewTab>('overview');
  const [overviewData, setOverviewData] = useState<ProductOverviewData | null>(null);
  const [noteForm, setNoteForm] = useState({ category: 'Umum', content: '' });
  const [diffHistory, setDiffHistory] = useState<HistoryRow | null>(null);
  const [customerGroups, setCustomerGroups] = useState<CustomerGroupOption[]>([]);
  const [priceRuleForm, setPriceRuleForm] = useState({ ruleKind: 'LOCATION' as 'LOCATION' | 'CLIENT_GROUP' | 'QUANTITY', locationId: locations[0]?.id ?? '', customerGroupId: '', minQty: '5', price: '45000' });

  // Stock Adjust / Transfer / Split Modals
  const [stockModal, setStockModal] = useState<{ mode: 'ADJUST' | 'TRANSFER'; product: ProductItem } | null>(null);
  const [stockForm, setStockForm] = useState({ locationId: locations[0]?.id ?? '', targetLocationId: locations[1]?.id ?? '', qtyDelta: '5', usageUnit: '', batchNumber: '', unitCost: '', notes: '' });
  const [stockError, setStockError] = useState<string | null>(null);
  const [splitModalProduct, setSplitModalProduct] = useState<ProductItem | null>(null);
  const [splitForm, setSplitForm] = useState({ locationId: locations[0]?.id ?? '', targetProductId: '', sourceQtyUsed: '1', targetQtyProduced: '10', notes: '' });

  // Submodule states + Restock Overview + Supplier Overview
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierRow | null>(null);
  const [supplierNotes, setSupplierNotes] = useState<ProductNoteRow[]>([]);
  const [supNoteText, setSupNoteText] = useState('');
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [supForm, setSupForm] = useState({ name: '', contactPerson: '', phone: '', email: '', address: '', notes: '', status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE' });

  const [bundles, setBundles] = useState<BundleRow[]>([]);
  const [editingBundleId, setEditingBundleId] = useState<string | null>(null);
  const [bundleForm, setBundleForm] = useState({ name: '', bundleType: 'REGULAR', categoryId: '', locationId: locations[0]?.id ?? '', bundlePrice: 120000, additionalPriceGroups: [] as BundlePriceGroupRow[], status: 'ACTIVE' as 'DRAFT' | 'ACTIVE' | 'INACTIVE', items: [{ itemKind: 'PRODUCT' as const, itemRefId: products[0]?.id ?? '', quantity: 1 }] });

  const [volumeRules, setVolumeRules] = useState<VolumeRuleRow[]>([]);
  const [editingVolumeId, setEditingVolumeId] = useState<string | null>(null);
  const [volForm, setVolForm] = useState({
    name: '',
    productIds: products[0]?.id ? [products[0].id] : [] as string[],
    applyToAllProducts: false,
    roundingMode: 'NONE',
    status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
    tiers: [
      { minQty: 0, maxQty: 5, discountPercent: 5, unitPrice: 0 },
      { minQty: 6, maxQty: 10, discountPercent: 10, unitPrice: 0 },
      { minQty: 11, maxQty: 0, discountPercent: 15, unitPrice: 0 },
    ],
  });

  const [restocks, setRestocks] = useState<RestockRow[]>([]);
  const [restockOverview, setRestockOverview] = useState<RestockOverviewData | null>(null);
  const [restockOverviewTab, setRestockOverviewTab] = useState<'overview' | 'notes' | 'history'>('overview');
  const [restockNoteText, setRestockNoteText] = useState('');
  const [restockWizardOpen, setRestockWizardOpen] = useState(false);
  const [restockStep, setRestockStep] = useState<1 | 2 | 3>(1);
  const [restockSuggestions, setRestockSuggestions] = useState<RestockSuggestionRow[]>([]);
  const [wizardSelectedIds, setWizardSelectedIds] = useState<string[]>([]);
  const [wizardItems, setWizardItems] = useState<Record<string, { orderedQty: number; unitCost: number }>>({});
  const [wizardMeta, setWizardMeta] = useState({ locationId: locations[0]?.id ?? '', supplierId: '', deliveryAgentId: '', trackingNumber: '', reasonType: 'SCHEDULED', status: 'ORDERED' as 'DRAFT' | 'ORDERED', budgetLimit: '', roundingUnit: 1, notes: '' });
  const [restockForm, setRestockForm] = useState({ locationId: locations[0]?.id ?? '', supplierId: '', deliveryAgentId: '', trackingNumber: '', reasonType: 'SCHEDULED', status: 'ORDERED' as 'DRAFT' | 'ORDERED', productId: products[0]?.id ?? '', orderedQty: 10, unitCost: 30000, notes: '' });
  const [goodsInOrder, setGoodsInOrder] = useState<RestockRow | null>(null);
  const [goodsInLines, setGoodsInLines] = useState<Array<{ restockItemId: string; productName: string; orderedQty: number; alreadyReceived: number; receivedQty: string; rejectedQty: string; cancelledQty: string; batchNumber: string; expiryDate: string; unitCost: string; updateCostPrice: boolean }>>([]);

  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [prescriptions, setPrescriptions] = useState<RxRow[]>([]);
  const [rxForm, setRxForm] = useState({ customerId: customers[0]?.id ?? '', subAccountId: customers[0]?.subAccounts[0]?.id ?? '', productId: products[0]?.id ?? '', quantity: 1, dosageInstruction: '2x1 sehari sesudah makan' });
  const [printRx, setPrintRx] = useState<RxRow | null>(null);
  const [prodCategories, setProdCategories] = useState<ProductCatRow[]>([]);
  const [prodCatForm, setProdCatForm] = useState({ name: '', parentId: '' });
  const [deliveryAgents, setDeliveryAgents] = useState<DeliveryAgentRow[]>([]);
  const [agentForm, setAgentForm] = useState({ name: '', contactPhone: '', trackingUrlTpl: '' });
  const [prodSettings, setProdSettings] = useState<ProductSettingsState>({ requireClickToViewCost: true, restrictCostToSecurityGroups: true, requireStaffSignatureOnRx: true, allowNegativeStock: false });
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const [opnames, setOpnames] = useState<StockOpnameSessionRow[]>([]);
  const [activeOpnameId, setActiveOpnameId] = useState<string | null>(null);
  const [opnameForm, setOpnameForm] = useState({ locationId: locations[0]?.id ?? '', title: 'Stock Opname Bulanan', scheduledDate: new Date().toISOString().slice(0, 10), notes: '' });
  const [opnameEdits, setOpnameEdits] = useState<Record<string, { countedQty: string; reasonNotes: string }>>({});
  const [transfers, setTransfers] = useState<StockTransferOrderRow[]>([]);
  const [trfForm, setTrfForm] = useState({ sourceLocationId: locations[0]?.id ?? '', targetLocationId: locations[1]?.id ?? locations[0]?.id ?? '', productId: products[0]?.id ?? '', requestedQty: '5', batchNumber: '', notes: '' });

  const selectedProduct = products.find((p) => p.id === selectedProductId) ?? null;

  const loadSubmodules = async () => {
    if (!liveConnected) return;
    const [sups, bnds, vols, rsts, bchs, ldg, rxs, cats, agts, stg, cgrps, opns, trfs] = await Promise.all([
      api.get<SupplierRow[]>('/suppliers'),
      api.get<BundleRow[]>('/product-bundles'),
      api.get<VolumeRuleRow[]>('/volume-pricing'),
      api.get<RestockRow[]>('/restock-orders'),
      api.get<BatchRow[]>('/product-batches'),
      api.get<LedgerRow[]>('/stock-ledger'),
      api.get<RxRow[]>('/prescriptions'),
      api.get<ProductCatRow[]>('/product-categories'),
      api.get<DeliveryAgentRow[]>('/delivery-agents'),
      api.get<ProductSettingsState>('/product-settings'),
      api.get<CustomerGroupOption[]>('/customer-groups'),
      api.get<StockOpnameSessionRow[]>('/stock-opnames'),
      api.get<StockTransferOrderRow[]>('/stock-transfers'),
    ]);
    setSuppliers(sups);
    setBundles(bnds);
    setVolumeRules(vols);
    setRestocks(rsts);
    setBatches(bchs);
    setLedger(ldg);
    setPrescriptions(rxs);
    setProdCategories(cats);
    setDeliveryAgents(agts);
    setProdSettings(stg);
    setCustomerGroups(cgrps);
    setOpnames(opns);
    setTransfers(trfs);
  };

  const loadProductOverview = async (productId: string) => {
    if (!liveConnected) return;
    const data = await api.get<ProductOverviewData>(`/products/${productId}`);
    setOverviewData(data);
  };

  const openRestockOverview = async (restockId: string, targetTab: 'overview' | 'notes' | 'history' = 'overview', syncUrl = true) => {
    if (!liveConnected) return;
    const res = await api.get<RestockOverviewData>(`/restock-orders/${restockId}`);
    setRestockOverview(res);
    setRestockOverviewTab(targetTab);
    if (syncUrl) {
      const encodedId = encodeRouteId(restockId);
      setHashRoute(targetTab === 'overview' ? `/Product/Restock/Overview/${encodedId}` : `/Product/Restock/Overview/${encodedId}?tab=${targetTab}`);
    }
  };

  const openSupplierOverview = async (sup: SupplierRow, syncUrl = true) => {
    setSelectedSupplier(sup);
    if (syncUrl) {
      setHashRoute(`/Product/Supplier/Overview/${encodeRouteId(sup.id)}`);
    }
    if (!liveConnected) return;
    const notes = await api.get<ProductNoteRow[]>(`/product-notes?entityType=SUPPLIER&entityId=${sup.id}`);
    setSupplierNotes(notes);
  };

  const goProdTab = (next: ProdTab) => {
    setTab(next);
    if (next !== 'catalog') setSelectedProductId(null);
    if (next !== 'restock') setRestockOverview(null);
    if (next !== 'suppliers') setSelectedSupplier(null);
    setHashRoute(`/Product/${getProductSubmoduleSegment(next)}`);
  };

  const openProductOverview = (prodId: string, ovTab: OverviewTab = 'overview') => {
    setSelectedProductId(prodId);
    setOverviewTab(ovTab);
    const encodedId = encodeRouteId(prodId);
    setHashRoute(ovTab === 'overview' ? `/Product/Overview/${encodedId}` : `/Product/Overview/${encodedId}?tab=${ovTab}`);
  };

  const openRestockWizard = async () => {
    setRestockStep(1);
    setRestockWizardOpen(true);
    if (!liveConnected) return;
    const loc = wizardMeta.locationId || locations[0]?.id || '';
    const sug = await api.get<RestockSuggestionRow[]>(`/restock-suggestions${loc ? `?locationId=${loc}` : ''}`);
    setRestockSuggestions(sug);
    const lowIds = sug.filter((s) => s.suggestedOrderQty > 0).map((s) => s.productId);
    setWizardSelectedIds(lowIds.length > 0 ? lowIds : sug.slice(0, 2).map((s) => s.productId));
    const itemMap: Record<string, { orderedQty: number; unitCost: number }> = {};
    sug.forEach((s) => {
      itemMap[s.productId] = { orderedQty: Math.max(1, s.suggestedOrderQty || 5), unitCost: s.costPrice || 10000 };
    });
    setWizardItems(itemMap);
  };

  useEffect(() => {
    if (!routeState || routeState.nav !== 'products') return;
    if (routeState.subTab) {
      setTab(routeState.subTab as ProdTab);
    }
    if (routeState.subSection === 'PRODUCT_OVERVIEW' && routeState.entityId) {
      setSelectedProductId(routeState.entityId);
      setOverviewTab(((['overview', 'notes', 'lots', 'ledger', 'history'].includes(routeState.detailTab || '') ? routeState.detailTab : 'overview') as OverviewTab));
      return;
    }
    if (routeState.subSection === 'RESTOCK_OVERVIEW' && routeState.entityId && liveConnected) {
      const rt = (['overview', 'notes', 'history'].includes(routeState.detailTab || '') ? routeState.detailTab : 'overview') as 'overview' | 'notes' | 'history';
      if (restockOverview?.order.id !== routeState.entityId) {
        void openRestockOverview(routeState.entityId, rt, false);
      }
      return;
    }
    if (routeState.subSection === 'SUPPLIER_OVERVIEW' && routeState.entityId && suppliers.length > 0) {
      const sup = suppliers.find((s) => s.id === routeState.entityId);
      if (sup && selectedSupplier?.id !== sup.id) {
        void openSupplierOverview(sup, false);
      }
      return;
    }
    if (!routeState.subSection) {
      if (selectedProductId) setSelectedProductId(null);
      if (restockOverview) setRestockOverview(null);
      if (selectedSupplier) setSelectedSupplier(null);
    }
  }, [routeState, liveConnected, suppliers.length]);

  useEffect(() => {
    void loadSubmodules();
  }, [liveConnected]);

  const refreshActiveProductSlice = async () => {
    if (!liveConnected) return;
    if (selectedProductId) {
      await loadProductOverview(selectedProductId);
      return;
    }
    switch (tab) {
      case 'restock': {
        const rsts = await api.get<RestockRow[]>('/restock-orders');
        setRestocks(rsts);
        if (restockOverview?.order.id) {
          const res = await api.get<RestockOverviewData>(`/restock-orders/${restockOverview.order.id}`);
          setRestockOverview(res);
        }
        break;
      }
      case 'batches':
        setBatches(await api.get<BatchRow[]>('/product-batches'));
        break;
      case 'ledger':
        setLedger(await api.get<LedgerRow[]>('/stock-ledger'));
        break;
      case 'rx':
        setPrescriptions(await api.get<RxRow[]>('/prescriptions'));
        break;
      case 'opname':
        setOpnames(await api.get<StockOpnameSessionRow[]>('/stock-opnames'));
        break;
      case 'transfers':
        setTransfers(await api.get<StockTransferOrderRow[]>('/stock-transfers'));
        break;
      case 'bundles':
        setBundles(await api.get<BundleRow[]>('/product-bundles'));
        break;
      case 'pricing':
        setVolumeRules(await api.get<VolumeRuleRow[]>('/volume-pricing'));
        break;
      case 'suppliers':
        setSuppliers(await api.get<SupplierRow[]>('/suppliers'));
        break;
      case 'categories':
        setProdCategories(await api.get<ProductCatRow[]>('/product-categories'));
        break;
      default:
        break;
    }
  };

  useRealtimePoll(
    () => refreshActiveProductSlice(),
    15000,
    liveConnected && (Boolean(selectedProductId) || (tab !== 'catalog' && tab !== 'settings')),
  );

  useEffect(() => {
    if (quickAction === 'CREATE_PRODUCT') {
      setTab('catalog');
      openCreateProduct();
      onClearQuickAction?.();
    }
  }, [quickAction]);

  useEffect(() => {
    if (selectedProductId && liveConnected) {
      void loadProductOverview(selectedProductId);
    } else {
      setOverviewData(null);
    }
  }, [selectedProductId, liveConnected]);

  const openCreateProduct = () => {
    setEditing(null);
    setModalTab('detail');
    setSoftWarning(null);
    setForm(emptyProductForm(locations[0]?.id ?? ''));
    setModalOpen(true);
  };

  const openEditProduct = (prod: ProductItem) => {
    setEditing(prod);
    setModalTab('detail');
    setSoftWarning(null);
    setForm({
      ...emptyProductForm(locations[0]?.id ?? ''),
      productType: prod.productType,
      sku: prod.sku,
      barcode: prod.barcode ?? '',
      supplierSku: prod.supplierSku ?? '',
      name: prod.name,
      shortName: prod.shortName ?? '',
      categoryId: prod.categoryId ?? '',
      defaultSupplierId: prod.defaultSupplierId ?? '',
      altSupplierIds: prod.altSupplierIds ?? [],
      unitName: prod.unitName,
      unitsPerPackage: String(prod.unitsPerPackage ?? 1),
      concentration: prod.concentration ?? '',
      pricingMode: prod.basePricingMode ? (prod.basePricingMode as ProductItem['pricingMode']) : prod.pricingMode,
      sellPrice: String(prod.sellPrice),
      costPrice: prod.costPrice !== null ? String(prod.costPrice) : '0',
      marketPrice: prod.marketPrice !== null && prod.marketPrice !== undefined ? String(prod.marketPrice) : '',
      trackInventory: prod.trackInventory ?? true,
      initialStock: String(prod.qtyOnHand),
      reorderPoint: String(prod.reorderPoint),
      prescriptionMode: prod.prescriptionMode ?? (prod.isPrescriptionRequired ? 'BASIC' : 'NONE'),
      isPsychotropic: prod.isPsychotropic,
      rxAutoAppear: prod.rxAutoAppear ?? true,
      rxRoundWhole: prod.rxRoundWhole ?? false,
      rxExcludeFromBook: prod.rxExcludeFromBook ?? false,
      rxNotesAsDosage: prod.rxNotesAsDosage ?? false,
      rxDefaultNote: prod.rxDefaultNote ?? '',
      dosageRules: prod.dosageRules && prod.dosageRules.length > 0 ? prod.dosageRules : [{ min: 0, max: 0, unit: 'mg per kg', title: '' }],
      introText: prod.introText ?? '',
      description: prod.description ?? '',
      highlights: [prod.highlights?.[0] ?? '', prod.highlights?.[1] ?? '', prod.highlights?.[2] ?? ''],
      imagesText: (prod.images ?? []).join('\n'),
      videoUrl: prod.videoUrl ?? '',
      isShippable: prod.isShippable ?? true,
      weightKg: prod.weightKg != null ? String(prod.weightKg) : '',
      lengthCm: prod.lengthCm != null ? String(prod.lengthCm) : '',
      widthCm: prod.widthCm != null ? String(prod.widthCm) : '',
      heightCm: prod.heightCm != null ? String(prod.heightCm) : '',
      allowClientBuy: prod.allowClientBuy ?? true,
      allowOnlineBuy: prod.allowOnlineBuy ?? false,
      allowBackorder: prod.allowBackorder ?? false,
      checkStockOnCart: prod.checkStockOnCart ?? true,
      allowReviews: prod.allowReviews ?? true,
      isNoCharge: prod.isNoCharge ?? false,
      createBookingReminder: prod.createBookingReminder ?? false,
      reminderDays: prod.reminderDays != null ? String(prod.reminderDays) : '30',
      reminderMessage: prod.reminderMessage ?? '',
      status: prod.status,
    });
    setModalOpen(true);
  };

  const commitSaveProduct = async () => {
    const payload: Record<string, unknown> = {
      productType: form.productType,
      sku: form.sku,
      barcode: form.barcode || null,
      supplierSku: form.supplierSku || null,
      name: form.name,
      shortName: form.shortName || null,
      categoryId: form.categoryId || null,
      defaultSupplierId: form.defaultSupplierId || null,
      altSupplierIds: form.altSupplierIds,
      unitName: form.unitName,
      unitsPerPackage: Number(form.unitsPerPackage || 1),
      concentration: form.concentration || null,
      dosageRules: form.prescriptionMode === 'DOSAGE' ? form.dosageRules : [],
      pricingMode: form.pricingMode,
      sellPrice: Number(form.sellPrice),
      costPrice: Number(form.costPrice || 0),
      marketPrice: form.marketPrice ? Number(form.marketPrice) : null,
      trackInventory: form.trackInventory,
      reorderPoint: Number(form.reorderPoint || 0),
      prescriptionMode: form.prescriptionMode,
      isPrescriptionRequired: form.prescriptionMode !== 'NONE',
      isPsychotropic: form.isPsychotropic,
      rxAutoAppear: form.rxAutoAppear,
      rxRoundWhole: form.rxRoundWhole,
      rxExcludeFromBook: form.rxExcludeFromBook,
      rxNotesAsDosage: form.rxNotesAsDosage,
      rxDefaultNote: form.rxDefaultNote || null,
      introText: form.introText || null,
      description: form.description || null,
      highlights: form.highlights.filter((h) => h.trim() !== ''),
      images: form.imagesText.split('\n').map((s) => s.trim()).filter(Boolean),
      videoUrl: form.videoUrl || null,
      isShippable: form.isShippable,
      weightKg: form.weightKg ? Number(form.weightKg) : null,
      lengthCm: form.lengthCm ? Number(form.lengthCm) : null,
      widthCm: form.widthCm ? Number(form.widthCm) : null,
      heightCm: form.heightCm ? Number(form.heightCm) : null,
      allowClientBuy: form.allowClientBuy,
      allowOnlineBuy: form.allowOnlineBuy,
      allowBackorder: form.allowBackorder,
      checkStockOnCart: form.checkStockOnCart,
      allowReviews: form.allowReviews,
      isNoCharge: form.isNoCharge,
      createBookingReminder: form.createBookingReminder,
      reminderDays: form.createBookingReminder && form.reminderDays ? Number(form.reminderDays) : null,
      reminderMessage: form.createBookingReminder ? (form.reminderMessage || null) : null,
      status: form.status,
      variantOptions: form.productType === 'GROUP' && form.variantOptionsText ? [{ name: 'Varian', options: form.variantOptionsText.split(',').map((s) => s.trim()).filter(Boolean) }] : [],
      generateVariants: form.productType === 'GROUP' ? form.generateVariants : false,
    };
    if (!editing) {
      payload.initialStock = Number(form.initialStock || 0);
      payload.locationId = form.locationId || locations[0]?.id;
      await onCreate(payload);
    } else {
      await onUpdate(editing.id, payload);
      if (selectedProductId === editing.id) {
        await loadProductOverview(editing.id);
      }
    }
    setSoftWarning(null);
    setModalOpen(false);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const sell = Number(form.sellPrice || 0);
    const market = Number(form.marketPrice || 0);
    if (market > 0 && sell > market && !softWarning) {
      setSoftWarning(`Harga jual (Rp ${sell.toLocaleString('id-ID')}) lebih tinggi daripada Harga Pasar (Rp ${market.toLocaleString('id-ID')}). Lanjutkan menyimpan?`);
      return;
    }
    await commitSaveProduct();
  };

  const handleStockAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockModal || !liveConnected) return;
    setStockError(null);
    try {
      await api.post(`/products/${stockModal.product.id}/adjust-stock`, {
        mode: stockModal.mode,
        locationId: stockForm.locationId || locations[0]?.id,
        targetLocationId: stockModal.mode === 'TRANSFER' ? stockForm.targetLocationId : null,
        qtyDelta: Number(stockForm.qtyDelta),
        ...(stockForm.usageUnit ? { usageUnit: stockForm.usageUnit } : {}),
        batchNumber: stockForm.batchNumber || null,
        unitCost: stockForm.unitCost ? Number(stockForm.unitCost) : null,
        notes: stockForm.notes || null,
      });
      setStockModal(null);
      await onRefresh();
      await loadSubmodules();
      if (selectedProductId) await loadProductOverview(selectedProductId);
    } catch (err) {
      setStockError(err instanceof Error ? err.message : 'Gagal memproses penyesuaian stok.');
    }
  };

  const handleSplitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!splitModalProduct || !liveConnected) return;
    await api.post(`/products/${splitModalProduct.id}/split-stock`, {
      locationId: splitForm.locationId || locations[0]?.id,
      targetProductId: splitForm.targetProductId,
      sourceQtyUsed: Number(splitForm.sourceQtyUsed),
      targetQtyProduced: Number(splitForm.targetQtyProduced),
      notes: splitForm.notes || null,
    });
    setSplitModalProduct(null);
    await onRefresh();
    await loadSubmodules();
    if (selectedProductId) await loadProductOverview(selectedProductId);
  };

  const openGoodsInWizard = (order: RestockRow) => {
    setGoodsInOrder(order);
    setGoodsInLines(
      order.items.map((it) => {
        const remaining = Math.max(0, Number(it.ordered_qty) - Number(it.received_qty || 0));
        return {
          restockItemId: it.id,
          productName: it.product_name,
          orderedQty: Number(it.ordered_qty),
          alreadyReceived: Number(it.received_qty || 0),
          receivedQty: String(remaining),
          rejectedQty: '0',
          cancelledQty: '0',
          batchNumber: it.batch_number || `BATCH-${Math.floor(100 + Math.random() * 900)}`,
          expiryDate: it.expiry_date || new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
          unitCost: String(it.unit_cost),
          updateCostPrice: true,
        };
      })
    );
  };

  const handleGoodsInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goodsInOrder || !liveConnected) return;
    await api.post(`/restock-orders/${goodsInOrder.id}/receive`, {
      markCompleted: true,
      receivedItems: goodsInLines.map((l) => ({
        restockItemId: l.restockItemId,
        receivedQty: Number(l.receivedQty || 0),
        rejectedQty: Number(l.rejectedQty || 0),
        cancelledQty: Number(l.cancelledQty || 0),
        batchNumber: l.batchNumber,
        expiryDate: l.expiryDate || null,
        unitCost: Number(l.unitCost || 0),
        updateCostPrice: l.updateCostPrice,
      })),
    });
    const prevId = goodsInOrder.id;
    setGoodsInOrder(null);
    await loadSubmodules();
    await onRefresh();
    if (selectedProductId) await loadProductOverview(selectedProductId);
    if (restockOverview?.order.id === prevId) await openRestockOverview(prevId);
  };

  const handleSignRx = async (rxId: string) => {
    if (!liveConnected) return;
    await api.post(`/prescriptions/${rxId}/sign-and-dispense`);
    await loadSubmodules();
    await onRefresh();
  };

  const filtered = products.filter((p) => {
    const matchQ = p.name.toLowerCase().includes(search.toLowerCase()) || p.sku.toLowerCase().includes(search.toLowerCase()) || (p.shortName || '').toLowerCase().includes(search.toLowerCase());
    if (!matchQ) return false;
    if (filters.status !== 'ALL' && p.status !== filters.status) return false;
    if (filters.productType !== 'ALL' && p.productType !== filters.productType) return false;
    if (filters.categoryId !== 'ALL' && (p.categoryId || '') !== filters.categoryId) return false;
    if (filters.supplierId !== 'ALL' && (p.defaultSupplierId || '') !== filters.supplierId) return false;
    if (filters.stockStatus === 'OUT' && p.qtyOnHand > 0) return false;
    if (filters.stockStatus === 'LOW' && (p.qtyOnHand <= 0 || p.qtyOnHand > p.reorderPoint)) return false;
    return true;
  });

  const pricingLabel = (m: string) => ({ FIXED: 'Dasar', TIERED: 'Bertingkat', MANUAL: 'Manual', CLIENT: 'Klien', LOCATION: 'Lokasi', QUANTITY: 'Kuantitas' }[m] || m);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Produk, Varian, Harga Multi-Aturan, Restock FEFO &amp; Resep</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Cakupan penuh Kreloses Produk: Varian Grup, Harga Lokasi/Grup Klien/Bertingkat, Pembaruan Massal, Bagikan/Split, &amp; Overview Suplier/Restock.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
          {([
            ['catalog', 'Daftar Produk', <Package className="h-3.5 w-3.5" />],
            ['categories', 'Kategori & Kurir', <FolderTree className="h-3.5 w-3.5" />],
            ['bundles', 'Bundel & Racik', <Boxes className="h-3.5 w-3.5" />],
            ['pricing', 'Harga Bertingkat', <Layers className="h-3.5 w-3.5" />],
            ['restock', 'Pengisian Stok', <Warehouse className="h-3.5 w-3.5" />],
            ['opname', 'Stock Opname', <Columns3 className="h-3.5 w-3.5" />],
            ['transfers', 'Transfer Cabang', <ArrowRightLeft className="h-3.5 w-3.5" />],
            ['batches', 'Batch & Expiry', <AlertTriangle className="h-3.5 w-3.5" />],
            ['ledger', 'Buku Besar Stok', <BookOpenCheck className="h-3.5 w-3.5" />],
            ['suppliers', 'Suplier', <Truck className="h-3.5 w-3.5" />],
            ['rx', 'Resep & Psikotropika', <FileSignature className="h-3.5 w-3.5" />],
            ['settings', 'Pengaturan', <Settings className="h-3.5 w-3.5" />],
          ] as Array<[ProdTab, string, React.ReactNode]>).map(([k, lbl, icon]) => (
            <button key={k} type="button" onClick={() => goProdTab(k)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold" style={tab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>
              {icon} {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* CATALOG LIST OR OVERVIEW */}
      {tab === 'catalog' && !selectedProduct && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex-1 min-w-[240px]">
              <KrelosesToolbar
                search={search}
                onSearchChange={setSearch}
                createLabel="Produk Baru"
                onCreate={openCreateProduct}
                onExportCsv={() => exportRowsToCsv('produk.csv', ['SKU', 'Nama', 'Kategori', 'Penetapan Harga', 'Harga Jual', 'Stok', 'Status'], filtered.map((p) => [p.sku, p.name, p.categoryName, pricingLabel(p.pricingMode), p.sellPrice, p.qtyAvailable, p.status]))}
              />
            </div>
            <div className="relative flex flex-wrap gap-2">
              {selectedIds.length > 0 && (
                <button type="button" onClick={() => setBulkModalOpen(true)} className="rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white">Pembaruan Massal ({selectedIds.length})</button>
              )}
              <button type="button" onClick={() => setShowFilter((v) => !v)} className="inline-flex items-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50" style={{ borderColor: 'var(--border-default)' }}><Filter className="h-3.5 w-3.5" /> Filter</button>
              <button type="button" onClick={() => setShowColConfig((v) => !v)} className="inline-flex items-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50" style={{ borderColor: 'var(--border-default)' }}><Columns3 className="h-3.5 w-3.5" /> Konfig</button>
              {showColConfig && (
                <div className="absolute right-0 top-11 z-30 w-52 rounded-xl border bg-white p-3 text-xs shadow-lg space-y-1.5" style={{ borderColor: 'var(--border-default)' }}>
                  <div className="font-bold text-slate-700">Kolom Tabel Produk</div>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={visibleCols.catSupplier} onChange={(e) => setVisibleCols({ ...visibleCols, catSupplier: e.target.checked })} /> Kategori &amp; Suplier</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={visibleCols.pricing} onChange={(e) => setVisibleCols({ ...visibleCols, pricing: e.target.checked })} /> Penetapan Harga</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={visibleCols.sellPrice} onChange={(e) => setVisibleCols({ ...visibleCols, sellPrice: e.target.checked })} /> Harga Jual</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={visibleCols.costPrice} onChange={(e) => setVisibleCols({ ...visibleCols, costPrice: e.target.checked })} /> HPP</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={visibleCols.stock} onChange={(e) => setVisibleCols({ ...visibleCols, stock: e.target.checked })} /> Stok Tersedia</label>
                </div>
              )}
            </div>
          </div>

          {showFilter && (
            <div className="grid grid-cols-2 gap-3 rounded-2xl border bg-white p-4 text-xs md:grid-cols-6" style={{ borderColor: 'var(--border-default)' }}>
              <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="rounded-xl border px-3 py-2"><option value="ALL">Status: Semua</option><option value="ACTIVE">Aktif</option><option value="INACTIVE">Nonaktif</option></select>
              <select value={filters.productType} onChange={(e) => setFilters({ ...filters, productType: e.target.value })} className="rounded-xl border px-3 py-2"><option value="ALL">Tipe: Semua</option><option value="STANDARD">Standar</option><option value="GROUP">Grup</option></select>
              <select value={filters.categoryId} onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })} className="rounded-xl border px-3 py-2"><option value="ALL">Kategori: Semua</option>{prodCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <select value={filters.supplierId} onChange={(e) => setFilters({ ...filters, supplierId: e.target.value })} className="rounded-xl border px-3 py-2"><option value="ALL">Suplier: Semua</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              <select value={filters.stockStatus} onChange={(e) => setFilters({ ...filters, stockStatus: e.target.value })} className="rounded-xl border px-3 py-2"><option value="ALL">Stok: Semua</option><option value="LOW">Stok Rendah</option><option value="OUT">Habis (0)</option></select>
              <button type="button" onClick={() => setFilters({ status: 'ALL', productType: 'ALL', categoryId: 'ALL', supplierId: 'ALL', stockStatus: 'ALL' })} className="rounded-xl border px-3 py-2 font-semibold text-slate-600 hover:bg-slate-50">Reset</button>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
                <tr>
                  <th className="w-8 px-3 py-3"><input type="checkbox" checked={filtered.length > 0 && selectedIds.length === filtered.length} onChange={(e) => setSelectedIds(e.target.checked ? filtered.map((p) => p.id) : [])} /></th>
                  <th className="px-4 py-3">Produk &amp; SKU</th>
                  {visibleCols.catSupplier && <th className="px-4 py-3">Kategori &amp; Suplier</th>}
                  {visibleCols.pricing && <th className="px-4 py-3">Penetapan Harga</th>}
                  {visibleCols.sellPrice && <th className="px-4 py-3 text-right">Harga Jual</th>}
                  {visibleCols.costPrice && <th className="px-4 py-3">HPP</th>}
                  {visibleCols.stock && <th className="px-4 py-3 text-right">Stok</th>}
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {filtered.map((prod) => (
                  <tr key={prod.id} className="hover:bg-slate-50">
                    <td className="px-3 py-3"><input type="checkbox" checked={selectedIds.includes(prod.id)} onChange={(e) => setSelectedIds(e.target.checked ? [...selectedIds, prod.id] : selectedIds.filter((id) => id !== prod.id))} /></td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => openProductOverview(prod.id, 'overview')} className="text-left font-semibold text-teal-700 hover:underline">{prod.name}</button>
                        {prod.productType === 'GROUP' && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">GRUP</span>}
                        {prod.isPsychotropic && <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700"><ShieldAlert className="h-3 w-3" /> Psikotropika</span>}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">SKU: {prod.sku}{prod.shortName ? ` • ${prod.shortName}` : ''}</div>
                    </td>
                    {visibleCols.catSupplier && <td className="px-4 py-3 text-xs text-slate-600">{prod.categoryName}{prod.supplierName ? ` • ${prod.supplierName}` : ''}</td>}
                    {visibleCols.pricing && <td className="px-4 py-3 text-xs"><span className={`rounded-full px-2 py-0.5 font-semibold ${prod.hasVolumePricing ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{pricingLabel(prod.pricingMode)}</span></td>}
                    {visibleCols.sellPrice && <td className="px-4 py-3 text-right tabular-nums text-xs font-semibold">Rp {prod.sellPrice.toLocaleString('id-ID')}</td>}
                    {visibleCols.costPrice && <td className="px-4 py-3"><MaskedCostCell productId={prod.id} initialCostPrice={prod.costPrice} costMasked={prod.costMasked} /></td>}
                    {visibleCols.stock && <td className="px-4 py-3 text-right tabular-nums text-xs font-bold">{prod.qtyAvailable} {prod.unitName}</td>}
                    <td className="px-4 py-3"><StatusPill status={prod.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button type="button" onClick={() => openEditProduct(prod)} className="rounded-lg border p-1.5 text-slate-600 hover:bg-slate-100" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => void onDelete(prod.id)} className="rounded-lg border p-1.5 text-rose-600 hover:bg-rose-50" title="Hapus"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PRODUCT OVERVIEW WORKSPACE (+ Split, Varian Anak, Galeri, Aturan Harga Multi-Mode) */}
      {tab === 'catalog' && selectedProduct && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => { setSelectedProductId(null); setHashRoute('/Product/List'); }} className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><ArrowLeft className="h-3.5 w-3.5" /> Daftar Produk</button>
              <div>
                <h2 className="text-lg font-bold">{selectedProduct.name}</h2>
                <div className="text-xs text-slate-500">SKU: {selectedProduct.sku} • {selectedProduct.categoryName}{selectedProduct.supplierName ? ` • Suplier: ${selectedProduct.supplierName}` : ''} • URL: <span className="font-mono text-teal-700">#/Product/Overview/{encodeRouteId(selectedProduct.id)}</span></div>
              </div>
              <StatusPill status={selectedProduct.status} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setSplitForm({ locationId: locations[0]?.id ?? '', targetProductId: products.find((p) => p.id !== selectedProduct.id)?.id ?? '', sourceQtyUsed: '1', targetQtyProduced: '10', notes: '' }); setSplitModalProduct(selectedProduct); }} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Split className="h-3.5 w-3.5" /> Bagikan (Split)</button>
              <button type="button" onClick={() => { setStockError(null); setStockForm({ locationId: locations[0]?.id ?? '', targetLocationId: locations[1]?.id ?? '', qtyDelta: '5', usageUnit: selectedProduct.unitName, batchNumber: '', unitCost: String(selectedProduct.costPrice ?? ''), notes: '' }); setStockModal({ mode: 'ADJUST', product: selectedProduct }); }} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><SlidersHorizontal className="h-3.5 w-3.5" /> Sesuaikan Stok</button>
              <button type="button" onClick={() => { setStockError(null); setStockForm({ locationId: locations[0]?.id ?? '', targetLocationId: locations[1]?.id ?? locations[0]?.id ?? '', qtyDelta: '1', usageUnit: selectedProduct.unitName, batchNumber: '', unitCost: '', notes: '' }); setStockModal({ mode: 'TRANSFER', product: selectedProduct }); }} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><ArrowRightLeft className="h-3.5 w-3.5" /> Transfer</button>
              <button type="button" onClick={() => openEditProduct(selectedProduct)} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"><Pencil className="h-3.5 w-3.5" /> Edit</button>
            </div>
          </div>

          <div className="inline-flex flex-wrap rounded-xl border bg-white p-1" style={{ borderColor: 'var(--border-default)' }}>
            {([['overview', 'Gambaran'], ['notes', 'Catatan'], ['lots', 'Lot (Batch)'], ['ledger', 'Ledger'], ['history', 'Histori']] as Array<[OverviewTab, string]>).map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => openProductOverview(selectedProduct.id, k)} className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={overviewTab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>{lbl}</button>
            ))}
          </div>

          {overviewTab === 'overview' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border bg-white p-5 space-y-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
                <h3 className="font-bold text-sm text-slate-900">Keterangan &amp; Penetapan Harga</h3>
                <div className="grid grid-cols-2 gap-y-2">
                  <span className="text-slate-500">Tipe Produk</span><span className="font-semibold">{selectedProduct.productType === 'GROUP' ? 'Grup Varian' : 'Standar'}</span>
                  <span className="text-slate-500">Penetapan Harga</span><span className="font-semibold">{pricingLabel(selectedProduct.pricingMode)}</span>
                  <span className="text-slate-500">Harga Jual</span><span className="font-bold text-teal-800">Rp {selectedProduct.sellPrice.toLocaleString('id-ID')}</span>
                  <span className="text-slate-500">Harga Pasar</span><span>{selectedProduct.marketPrice ? `Rp ${selectedProduct.marketPrice.toLocaleString('id-ID')}` : '-'}</span>
                  <span className="text-slate-500">Mode Resep</span><span>{selectedProduct.prescriptionMode || 'NONE'}{selectedProduct.isPsychotropic ? ' (Psikotropika)' : ''}</span>
                  <span className="text-slate-500">Pengingat Booking</span><span>{selectedProduct.createBookingReminder ? `${selectedProduct.reminderDays ?? 30} hari` : 'Tidak aktif'}</span>
                </div>

                {overviewData && overviewData.volumeRules.length > 0 && (
                  <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                    <div className="font-bold text-amber-900">Harga Bertingkat Aktif ({overviewData.volumeRules[0].name})</div>
                    <table className="w-full text-left text-xs">
                      <thead><tr className="text-amber-800"><th>Min</th><th>Maks</th><th>Diskon</th><th className="text-right">Harga Net</th></tr></thead>
                      <tbody>{overviewData.volumeRules[0].tiers.map((t) => <tr key={t.id}><td>{t.minQty}</td><td>{t.maxQty || '∞'}</td><td>{t.discountPercent != null ? `${t.discountPercent}%` : '-'}</td><td className="text-right font-semibold">Rp {t.computedUnitPrice.toLocaleString('id-ID')}</td></tr>)}</tbody>
                    </table>
                  </div>
                )}

                {/* Aturan Harga Khusus (Lokasi / Grup Klien / Kuantitas) */}
                <div className="border-t pt-3 space-y-2">
                  <div className="font-bold text-slate-800">Aturan Harga Lokasi / Klien / Kuantitas</div>
                  {(overviewData?.priceRules ?? []).map((pr) => (
                    <div key={pr.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                      <span><strong>{pr.rule_kind}</strong>: {pr.location_name || pr.customer_group_name || `Min Qty ${pr.min_qty}`}</span>
                      <div className="flex items-center gap-2"><span className="font-bold text-teal-800">Rp {Number(pr.price).toLocaleString('id-ID')}</span><button type="button" onClick={async () => { await api.delete(`/products/${selectedProduct.id}/price-rules/${pr.id}`); await loadProductOverview(selectedProduct.id); }} className="text-rose-600">&times;</button></div>
                    </div>
                  ))}
                  <form onSubmit={async (e) => { e.preventDefault(); await api.post(`/products/${selectedProduct.id}/price-rules`, { ruleKind: priceRuleForm.ruleKind, locationId: priceRuleForm.ruleKind === 'LOCATION' ? (priceRuleForm.locationId || locations[0]?.id) : null, customerGroupId: priceRuleForm.ruleKind === 'CLIENT_GROUP' ? (priceRuleForm.customerGroupId || customerGroups[0]?.id) : null, minQty: priceRuleForm.ruleKind === 'QUANTITY' ? Number(priceRuleForm.minQty) : null, price: Number(priceRuleForm.price) }); await loadProductOverview(selectedProduct.id); }} className="grid grid-cols-1 gap-1.5 sm:grid-cols-12">
                    <select value={priceRuleForm.ruleKind} onChange={(e) => setPriceRuleForm({ ...priceRuleForm, ruleKind: e.target.value as typeof priceRuleForm.ruleKind })} className="rounded-lg border px-2 py-1 sm:col-span-4"><option value="LOCATION">Lokasi</option><option value="CLIENT_GROUP">Grup Klien</option><option value="QUANTITY">Kuantitas</option></select>
                    {priceRuleForm.ruleKind === 'LOCATION' && <select value={priceRuleForm.locationId} onChange={(e) => setPriceRuleForm({ ...priceRuleForm, locationId: e.target.value })} className="rounded-lg border px-2 py-1 sm:col-span-4">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}
                    {priceRuleForm.ruleKind === 'CLIENT_GROUP' && <select value={priceRuleForm.customerGroupId || customerGroups[0]?.id || ''} onChange={(e) => setPriceRuleForm({ ...priceRuleForm, customerGroupId: e.target.value })} className="rounded-lg border px-2 py-1 sm:col-span-4">{customerGroups.map((cg) => <option key={cg.id} value={cg.id}>{cg.name}</option>)}</select>}
                    {priceRuleForm.ruleKind === 'QUANTITY' && <input type="number" min={1} placeholder="Min" value={priceRuleForm.minQty} onChange={(e) => setPriceRuleForm({ ...priceRuleForm, minQty: e.target.value })} className="rounded-lg border px-2 py-1 sm:col-span-4" />}
                    <input type="number" min={0} value={priceRuleForm.price} onChange={(e) => setPriceRuleForm({ ...priceRuleForm, price: e.target.value })} className="rounded-lg border px-2 py-1 sm:col-span-2" />
                    <button type="submit" className="rounded-lg bg-teal-700 py-1 font-semibold text-white sm:col-span-2">+ Harga</button>
                  </form>
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-5 space-y-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
                <h3 className="font-bold text-sm text-slate-900">Inventaris, Galeri Foto &amp; Varian</h3>
                <table className="w-full text-left">
                  <thead><tr className="border-b text-slate-500"><th className="py-1.5">Lokasi</th><th className="py-1.5 text-right">Persediaan</th><th className="py-1.5 text-right">Dipesan</th></tr></thead>
                  <tbody>
                    {(overviewData?.locationStocks ?? []).map((ls) => <tr key={ls.id} className="border-b last:border-0"><td className="py-1.5 font-medium">{ls.location_name}</td><td className="py-1.5 text-right font-bold">{ls.qty_on_hand}</td><td className="py-1.5 text-right">{ls.qty_reserved}</td></tr>)}
                    {(!overviewData || overviewData.locationStocks.length === 0) && <tr><td colSpan={3} className="py-3 text-slate-400">Belum ada stok lokasi tercatat.</td></tr>}
                  </tbody>
                </table>

                {overviewData && overviewData.childVariants.length > 0 && (
                  <div className="border-t pt-3 space-y-1.5">
                    <div className="font-bold text-indigo-800">Varian Anak ({overviewData.childVariants.length})</div>
                    {overviewData.childVariants.map((cv) => (
                      <div key={cv.id} className="flex justify-between rounded bg-indigo-50/60 px-2.5 py-1"><span>{cv.name} ({cv.sku})</span><span className="font-semibold">Rp {Number(cv.sell_price).toLocaleString('id-ID')}</span></div>
                    ))}
                  </div>
                )}

                {selectedProduct.images && selectedProduct.images.length > 0 && (
                  <div className="border-t pt-3">
                    <div className="font-bold text-slate-700 mb-1.5 flex items-center gap-1"><ImageIcon className="h-3.5 w-3.5" /> Foto Produk</div>
                    <div className="flex flex-wrap gap-2">{selectedProduct.images.map((url, idx) => <img key={idx} src={url} alt={selectedProduct.name} className="h-16 w-16 rounded-lg border object-cover" />)}</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {overviewTab === 'notes' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-2xl border bg-white p-4 space-y-2 lg:col-span-2" style={{ borderColor: 'var(--border-default)' }}>
                <h3 className="font-bold text-sm flex items-center gap-1.5"><StickyNote className="h-4 w-4 text-teal-700" /> Catatan Produk</h3>
                {(overviewData?.notes ?? []).map((n) => (
                  <div key={n.id} className="rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
                    <div className="flex justify-between text-slate-500"><span>{n.category} • {n.author_name || 'Staf'}</span><span>{new Date(n.created_at).toLocaleString('id-ID')}</span></div>
                    <p className="mt-1 text-slate-800">{n.content}</p>
                  </div>
                ))}
              </div>
              <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; await api.post('/product-notes', { entityType: 'PRODUCT', entityId: selectedProduct.id, ...noteForm }); setNoteForm({ category: 'Umum', content: '' }); await loadProductOverview(selectedProduct.id); }} className="rounded-2xl border bg-white p-4 space-y-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
                <h3 className="font-bold text-sm">Tambah Catatan</h3>
                <input value={noteForm.category} onChange={(e) => setNoteForm({ ...noteForm, category: e.target.value })} placeholder="Kategori" className="w-full rounded-xl border px-3 py-2" />
                <textarea required rows={3} value={noteForm.content} onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })} placeholder="Isi catatan..." className="w-full rounded-xl border px-3 py-2" />
                <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">Simpan Catatan</button>
              </form>
            </div>
          )}

          {overviewTab === 'lots' && (
            <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-xs">
                <thead className="border-b uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">Nomor Batch</th><th className="px-4 py-3">Lokasi</th><th className="px-4 py-3">Kedaluwarsa</th><th className="px-4 py-3 text-right">Biaya Per Unit</th><th className="px-4 py-3 text-right">Saldo</th></tr></thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {(overviewData?.batches ?? []).map((b) => <tr key={b.id}><td className="px-4 py-2.5 font-mono font-bold text-teal-700">{b.batch_number}</td><td className="px-4 py-2.5">{b.location_name}</td><td className="px-4 py-2.5">{b.expiry_date || '-'}</td><td className="px-4 py-2.5 text-right tabular-nums">Rp {Number(b.unit_cost).toLocaleString('id-ID')}</td><td className="px-4 py-2.5 text-right font-bold">{b.qty_remaining}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}

          {overviewTab === 'ledger' && (
            <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-xs">
                <thead className="border-b uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3">Lokasi &amp; Batch</th><th className="px-4 py-3">Transaksi</th><th className="px-4 py-3">Catatan</th><th className="px-4 py-3 text-right">Jumlah</th><th className="px-4 py-3 text-right">Saldo</th></tr></thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {(overviewData?.ledger ?? []).map((l) => <tr key={l.id}><td className="px-4 py-2.5 text-slate-500">{new Date(l.created_at).toLocaleString('id-ID')}</td><td className="px-4 py-2.5">{l.location_name}{l.batch_number ? ` • ${l.batch_number}` : ''}</td><td className="px-4 py-2.5 font-semibold">{l.movement_type}</td><td className="px-4 py-2.5 text-slate-600">{l.notes || '-'}</td><td className={`px-4 py-2.5 text-right font-bold ${Number(l.qty_delta) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{Number(l.qty_delta) > 0 ? `+${l.qty_delta}` : l.qty_delta}</td><td className="px-4 py-2.5 text-right font-bold">{l.qty_after}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}

          {overviewTab === 'history' && (
            <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-xs">
                <thead className="border-b uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3">Staf</th><th className="px-4 py-3">Aktivitas</th><th className="px-4 py-3 text-right">Detail</th></tr></thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {(overviewData?.history ?? []).map((h) => <tr key={h.id}><td className="px-4 py-2.5 text-slate-500">{new Date(h.createdAt).toLocaleString('id-ID')}</td><td className="px-4 py-2.5 font-medium">{h.actorName}</td><td className="px-4 py-2.5"><span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700"><History className="h-3 w-3" /> {h.action}</span></td><td className="px-4 py-2.5 text-right"><button type="button" onClick={() => setDiffHistory(h)} className="font-semibold text-teal-700 hover:underline">Detail Perubahan</button></td></tr>)}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CATEGORIES & DELIVERY PARTNERS */}
      {tab === 'categories' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border bg-white p-5 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Pohon Kategori Produk</h2>
            <div className="space-y-2 text-xs">
              {prodCategories.filter((c) => !c.parentId).map((root) => (
                <div key={root.id} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-default)' }}>
                  <div className="flex items-center justify-between font-bold text-teal-800"><span>{root.name}</span><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/product-categories/${root.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></div>
                  <div className="mt-1.5 space-y-1 pl-4">{prodCategories.filter((ch) => ch.parentId === root.id).map((child) => <div key={child.id} className="flex items-center justify-between text-slate-700"><span>↳ {child.name}</span><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/product-categories/${child.id}`); await loadSubmodules(); } }} className="rounded p-0.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3 w-3" /></button></div>)}</div>
                </div>
              ))}
            </div>
            <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/product-categories', { name: prodCatForm.name, parentId: prodCatForm.parentId || null }); await loadSubmodules(); setProdCatForm({ name: '', parentId: '' }); } }} className="space-y-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
              <input required placeholder="Nama Kategori Produk *" value={prodCatForm.name} onChange={(e) => setProdCatForm({ ...prodCatForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <select value={prodCatForm.parentId} onChange={(e) => setProdCatForm({ ...prodCatForm, parentId: e.target.value })} className="w-full rounded-xl border px-3 py-2"><option value="">-- Kategori Root --</option>{prodCategories.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>Induk: {c.name}</option>)}</select>
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">Simpan Kategori Produk</button>
            </form>
          </div>
          <div className="rounded-2xl border bg-white p-5 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Mitra Pengiriman (Delivery Partners)</h2>
            <div className="space-y-2 text-xs">
              {deliveryAgents.map((ag) => (
                <div key={ag.id} className="flex items-center justify-between rounded-xl border p-3" style={{ borderColor: 'var(--border-default)' }}>
                  <div><div className="font-bold text-slate-900">{ag.name}</div><div className="text-slate-500">{ag.contactPhone || '-'}{ag.trackingUrlTpl ? ` • ${ag.trackingUrlTpl}` : ''}</div></div>
                  <button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/delivery-agents/${ag.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
            <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/delivery-agents', agentForm); await loadSubmodules(); setAgentForm({ name: '', contactPhone: '', trackingUrlTpl: '' }); } }} className="space-y-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
              <input required placeholder="Nama Kurir / Ekspedisi" value={agentForm.name} onChange={(e) => setAgentForm({ ...agentForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <input placeholder="No. Telepon" value={agentForm.contactPhone} onChange={(e) => setAgentForm({ ...agentForm, contactPhone: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <input placeholder="URL Tracking Template" value={agentForm.trackingUrlTpl} onChange={(e) => setAgentForm({ ...agentForm, trackingUrlTpl: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
              <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">Tambah Mitra Pengiriman</button>
            </form>
          </div>
        </div>
      )}

      {/* BUNDLES */}
      {tab === 'bundles' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-7" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">Nama Bundel</th><th className="px-4 py-3">Tipe &amp; Item</th><th className="px-4 py-3 text-right">Harga</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {bundles.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-semibold">{b.name}</td>
                    <td className="px-4 py-3 text-xs"><div>{b.bundleType}</div><div className="text-slate-500">{b.items.map((it) => `${it.product_name || it.service_name} (x${it.quantity})`).join(', ')}</div></td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs font-semibold"><div>Rp {b.bundlePrice.toLocaleString('id-ID')}</div>{(b.additionalPriceGroups ?? []).length > 0 && <div className="text-[10px] font-normal text-indigo-700">+{(b.additionalPriceGroups ?? []).length} kelompok harga</div>}</td>
                    <td className="px-4 py-3"><StatusPill status={b.status} /></td>
                    <td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button type="button" onClick={() => { setEditingBundleId(b.id); setBundleForm({ name: b.name, bundleType: b.bundleType, categoryId: b.categoryId || '', locationId: b.locationId || locations[0]?.id || '', bundlePrice: b.bundlePrice, additionalPriceGroups: (b.additionalPriceGroups ?? []).map((g) => ({ groupName: g.groupName || '', customerGroupId: g.customerGroupId || '', locationId: g.locationId || '', minQty: Number(g.minQty || 1), price: Number(g.price || 0) })), status: (b.status as 'DRAFT' | 'ACTIVE' | 'INACTIVE') || 'ACTIVE', items: b.items.map((it) => ({ itemKind: it.item_kind as 'PRODUCT', itemRefId: it.product_id || it.service_id || '', quantity: Number(it.quantity) })) }); }} className="rounded p-1 text-slate-600 hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" /></button><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/product-bundles/${b.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; const payload = { ...bundleForm, categoryId: bundleForm.categoryId || null, locationId: bundleForm.locationId || null, additionalPriceGroups: bundleForm.additionalPriceGroups.filter((g) => g.groupName.trim()).map((g) => ({ groupName: g.groupName.trim(), customerGroupId: g.customerGroupId || null, locationId: g.locationId || null, minQty: Number(g.minQty || 1), price: Number(g.price || 0) })), items: bundleForm.items.filter((i) => i.itemRefId) }; if (editingBundleId) await api.put(`/product-bundles/${editingBundleId}`, payload); else await api.post('/product-bundles', payload); setEditingBundleId(null); setBundleForm({ name: '', bundleType: 'REGULAR', categoryId: '', locationId: locations[0]?.id ?? '', bundlePrice: 120000, additionalPriceGroups: [], status: 'ACTIVE', items: [{ itemKind: 'PRODUCT', itemRefId: products[0]?.id ?? '', quantity: 1 }] }); await loadSubmodules(); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-5 text-xs" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex items-center justify-between"><h2 className="font-bold text-sm">{editingBundleId ? 'Edit Bundel' : 'Buat Bundel / Obat Racik'}</h2>{editingBundleId && <button type="button" onClick={() => setEditingBundleId(null)} className="text-slate-500 underline">Batal</button>}</div>
            <input required placeholder="Nama Bundel *" value={bundleForm.name} onChange={(e) => setBundleForm({ ...bundleForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select disabled={!!editingBundleId} value={bundleForm.bundleType} onChange={(e) => setBundleForm({ ...bundleForm, bundleType: e.target.value })} className="rounded-xl border px-3 py-2 disabled:bg-slate-100"><option value="REGULAR">Bundel Reguler</option><option value="COMPOUND_MED">Obat Racik</option><option value="SERVICE_BUNDLE">Bundel Servis</option></select>
              <select value={bundleForm.status} onChange={(e) => setBundleForm({ ...bundleForm, status: e.target.value as 'DRAFT' | 'ACTIVE' | 'INACTIVE' })} className="rounded-xl border px-3 py-2"><option value="ACTIVE">Aktif</option><option value="DRAFT">Draf</option><option value="INACTIVE">Nonaktif</option></select>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select value={bundleForm.locationId} onChange={(e) => setBundleForm({ ...bundleForm, locationId: e.target.value })} className="rounded-xl border px-3 py-2"><option value="">-- Semua Lokasi --</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
              <input type="number" min={0} placeholder="Harga Bundel" value={bundleForm.bundlePrice} onChange={(e) => setBundleForm({ ...bundleForm, bundlePrice: Number(e.target.value) })} className="rounded-xl border px-3 py-2" />
            </div>
            <div className="space-y-2 border-t pt-2">
              <div className="flex items-center justify-between font-semibold"><span>Item Bundel</span><button type="button" onClick={() => setBundleForm({ ...bundleForm, items: [...bundleForm.items, { itemKind: 'PRODUCT', itemRefId: products[0]?.id ?? '', quantity: 1 }] })} className="inline-flex items-center gap-1 text-teal-700"><Plus className="h-3 w-3" /> Tambah</button></div>
              {bundleForm.items.map((it, idx) => <div key={idx} className="flex gap-2"><select value={it.itemRefId} onChange={(e) => { const next = [...bundleForm.items]; next[idx].itemRefId = e.target.value; setBundleForm({ ...bundleForm, items: next }); }} className="flex-1 rounded-xl border px-2 py-1.5">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><input type="number" min={1} value={it.quantity} onChange={(e) => { const next = [...bundleForm.items]; next[idx].quantity = Number(e.target.value); setBundleForm({ ...bundleForm, items: next }); }} className="w-16 rounded-xl border px-2 py-1.5" /></div>)}
            </div>
            <div className="space-y-2 border-t pt-2">
              <div className="flex items-center justify-between font-semibold"><span>Kelompok Harga Tambahan</span><button type="button" onClick={() => setBundleForm({ ...bundleForm, additionalPriceGroups: [...bundleForm.additionalPriceGroups, { groupName: `Grup ${bundleForm.additionalPriceGroups.length + 1}`, customerGroupId: '', locationId: '', minQty: 2, price: Math.round(bundleForm.bundlePrice * 0.9) }] })} className="inline-flex items-center gap-1 text-indigo-700"><Plus className="h-3 w-3" /> + Kelompok</button></div>
              {bundleForm.additionalPriceGroups.map((grp, idx) => (
                <div key={idx} className="rounded-xl border bg-slate-50/70 p-2 space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    <input placeholder="Nama Kelompok *" value={grp.groupName} onChange={(e) => { const n = [...bundleForm.additionalPriceGroups]; n[idx].groupName = e.target.value; setBundleForm({ ...bundleForm, additionalPriceGroups: n }); }} className="min-w-[120px] flex-1 rounded-lg border bg-white px-2 py-1" />
                    <input type="number" min={1} placeholder="Min Qty" value={grp.minQty} onChange={(e) => { const n = [...bundleForm.additionalPriceGroups]; n[idx].minQty = Number(e.target.value); setBundleForm({ ...bundleForm, additionalPriceGroups: n }); }} className="w-16 rounded-lg border bg-white px-2 py-1" />
                    <input type="number" min={0} placeholder="Harga" value={grp.price} onChange={(e) => { const n = [...bundleForm.additionalPriceGroups]; n[idx].price = Number(e.target.value); setBundleForm({ ...bundleForm, additionalPriceGroups: n }); }} className="w-24 rounded-lg border bg-white px-2 py-1" />
                    <button type="button" onClick={() => setBundleForm({ ...bundleForm, additionalPriceGroups: bundleForm.additionalPriceGroups.filter((_, i) => i !== idx) })} className="text-rose-600 px-1"><X className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <select value={grp.customerGroupId} onChange={(e) => { const n = [...bundleForm.additionalPriceGroups]; n[idx].customerGroupId = e.target.value; setBundleForm({ ...bundleForm, additionalPriceGroups: n }); }} className="rounded-lg border bg-white px-2 py-1"><option value="">Semua Grup Klien</option>{customerGroups.map((cg) => <option key={cg.id} value={cg.id}>{cg.name}</option>)}</select>
                    <select value={grp.locationId} onChange={(e) => { const n = [...bundleForm.additionalPriceGroups]; n[idx].locationId = e.target.value; setBundleForm({ ...bundleForm, additionalPriceGroups: n }); }} className="rounded-lg border bg-white px-2 py-1"><option value="">Semua Lokasi</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                  </div>
                </div>
              ))}
            </div>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">{editingBundleId ? 'Simpan Perubahan Bundel' : 'Simpan Bundel'}</button>
          </form>
        </div>
      )}

      {/* VOLUME PRICING */}
      {tab === 'pricing' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-7" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">Aturan</th><th className="px-4 py-3">Produk</th><th className="px-4 py-3">Rentang Kuantitas</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {volumeRules.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-3 font-semibold">{v.name}</td>
                    <td className="px-4 py-3 text-xs">{v.productName}</td>
                    <td className="px-4 py-3 tabular-nums text-xs space-y-0.5">{v.tiers.map((t, i) => <div key={i}>{t.min_qty}–{t.max_qty || '∞'}: {t.discount_percent ? `${t.discount_percent}% diskon` : `Rp ${Number(t.unit_price).toLocaleString('id-ID')}`}</div>)}</td>
                    <td className="px-4 py-3"><StatusPill status={v.status} /></td>
                    <td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button type="button" onClick={() => { setEditingVolumeId(v.id); setVolForm({ name: v.name, productIds: v.productIds || [], applyToAllProducts: v.applyToAllProducts, roundingMode: v.roundingMode || 'NONE', status: (v.status as 'ACTIVE' | 'INACTIVE') || 'ACTIVE', tiers: v.tiers.map((t) => ({ minQty: Number(t.min_qty), maxQty: Number(t.max_qty || 0), discountPercent: Number(t.discount_percent || 0), unitPrice: Number(t.unit_price || 0) })) }); }} className="rounded p-1 text-slate-600 hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" /></button><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/volume-pricing/${v.id}`); await loadSubmodules(); await onRefresh(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; const payload = { ...volForm, productIds: volForm.applyToAllProducts ? [] : volForm.productIds }; if (editingVolumeId) await api.put(`/volume-pricing/${editingVolumeId}`, payload); else await api.post('/volume-pricing', payload); setEditingVolumeId(null); await loadSubmodules(); await onRefresh(); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-5 text-xs" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex items-center justify-between"><h2 className="font-bold text-sm">{editingVolumeId ? 'Edit Harga Bertingkat' : 'Tambah Harga Bertingkat'}</h2>{editingVolumeId && <button type="button" onClick={() => setEditingVolumeId(null)} className="text-slate-500 underline">Batal</button>}</div>
            <input required placeholder="Nama Aturan *" value={volForm.name} onChange={(e) => setVolForm({ ...volForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <label className="inline-flex items-center gap-1.5 font-medium"><input type="checkbox" checked={volForm.applyToAllProducts} onChange={(e) => setVolForm({ ...volForm, applyToAllProducts: e.target.checked })} /> Berlaku untuk semua produk</label>
            {!volForm.applyToAllProducts && <select value={volForm.productIds[0] || ''} onChange={(e) => setVolForm({ ...volForm, productIds: e.target.value ? [e.target.value] : [] })} className="w-full rounded-xl border px-3 py-2">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
            <div className="space-y-1.5 border-t pt-2">
              <div className="flex justify-between font-semibold"><span>Rentang Kuantitas (Diskon %)</span><button type="button" onClick={() => setVolForm({ ...volForm, tiers: [...volForm.tiers, { minQty: 1, maxQty: 0, discountPercent: 5, unitPrice: 0 }] })} className="text-teal-700">+ Tier</button></div>
              {volForm.tiers.map((t, idx) => <div key={idx} className="grid grid-cols-3 gap-1.5"><input type="number" min={0} placeholder="Min" value={t.minQty} onChange={(e) => { const n = [...volForm.tiers]; n[idx].minQty = Number(e.target.value); setVolForm({ ...volForm, tiers: n }); }} className="rounded-lg border px-2 py-1" /><input type="number" min={0} placeholder="Maks (0=∞)" value={t.maxQty} onChange={(e) => { const n = [...volForm.tiers]; n[idx].maxQty = Number(e.target.value); setVolForm({ ...volForm, tiers: n }); }} className="rounded-lg border px-2 py-1" /><input type="number" min={0} max={100} placeholder="Diskon %" value={t.discountPercent} onChange={(e) => { const n = [...volForm.tiers]; n[idx].discountPercent = Number(e.target.value); setVolForm({ ...volForm, tiers: n }); }} className="rounded-lg border px-2 py-1" /></div>)}
            </div>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">{editingVolumeId ? 'Simpan Perubahan' : 'Simpan Harga Bertingkat'}</button>
          </form>
        </div>
      )}

      {/* RESTOCK LIST OR RESTOCK OVERVIEW WORKSPACE */}
      {tab === 'restock' && !restockOverview && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8 space-y-3 p-4" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-800">Daftar Order Pengisian Stok</div>
              <button type="button" onClick={() => void openRestockWizard()} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"><Plus className="h-3.5 w-3.5" /> Wizard Restock (Sisa Hari Stok &amp; Anggaran)</button>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">No. Restock</th><th className="px-4 py-3">Lokasi, Suplier &amp; Kurir</th><th className="px-4 py-3">Total Biaya</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Proses Stok</th></tr></thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {restocks.map((ro) => (
                  <tr key={ro.id}>
                    <td className="px-4 py-3 tabular-nums font-semibold text-teal-700"><button type="button" onClick={() => void openRestockOverview(ro.id)} className="hover:underline">{ro.restockNumber}</button><div className="text-[11px] font-normal text-slate-500">{ro.reasonType}</div></td>
                    <td className="px-4 py-3 text-xs">{ro.locationName} • {ro.supplierName}{ro.deliveryAgentName ? ` • ${ro.deliveryAgentName}` : ''}<div className="text-slate-500">{ro.items.map((it) => `${it.product_name} (${it.received_qty}/${it.ordered_qty})`).join(', ')}</div></td>
                    <td className="px-4 py-3 text-xs tabular-nums font-semibold">Rp {Number(ro.totalCost || 0).toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3"><StatusPill status={ro.status} /></td>
                    <td className="px-4 py-3 text-right space-x-1">
                      {ro.status === 'DRAFT' && liveConnected && <button type="button" onClick={async () => { await api.put(`/restock-orders/${ro.id}`, { status: 'ORDERED' }); await loadSubmodules(); }} className="rounded-lg border px-2 py-1 text-xs font-semibold text-teal-700">Kirim</button>}
                      {ro.status !== 'RECEIVED' && ro.status !== 'CANCELLED' && <button type="button" onClick={() => openGoodsInWizard(ro)} className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white">Proses Stok</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { await api.post('/restock-orders', { ...restockForm, locationId: restockForm.locationId || locations[0]?.id, supplierId: restockForm.supplierId || null, deliveryAgentId: restockForm.deliveryAgentId || null, productId: restockForm.productId || products[0]?.id }); await loadSubmodules(); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4 text-xs" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Buat Pengisian Stok</h2>
            <select value={restockForm.locationId || locations[0]?.id} onChange={(e) => setRestockForm({ ...restockForm, locationId: e.target.value })} className="w-full rounded-xl border px-3 py-2">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <select value={restockForm.supplierId} onChange={(e) => setRestockForm({ ...restockForm, supplierId: e.target.value })} className="w-full rounded-xl border px-3 py-2"><option value="">-- Pilih Suplier --</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <select value={restockForm.deliveryAgentId} onChange={(e) => setRestockForm({ ...restockForm, deliveryAgentId: e.target.value })} className="w-full rounded-xl border px-3 py-2"><option value="">-- Mitra Pengiriman --</option>{deliveryAgents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <input placeholder="No. Resi / Tracking (Opsional)" value={restockForm.trackingNumber} onChange={(e) => setRestockForm({ ...restockForm, trackingNumber: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            <select value={restockForm.productId || products[0]?.id} onChange={(e) => setRestockForm({ ...restockForm, productId: e.target.value })} className="w-full rounded-xl border px-3 py-2">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select value={restockForm.reasonType} onChange={(e) => setRestockForm({ ...restockForm, reasonType: e.target.value })} className="rounded-xl border px-3 py-2"><option value="SCHEDULED">Terjadwal</option><option value="UNEXPECTED_LOW_STOCK">Stok rendah tak terduga</option></select>
              <select value={restockForm.status} onChange={(e) => setRestockForm({ ...restockForm, status: e.target.value as 'DRAFT' | 'ORDERED' })} className="rounded-xl border px-3 py-2"><option value="ORDERED">Tertunda (Kirim)</option><option value="DRAFT">Simpan Draf</option></select>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input type="number" min={1} placeholder="Qty" value={restockForm.orderedQty} onChange={(e) => setRestockForm({ ...restockForm, orderedQty: Number(e.target.value) })} className="rounded-xl border px-3 py-2" />
              <input type="number" min={0} placeholder="Harga Beli" value={restockForm.unitCost} onChange={(e) => setRestockForm({ ...restockForm, unitCost: Number(e.target.value) })} className="rounded-xl border px-3 py-2" />
            </div>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">Simpan Order Restock</button>
          </form>
        </div>
      )}

      {tab === 'restock' && restockOverview && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => { setRestockOverview(null); setHashRoute('/Product/Restock'); }} className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold"><ArrowLeft className="h-3.5 w-3.5" /> Kembali</button>
              <div><h2 className="text-lg font-bold">{restockOverview.order.restock_number} ({restockOverview.order.reason_type})</h2><div className="text-xs text-slate-500">{restockOverview.order.location_name} • Suplier: {restockOverview.order.supplier_name || '-'} • Kurir: {restockOverview.order.delivery_agent_name || '-'} {restockOverview.order.tracking_number ? `(${restockOverview.order.tracking_number})` : ''} • URL: <span className="font-mono text-teal-700">#/Product/Restock/Overview/{encodeRouteId(restockOverview.order.id)}</span></div></div>
              <StatusPill status={restockOverview.order.status} />
            </div>
            {restockOverview.order.status !== 'RECEIVED' && restockOverview.order.status !== 'CANCELLED' && (
              <button type="button" onClick={() => { const ro = restocks.find((x) => x.id === restockOverview.order.id); if (ro) openGoodsInWizard(ro); }} className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">Proses Stok</button>
            )}
          </div>
          <div className="inline-flex flex-wrap rounded-xl border bg-white p-1 text-xs font-semibold">
            {([['overview', 'Gambaran'], ['notes', 'Catatan'], ['history', 'Histori']] as const).map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => { setRestockOverviewTab(k); const encodedId = encodeRouteId(restockOverview.order.id); setHashRoute(k === 'overview' ? `/Product/Restock/Overview/${encodedId}` : `/Product/Restock/Overview/${encodedId}?tab=${k}`); }} className="rounded-lg px-3 py-1.5" style={restockOverviewTab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFF' } : undefined}>{lbl}</button>
            ))}
          </div>
          {restockOverviewTab === 'overview' && (
            <div className="overflow-x-auto rounded-2xl border bg-white p-4" style={{ borderColor: 'var(--border-default)' }}>
              <table className="w-full text-left text-xs">
                <thead className="border-b text-slate-500"><tr><th className="py-2">Produk</th><th className="py-2 text-right">Dipesan</th><th className="py-2 text-right">Diterima</th><th className="py-2 text-right">Biaya/Unit</th><th className="py-2">Batch</th></tr></thead>
                <tbody className="divide-y">{restockOverview.items.map((it) => <tr key={it.id}><td className="py-2 font-semibold">{it.product_name}</td><td className="py-2 text-right">{it.ordered_qty}</td><td className="py-2 text-right font-bold text-emerald-700">{it.received_qty}</td><td className="py-2 text-right">Rp {Number(it.unit_cost).toLocaleString('id-ID')}</td><td className="py-2 font-mono">{it.batch_number || '-'}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {restockOverviewTab === 'notes' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 text-xs">
              <div className="rounded-2xl border bg-white p-4 space-y-2 lg:col-span-2">{restockOverview.notes.map((n) => <div key={n.id} className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-500">{n.author_name || 'Staf'} • {new Date(n.created_at).toLocaleString('id-ID')}</div><div className="mt-0.5 text-slate-800">{n.content}</div></div>)}</div>
              <form onSubmit={async (e) => { e.preventDefault(); await api.post('/product-notes', { entityType: 'RESTOCK', entityId: restockOverview.order.id, content: restockNoteText }); setRestockNoteText(''); await openRestockOverview(restockOverview.order.id); }} className="rounded-2xl border bg-white p-4 space-y-2"><textarea required rows={3} placeholder="Catatan pengisian stok..." value={restockNoteText} onChange={(e) => setRestockNoteText(e.target.value)} className="w-full rounded-xl border p-2.5" /><button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">Simpan Catatan</button></form>
            </div>
          )}
          {restockOverviewTab === 'history' && (
            <div className="rounded-2xl border bg-white p-4 text-xs space-y-2">{restockOverview.history.map((h) => <div key={h.id} className="flex justify-between border-b pb-1.5"><span><strong>{h.action}</strong> ({h.actorName})</span><span className="text-slate-500">{new Date(h.createdAt).toLocaleString('id-ID')}</span></div>)}</div>
          )}
        </div>
      )}

      {/* BATCHES & LEDGER */}
      {tab === 'batches' && (
        <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
          <table className="w-full text-left text-sm">
            <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">Batch</th><th className="px-4 py-3">Produk</th><th className="px-4 py-3">Lokasi</th><th className="px-4 py-3">Kedaluwarsa (FEFO)</th><th className="px-4 py-3 text-right">Biaya/Unit</th><th className="px-4 py-3 text-right">Sisa Qty</th></tr></thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>{batches.map((b) => <tr key={b.id}><td className="px-4 py-3 font-mono text-xs font-bold text-teal-700">{b.batch_number}</td><td className="px-4 py-3 font-semibold">{b.product_name}</td><td className="px-4 py-3 text-xs">{b.location_name}</td><td className="px-4 py-3 tabular-nums text-xs">{b.expiry_date || '-'}</td><td className="px-4 py-3 text-right text-xs tabular-nums">Rp {Number(b.unit_cost || 0).toLocaleString('id-ID')}</td><td className="px-4 py-3 text-right tabular-nums font-bold">{b.qty_remaining}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="overflow-x-auto rounded-2xl border bg-white" style={{ borderColor: 'var(--border-default)' }}>
          <table className="w-full text-left text-sm">
            <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">Waktu</th><th className="px-4 py-3">Produk</th><th className="px-4 py-3">Cabang &amp; Batch</th><th className="px-4 py-3">Jenis Mutasi</th><th className="px-4 py-3 text-right">Delta</th><th className="px-4 py-3 text-right">Saldo Akhir</th></tr></thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
              {ledger.map((lg) => (
                <tr key={lg.id}><td className="px-4 py-2.5 tabular-nums text-xs text-slate-500">{new Date(lg.created_at).toLocaleString('id-ID')}</td><td className="px-4 py-2.5 font-semibold">{lg.product_name} <span className="text-[11px] font-mono text-slate-400">({lg.sku})</span></td><td className="px-4 py-2.5 text-xs">{lg.location_name}{lg.batch_number ? ` • ${lg.batch_number}` : ''}</td><td className="px-4 py-2.5"><StatusPill status={Number(lg.qty_delta) >= 0 ? 'ACTIVE' : 'PENDING'} customLabel={lg.movement_type} /></td><td className={`px-4 py-2.5 text-right tabular-nums text-xs font-bold ${Number(lg.qty_delta) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{Number(lg.qty_delta) > 0 ? `+${lg.qty_delta}` : lg.qty_delta}</td><td className="px-4 py-2.5 text-right tabular-nums text-xs font-bold">{lg.qty_after}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SUPPLIERS LIST OR SUPPLIER OVERVIEW */}
      {tab === 'suppliers' && !selectedSupplier && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">Nama Suplier</th><th className="px-4 py-3">Kontak &amp; Alamat</th><th className="px-4 py-3">Telepon / Email</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-semibold"><button type="button" onClick={() => void openSupplierOverview(s)} className="text-teal-700 hover:underline text-left">{s.name}</button></td>
                    <td className="px-4 py-3 text-xs">{s.contact_person || '-'}{s.address ? ` • ${s.address}` : ''}</td>
                    <td className="px-4 py-3 text-xs">{s.phone || '-'}<div className="text-slate-500">{s.email || '-'}</div></td>
                    <td className="px-4 py-3"><StatusPill status={s.status || 'ACTIVE'} /></td>
                    <td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button type="button" onClick={() => { setEditingSupplierId(s.id); setSupForm({ name: s.name, contactPerson: s.contact_person || '', phone: s.phone || '', email: s.email || '', address: s.address || '', notes: s.notes || '', status: (s.status as 'ACTIVE' | 'INACTIVE') || 'ACTIVE' }); }} className="rounded p-1 text-slate-600 hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" /></button><button type="button" onClick={async () => { if (liveConnected) { await api.delete(`/suppliers/${s.id}`); await loadSubmodules(); } }} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; if (editingSupplierId) await api.put(`/suppliers/${editingSupplierId}`, supForm); else await api.post('/suppliers', supForm); setEditingSupplierId(null); setSupForm({ name: '', contactPerson: '', phone: '', email: '', address: '', notes: '', status: 'ACTIVE' }); await loadSubmodules(); }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4 text-xs" style={{ borderColor: 'var(--border-default)' }}>
            <div className="flex items-center justify-between"><h2 className="font-bold text-sm">{editingSupplierId ? 'Edit Suplier' : 'Tambah Suplier Baru'}</h2>{editingSupplierId && <button type="button" onClick={() => setEditingSupplierId(null)} className="text-slate-500 underline">Batal</button>}</div>
            <input required placeholder="Nama Suplier *" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input placeholder="Contact Person" value={supForm.contactPerson} onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            <input placeholder="Telepon" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            <input type="email" placeholder="Email" value={supForm.email} onChange={(e) => setSupForm({ ...supForm, email: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            <input placeholder="Alamat lengkap" value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            <select value={supForm.status} onChange={(e) => setSupForm({ ...supForm, status: e.target.value as 'ACTIVE' | 'INACTIVE' })} className="w-full rounded-xl border px-3 py-2"><option value="ACTIVE">Aktif</option><option value="INACTIVE">Nonaktif</option></select>
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">{editingSupplierId ? 'Perbarui Suplier' : 'Simpan Suplier'}</button>
          </form>
        </div>
      )}

      {tab === 'suppliers' && selectedSupplier && (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-2xl border bg-white p-4">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => { setSelectedSupplier(null); setHashRoute('/Product/Supplier'); }} className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold"><ArrowLeft className="h-3.5 w-3.5" /> Daftar Suplier</button>
              <div><h2 className="text-lg font-bold">{selectedSupplier.name}</h2><div className="text-xs text-slate-500">{selectedSupplier.phone || '-'} • {selectedSupplier.email || '-'} • {selectedSupplier.address || '-'} • URL: <span className="font-mono text-teal-700">#/Product/Supplier/Overview/{encodeRouteId(selectedSupplier.id)}</span></div></div>
            </div>
            <StatusPill status={selectedSupplier.status || 'ACTIVE'} />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 text-xs">
            <div className="rounded-2xl border bg-white p-4 space-y-2 lg:col-span-2"><h3 className="font-bold text-sm">Catatan Suplier</h3>{supplierNotes.map((n) => <div key={n.id} className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-500">{n.author_name || 'Staf'} • {new Date(n.created_at).toLocaleString('id-ID')}</div><div className="mt-0.5 text-slate-800">{n.content}</div></div>)}{supplierNotes.length === 0 && <div className="text-slate-400">Belum ada catatan untuk suplier ini.</div>}</div>
            <form onSubmit={async (e) => { e.preventDefault(); await api.post('/product-notes', { entityType: 'SUPPLIER', entityId: selectedSupplier.id, content: supNoteText }); setSupNoteText(''); await openSupplierOverview(selectedSupplier); }} className="rounded-2xl border bg-white p-4 space-y-2"><textarea required rows={3} placeholder="Catatan untuk suplier ini..." value={supNoteText} onChange={(e) => setSupNoteText(e.target.value)} className="w-full rounded-xl border p-2.5" /><button type="submit" className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white">Simpan Catatan</button></form>
          </div>
        </div>
      )}

      {/* PRESCRIPTIONS */}
      {tab === 'rx' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-8" style={{ borderColor: 'var(--border-default)' }}>
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}><tr><th className="px-4 py-3">No. Resep</th><th className="px-4 py-3">Pasien &amp; Pemilik</th><th className="px-4 py-3">Obat &amp; Dosis</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Tanda Tangan</th></tr></thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                {prescriptions.map((rx) => (
                  <tr key={rx.id}><td className="px-4 py-3 tabular-nums font-semibold text-teal-700">{rx.rxNumber}</td><td className="px-4 py-3 text-xs">{rx.patientName} ({rx.customerName})</td><td className="px-4 py-3 text-xs">{rx.items.map((i) => `${i.product_name} (${i.quantity}) — ${i.dosage_instruction}`).join(', ')}</td><td className="px-4 py-3"><StatusPill status={rx.status} /></td><td className="px-4 py-3 text-right"><div className="inline-flex items-center gap-1.5"><button type="button" onClick={() => setPrintRx(rx)} className="rounded-lg border px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Printer className="inline h-3 w-3 mr-1" /> Cetak</button>{rx.status === 'DRAFT' && <button type="button" onClick={() => void handleSignRx(rx.id)} className="rounded-lg bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white">Tanda Tangan</button>}</div></td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); if (liveConnected) { const c = customers.find((x) => x.id === (rxForm.customerId || customers[0]?.id)); await api.post('/prescriptions', { locationId: locations[0]?.id, customerId: c?.id, subAccountId: rxForm.subAccountId || c?.subAccounts[0]?.id, prescriberStaffId: staffList[0]?.id, productId: rxForm.productId || products[0]?.id, quantity: rxForm.quantity, dosageInstruction: rxForm.dosageInstruction }); await loadSubmodules(); } }} className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-4" style={{ borderColor: 'var(--border-default)' }}>
            <h2 className="font-bold text-sm">Terbitkan Resep Baru</h2>
            <select value={rxForm.customerId || customers[0]?.id} onChange={(e) => setRxForm({ ...rxForm, customerId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">{customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}</select>
            <select value={rxForm.productId || products[0]?.id} onChange={(e) => setRxForm({ ...rxForm, productId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <input type="number" min={1} value={rxForm.quantity} onChange={(e) => setRxForm({ ...rxForm, quantity: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input required placeholder="Aturan Pakai" value={rxForm.dosageInstruction} onChange={(e) => setRxForm({ ...rxForm, dosageInstruction: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white">Simpan Draf Resep</button>
          </form>
        </div>
      )}

      {/* JALUR 5: STOCK OPNAME SESSIONS */}
      {tab === 'opname' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              const loc = opnameForm.locationId || locations[0]?.id;
              if (!loc) return;
              const res = await api.post<{ id: string }>('/stock-opnames', { ...opnameForm, locationId: loc });
              await loadSubmodules();
              setActiveOpnameId(res.id);
            }}
            className="grid grid-cols-1 gap-3 rounded-2xl border bg-white p-5 sm:grid-cols-4 text-xs"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <select value={opnameForm.locationId || locations[0]?.id} onChange={(e) => setOpnameForm({ ...opnameForm, locationId: e.target.value })} className="rounded-xl border px-3 py-2">
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <input required placeholder="Judul Sesi Opname *" value={opnameForm.title} onChange={(e) => setOpnameForm({ ...opnameForm, title: e.target.value })} className="rounded-xl border px-3 py-2" />
            <input type="date" required value={opnameForm.scheduledDate} onChange={(e) => setOpnameForm({ ...opnameForm, scheduledDate: e.target.value })} className="rounded-xl border px-3 py-2" />
            <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800">+ Mulai Sesi Stock Opname</button>
          </form>

          <div className="space-y-4">
            {opnames.map((op) => {
              const isOpen = activeOpnameId === op.id || (!activeOpnameId && opnames[0]?.id === op.id);
              return (
                <div key={op.id} className="rounded-2xl border bg-white p-5 space-y-3" style={{ borderColor: 'var(--border-default)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-sm text-teal-800">{op.opnameNumber}</span>
                      <span className="ml-2 font-bold text-sm">{op.title}</span>
                      <span className="ml-2 text-xs text-slate-500">({op.locationName} • {op.scheduledDate})</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <StatusPill status={op.status === 'COMPLETED' ? 'ACTIVE' : 'PENDING'} customLabel={op.status} />
                      <button type="button" onClick={() => setActiveOpnameId(isOpen ? null : op.id)} className="rounded-lg border px-2.5 py-1 font-semibold">
                        {isOpen ? 'Tutup Rincian' : `Buka (${op.itemsCount} Item)`}
                      </button>
                      <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold"><Printer className="h-3 w-3" /> Berita Acara</button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="space-y-3">
                      <div className="overflow-x-auto rounded-xl border">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b bg-slate-50 uppercase text-slate-500">
                            <tr><th className="px-3 py-2">Produk</th><th className="px-3 py-2 text-right">Stok Sistem</th><th className="px-3 py-2 text-right">Hitung Fisik</th><th className="px-3 py-2 text-right">Selisih</th><th className="px-3 py-2">Alasan Selisih</th></tr>
                          </thead>
                          <tbody className="divide-y">
                            {op.items.map((it) => {
                              const draft = opnameEdits[`${op.id}_${it.productId}`];
                              const countedVal = draft ? draft.countedQty : String(it.countedQty ?? it.systemQty);
                              const variance = Number(countedVal || 0) - it.systemQty;
                              return (
                                <tr key={it.id}>
                                  <td className="px-3 py-2 font-semibold">{it.productName} <span className="font-mono text-[10px] text-slate-400">({it.sku})</span></td>
                                  <td className="px-3 py-2 text-right tabular-nums">{it.systemQty} {it.unitName}</td>
                                  <td className="px-3 py-2 text-right">
                                    {op.status === 'IN_PROGRESS' ? (
                                      <input
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        value={countedVal}
                                        onChange={(e) => setOpnameEdits((prev) => ({ ...prev, [`${op.id}_${it.productId}`]: { countedQty: e.target.value, reasonNotes: draft?.reasonNotes ?? (it.reasonNotes || '') } }))}
                                        className="w-24 rounded-lg border px-2 py-1 text-right tabular-nums"
                                      />
                                    ) : (
                                      <span className="tabular-nums font-bold">{it.countedQty}</span>
                                    )}
                                  </td>
                                  <td className={`px-3 py-2 text-right tabular-nums font-bold ${variance < 0 ? 'text-rose-700' : variance > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                                    {variance > 0 ? `+${variance}` : variance}
                                  </td>
                                  <td className="px-3 py-2">
                                    {op.status === 'IN_PROGRESS' ? (
                                      <input
                                        placeholder="Keterangan selisih..."
                                        value={draft ? draft.reasonNotes : (it.reasonNotes || '')}
                                        onChange={(e) => setOpnameEdits((prev) => ({ ...prev, [`${op.id}_${it.productId}`]: { countedQty: countedVal, reasonNotes: e.target.value } }))}
                                        className="w-full rounded-lg border px-2 py-1"
                                      />
                                    ) : (
                                      <span className="text-slate-600">{it.reasonNotes || '-'}</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {op.status === 'IN_PROGRESS' && (
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const payloadItems = op.items.map((it) => {
                                const draft = opnameEdits[`${op.id}_${it.productId}`];
                                return {
                                  productId: it.productId,
                                  countedQty: Number(draft ? draft.countedQty : (it.countedQty ?? it.systemQty)),
                                  reasonNotes: draft ? draft.reasonNotes : it.reasonNotes,
                                };
                              });
                              await api.put(`/stock-opnames/${op.id}/counts`, { items: payloadItems });
                              await loadSubmodules();
                            }}
                            className="rounded-xl border border-teal-700 px-4 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50"
                          >
                            Simpan Hitungan Fisik
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const payloadItems = op.items.map((it) => {
                                const draft = opnameEdits[`${op.id}_${it.productId}`];
                                return {
                                  productId: it.productId,
                                  countedQty: Number(draft ? draft.countedQty : (it.countedQty ?? it.systemQty)),
                                  reasonNotes: draft ? draft.reasonNotes : it.reasonNotes,
                                };
                              });
                              await api.put(`/stock-opnames/${op.id}/counts`, { items: payloadItems });
                              await api.postIdempotent(`/stock-opnames/${op.id}/finalize`);
                              await onRefresh();
                              await loadSubmodules();
                            }}
                            className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            Posting &amp; Sesuaikan Stok
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {opnames.length === 0 && <div className="rounded-2xl border border-dashed bg-white p-8 text-center text-xs text-slate-400">Belum ada sesi Stock Opname terjadwal.</div>}
          </div>
        </div>
      )}

      {/* JALUR 5: MULTI-STAGE INTER-BRANCH STOCK TRANSFERS */}
      {tab === 'transfers' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!liveConnected) return;
              const src = trfForm.sourceLocationId || locations[0]?.id;
              const dst = trfForm.targetLocationId || locations[1]?.id;
              const prd = trfForm.productId || products[0]?.id;
              if (!src || !dst || !prd || src === dst) return;
              await api.post('/stock-transfers', {
                sourceLocationId: src,
                targetLocationId: dst,
                notes: trfForm.notes || null,
                items: [{ productId: prd, requestedQty: Number(trfForm.requestedQty), batchNumber: trfForm.batchNumber || null }],
              });
              setTrfForm({ ...trfForm, notes: '', batchNumber: '' });
              await loadSubmodules();
            }}
            className="grid grid-cols-1 gap-3 rounded-2xl border bg-white p-5 sm:grid-cols-5 text-xs"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <select value={trfForm.sourceLocationId} onChange={(e) => setTrfForm({ ...trfForm, sourceLocationId: e.target.value })} className="rounded-xl border px-3 py-2">
              {locations.map((l) => <option key={l.id} value={l.id}>Asal: {l.name}</option>)}
            </select>
            <select value={trfForm.targetLocationId} onChange={(e) => setTrfForm({ ...trfForm, targetLocationId: e.target.value })} className="rounded-xl border px-3 py-2">
              {locations.map((l) => <option key={l.id} value={l.id}>Tujuan: {l.name}</option>)}
            </select>
            <select value={trfForm.productId || products[0]?.id} onChange={(e) => setTrfForm({ ...trfForm, productId: e.target.value })} className="rounded-xl border px-3 py-2">
              {products.filter((p) => p.productType !== 'GROUP').map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
            </select>
            <input type="number" min={1} required value={trfForm.requestedQty} onChange={(e) => setTrfForm({ ...trfForm, requestedQty: e.target.value })} placeholder="Qty Transfer" className="rounded-xl border px-3 py-2 tabular-nums" />
            <button type="submit" disabled={locations.length < 2} className="rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
              + Buat Request Transfer
            </button>
          </form>

          <div className="space-y-3">
            {transfers.map((tr) => (
              <div key={tr.id} className="rounded-2xl border bg-white p-5 flex flex-wrap items-center justify-between gap-3 text-xs" style={{ borderColor: 'var(--border-default)' }}>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-teal-800">{tr.transferNumber}</span>
                    <span className="font-bold text-sm">{tr.sourceLocationName} &rarr; {tr.targetLocationName}</span>
                    <StatusPill status={tr.status === 'RECEIVED' ? 'ACTIVE' : 'PENDING'} customLabel={tr.status} />
                  </div>
                  <div className="text-slate-600">
                    Item: {tr.items.map((it) => `${it.productName} (Req: ${it.requestedQty}, Kirim: ${it.shippedQty}, Terima: ${it.receivedQty} ${it.unitName})`).join(', ')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {tr.status === 'REQUESTED' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.postIdempotent(`/stock-transfers/${tr.id}/transition`, { action: 'SHIP' });
                          await onRefresh();
                          await loadSubmodules();
                        }}
                        className="rounded-xl bg-blue-700 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-800"
                      >
                        Kirim Barang (In-Transit)
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.postIdempotent(`/stock-transfers/${tr.id}/transition`, { action: 'REJECT' });
                          await loadSubmodules();
                        }}
                        className="rounded-xl border border-rose-600 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        Tolak
                      </button>
                    </>
                  )}
                  {tr.status === 'IN_TRANSIT' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.postIdempotent(`/stock-transfers/${tr.id}/transition`, { action: 'RECEIVE' });
                        await onRefresh();
                        await loadSubmodules();
                      }}
                      className="rounded-xl bg-emerald-700 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
                    >
                      Terima di Cabang Tujuan
                    </button>
                  )}
                </div>
              </div>
            ))}
            {transfers.length === 0 && <div className="rounded-2xl border border-dashed bg-white p-8 text-center text-xs text-slate-400">Belum ada permintaan transfer stok antar cabang.</div>}
          </div>
        </div>
      )}

      {/* SETTINGS */}
      {tab === 'settings' && (
        <form onSubmit={async (e) => { e.preventDefault(); if (!liveConnected) return; await api.put('/product-settings', prodSettings); setSettingsSavedMsg('Pengaturan produk tersimpan.'); await onRefresh(); }} className="max-w-2xl space-y-4 rounded-2xl border bg-white p-6" style={{ borderColor: 'var(--border-default)' }}>
          <h2 className="text-base font-bold">Pengaturan Modul Produk</h2>
          <div className="space-y-3 text-sm">
            <label className="flex items-center gap-2.5"><input type="checkbox" checked={prodSettings.requireClickToViewCost} onChange={(e) => setProdSettings({ ...prodSettings, requireClickToViewCost: e.target.checked })} /> Pengguna harus klik untuk melihat harga pokok (HPP)</label>
            <label className="flex items-center gap-2.5"><input type="checkbox" checked={prodSettings.restrictCostToSecurityGroups} onChange={(e) => setProdSettings({ ...prodSettings, restrictCostToSecurityGroups: e.target.checked })} /> Batasi grup keamanan yang dapat melihat harga pokok produk</label>
            <label className="flex items-center gap-2.5"><input type="checkbox" checked={prodSettings.requireStaffSignatureOnRx} onChange={(e) => setProdSettings({ ...prodSettings, requireStaffSignatureOnRx: e.target.checked })} /> Resep memerlukan tanda tangan staf dokter</label>
            <label className="flex items-center gap-2.5"><input type="checkbox" checked={prodSettings.allowNegativeStock} onChange={(e) => setProdSettings({ ...prodSettings, allowNegativeStock: e.target.checked })} /> Izinkan stok negatif saat penyesuaian / penjualan</label>
          </div>
          {settingsSavedMsg && <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">{settingsSavedMsg}</div>}
          <button type="submit" className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white">Simpan Pengaturan</button>
        </form>
      )}

      {/* MULTI-TAB PRODUCT CREATE/EDIT MODAL (Detail, Rx, Desc, Media/Foto/Alt-Suplier, Shipping) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveProduct} className="max-h-[90vh] w-full max-w-3xl overflow-y-auto space-y-4 rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between border-b pb-3"><h2 className="text-lg font-bold">{editing ? `Edit Produk: ${editing.name}` : 'Tambahkan Produk Baru'}</h2><button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button></div>
            <div className="inline-flex flex-wrap rounded-xl border bg-slate-50 p-1 text-xs">
              {([['detail', 'Detail & Harga'], ['rx', 'Resep Obat'], ['desc', 'Deskripsi & Kategori'], ['media', 'Foto, Video & Suplier Alt'], ['shipping', 'Pengiriman & Pengingat']] as Array<[FormModalTab, string]>).map(([k, lbl]) => (
                <button key={k} type="button" onClick={() => setModalTab(k)} className="rounded-lg px-3 py-1.5 font-semibold" style={modalTab === k ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' } : { color: 'var(--text-secondary)' }}>{lbl}</button>
              ))}
            </div>

            {softWarning && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-center justify-between gap-3">
                <span><strong>Peringatan:</strong> {softWarning}</span>
                <button type="button" onClick={() => void commitSaveProduct()} className="rounded-lg bg-amber-700 px-3 py-1.5 font-bold text-white shrink-0">LANJUTKAN SIMPAN</button>
              </div>
            )}

            {modalTab === 'detail' && (
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
                  <span className="font-semibold text-slate-600">Tipe Produk:</span>
                  <label className="inline-flex items-center gap-1.5"><input type="radio" disabled={!!editing} checked={form.productType === 'STANDARD'} onChange={() => setForm({ ...form, productType: 'STANDARD' })} /> Standar</label>
                  <label className="inline-flex items-center gap-1.5"><input type="radio" disabled={!!editing} checked={form.productType === 'GROUP'} onChange={() => setForm({ ...form, productType: 'GROUP' })} /> Grup Varian</label>
                </div>
                <div><label className="font-semibold">Nama *</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
                <div><label className="font-semibold">Nama Singkat</label><input value={form.shortName} onChange={(e) => setForm({ ...form, shortName: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
                <div><label className="font-semibold">{form.productType === 'GROUP' ? 'Awalan SKU *' : 'SKU *'}</label><input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
                <div><label className="font-semibold">Suplier</label><select value={form.defaultSupplierId} onChange={(e) => setForm({ ...form, defaultSupplierId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm"><option value="">-- Tanpa Suplier --</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
                {form.productType === 'GROUP' && (
                  <div className="space-y-2 rounded-xl bg-indigo-50/70 p-3 sm:col-span-2">
                    <div><label className="font-semibold">Opsi Varian (pisahkan koma)</label><input placeholder="S, M, L" value={form.variantOptionsText} onChange={(e) => setForm({ ...form, variantOptionsText: e.target.value })} className="mt-1 w-full rounded-xl border bg-white px-3 py-2 text-sm" /></div>
                    {!editing && <label className="inline-flex items-center gap-1.5 font-semibold text-indigo-800"><input type="checkbox" checked={form.generateVariants} onChange={(e) => setForm({ ...form, generateVariants: e.target.checked })} /> Buat produk varian anak otomatis saat disimpan</label>}
                  </div>
                )}
                <div><label className="font-semibold">Biaya / HPP (Rp)</label><input type="number" min={0} value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
                <div><label className="font-semibold">Harga Pasar (Rp)</label><input type="number" min={0} value={form.marketPrice} onChange={(e) => setForm({ ...form, marketPrice: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
                <div><label className="font-semibold">Harga Jual (Rp) *</label><input type="number" min={0} required value={form.sellPrice} onChange={(e) => { setSoftWarning(null); setForm({ ...form, sellPrice: e.target.value }); }} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
                <div><label className="font-semibold">Penetapan Harga</label><select value={form.pricingMode} onChange={(e) => setForm({ ...form, pricingMode: e.target.value as ProductItem['pricingMode'] })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm"><option value="FIXED">Dasar</option><option value="TIERED">Bertingkat</option><option value="QUANTITY">Kuantitas</option><option value="CLIENT">Klien</option><option value="LOCATION">Lokasi</option></select></div>
                <div><label className="font-semibold">Persediaan {editing ? '(Terkunci saat Edit)' : 'Awal'}</label><input type="number" min={0} disabled={!!editing} value={form.initialStock} onChange={(e) => setForm({ ...form, initialStock: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm disabled:bg-slate-100" /></div>
                <div><label className="font-semibold">Batas Stok Sedikit</label><input type="number" min={0} value={form.reorderPoint} onChange={(e) => setForm({ ...form, reorderPoint: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
              </div>
            )}

            {modalTab === 'rx' && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-4">{([['NONE', 'Tanpa peresepan obat'], ['BASIC', 'Dasar'], ['DOSAGE', 'Dosis']] as const).map(([val, lbl]) => <label key={val} className="inline-flex items-center gap-1.5 font-semibold"><input type="radio" checked={form.prescriptionMode === val} onChange={() => setForm({ ...form, prescriptionMode: val })} /> {lbl}</label>)}</div>
                {form.prescriptionMode !== 'NONE' && (
                  <div className="space-y-3 rounded-xl border bg-slate-50 p-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.rxAutoAppear} onChange={(e) => setForm({ ...form, rxAutoAppear: e.target.checked })} /> Muncul otomatis di booking</label>
                      <label className="inline-flex items-center gap-1.5 text-rose-700 font-semibold"><input type="checkbox" checked={form.isPsychotropic} onChange={(e) => setForm({ ...form, isPsychotropic: e.target.checked })} /> Zat Psikotropika</label>
                      <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.rxRoundWhole} onChange={(e) => setForm({ ...form, rxRoundWhole: e.target.checked })} /> Bulatkan utuh</label>
                      <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.rxExcludeFromBook} onChange={(e) => setForm({ ...form, rxExcludeFromBook: e.target.checked })} /> Kecualikan dari Buku Resep</label>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div><label>Tipe Unit</label><input value={form.unitName} onChange={(e) => setForm({ ...form, unitName: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5" /></div>
                      <div><label>Unit per Paket</label><input type="number" min={1} value={form.unitsPerPackage} onChange={(e) => setForm({ ...form, unitsPerPackage: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5" /></div>
                      {form.prescriptionMode === 'DOSAGE' && <div><label>Konsentrasi</label><input value={form.concentration} onChange={(e) => setForm({ ...form, concentration: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5" /></div>}
                    </div>
                  </div>
                )}
              </div>
            )}

            {modalTab === 'desc' && (
              <div className="space-y-3 text-xs">
                <div><label className="font-semibold">Kategori Produk</label><select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm"><option value="">-- Tanpa Kategori --</option>{prodCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                <div><label className="font-semibold">Pengantar</label><input value={form.introText} onChange={(e) => setForm({ ...form, introText: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
                <div><label className="font-semibold">Deskripsi Lengkap</label><textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" /></div>
              </div>
            )}

            {modalTab === 'media' && (
              <div className="space-y-3 text-xs">
                <div><label className="font-semibold">URL Foto Produk (satu per baris)</label><textarea rows={3} placeholder="https://.../foto1.jpg" value={form.imagesText} onChange={(e) => setForm({ ...form, imagesText: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" /></div>
                <div><label className="font-semibold">URL Video Produk</label><input placeholder="https://youtube.com/..." value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" /></div>
                <div>
                  <label className="font-semibold">Suplier Alternatif</label>
                  <div className="mt-1 flex flex-wrap gap-3">{suppliers.map((s) => <label key={s.id} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.altSupplierIds.includes(s.id)} onChange={(e) => setForm({ ...form, altSupplierIds: e.target.checked ? [...form.altSupplierIds, s.id] : form.altSupplierIds.filter((x) => x !== s.id) })} /> {s.name}</label>)}</div>
                </div>
              </div>
            )}

            {modalTab === 'shipping' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div><label>Berat (kg)</label><input type="number" step="0.01" value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></div>
                  <div><label>Panjang (cm)</label><input type="number" value={form.lengthCm} onChange={(e) => setForm({ ...form, lengthCm: e.target.value })} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></div>
                  <div><label>Lebar (cm)</label><input type="number" value={form.widthCm} onChange={(e) => setForm({ ...form, widthCm: e.target.value })} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></div>
                  <div><label>Tinggi (cm)</label><input type="number" value={form.heightCm} onChange={(e) => setForm({ ...form, heightCm: e.target.value })} className="mt-1 w-full rounded-lg border px-2.5 py-1.5" /></div>
                </div>
                <div className="grid grid-cols-1 gap-2 border-t pt-3 sm:grid-cols-2">
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.allowClientBuy} onChange={(e) => setForm({ ...form, allowClientBuy: e.target.checked })} /> Izinkan klien membeli produk ini</label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.allowOnlineBuy} onChange={(e) => setForm({ ...form, allowOnlineBuy: e.target.checked })} /> Izinkan beli secara online</label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.allowBackorder} onChange={(e) => setForm({ ...form, allowBackorder: e.target.checked })} /> Boleh beli meski stok habis</label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.checkStockOnCart} onChange={(e) => setForm({ ...form, checkStockOnCart: e.target.checked })} /> Cek stok di keranjang &amp; resep</label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.isNoCharge} onChange={(e) => setForm({ ...form, isNoCharge: e.target.checked })} /> Tidak dikenakan biaya</label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.createBookingReminder} onChange={(e) => setForm({ ...form, createBookingReminder: e.target.checked })} /> Buat pengingat booking</label>
                </div>
                {form.createBookingReminder && (
                  <div className="grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-3">
                    <div><label>Hari Pengingat</label><input type="number" min={1} value={form.reminderDays} onChange={(e) => setForm({ ...form, reminderDays: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5" /></div>
                    <div className="sm:col-span-2"><label>Pesan Pengingat</label><input placeholder="Waktunya kontrol / isi ulang obat" value={form.reminderMessage} onChange={(e) => setForm({ ...form, reminderMessage: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5" /></div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 border-t pt-3"><button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white">Simpan Produk</button></div>
          </form>
        </div>
      )}

      {/* PEMBARUAN MASSAL (BULK UPDATE) MODAL */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={async (e) => { e.preventDefault(); await api.post('/products/bulk-update', { productIds: selectedIds, status: bulkForm.status || null, categoryId: bulkForm.categoryId || null, defaultSupplierId: bulkForm.defaultSupplierId || null, priceAdjustPercent: bulkForm.priceAdjustPercent ? Number(bulkForm.priceAdjustPercent) : null }); setBulkModalOpen(false); setSelectedIds([]); await onRefresh(); }} className="w-full max-w-md space-y-3 rounded-2xl border bg-white p-6 text-xs">
            <div className="flex items-center justify-between border-b pb-2"><h2 className="text-base font-bold">Pembaruan Massal ({selectedIds.length} Produk)</h2><button type="button" onClick={() => setBulkModalOpen(false)}><X className="h-4 w-4" /></button></div>
            <select value={bulkForm.status} onChange={(e) => setBulkForm({ ...bulkForm, status: e.target.value })} className="w-full rounded-xl border px-3 py-2"><option value="">-- Status (Tidak Diubah) --</option><option value="ACTIVE">Aktif</option><option value="INACTIVE">Nonaktif</option></select>
            <select value={bulkForm.categoryId} onChange={(e) => setBulkForm({ ...bulkForm, categoryId: e.target.value })} className="w-full rounded-xl border px-3 py-2"><option value="">-- Kategori (Tidak Diubah) --</option>{prodCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select value={bulkForm.defaultSupplierId} onChange={(e) => setBulkForm({ ...bulkForm, defaultSupplierId: e.target.value })} className="w-full rounded-xl border px-3 py-2"><option value="">-- Suplier (Tidak Diubah) --</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <input type="number" step="0.5" placeholder="Penyesuaian Harga Jual % (mis. 10 atau -5)" value={bulkForm.priceAdjustPercent} onChange={(e) => setBulkForm({ ...bulkForm, priceAdjustPercent: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setBulkModalOpen(false)} className="rounded-xl border px-4 py-2">Batal</button><button type="submit" className="rounded-xl bg-amber-600 px-4 py-2 font-semibold text-white">Terapkan Pembaruan</button></div>
          </form>
        </div>
      )}

      {/* BAGIKAN / SPLIT STOCK MODAL */}
      {splitModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSplitSubmit} className="w-full max-w-md space-y-3 rounded-2xl border bg-white p-6 text-xs">
            <div className="flex items-center justify-between border-b pb-2"><h2 className="text-base font-bold">Bagikan / Split Stok: {splitModalProduct.name}</h2><button type="button" onClick={() => setSplitModalProduct(null)}><X className="h-4 w-4" /></button></div>
            <div><label className="font-semibold">Lokasi</label><select value={splitForm.locationId} onChange={(e) => setSplitForm({ ...splitForm, locationId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
            <div><label className="font-semibold">Produk Tujuan (Eceran / Satuan Baru)</label><select required value={splitForm.targetProductId} onChange={(e) => setSplitForm({ ...splitForm, targetProductId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2">{products.filter((p) => p.id !== splitModalProduct.id).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.unitName})</option>)}</select></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="font-semibold">Qty Sumber Dipakai</label><input type="number" min={0.01} step="0.01" required value={splitForm.sourceQtyUsed} onChange={(e) => setSplitForm({ ...splitForm, sourceQtyUsed: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" /></div>
              <div><label className="font-semibold">Qty Tujuan Dihasilkan</label><input type="number" min={0.01} step="0.01" required value={splitForm.targetQtyProduced} onChange={(e) => setSplitForm({ ...splitForm, targetQtyProduced: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" /></div>
            </div>
            <input placeholder="Catatan split" value={splitForm.notes} onChange={(e) => setSplitForm({ ...splitForm, notes: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setSplitModalProduct(null)} className="rounded-xl border px-4 py-2">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">Jalankan Split</button></div>
          </form>
        </div>
      )}

      {/* GOODS-IN WIZARD MODAL */}
      {goodsInOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleGoodsInSubmit} className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6">
            <div className="flex items-center justify-between border-b pb-3"><h2 className="text-base font-bold">Proses Stok Masuk (Goods-In): {goodsInOrder.restockNumber}</h2><button type="button" onClick={() => setGoodsInOrder(null)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-3 text-xs">
              {goodsInLines.map((l, idx) => (
                <div key={l.restockItemId} className="rounded-xl border bg-slate-50 p-3 space-y-2">
                  <div className="font-bold text-sm">{l.productName} <span className="text-xs font-normal text-slate-500">(Dipesan: {l.orderedQty}, Sudah diterima: {l.alreadyReceived})</span></div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div><label>Terima</label><input type="number" min={0} value={l.receivedQty} onChange={(e) => { const n = [...goodsInLines]; n[idx].receivedQty = e.target.value; setGoodsInLines(n); }} className="mt-0.5 w-full rounded-lg border bg-white px-2 py-1" /></div>
                    <div><label>Tolak</label><input type="number" min={0} value={l.rejectedQty} onChange={(e) => { const n = [...goodsInLines]; n[idx].rejectedQty = e.target.value; setGoodsInLines(n); }} className="mt-0.5 w-full rounded-lg border bg-white px-2 py-1" /></div>
                    <div><label>Batal</label><input type="number" min={0} value={l.cancelledQty} onChange={(e) => { const n = [...goodsInLines]; n[idx].cancelledQty = e.target.value; setGoodsInLines(n); }} className="mt-0.5 w-full rounded-lg border bg-white px-2 py-1" /></div>
                    <div><label>Nomor Batch</label><input required value={l.batchNumber} onChange={(e) => { const n = [...goodsInLines]; n[idx].batchNumber = e.target.value; setGoodsInLines(n); }} className="mt-0.5 w-full rounded-lg border bg-white px-2 py-1" /></div>
                    <div><label>Kedaluwarsa</label><input type="date" value={l.expiryDate} onChange={(e) => { const n = [...goodsInLines]; n[idx].expiryDate = e.target.value; setGoodsInLines(n); }} className="mt-0.5 w-full rounded-lg border bg-white px-2 py-1" /></div>
                    <div><label>Harga Pokok (Rp)</label><input type="number" min={0} value={l.unitCost} onChange={(e) => { const n = [...goodsInLines]; n[idx].unitCost = e.target.value; setGoodsInLines(n); }} className="mt-0.5 w-full rounded-lg border bg-white px-2 py-1" /></div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 font-medium"><input type="checkbox" checked={l.updateCostPrice} onChange={(e) => { const n = [...goodsInLines]; n[idx].updateCostPrice = e.target.checked; setGoodsInLines(n); }} /> Perbarui Harga Pokok (HPP) master produk</label>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setGoodsInOrder(null)} className="rounded-xl border px-4 py-2 text-xs">Batal</button><button type="submit" className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white">Simpan &amp; Selesaikan Restock</button></div>
          </form>
        </div>
      )}

      {/* ADJUST / TRANSFER STOCK MODAL */}
      {stockModal && (() => {
        const units = getCompatibleUnits(stockModal.product.unitName);
        const activeUnit = stockForm.usageUnit || stockModal.product.unitName;
        const converted = convertToProductBaseQty(Number(stockForm.qtyDelta) || 0, activeUnit, stockModal.product.unitName);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <form onSubmit={handleStockAdjustSubmit} className="w-full max-w-md space-y-3 rounded-2xl border bg-white p-6 text-xs">
              <div className="flex items-center justify-between border-b pb-2"><h2 className="text-base font-bold">{stockModal.mode === 'ADJUST' ? 'Sesuaikan Stok' : 'Transfer Stok Antar Cabang'}: {stockModal.product.name}</h2><button type="button" onClick={() => { setStockError(null); setStockModal(null); }}><X className="h-4 w-4" /></button></div>
              {stockError && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700">{stockError}</div>}
              <div><label className="font-semibold">{stockModal.mode === 'ADJUST' ? 'Lokasi' : 'Lokasi Asal'}</label><select value={stockForm.locationId} onChange={(e) => setStockForm({ ...stockForm, locationId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
              {stockModal.mode === 'TRANSFER' && <div><label className="font-semibold">Lokasi Tujuan</label><select value={stockForm.targetLocationId} onChange={(e) => setStockForm({ ...stockForm, targetLocationId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>}
              <div>
                <label className="font-semibold">{stockModal.mode === 'ADJUST' ? 'Delta (+/-)' : 'Jumlah Transfer'}</label>
                <div className="mt-1 flex gap-2">
                  <input type="number" step="any" required value={stockForm.qtyDelta} onChange={(e) => setStockForm({ ...stockForm, qtyDelta: e.target.value })} className="flex-1 rounded-xl border px-3 py-2 text-sm tabular-nums" />
                  {units.length > 1 && (
                    <select value={activeUnit} onChange={(e) => setStockForm({ ...stockForm, usageUnit: e.target.value })} className="rounded-xl border bg-slate-50 px-3 py-2 font-semibold">
                      {units.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  )}
                </div>
                {units.length > 1 && activeUnit.toLowerCase() !== stockModal.product.unitName.toLowerCase() && (
                  <p className="mt-1 text-[11px] font-medium text-teal-800">
                    Setara {formatStockQty(converted)} {stockModal.product.unitName}
                  </p>
                )}
              </div>
              <div><label className="font-semibold">Catatan</label><input value={stockForm.notes} onChange={(e) => setStockForm({ ...stockForm, notes: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" /></div>
              <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => { setStockError(null); setStockModal(null); }} className="rounded-xl border px-4 py-2">Batal</button><button type="submit" className="rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">Proses</button></div>
            </form>
          </div>
        );
      })()}

      {/* HISTORY CHANGE DIFF MODAL */}
      {diffHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl border bg-white p-4 sm:p-6 text-xs">
            <div className="flex items-center justify-between border-b pb-2"><h2 className="text-base font-bold">Detail Perubahan ({diffHistory.action})</h2><button type="button" onClick={() => setDiffHistory(null)}><X className="h-4 w-4" /></button></div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div><div className="font-bold text-slate-600 mb-1">Sebelum</div><pre className="overflow-x-auto rounded-xl bg-slate-50 p-2.5 text-[11px]">{JSON.stringify(diffHistory.beforeState, null, 2)}</pre></div>
              <div><div className="font-bold text-teal-800 mb-1">Sesudah</div><pre className="overflow-x-auto rounded-xl bg-teal-50/50 p-2.5 text-[11px]">{JSON.stringify(diffHistory.afterState, null, 2)}</pre></div>
            </div>
          </div>
        </div>
      )}

      {/* PRINT RX MODAL */}
      {printRx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6">
            <div className="flex items-start justify-between border-b pb-3"><ClinicLetterhead branding={clinicBranding} subtitle={`Lembar Resep Klinis / Veteriner • ${printRx.rxNumber} (${printRx.status})`} /><button type="button" onClick={() => setPrintRx(null)}><X className="h-4 w-4" /></button></div>
            <div className="space-y-1 text-xs"><div className="flex justify-between"><span className="text-slate-500">Pasien</span><span className="font-semibold">{printRx.patientName}</span></div><div className="flex justify-between"><span className="text-slate-500">Pemilik</span><span className="font-semibold">{printRx.customerName}</span></div><div className="flex justify-between"><span className="text-slate-500">Dokter Penulis</span><span className="font-semibold">{printRx.prescriberName}</span></div>{printRx.signedAt && <div className="flex justify-between"><span className="text-slate-500">Ditandatangani</span><span className="tabular-nums text-emerald-700">{new Date(printRx.signedAt).toLocaleString('id-ID')}</span></div>}</div>
            <div className="border-y py-3 space-y-2">{printRx.items.map((it, idx) => <div key={idx} className="rounded-lg bg-slate-50 p-2.5 text-xs"><div className="font-bold">R/ {it.product_name} &times; {it.quantity} {it.is_psychotropic ? '(PSIKOTROPIKA)' : ''}</div><div className="text-slate-600 mt-0.5">S. {it.dosage_instruction}</div></div>)}</div>
            {clinicBranding?.receiptFooter && <p className="text-[11px] text-slate-500 italic">{clinicBranding.receiptFooter}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setPrintRx(null)} className="rounded-xl border px-4 py-2 text-xs">Tutup</button><button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white"><Printer className="inline h-3.5 w-3.5" /> Cetak / PDF</button></div>
          </div>
        </div>
      )}

      {/* 3-STEP KRELOSES RESTOCK WIZARD (Sisa Hari Stok, Margin Kotor %, Anggaran & Pembulatan) */}
      {restockWizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto space-y-4 rounded-2xl border bg-white p-6 text-xs">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-lg font-bold">Wizard Pengisian Stok — Langkah {restockStep} dari 3</h2>
                <p className="text-slate-500">{restockStep === 1 ? '1. Pilih Produk (Sisa Hari Stok & Margin Kotor %)' : restockStep === 2 ? '2. Atur Jumlah Pesanan, Pembulatan & Kontrol Anggaran' : '3. Konfirmasi Lokasi, Suplier, Kurir & Buat Order'}</p>
              </div>
              <button type="button" onClick={() => setRestockWizardOpen(false)}><X className="h-4 w-4" /></button>
            </div>

            {restockStep === 1 && (
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full text-left">
                    <thead className="border-b bg-slate-50 uppercase text-[11px] text-slate-500">
                      <tr><th className="p-2.5">Pilih</th><th className="p-2.5">Produk &amp; SKU</th><th className="p-2.5 text-right">Stok</th><th className="p-2.5 text-right">Jual 30h</th><th className="p-2.5 text-right">Sisa Hari Stok</th><th className="p-2.5 text-right">Margin Kotor %</th><th className="p-2.5 text-right">Saran Qty</th></tr>
                    </thead>
                    <tbody className="divide-y">
                      {restockSuggestions.map((sg) => (
                        <tr key={sg.productId}>
                          <td className="p-2.5"><input type="checkbox" checked={wizardSelectedIds.includes(sg.productId)} onChange={(e) => setWizardSelectedIds(e.target.checked ? [...wizardSelectedIds, sg.productId] : wizardSelectedIds.filter((id) => id !== sg.productId))} /></td>
                          <td className="p-2.5 font-semibold">{sg.name} <span className="font-mono text-[10px] text-slate-400">({sg.sku})</span></td>
                          <td className="p-2.5 text-right tabular-nums">{sg.stockOnHand}</td>
                          <td className="p-2.5 text-right tabular-nums">{sg.soldLast30Days} ({sg.avgDailySales}/hr)</td>
                          <td className={`p-2.5 text-right tabular-nums font-bold ${sg.daysOfStockLeft !== null && sg.daysOfStockLeft <= 7 ? 'text-rose-700' : 'text-teal-700'}`}>{sg.daysOfStockLeft !== null ? `${sg.daysOfStockLeft} hari` : 'Belum terjual'}</td>
                          <td className="p-2.5 text-right tabular-nums">{sg.grossMarginPercent}%</td>
                          <td className="p-2.5 text-right tabular-nums font-bold">{sg.suggestedOrderQty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setRestockWizardOpen(false)} className="rounded-xl border px-4 py-2">Batal</button>
                  <button type="button" disabled={wizardSelectedIds.length === 0} onClick={() => setRestockStep(2)} className="rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50">Lanjut: Atur Jumlah ({wizardSelectedIds.length})</button>
                </div>
              </div>
            )}

            {restockStep === 2 && (() => {
              const estTotal = wizardSelectedIds.reduce((sum, pid) => sum + ((wizardItems[pid]?.orderedQty ?? 1) * (wizardItems[pid]?.unitCost ?? 0)), 0);
              const budget = Number(wizardMeta.budgetLimit || 0);
              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-slate-50 p-3">
                    <div><label className="font-semibold">Anggaran Maksimal (Rp)</label><input type="number" min={0} placeholder="Opsional" value={wizardMeta.budgetLimit} onChange={(e) => setWizardMeta({ ...wizardMeta, budgetLimit: e.target.value })} className="mt-1 block w-40 rounded-lg border bg-white px-2.5 py-1.5" /></div>
                    <div><label className="font-semibold">Pembulatan Kelipatan</label><select value={wizardMeta.roundingUnit} onChange={(e) => setWizardMeta({ ...wizardMeta, roundingUnit: Number(e.target.value) })} className="mt-1 block rounded-lg border bg-white px-2.5 py-1.5"><option value={1}>1 (Tanpa pembulatan)</option><option value={5}>5 unit</option><option value={10}>10 unit</option><option value={12}>12 (Lusin)</option><option value={24}>24 (Karton)</option></select></div>
                    <button type="button" onClick={() => {
                      const next = { ...wizardItems };
                      wizardSelectedIds.forEach((pid) => {
                        const cur = next[pid] ?? { orderedQty: 1, unitCost: 0 };
                        const mult = Math.max(1, wizardMeta.roundingUnit);
                        next[pid] = { ...cur, orderedQty: Math.ceil(cur.orderedQty / mult) * mult };
                      });
                      setWizardItems(next);
                    }} className="rounded-lg border bg-white px-3 py-1.5 font-semibold text-teal-700">Terapkan Pembulatan</button>
                    {budget > 0 && estTotal > budget && (
                      <button type="button" onClick={() => {
                        const ratio = budget / estTotal;
                        const next = { ...wizardItems };
                        wizardSelectedIds.forEach((pid) => {
                          const cur = next[pid] ?? { orderedQty: 1, unitCost: 0 };
                          next[pid] = { ...cur, orderedQty: Math.max(1, Math.floor(cur.orderedQty * ratio)) };
                        });
                        setWizardItems(next);
                      }} className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white">Sesuaikan ke Anggaran</button>
                    )}
                    <div className="ml-auto text-right">
                      <div className="text-slate-500">Estimasi Total Order</div>
                      <div className={`text-sm font-bold tabular-nums ${budget > 0 && estTotal > budget ? 'text-rose-700' : 'text-emerald-700'}`}>Rp {estTotal.toLocaleString('id-ID')}{budget > 0 ? ` / Anggaran Rp ${budget.toLocaleString('id-ID')}` : ''}</div>
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full text-left">
                      <thead className="border-b bg-slate-50 uppercase text-[11px] text-slate-500"><tr><th className="p-2.5">Produk</th><th className="p-2.5">Qty Pesan</th><th className="p-2.5">Biaya/Unit (Rp)</th><th className="p-2.5 text-right">Subtotal</th></tr></thead>
                      <tbody className="divide-y">
                        {wizardSelectedIds.map((pid) => {
                          const info = restockSuggestions.find((s) => s.productId === pid);
                          const val = wizardItems[pid] ?? { orderedQty: 1, unitCost: 0 };
                          return (
                            <tr key={pid}>
                              <td className="p-2.5 font-semibold">{info?.name || pid}</td>
                              <td className="p-2.5"><input type="number" min={1} value={val.orderedQty} onChange={(e) => setWizardItems({ ...wizardItems, [pid]: { ...val, orderedQty: Math.max(1, Number(e.target.value)) } })} className="w-24 rounded-lg border px-2 py-1" /></td>
                              <td className="p-2.5"><input type="number" min={0} value={val.unitCost} onChange={(e) => setWizardItems({ ...wizardItems, [pid]: { ...val, unitCost: Number(e.target.value) } })} className="w-28 rounded-lg border px-2 py-1" /></td>
                              <td className="p-2.5 text-right tabular-nums font-semibold">Rp {(val.orderedQty * val.unitCost).toLocaleString('id-ID')}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-between">
                    <button type="button" onClick={() => setRestockStep(1)} className="rounded-xl border px-4 py-2">Kembali</button>
                    <button type="button" onClick={() => setRestockStep(3)} className="rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">Lanjut: Detail &amp; Buat</button>
                  </div>
                </div>
              );
            })()}

            {restockStep === 3 && (
              <form onSubmit={async (e) => {
                e.preventDefault();
                if (!liveConnected) return;
                await api.post('/restock-orders', {
                  locationId: wizardMeta.locationId || locations[0]?.id,
                  supplierId: wizardMeta.supplierId || null,
                  deliveryAgentId: wizardMeta.deliveryAgentId || null,
                  trackingNumber: wizardMeta.trackingNumber || null,
                  reasonType: wizardMeta.reasonType,
                  status: wizardMeta.status,
                  budgetLimit: wizardMeta.budgetLimit ? Number(wizardMeta.budgetLimit) : null,
                  roundingUnit: wizardMeta.roundingUnit,
                  notes: wizardMeta.notes || null,
                  items: wizardSelectedIds.map((pid) => ({ productId: pid, orderedQty: wizardItems[pid]?.orderedQty ?? 1, unitCost: wizardItems[pid]?.unitCost ?? 0 })),
                });
                setRestockWizardOpen(false);
                await loadSubmodules();
              }} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div><label className="font-semibold">Lokasi Cabang *</label><select value={wizardMeta.locationId || locations[0]?.id} onChange={(e) => setWizardMeta({ ...wizardMeta, locationId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
                  <div><label className="font-semibold">Suplier</label><select value={wizardMeta.supplierId} onChange={(e) => setWizardMeta({ ...wizardMeta, supplierId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2"><option value="">-- Pilih Suplier --</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
                  <div><label className="font-semibold">Mitra Pengiriman</label><select value={wizardMeta.deliveryAgentId} onChange={(e) => setWizardMeta({ ...wizardMeta, deliveryAgentId: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2"><option value="">-- Mitra Pengiriman --</option>{deliveryAgents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
                  <div><label className="font-semibold">No. Resi / Tracking</label><input value={wizardMeta.trackingNumber} onChange={(e) => setWizardMeta({ ...wizardMeta, trackingNumber: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2" /></div>
                  <div><label className="font-semibold">Alasan Restock</label><select value={wizardMeta.reasonType} onChange={(e) => setWizardMeta({ ...wizardMeta, reasonType: e.target.value })} className="mt-1 w-full rounded-xl border px-3 py-2"><option value="SCHEDULED">Terjadwal</option><option value="UNEXPECTED_LOW_STOCK">Stok rendah tak terduga</option><option value="OTHER">Lainnya</option></select></div>
                  <div><label className="font-semibold">Status Awal</label><select value={wizardMeta.status} onChange={(e) => setWizardMeta({ ...wizardMeta, status: e.target.value as 'DRAFT' | 'ORDERED' })} className="mt-1 w-full rounded-xl border px-3 py-2"><option value="ORDERED">Tertunda (Kirim)</option><option value="DRAFT">Simpan Draf</option></select></div>
                </div>
                <textarea rows={2} placeholder="Catatan pengisian stok..." value={wizardMeta.notes} onChange={(e) => setWizardMeta({ ...wizardMeta, notes: e.target.value })} className="w-full rounded-xl border px-3 py-2" />
                <div className="flex justify-between pt-2">
                  <button type="button" onClick={() => setRestockStep(2)} className="rounded-xl border px-4 py-2">Kembali</button>
                  <button type="submit" className="rounded-xl bg-teal-700 px-5 py-2 font-semibold text-white">Buat Pengisian Stok</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
