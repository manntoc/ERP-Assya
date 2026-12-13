import React from 'react';

const STATUS_STYLES: Record<string, { bg: string; fg: string; label?: string }> = {
  ACTIVE: { bg: 'var(--status-success-bg)', fg: 'var(--status-success-fg)', label: 'Aktif' },
  PAID: { bg: 'var(--status-success-bg)', fg: 'var(--status-success-fg)', label: 'Lunas' },
  COMPLETED: { bg: 'var(--status-success-bg)', fg: 'var(--status-success-fg)', label: 'Selesai' },
  CONFIRMED: { bg: 'var(--brand-primary-soft)', fg: 'var(--brand-primary)', label: 'Dikonfirmasi' },
  CHECKED_IN: { bg: 'var(--status-info-bg)', fg: 'var(--status-info-fg)', label: 'Check-In' },
  CALLED: { bg: 'var(--status-info-bg)', fg: 'var(--status-info-fg)', label: 'Dipanggil' },
  IN_SERVICE: { bg: 'var(--status-info-bg)', fg: 'var(--status-info-fg)', label: 'Dilayani' },
  IN_PROGRESS: { bg: 'var(--status-info-bg)', fg: 'var(--status-info-fg)', label: 'Berlangsung' },
  READY_FOR_PAYMENT: { bg: 'var(--status-warning-bg)', fg: 'var(--status-warning-fg)', label: 'Siap Bayar' },
  WAITING: { bg: 'var(--status-warning-bg)', fg: 'var(--status-warning-fg)', label: 'Menunggu' },
  PENDING: { bg: 'var(--status-warning-bg)', fg: 'var(--status-warning-fg)', label: 'Menunggu' },
  PARTIALLY_PAID: { bg: 'var(--status-warning-bg)', fg: 'var(--status-warning-fg)', label: 'Sebagian' },
  DRAFT: { bg: 'var(--bg-surface-subtle)', fg: 'var(--text-secondary)', label: 'Draf' },
  UNPAID: { bg: 'var(--status-danger-bg)', fg: 'var(--status-danger-fg)', label: 'Belum Lunas' },
  CANCELLED: { bg: 'var(--status-danger-bg)', fg: 'var(--status-danger-fg)', label: 'Dibatalkan' },
  VOID: { bg: 'var(--status-danger-bg)', fg: 'var(--status-danger-fg)', label: 'Batal' },
  NO_SHOW: { bg: 'var(--status-danger-bg)', fg: 'var(--status-danger-fg)', label: 'Tidak Hadir' },
  INACTIVE: { bg: 'var(--bg-surface-subtle)', fg: 'var(--text-muted)', label: 'Nonaktif' },
};

interface StatusPillProps {
  status: string;
  customLabel?: string;
}

export const StatusPill: React.FC<StatusPillProps> = ({ status, customLabel }) => {
  const style = STATUS_STYLES[status] ?? {
    bg: 'var(--bg-surface-subtle)',
    fg: 'var(--text-secondary)',
  };

  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight"
      style={{ backgroundColor: style.bg, color: style.fg }}
    >
      {customLabel ?? style.label ?? status}
    </span>
  );
};
