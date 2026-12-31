import type { NavModuleKey } from '../types/erp';
import { decodeRouteId } from './routeId';

export interface ParsedRoute {
  nav: NavModuleKey;
  subTab?: string;
  subSection?: string;
  entityId?: string;
  detailTab?: string;
}

const NAV_TO_BASE: Record<NavModuleKey, string> = {
  dashboard: '/Home',
  calendar: '/Calendar',
  queue: '/Queue/Board',
  messages: '/MessageHub',
  customers: '/Customer',
  services: '/Service',
  products: '/Product/List',
  promotions: '/Promotion',
  finance: '/Sale',
  reports: '/Report',
  staff: '/Staff',
  locations: '/Location',
  integrations: '/Integration',
};

const PROD_TAB_TO_SEGMENT: Record<string, string> = {
  catalog: 'List',
  categories: 'Category',
  bundles: 'Bundle',
  pricing: 'Pricing',
  restock: 'Restock',
  batches: 'Batches',
  ledger: 'Ledger',
  suppliers: 'Supplier',
  rx: 'Rx',
  opname: 'Opname',
  transfers: 'Transfer',
  settings: 'Settings',
};

const SEGMENT_TO_PROD_TAB: Record<string, string> = Object.fromEntries(
  Object.entries(PROD_TAB_TO_SEGMENT).map(([k, v]) => [v.toLowerCase(), k]),
);

export function parseHashRoute(hashStr = typeof window !== 'undefined' ? window.location.hash : ''): ParsedRoute {
  const clean = hashStr.replace(/^#/, '');
  if (!clean || clean === '/') {
    return { nav: 'dashboard' };
  }

  const [rawPath, rawQuery] = clean.split('?');
  const parts = rawPath.split('/').filter(Boolean);
  const query = new URLSearchParams(rawQuery || '');
  const detailTab = query.get('tab') || undefined;
  const root = (parts[0] || '').toLowerCase();

  if (root === 'home' || root === 'dashboard') return { nav: 'dashboard' };
  if (root === 'paramedis' || root === 'paramedic') return { nav: 'calendar', subSection: 'PARAMEDIC_PWA', detailTab };
  if (root === 'booking' && parts[1]) return { nav: 'calendar', subSection: 'PUBLIC_BOOKING', entityId: parts[1] };
  if ((root === 'daftar' || root === 'register') && parts[1]) return { nav: 'customers', subSection: 'PUBLIC_SELF_REGISTER', entityId: parts[1] };
  if (root === 'portal' && parts[1]) return { nav: 'customers', subSection: 'PUBLIC_OWNER_PORTAL', entityId: parts[1] };
  if (root === 'queue') return { nav: 'queue' };
  if (root === 'messagehub' || root === 'messages') return { nav: 'messages' };
  if (root === 'customer' || root === 'customers') return { nav: 'customers' };
  if (root === 'service' || root === 'services') return { nav: 'services' };
  if (root === 'promotion' || root === 'promotions') return { nav: 'promotions' };
  if (root === 'sale' || root === 'finance') return { nav: 'finance' };
  if (root === 'report' || root === 'reports') return { nav: 'reports' };
  if (root === 'staff') return { nav: 'staff' };
  if (root === 'location' || root === 'locations') return { nav: 'locations' };
  if (root === 'integration' || root === 'integrations') return { nav: 'integrations' };

  if (root === 'calendar') {
    const sub = (parts[1] || '').toLowerCase();
    if (sub === 'patientqueue') {
      const lane = (parts[2] || 'scheduled').toUpperCase();
      return { nav: 'calendar', subTab: 'patientQueue', subSection: lane };
    }
    if (sub === 'bookingoverview' && parts[2]) {
      return { nav: 'calendar', subTab: 'patientQueue', subSection: 'BOOKING_OVERVIEW', entityId: decodeRouteId(parts[2]), detailTab };
    }
    if (sub === 'waitlist') return { nav: 'calendar', subTab: 'waitlist' };
    if (sub === 'wardboard') return { nav: 'calendar', subTab: 'wardBoard' };
    if (sub === 'nursestation') return { nav: 'calendar', subTab: 'nurseStation' };
    if (sub === 'soap') return { nav: 'calendar', subTab: 'soap' };
    return { nav: 'calendar', subTab: 'schedule' };
  }

  if (root === 'product' || root === 'products') {
    const seg1 = (parts[1] || 'list').toLowerCase();
    const seg2 = (parts[2] || '').toLowerCase();
    if (seg1 === 'overview' && parts[2]) {
      return { nav: 'products', subTab: 'catalog', subSection: 'PRODUCT_OVERVIEW', entityId: decodeRouteId(parts[2]), detailTab };
    }
    if (seg1 === 'restock' && seg2 === 'overview' && parts[3]) {
      return { nav: 'products', subTab: 'restock', subSection: 'RESTOCK_OVERVIEW', entityId: decodeRouteId(parts[3]), detailTab };
    }
    if (seg1 === 'supplier' && seg2 === 'overview' && parts[3]) {
      return { nav: 'products', subTab: 'suppliers', subSection: 'SUPPLIER_OVERVIEW', entityId: decodeRouteId(parts[3]), detailTab };
    }
    return { nav: 'products', subTab: SEGMENT_TO_PROD_TAB[seg1] || 'catalog' };
  }

  return { nav: 'dashboard' };
}

export function setHashRoute(path: string): void {
  if (typeof window === 'undefined') return;
  const target = path.startsWith('#') ? path : `#${path.startsWith('/') ? path : `/${path}`}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

export function getNavBaseHash(nav: NavModuleKey): string {
  return NAV_TO_BASE[nav] || '/Home';
}

export function getProductSubmoduleSegment(tab: string): string {
  return PROD_TAB_TO_SEGMENT[tab] || 'List';
}
