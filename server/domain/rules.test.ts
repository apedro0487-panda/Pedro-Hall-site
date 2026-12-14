import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartTotals,
  calculateCtr,
  canTransitionCampaign,
  canTransitionOrder,
  computeAdEventCostCents,
  generateOrderNumber,
  hasPermission,
  hashPassword,
  isCampaignDeliverable,
  sanitizeUrl,
  validateCartStock,
  validateTopUpCents,
  verifyPassword,
} from './rules';

test('RBAC permissions enforce least privilege and admin wildcard', () => {
  assert.equal(hasPermission(['user'], 'products:read'), true);
  assert.equal(hasPermission(['user'], 'campaigns:review'), false);
  assert.equal(hasPermission(['seller'], 'products:manage_own'), true);
  assert.equal(hasPermission(['seller'], 'campaigns:review'), false);
  assert.equal(hasPermission(['publisher'], 'campaigns:review'), true);
  assert.equal(hasPermission(['admin'], 'anything:whatsoever'), true);
});

test('Order lifecycle transitions enforce valid state machine', () => {
  assert.equal(canTransitionOrder('pending_payment', 'paid'), true);
  assert.equal(canTransitionOrder('pending_payment', 'shipped'), false);
  assert.equal(canTransitionOrder('paid', 'processing'), true);
  assert.equal(canTransitionOrder('processing', 'shipped'), true);
  assert.equal(canTransitionOrder('shipped', 'delivered'), true);
  assert.equal(canTransitionOrder('delivered', 'cancelled'), false);
  assert.equal(canTransitionOrder('delivered', 'refunded'), true);
});

test('Campaign lifecycle transitions enforce publisher review and execution flow', () => {
  assert.equal(canTransitionCampaign('draft', 'pending'), true);
  assert.equal(canTransitionCampaign('draft', 'active'), false);
  assert.equal(canTransitionCampaign('pending', 'approved'), true);
  assert.equal(canTransitionCampaign('pending', 'rejected'), true);
  assert.equal(canTransitionCampaign('approved', 'active'), true);
  assert.equal(canTransitionCampaign('active', 'paused'), true);
  assert.equal(canTransitionCampaign('completed', 'active'), false);
});

test('Cart totals calculate discounts, free shipping threshold, and stock errors', () => {
  const stockErrors = validateCartStock([
    { productId: 1, title: 'Keyboard', unitPriceCents: 18000, quantity: 3, availableStock: 2 },
  ]);
  assert.equal(stockErrors.length, 1);

  const underFreeShip = calculateCartTotals([{ unitPriceCents: 4500, quantity: 2 }]);
  assert.equal(underFreeShip.subtotalCents, 9000);
  assert.equal(underFreeShip.shippingCents, 1200);
  assert.equal(underFreeShip.totalCents, 10200);

  const withPromo = calculateCartTotals([{ unitPriceCents: 20000, quantity: 1 }], 'MERIDIAN10');
  assert.equal(withPromo.discountCents, 2000);
  assert.equal(withPromo.shippingCents, 0);
  assert.equal(withPromo.totalCents, 18000);
  assert.equal(withPromo.appliedPromo, 'MERIDIAN10');

  const withPedroPromo = calculateCartTotals([{ unitPriceCents: 20000, quantity: 1 }], 'PEDRO10');
  assert.equal(withPedroPromo.discountCents, 2000);
  assert.equal(withPedroPromo.totalCents, 18000);
  assert.equal(withPedroPromo.appliedPromo, 'PEDRO10');
});

test('Wallet top-up validation enforces min/max bounds and whole cents', () => {
  assert.equal(validateTopUpCents(500).valid, true);
  assert.equal(validateTopUpCents(10000).valid, true);
  assert.equal(validateTopUpCents(499).valid, false);
  assert.equal(validateTopUpCents(1_000_001).valid, false);
  assert.equal(validateTopUpCents(12.5).valid, false);
});

test('Advertising CTR, deliverability, and cost math', () => {
  assert.equal(calculateCtr(0, 0), 0);
  assert.equal(calculateCtr(1000, 35), 3.5);

  const now = new Date('2026-12-13T12:00:00Z');
  assert.equal(
    isCampaignDeliverable(
      {
        status: 'active',
        startDate: '2026-12-01T00:00:00Z',
        endDate: '2026-12-31T23:59:59Z',
        budgetCents: 50000,
        spentCents: 10000,
      },
      now
    ),
    true
  );

  assert.equal(
    isCampaignDeliverable(
      {
        status: 'active',
        startDate: '2026-12-01T00:00:00Z',
        endDate: '2026-12-31T23:59:59Z',
        budgetCents: 50000,
        spentCents: 50000,
      },
      now
    ),
    false
  );

  assert.equal(computeAdEventCostCents('click', 'cpc', 150), 150);
  assert.equal(computeAdEventCostCents('impression', 'cpm', 2000), 2);
});

test('Password hashing, URL sanitization, and order number formatting', () => {
  const hashed = hashPassword('MeridianPass!2026');
  assert.equal(verifyPassword('MeridianPass!2026', hashed), true);
  assert.equal(verifyPassword('WrongPass', hashed), false);

  assert.equal(sanitizeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeUrl('data:text/html,<script>'), '');
  assert.equal(sanitizeUrl('https://example.com/banner.png'), 'https://example.com/banner.png');
  assert.equal(sanitizeUrl('/src/assets/images/test.jpg'), '/src/assets/images/test.jpg');

  const orderNo = generateOrderNumber(42, new Date('2026-12-13T10:00:00Z'));
  assert.equal(orderNo, 'MRD-20261213-00042');
});
