import type { ProductItem } from '../types/erp';

interface MetricUnitMeta {
  family: 'VOLUME' | 'WEIGHT';
  factor: number;
  canonical: string;
}

const METRIC_UNITS: Record<string, MetricUnitMeta> = {
  ml: { family: 'VOLUME', factor: 1, canonical: 'ml' },
  mili: { family: 'VOLUME', factor: 1, canonical: 'ml' },
  mililiter: { family: 'VOLUME', factor: 1, canonical: 'ml' },
  milliliter: { family: 'VOLUME', factor: 1, canonical: 'ml' },
  cc: { family: 'VOLUME', factor: 1, canonical: 'cc' },
  l: { family: 'VOLUME', factor: 1000, canonical: 'Liter' },
  ltr: { family: 'VOLUME', factor: 1000, canonical: 'Liter' },
  liter: { family: 'VOLUME', factor: 1000, canonical: 'Liter' },
  litre: { family: 'VOLUME', factor: 1000, canonical: 'Liter' },
  mcg: { family: 'WEIGHT', factor: 0.001, canonical: 'mcg' },
  ug: { family: 'WEIGHT', factor: 0.001, canonical: 'mcg' },
  mg: { family: 'WEIGHT', factor: 1, canonical: 'mg' },
  miligram: { family: 'WEIGHT', factor: 1, canonical: 'mg' },
  g: { family: 'WEIGHT', factor: 1000, canonical: 'g' },
  gr: { family: 'WEIGHT', factor: 1000, canonical: 'g' },
  gram: { family: 'WEIGHT', factor: 1000, canonical: 'g' },
  kg: { family: 'WEIGHT', factor: 1000000, canonical: 'Kg' },
  kilogram: { family: 'WEIGHT', factor: 1000000, canonical: 'Kg' },
};

/**
 * Return selectable metric usage units compatible with a product's base unit (e.g. Liter -> ['Liter', 'ml', 'cc']).
 */
export function getCompatibleUnits(productUnitName?: string | null): string[] {
  const base = (productUnitName || 'Pcs').trim();
  const meta = METRIC_UNITS[base.toLowerCase()];
  if (!meta) return [base];
  if (meta.family === 'VOLUME') {
    return Array.from(new Set([base, 'ml', 'Liter', 'cc']));
  }
  return Array.from(new Set([base, 'mg', 'g', 'Kg']));
}

/**
 * Convert an input quantity in usageUnit (e.g. 250 ml) into the product's base unit (e.g. 0.25 Liter).
 */
export function convertToProductBaseQty(qty: number, usageUnit?: string | null, productUnitName?: string | null): number {
  const u = (usageUnit || '').trim().toLowerCase();
  const p = (productUnitName || '').trim().toLowerCase();
  if (!u || !p || u === p) return Math.round(qty * 10000) / 10000;
  const uMeta = METRIC_UNITS[u];
  const pMeta = METRIC_UNITS[p];
  if (!uMeta || !pMeta || uMeta.family !== pMeta.family) return Math.round(qty * 10000) / 10000;
  return Math.round(((qty * uMeta.factor) / pMeta.factor) * 10000) / 10000;
}

export function formatStockQty(qty: number): string {
  const rounded = Math.round(qty * 10000) / 10000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function isProductOutOfStock(product: Pick<ProductItem, 'trackInventory' | 'allowBackorder' | 'qtyOnHand'>): boolean {
  return product.trackInventory !== false && !product.allowBackorder && product.qtyOnHand <= 0;
}

export function formatProductOptionLabel(
  product: Pick<ProductItem, 'name' | 'unitName' | 'qtyOnHand' | 'trackInventory' | 'allowBackorder' | 'sellPrice'>,
  withPrice = false,
): string {
  const out = isProductOutOfStock(product);
  const stockTag =
    product.trackInventory === false
      ? 'Non-Stok'
      : out
        ? `Stok: 0 ${product.unitName} [Habis]`
        : `Stok: ${formatStockQty(product.qtyOnHand)} ${product.unitName}`;
  const pricePart = withPrice ? ` • Rp ${product.sellPrice.toLocaleString('id-ID')}` : '';
  return `${product.name} (${stockTag}${pricePart})`;
}
