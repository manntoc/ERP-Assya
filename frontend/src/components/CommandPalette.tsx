import React, { useEffect, useState } from 'react';
import { CalendarPlus, FilePlus2, Package, PackagePlus, ReceiptText, Search, Stethoscope, UserPlus, Users, X } from 'lucide-react';
import type { CustomerItem, NavModuleKey, ProductItem, SalesInvoiceItem, ServiceItem } from '../types/erp';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (module: NavModuleKey) => void;
  customers?: CustomerItem[];
  products?: ProductItem[];
  services?: ServiceItem[];
  invoices?: SalesInvoiceItem[];
}

const QUICK_ACTIONS: Array<{
  id: string;
  label: string;
  hint: string;
  target: NavModuleKey;
  icon: React.ReactNode;
}> = [
  {
    id: 'new-booking',
    label: 'Buat Booking Baru',
    hint: 'Kalender & Penjadwalan',
    target: 'calendar',
    icon: <CalendarPlus className="h-4 w-4 text-teal-600" />,
  },
  {
    id: 'new-invoice',
    label: 'Buat Invoice Penjualan',
    hint: 'Keuangan & Kasir',
    target: 'finance',
    icon: <FilePlus2 className="h-4 w-4 text-blue-600" />,
  },
  {
    id: 'new-customer',
    label: 'Registrasi Klien & Pasien',
    hint: 'CRM & Sub-Akun Hewan',
    target: 'customers',
    icon: <UserPlus className="h-4 w-4 text-emerald-600" />,
  },
  {
    id: 'new-restock',
    label: 'Catat Pengisian Stok (Restock)',
    hint: 'Produk & Inventaris FEFO',
    target: 'products',
    icon: <PackagePlus className="h-4 w-4 text-amber-600" />,
  },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigate,
  customers = [],
  products = [],
  services = [],
  invoices = [],
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) onClose();
      } else if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = QUICK_ACTIONS.filter(
    (a) =>
      a.label.toLowerCase().includes(q) ||
      a.hint.toLowerCase().includes(q)
  );

  const entityMatches: Array<{ id: string; title: string; subtitle: string; target: NavModuleKey; icon: React.ReactNode }> = q
    ? [
        ...customers
          .filter((c) => c.fullName.toLowerCase().includes(q) || c.recordNumber.toLowerCase().includes(q) || c.subAccounts.some((s) => s.name.toLowerCase().includes(q)))
          .slice(0, 4)
          .map((c) => ({
            id: `cust-${c.id}`,
            title: c.fullName,
            subtitle: `${c.recordNumber}${c.subAccounts[0] ? ` • Pasien: ${c.subAccounts.map((s) => s.name).join(', ')}` : ''}`,
            target: 'customers' as NavModuleKey,
            icon: <Users className="h-4 w-4 text-emerald-600" />,
          })),
        ...products
          .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
          .slice(0, 4)
          .map((p) => ({
            id: `prd-${p.id}`,
            title: p.name,
            subtitle: `SKU: ${p.sku} • Stok: ${p.qtyAvailable}`,
            target: 'products' as NavModuleKey,
            icon: <Package className="h-4 w-4 text-amber-600" />,
          })),
        ...services
          .filter((s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q))
          .slice(0, 3)
          .map((s) => ({
            id: `svc-${s.id}`,
            title: s.name,
            subtitle: `Servis • Rp ${s.basePrice.toLocaleString('id-ID')}`,
            target: 'services' as NavModuleKey,
            icon: <Stethoscope className="h-4 w-4 text-teal-600" />,
          })),
        ...invoices
          .filter((i) => i.invoiceNo.toLowerCase().includes(q) || i.customerName.toLowerCase().includes(q))
          .slice(0, 3)
          .map((i) => ({
            id: `inv-${i.id}`,
            title: i.invoiceNo,
            subtitle: `${i.customerName} • ${i.paymentStatus}`,
            target: 'finance' as NavModuleKey,
            icon: <ReceiptText className="h-4 w-4 text-blue-600" />,
          })),
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/45 px-3 pt-14 backdrop-blur-xs sm:px-4 sm:pt-24"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border bg-white"
        style={{
          borderColor: 'var(--border-default)',
          boxShadow: 'var(--shadow-popover)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--border-default)' }}
        >
          <Search className="h-4 w-4 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari klien, pasien, SKU, invoice, atau pilih tindakan cepat..."
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {entityMatches.length > 0 && (
            <>
              <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Hasil Pencarian Data Klinik ({entityMatches.length})
              </div>
              {entityMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onNavigate(m.target);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition hover:bg-slate-100"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100">{m.icon}</div>
                    <div>
                      <div className="text-sm font-medium">{m.title}</div>
                      <div className="text-xs text-slate-500">{m.subtitle}</div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold uppercase text-teal-700">{m.target}</span>
                </button>
              ))}
            </>
          )}

          <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Tindakan Cepat (Quick Create)
          </div>
          {filtered.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={() => {
                onNavigate(action.target);
                onClose();
              }}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition hover:bg-slate-100"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100">
                  {action.icon}
                </div>
                <div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {action.label}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {action.hint}
                  </div>
                </div>
              </div>
              <span className="text-xs text-slate-400">Enter ↵</span>
            </button>
          ))}
          {filtered.length === 0 && entityMatches.length === 0 && (
            <div className="px-4 py-6 text-center text-sm text-slate-500">
              Tidak ada hasil yang cocok dengan &ldquo;{query}&rdquo;.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
