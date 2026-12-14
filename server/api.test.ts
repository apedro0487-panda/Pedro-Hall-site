import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { createApp } from './app';
import { getDb } from './db';
import { seedDatabase } from './seed';
import { attachWebSocketServer } from './ws';

let baseUrl = '';
let wsUrl = '';
let httpServer: http.Server;
let closeWs: () => void;

test.before(async () => {
  const db = getDb(':memory:');
  seedDatabase(db);
  httpServer = http.createServer();
  const realtime = attachWebSocketServer(httpServer, db);
  const app = createApp(db, realtime);
  httpServer.on('request', app);
  closeWs = () => realtime.close();

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
});

test.after(() => {
  closeWs?.();
  httpServer?.close();
});

async function api(path: string, options: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const json = await res.json();
  return { status: res.status, json };
}

test('Auth & RBAC protect admin and publisher endpoints on backend', async () => {
  const unauthed = await api('/api/v1/admin/users');
  assert.equal(unauthed.status, 401);

  const userLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'user@meridian.local', password: 'MeridianDemo!2026' }),
  });
  assert.equal(userLogin.status, 200);
  const userToken = userLogin.json.data.token as string;

  const adminAttempt = await api('/api/v1/admin/users', {}, userToken);
  assert.equal(adminAttempt.status, 403);

  const pubAttempt = await api(
    '/api/v1/campaigns/3/review',
    { method: 'POST', body: JSON.stringify({ decision: 'approve' }) },
    userToken
  );
  assert.equal(pubAttempt.status, 403);
});

test('Marketplace cart, checkout, order lifecycle, and refund workflow work end-to-end', async () => {
  const userLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'user@meridian.local', password: 'MeridianDemo!2026' }),
  });
  const userToken = userLogin.json.data.token as string;

  const productsRes = await api('/api/v1/products');
  assert.equal(productsRes.status, 200);
  const firstProduct = productsRes.json.data[0];

  const addRes = await api(
    '/api/v1/cart/items',
    { method: 'POST', body: JSON.stringify({ productId: firstProduct.id, quantity: 1 }) },
    userToken
  );
  assert.equal(addRes.status, 200);
  assert.equal(addRes.json.data.items.length, 1);

  const orderRes = await api(
    '/api/v1/orders',
    {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: 'test_checkout_idem_1',
        shippingAddress: {
          fullName: 'Elena Park',
          line1: '100 Pine St',
          city: 'Seattle',
          state: 'WA',
          postalCode: '98101',
        },
      }),
    },
    userToken
  );
  assert.equal(orderRes.status, 201);
  assert.equal(orderRes.json.data.order.status, 'paid');
  assert.equal(orderRes.json.data.paymentResult.isTestMode, true);

  const orderId = orderRes.json.data.order.id as number;
  const sellerLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'seller@meridian.local', password: 'MeridianDemo!2026' }),
  });
  const sellerToken = sellerLogin.json.data.token as string;

  const shipRes = await api(
    `/api/v1/orders/${orderId}/status`,
    { method: 'PATCH', body: JSON.stringify({ status: 'processing' }) },
    sellerToken
  );
  assert.equal(shipRes.status, 200);
  assert.equal(shipRes.json.data.status, 'processing');

  const refundRes = await api(
    `/api/v1/orders/${orderId}/refund`,
    { method: 'POST', body: JSON.stringify({ reason: 'Integration test refund' }) },
    sellerToken
  );
  assert.equal(refundRes.status, 200);
  assert.equal(refundRes.json.data.refunded, true);
});

test('Hybrid advertising approval and idempotent event tracking', async () => {
  const advLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'advertiser@meridian.local', password: 'MeridianDemo!2026' }),
  });
  const advToken = advLogin.json.data.token as string;

  const createRes = await api(
    '/api/v1/campaigns',
    {
      method: 'POST',
      body: JSON.stringify({
        name: 'Winter Launch Banner',
        placementId: 1,
        bidModel: 'cpc',
        bidAmountCents: 110,
        budgetCents: 50000,
        startDate: '2026-12-01T00:00:00Z',
        endDate: '2027-02-01T00:00:00Z',
        headline: 'Studio Acoustic Panels',
        bodyCopy: 'Precision studio absorption.',
        ctaLabel: 'Shop Now',
        targetUrl: 'https://nordik-acoustics.example.com',
        submitImmediately: true,
      }),
    },
    advToken
  );
  assert.equal(createRes.status, 201);
  const campaignId = createRes.json.data.id as number;
  assert.equal(createRes.json.data.status, 'pending');

  const pubLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'publisher@meridian.local', password: 'MeridianDemo!2026' }),
  });
  const pubToken = pubLogin.json.data.token as string;

  const approveRes = await api(
    `/api/v1/campaigns/${campaignId}/review`,
    { method: 'POST', body: JSON.stringify({ decision: 'approve', notes: 'Looks clean' }) },
    pubToken
  );
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.json.data.status, 'active');

  const track1 = await api('/api/v1/ads/track', {
    method: 'POST',
    body: JSON.stringify({ campaignId, eventType: 'click', eventKey: 'idem_click_999' }),
  });
  assert.equal(track1.status, 200);
  assert.equal(track1.json.data.recorded, true);

  const trackDup = await api('/api/v1/ads/track', {
    method: 'POST',
    body: JSON.stringify({ campaignId, eventType: 'click', eventKey: 'idem_click_999' }),
  });
  assert.equal(trackDup.status, 200);
  assert.equal(trackDup.json.data.deduplicated, true);
});

test('Community forum and real-time WebSocket messaging deliver events live', async () => {
  const userLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'user@meridian.local', password: 'MeridianDemo!2026' }),
  });
  const sellerLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'seller@meridian.local', password: 'MeridianDemo!2026' }),
  });
  const userToken = userLogin.json.data.token as string;
  const sellerToken = sellerLogin.json.data.token as string;

  // Community thread + comment
  const discRes = await api(
    '/api/v1/discussions',
    {
      method: 'POST',
      body: JSON.stringify({
        categoryId: 1,
        title: 'Best desk lighting color temperature',
        body: 'Testing 3000K vs 4000K warm architectural lighting for color grading.',
      }),
    },
    userToken
  );
  assert.equal(discRes.status, 201);

  // Real-time WebSocket reception on seller socket when user sends message
  const sellerWs = new WebSocket(`${wsUrl}?token=${encodeURIComponent(sellerToken)}`);
  await new Promise<void>((resolve, reject) => {
    sellerWs.once('open', () => resolve());
    sellerWs.once('error', reject);
  });

  const receivedPromise = new Promise<{ event: string; data: { body: string } }>((resolve) => {
    sellerWs.on('message', (raw) => {
      const parsed = JSON.parse(String(raw));
      if (parsed.event === 'message:created') {
        resolve(parsed);
      }
    });
  });

  const msgRes = await api(
    '/api/v1/conversations/1/messages',
    { method: 'POST', body: JSON.stringify({ body: 'Live WebSocket ping check!' }) },
    userToken
  );
  assert.equal(msgRes.status, 201);

  const wsPayload = await receivedPromise;
  assert.equal(wsPayload.event, 'message:created');
  assert.equal(wsPayload.data.body, 'Live WebSocket ping check!');
  sellerWs.close();
});

test('Project ZIP export requires admin and OpenAPI documentation responds cleanly', async () => {
  const docsRes = await fetch(`${baseUrl}/api/documentation`);
  assert.equal(docsRes.status, 200);
  const docsHtml = await docsRes.text();
  assert.ok(docsHtml.includes('Pedro Hall OpenAPI 3.0 Reference'));

  const unauthedZip = await fetch(`${baseUrl}/api/v1/export/project.zip`);
  assert.equal(unauthedZip.status, 401);

  const adminLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@meridian.local', password: 'MeridianDemo!2026' }),
  });
  const adminToken = adminLogin.json.data.token as string;

  const zipRes = await fetch(`${baseUrl}/api/v1/export/project.zip`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(zipRes.status, 200);
  const buf = new Uint8Array(await zipRes.arrayBuffer());
  assert.ok(buf.byteLength > 1000);
  assert.equal(buf[0], 0x50); // 'P'
  assert.equal(buf[1], 0x4b); // 'K'
});

test('Rapid tab navigation burst does not trigger 429 rate limit errors', async () => {
  const loginRes = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'user@meridian.local', password: 'MeridianDemo!2026' }),
  });
  assert.equal(loginRes.status, 200);
  const token = loginRes.json.data.token as string;

  const paths = ['/api/v1/products', '/api/v1/discussions', '/api/v1/ad-placements', '/api/v1/dashboard'];
  const batch = Array.from({ length: 300 }, (_, idx) => api(paths[idx % paths.length], {}, token));
  const results = await Promise.all(batch);
  const rateLimited = results.filter((r) => r.status === 429);
  assert.equal(rateLimited.length, 0);
  assert.ok(results.every((r) => r.status === 200));
});

test('User wallet top-up, wallet checkout, insufficient balance guard, refund-to-wallet, and admin credit', async () => {
  const userLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'user@meridian.local', password: 'MeridianDemo!2026' }),
  });
  assert.equal(userLogin.status, 200);
  const userToken = userLogin.json.data.token as string;
  const userId = userLogin.json.data.user.id as number;

  const initialWallet = await api('/api/v1/wallet', {}, userToken);
  assert.equal(initialWallet.status, 200);
  const startBalance = initialWallet.json.data.balanceCents as number;

  // Top up $100.00
  const topUpRes = await api(
    '/api/v1/wallet/top-up',
    {
      method: 'POST',
      body: JSON.stringify({ amountCents: 10000, paymentSource: 'card_demo', note: 'Test self top-up' }),
    },
    userToken
  );
  assert.equal(topUpRes.status, 201);
  assert.equal(topUpRes.json.data.balanceCents, startBalance + 10000);
  assert.equal(topUpRes.json.data.transaction.type, 'top_up');

  // Admin credits $50.00 to user wallet
  const adminLogin = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@meridian.local', password: 'MeridianDemo!2026' }),
  });
  const adminToken = adminLogin.json.data.token as string;
  const adminCreditRes = await api(
    `/api/v1/admin/users/${userId}/wallet-credit`,
    { method: 'POST', body: JSON.stringify({ amountCents: 5000, note: 'Support credit' }) },
    adminToken
  );
  assert.equal(adminCreditRes.status, 200);
  assert.equal(adminCreditRes.json.data.walletBalanceCents, startBalance + 15000);

  // Add item to cart and pay with Pedro Hall Wallet
  const productsRes = await api('/api/v1/products');
  const affordableProd = productsRes.json.data.find((p: { price_cents: number }) => p.price_cents <= startBalance + 15000);
  assert.ok(affordableProd);

  await api(
    '/api/v1/cart/items',
    { method: 'POST', body: JSON.stringify({ productId: affordableProd.id, quantity: 1 }) },
    userToken
  );

  const walletOrderRes = await api(
    '/api/v1/orders',
    {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: 'test_wallet_order_1',
        paymentMethod: 'wallet',
        shippingAddress: {
          fullName: 'Elena Park',
          line1: '100 Pine St',
          city: 'Seattle',
          state: 'WA',
          postalCode: '98101',
        },
      }),
    },
    userToken
  );
  assert.equal(walletOrderRes.status, 201);
  assert.equal(walletOrderRes.json.data.order.status, 'paid');
  assert.equal(walletOrderRes.json.data.paymentResult.provider, 'wallet');
  const orderTotalCents = walletOrderRes.json.data.order.total_cents as number;
  const walletOrderId = walletOrderRes.json.data.order.id as number;

  const afterOrderWallet = await api('/api/v1/wallet', {}, userToken);
  assert.equal(afterOrderWallet.json.data.balanceCents, startBalance + 15000 - orderTotalCents);

  // Refunding a wallet-paid order restores funds to the user's wallet
  const refundRes = await api(
    `/api/v1/orders/${walletOrderId}/refund`,
    { method: 'POST', body: JSON.stringify({ reason: 'Wallet refund test' }) },
    adminToken
  );
  assert.equal(refundRes.status, 200);
  assert.equal(refundRes.json.data.refunded, true);

  const afterRefundWallet = await api('/api/v1/wallet', {}, userToken);
  assert.equal(afterRefundWallet.json.data.balanceCents, startBalance + 15000);

  // Guard against insufficient wallet balance (add high-qty cart exceeding wallet balance)
  await api(
    '/api/v1/cart/items',
    { method: 'POST', body: JSON.stringify({ productId: affordableProd.id, quantity: 99 }) },
    userToken
  );
  // Check exact balance vs cost: if still under stock, let's test insufficient balance if cart total > balance
  const cartSnap = await api('/api/v1/cart', {}, userToken);
  if (cartSnap.json.data.totals.totalCents > afterRefundWallet.json.data.balanceCents) {
    const failOrder = await api(
      '/api/v1/orders',
      {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: 'test_wallet_insufficient_1',
          paymentMethod: 'wallet',
          shippingAddress: {
            fullName: 'Elena Park',
            line1: '100 Pine St',
            city: 'Seattle',
            state: 'WA',
            postalCode: '98101',
          },
        }),
      },
      userToken
    );
    assert.equal(failOrder.status, 422);
    assert.equal(failOrder.json.error.code, 'INSUFFICIENT_WALLET_BALANCE');
  }
});
