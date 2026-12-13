import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { api } from '../services/api';

interface MaskedCostCellProps {
  productId: string;
  initialCostPrice: number | null;
  costMasked: boolean;
}

export const MaskedCostCell: React.FC<MaskedCostCellProps> = ({
  productId,
  initialCostPrice,
  costMasked,
}) => {
  const [revealedPrice, setRevealedPrice] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (revealedPrice === null) return;
    const timer = window.setTimeout(() => setRevealedPrice(null), 30000);
    return () => window.clearTimeout(timer);
  }, [revealedPrice]);

  if (costMasked && initialCostPrice === null && revealedPrice === null) {
    const handleReveal = async () => {
      setLoading(true);
      setDenied(false);
      try {
        const res = await api.revealProductCost(productId);
        setRevealedPrice(res.costPrice);
      } catch {
        setDenied(true);
      } finally {
        setLoading(false);
      }
    };

    return (
      <button
        type="button"
        onClick={handleReveal}
        disabled={loading}
        title="Klik untuk membuka HPP (tercatat ke Audit Log)"
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition hover:opacity-85"
        style={{
          backgroundColor: denied ? 'var(--status-danger-bg)' : 'var(--status-locked-bg)',
          color: denied ? 'var(--status-danger-fg)' : 'var(--status-locked-fg)',
        }}
      >
        {denied ? <Lock className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        <span className="tabular-nums">
          {loading ? 'Memuat...' : denied ? 'Izin Ditolak' : 'Rp ••••••'}
        </span>
      </button>
    );
  }

  const displayValue = revealedPrice ?? initialCostPrice ?? 0;

  return (
    <div className="inline-flex items-center gap-1.5">
      <span className="tabular-nums text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
        Rp {displayValue.toLocaleString('id-ID')}
      </span>
      {revealedPrice !== null && (
        <button
          type="button"
          onClick={() => setRevealedPrice(null)}
          className="text-slate-400 hover:text-slate-600"
          title="Sembunyikan HPP"
        >
          <EyeOff className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};
