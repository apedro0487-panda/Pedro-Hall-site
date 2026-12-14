import crypto from 'node:crypto';

export type UserRole = 'user' | 'seller' | 'advertiser' | 'publisher' | 'admin';

export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'payment_failed'
  | 'refunded';

export type CampaignStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'active'
  | 'paused'
  | 'completed'
  | 'rejected'
  | 'expired';

export const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  user: [
    'products:read',
    'cart:manage',
    'orders:create',
    'orders:read_own',
    'reviews:create',
    'discussions:read',
    'discussions:write',
    'messages:send',
    'notifications:read',
  ],
  seller: [
    'products:read',
    'products:manage_own',
    'orders:read_seller',
    'orders:fulfill',
    'campaigns:create_internal',
    'campaigns:read_own',
    'seller:analytics',
    'cart:manage',
    'orders:create',
    'orders:read_own',
    'discussions:read',
    'discussions:write',
    'messages:send',
    'notifications:read',
  ],
  advertiser: [
    'products:read',
    'campaigns:create_external',
    'campaigns:read_own',
    'advertiser:analytics',
    'discussions:read',
    'discussions:write',
    'messages:send',
    'notifications:read',
  ],
  publisher: [
    'products:read',
    'placements:manage',
    'campaigns:review',
    'campaigns:read_all',
    'publisher:analytics',
    'discussions:read',
    'discussions:write',
    'messages:send',
    'notifications:read',
  ],
  admin: ['*'],
};

export function hasPermission(roles: UserRole[], permission: string): boolean {
  for (const role of roles) {
    const perms = ROLE_PERMISSIONS[role];
    if (!perms) continue;
    if (perms.includes('*') || perms.includes(permission)) {
      return true;
    }
  }
  return false;
}

const VALID_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['paid', 'payment_failed', 'cancelled'],
  paid: ['processing', 'cancelled', 'refunded'],
  processing: ['shipped', 'cancelled', 'refunded'],
  shipped: ['delivered', 'refunded'],
  delivered: ['refunded'],
  cancelled: [],
  payment_failed: ['pending_payment', 'cancelled'],
  refunded: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return VALID_ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

const VALID_CAMPAIGN_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  draft: ['pending', 'cancelled' as CampaignStatus].filter((s) => s !== 'cancelled') as CampaignStatus[],
  pending: ['approved', 'rejected', 'draft'],
  approved: ['active', 'paused', 'completed', 'expired'],
  active: ['paused', 'completed', 'expired'],
  paused: ['active', 'completed', 'expired'],
  completed: [],
  rejected: ['draft', 'pending'],
  expired: [],
};

export function canTransitionCampaign(from: CampaignStatus, to: CampaignStatus): boolean {
  return VALID_CAMPAIGN_TRANSITIONS[from]?.includes(to) ?? false;
}

export interface CartCalcItem {
  productId: number;
  title: string;
  unitPriceCents: number;
  quantity: number;
  availableStock: number;
}

export interface CartTotals {
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  totalCents: number;
  appliedPromo: string | null;
}

export function validateCartStock(items: CartCalcItem[]): string[] {
  const errors: string[] = [];
  for (const item of items) {
    if (item.quantity <= 0) {
      errors.push(`${item.title}: quantity must be at least 1`);
    } else if (item.quantity > item.availableStock) {
      errors.push(`${item.title}: requested ${item.quantity}, only ${item.availableStock} in stock`);
    }
  }
  return errors;
}

export function calculateCartTotals(
  items: Pick<CartCalcItem, 'unitPriceCents' | 'quantity'>[],
  promoCode?: string | null
): CartTotals {
  const subtotalCents = items.reduce(
    (sum, item) => sum + Math.max(0, item.unitPriceCents) * Math.max(0, item.quantity),
    0
  );

  const normalizedPromo = promoCode?.trim().toUpperCase() || null;
  let discountCents = 0;
  let appliedPromo: string | null = null;

  if ((normalizedPromo === 'MERIDIAN10' || normalizedPromo === 'PEDRO10') && subtotalCents > 0) {
    discountCents = Math.round(subtotalCents * 0.1);
    appliedPromo = normalizedPromo;
  } else if (normalizedPromo === 'WELCOME20' && subtotalCents >= 5000) {
    discountCents = 2000;
    appliedPromo = 'WELCOME20';
  }

  const discountedSubtotal = Math.max(0, subtotalCents - discountCents);
  let shippingCents = 0;
  if (subtotalCents > 0) {
    if (normalizedPromo === 'FREESHIP') {
      shippingCents = 0;
      appliedPromo = 'FREESHIP';
    } else {
      shippingCents = discountedSubtotal >= 15000 ? 0 : 1200;
    }
  }

  return {
    subtotalCents,
    discountCents,
    shippingCents,
    totalCents: discountedSubtotal + shippingCents,
    appliedPromo,
  };
}

export function validateTopUpCents(amountCents: number): { valid: boolean; reason?: string } {
  if (!Number.isFinite(amountCents) || !Number.isInteger(amountCents)) {
    return { valid: false, reason: 'Top-up amount must be a whole number of cents' };
  }
  if (amountCents < 500) {
    return { valid: false, reason: 'Minimum top-up amount is $5.00' };
  }
  if (amountCents > 1_000_000) {
    return { valid: false, reason: 'Maximum single top-up amount is $10,000.00' };
  }
  return { valid: true };
}

export function calculateCtr(impressions: number, clicks: number): number {
  if (impressions <= 0) return 0;
  return Number(((clicks / impressions) * 100).toFixed(2));
}

export function isCampaignDeliverable(
  campaign: {
    status: CampaignStatus;
    startDate: string;
    endDate: string;
    budgetCents: number;
    spentCents: number;
  },
  now = new Date()
): boolean {
  if (campaign.status !== 'approved' && campaign.status !== 'active') {
    return false;
  }
  if (campaign.spentCents >= campaign.budgetCents) {
    return false;
  }
  const start = new Date(campaign.startDate).getTime();
  const end = new Date(campaign.endDate).getTime();
  const current = now.getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return false;
  return current >= start && current <= end;
}

export function computeAdEventCostCents(
  eventType: 'impression' | 'click',
  bidModel: 'cpm' | 'cpc',
  bidAmountCents: number
): number {
  if (bidAmountCents <= 0) return 0;
  if (eventType === 'impression' && bidModel === 'cpm') {
    return Math.max(1, Math.round(bidAmountCents / 1000));
  }
  if (eventType === 'click' && bidModel === 'cpc') {
    return bidAmountCents;
  }
  return eventType === 'click' ? 25 : 1;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function sanitizeUrl(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function generateOrderNumber(seqId: number, now = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  return `MRD-${yyyy}${mm}${dd}-${String(seqId).padStart(5, '0')}`;
}
