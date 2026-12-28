export const ALLOWED_FIXED_AMOUNTS = [
  1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000, 13000,
] as const;

export interface CustomPaymentLinkRecord {
  id: number | string;
  linkUuid?: string;
  token?: string;
  linkToken?: string;
  razorpayAccountAlias?: string | null;
  razorpayPaymentLinkId?: string | null;
  razorpayPaymentLinkUrl?: string | null;
  publicPaymentUrl?: string;
  paymentType: 'FIXED' | 'CUSTOMER_ENTERED' | string;
  baseAmountInr?: number | null;
  baseAmountPaise?: number | null;
  gstPercent?: number | null;
  gstAmountInr?: number | null;
  gstAmountPaise?: number | null;
  totalAmountInr?: number | null;
  totalAmountPaise?: number | null;
  description: string;
  status: 'ACTIVE' | 'PAID' | 'EXPIRED' | 'CANCELLED' | string;
  rawStatus?: string | null;
  isPayable?: boolean;
  expiresAt?: string | null;
  expiresAtUtc?: string | null;
  createdAt?: string | null;
  createdAtUtc?: string | null;
  cancelledAt?: string | null;
  cancelledAtUtc?: string | null;
  createdByAdminId?: number | string | null;
  createdByName?: string | null;
  createdByEmail?: string | null;
  createdByRole?: string | null;
  customerCount?: number;
  successCount?: number;
  failedCount?: number;
  pendingCount?: number;
  collectedAmountPaise?: number;
  totalSuccessfulPayments?: number;
  totalAttempts?: number;
  totalCollectedPaise?: number;
}

export interface CustomPaymentLinksSummary {
  totalLinks: number;
  activeLinks: number;
  paidLinks: number;
  expiredLinks: number;
  cancelledLinks: number;
  totalSuccessfulPayments: number;
  totalCollectedPaise: number;
}

export interface CreatorSummaryRow {
  createdByAdminId?: number | string | null;
  createdByName?: string | null;
  createdByEmail?: string | null;
  createdByRole?: string | null;
  totalLinksCreated: number;
  totalSuccessfulPayments: number;
  totalCollectedPaise: number;
}

export interface LinkAuditLogRecord {
  id?: number | string;
  transactionId?: number | string | null;
  action?: string;
  eventType?: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  actorType?: string | null;
  details?: string | null;
  message?: string;
  description?: string;
  actorName?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  createdAt?: string | null;
  createdAtUtc?: string | null;
  metadata?: Record<string, unknown> | string | null;
}

export interface CustomerPaymentAttemptRecord {
  id?: number | string;
  transactionId?: number | string;
  transactionUuid?: string;
  customerId?: number | string;
  customerUuid?: string;
  fullName?: string | null;
  email?: string | null;
  mobile?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerMobile?: string | null;
  gstin?: string | null;
  companyName?: string | null;
  baseAmountPaise?: number | null;
  gstPercent?: number | null;
  gstAmountPaise?: number | null;
  totalAmountPaise?: number | null;
  amountPaise?: number | null;
  baseAmountInr?: number | null;
  gstAmountInr?: number | null;
  totalAmountInr?: number | null;
  amountInr?: number | null;
  status: string;
  razorpayPaymentId?: string | null;
  razorpayOrderId?: string | null;
  razorpayPaymentLinkId?: string | null;
  razorpayPaymentLinkUrl?: string | null;
  paymentMethod?: string | null;
  method?: string | null;
  verificationSource?: string | null;
  failureReason?: string | null;
  paidAt?: string | null;
  paidAtUtc?: string | null;
  createdAt?: string | null;
  createdAtUtc?: string | null;
}

export function getLinkStats(link: CustomPaymentLinkRecord) {
  const attempts = Number(link.customerCount ?? link.totalAttempts ?? 0);
  const paid = Number(link.successCount ?? link.totalSuccessfulPayments ?? 0);
  const collectedPaise = Number(link.collectedAmountPaise ?? link.totalCollectedPaise ?? 0);
  const createdRaw = link.createdAtUtc || link.createdAt || null;
  const expiresRaw = link.expiresAtUtc || link.expiresAt || null;
  const cancelledRaw = link.cancelledAtUtc || link.cancelledAt || null;
  const token = link.linkToken || link.token || '';
  return { attempts, paid, collectedPaise, createdRaw, expiresRaw, cancelledRaw, token };
}

export function formatInrFromRupees(rupees?: number | null): string {
  const num = Number(rupees ?? 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

export function formatInrFromPaise(paise?: number | null): string {
  const rupees = Number(paise ?? 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(rupees) ? rupees : 0);
}

export function resolveAmountDisplay(rec: {
  baseAmountPaise?: number | null;
  baseAmountInr?: number | null;
  gstAmountPaise?: number | null;
  gstAmountInr?: number | null;
  totalAmountPaise?: number | null;
  totalAmountInr?: number | null;
  amountPaise?: number | null;
  amountInr?: number | null;
}) {
  const baseInr =
    rec.baseAmountPaise !== undefined && rec.baseAmountPaise !== null
      ? Number(rec.baseAmountPaise) / 100
      : rec.baseAmountInr !== undefined && rec.baseAmountInr !== null
      ? Number(rec.baseAmountInr)
      : null;

  const gstInr =
    rec.gstAmountPaise !== undefined && rec.gstAmountPaise !== null
      ? Number(rec.gstAmountPaise) / 100
      : rec.gstAmountInr !== undefined && rec.gstAmountInr !== null
      ? Number(rec.gstAmountInr)
      : baseInr !== null
      ? Math.round(baseInr * 0.18 * 100) / 100
      : null;

  const totalInr =
    rec.totalAmountPaise !== undefined && rec.totalAmountPaise !== null
      ? Number(rec.totalAmountPaise) / 100
      : rec.totalAmountInr !== undefined && rec.totalAmountInr !== null
      ? Number(rec.totalAmountInr)
      : rec.amountPaise !== undefined && rec.amountPaise !== null
      ? Number(rec.amountPaise) / 100
      : rec.amountInr !== undefined && rec.amountInr !== null
      ? Number(rec.amountInr)
      : baseInr !== null && gstInr !== null
      ? Math.round((baseInr + gstInr) * 100) / 100
      : null;

  return { baseInr, gstInr, totalInr };
}

export function formatIstDateTime(raw?: string | null): { date: string; time: string } {
  if (!raw) return { date: '-', time: '' };
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return { date: String(raw), time: '' };

  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);

  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
    .format(d)
    .toUpperCase();

  return { date, time };
}

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export const LINK_STATUS_BADGE: Record<string, { pill: string; dot: string }> = {
  ACTIVE: {
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    dot: 'bg-emerald-500',
  },
  PAID: {
    pill: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
    dot: 'bg-blue-500',
  },
  EXPIRED: {
    pill: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    dot: 'bg-amber-500',
  },
  CANCELLED: {
    pill: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    dot: 'bg-rose-500',
  },
};

export const ATTEMPT_STATUS_BADGE: Record<string, string> = {
  PAID: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  INITIATED: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  CANCELLED: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  EXPIRED: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
};
