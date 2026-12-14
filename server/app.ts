import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import express, { type Express, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from './db';
import {
  calculateCartTotals,
  calculateCtr,
  canTransitionCampaign,
  canTransitionOrder,
  computeAdEventCostCents,
  generateOrderNumber,
  hashPassword,
  isCampaignDeliverable,
  sanitizeUrl,
  validateCartStock,
  validateTopUpCents,
  verifyPassword,
  type CampaignStatus,
  type OrderStatus,
  type UserRole,
} from './domain/rules';
import {
  createAuthMiddleware,
  createNotification,
  createRateLimiter,
  createSession,
  loadUserById,
  recordAuditLog,
  requireAuth,
  requireRole,
  type AuthedRequest,
} from './services/auth';
import { buildOpenApiSpec, renderSwaggerHtml } from './services/openapi';
import {
  isStripeConfigured,
  processOrderPayment,
  processOrderRefund,
  verifyStripeWebhookSignature,
} from './services/payment';
import type { RealtimeHub } from './ws';

function ok<T>(res: Response, data: T, status = 200, meta?: Record<string, unknown>) {
  res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
}

function fail(res: Response, status: number, code: string, message: string, details?: unknown) {
  res.status(status).json({ success: false, error: { code, message, ...(details ? { details } : {}) } });
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'item'
  );
}

export function createApp(db: DatabaseSync, realtime?: RealtimeHub): Express {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Stripe webhook requires raw body before JSON parser
  app.post('/api/v1/payments/webhook', express.raw({ type: 'application/json' }), (req, res) => {
    const sig = req.headers['stripe-signature'] as string | undefined;
    const verification = verifyStripeWebhookSignature(req.body, sig);
    if (!verification.valid || !verification.event) {
      fail(res, 400, 'INVALID_SIGNATURE', verification.reason || 'Webhook signature rejected');
      return;
    }

    const event = verification.event;
    if (event.type === 'payment_intent.succeeded' || event.type === 'payment_intent.payment_failed') {
      const pi = event.data.object as { id: string; metadata?: { orderId?: string } };
      const orderId = Number(pi.metadata?.orderId || 0);
      if (orderId > 0) {
        const nextPaymentStatus = event.type === 'payment_intent.succeeded' ? 'succeeded' : 'failed';
        const nextOrderStatus = event.type === 'payment_intent.succeeded' ? 'paid' : 'payment_failed';
        runInTransaction(db, () => {
          db.prepare('UPDATE payments SET status = ? WHERE provider_ref = ?').run(nextPaymentStatus, pi.id);
          db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
            nextOrderStatus,
            orderId
          );
          recordAuditLog(db, null, `payment.webhook.${event.type}`, 'order', orderId, { providerRef: pi.id });
        });
      }
    }
    ok(res, { received: true });
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(createAuthMiddleware(db));

  const authLimiter = createRateLimiter(200, 60_000, 'auth');
  const writeLimiter = createRateLimiter(2500, 60_000, 'write');

  app.use('/api/v1', (req, res, next) => {
    if (req.path === '/auth/login' || req.path === '/auth/register') {
      authLimiter(req, res, next);
      return;
    }
    if (req.path === '/ads/track' || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    writeLimiter(req, res, next);
  });

  // OpenAPI & Swagger Documentation
  app.get('/api/v1/openapi.json', (req, res) => {
    const baseUrl = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
    res.json(buildOpenApiSpec(baseUrl));
  });

  app.get('/api/documentation', (_req, res) => {
    res.type('html').send(renderSwaggerHtml());
  });

  // Health & config status
  app.get('/api/v1/health', (_req, res) => {
    ok(res, {
      status: 'ok',
      stripeConfigured: isStripeConfigured(),
      paymentMode: isStripeConfigured() ? 'stripe' : 'test_mode',
      onlineUsers: realtime?.getOnlineUserIds().length ?? 0,
    });
  });

  // Public list of demo role accounts (without exposing passwords in responses except via explicit seeded login form hint)
  app.get('/api/v1/demo-accounts', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.email, GROUP_CONCAT(r.slug) as roles
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.email LIKE '%@meridian.local'
         GROUP BY u.id
         ORDER BY u.id ASC`
      )
      .all() as { id: number; name: string; email: string; roles: string }[];
    ok(res, rows.map((r) => ({ id: r.id, name: r.name, email: r.email, roles: r.roles.split(',') })));
  });

  // ==================== AUTH & PROFILE ====================
  app.post('/api/v1/auth/register', (req, res) => {
    const { name, email, password, accountType, storeName, brandName } = req.body || {};
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      fail(res, 422, 'VALIDATION_ERROR', 'Name must be at least 2 characters');
      return;
    }
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      fail(res, 422, 'VALIDATION_ERROR', 'Valid email is required');
      return;
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
      fail(res, 422, 'VALIDATION_ERROR', 'Password must be at least 8 characters');
      return;
    }

    const allowReg = db
      .prepare('SELECT value FROM publisher_settings WHERE key = ?')
      .get('allow_new_registrations') as { value: string } | undefined;
    if (allowReg?.value === 'false') {
      fail(res, 403, 'REGISTRATION_CLOSED', 'New registrations are currently paused by administrator');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      fail(res, 409, 'EMAIL_EXISTS', 'An account with this email already exists');
      return;
    }

    const roleSlug: UserRole =
      accountType === 'seller' || accountType === 'advertiser' ? accountType : 'user';

    const userId = runInTransaction(db, () => {
      const pwHash = hashPassword(password);
      const uRes = db
        .prepare("INSERT INTO users (name, email, password_hash, last_seen_at) VALUES (?, ?, ?, datetime('now'))")
        .run(name.trim(), cleanEmail, pwHash);
      const uid = Number(uRes.lastInsertRowid);

      const roleRow = db.prepare('SELECT id FROM roles WHERE slug = ?').get(roleSlug) as { id: number };
      db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(uid, roleRow.id);
      db.prepare('INSERT INTO notification_preferences (user_id) VALUES (?)').run(uid);

      if (roleSlug === 'seller') {
        const sName = (storeName && String(storeName).trim()) || `${name.trim()} Studio`;
        db.prepare('INSERT INTO sellers (user_id, store_name, slug) VALUES (?, ?, ?)').run(
          uid,
          sName,
          `${slugify(sName)}-${uid}`
        );
      } else if (roleSlug === 'advertiser') {
        const bName = (brandName && String(brandName).trim()) || `${name.trim()} Brand`;
        db.prepare('INSERT INTO advertisers (user_id, brand_name) VALUES (?, ?)').run(uid, bName);
      }

      createNotification(
        db,
        uid,
        'welcome',
        'Welcome to Pedro Hall',
        'Your account is ready across Marketplace, Wallet, Community, Messaging, and Dashboards.',
        'marketplace',
        realtime?.pushToUser
      );
      recordAuditLog(db, uid, 'user.registered', 'user', uid, { role: roleSlug });
      return uid;
    });

    const token = createSession(db, userId);
    const user = loadUserById(db, userId);
    ok(res, { token, user }, 201);
  });

  app.post('/api/v1/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      fail(res, 422, 'VALIDATION_ERROR', 'Email and password are required');
      return;
    }
    const row = db
      .prepare('SELECT id, password_hash, is_active FROM users WHERE email = ?')
      .get(String(email).trim().toLowerCase()) as
      | { id: number; password_hash: string; is_active: number }
      | undefined;

    if (!row || !verifyPassword(String(password), row.password_hash)) {
      fail(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      return;
    }
    if (!row.is_active) {
      fail(res, 403, 'ACCOUNT_SUSPENDED', 'This account has been suspended by an administrator');
      return;
    }
    const token = createSession(db, row.id);
    const user = loadUserById(db, row.id);
    recordAuditLog(db, row.id, 'user.logged_in', 'user', row.id);
    ok(res, { token, user });
  });

  app.post('/api/v1/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.tokenHash);
    }
    ok(res, { loggedOut: true });
  });

  app.get('/api/v1/auth/me', requireAuth, (req: AuthedRequest, res) => {
    ok(res, req.user);
  });

  app.put('/api/v1/profile', requireAuth, (req: AuthedRequest, res) => {
    const { name, bio, avatarUrl } = req.body || {};
    if (!name || String(name).trim().length < 2) {
      fail(res, 422, 'VALIDATION_ERROR', 'Name must be at least 2 characters');
      return;
    }
    const safeAvatar = avatarUrl ? sanitizeUrl(String(avatarUrl)) : '';
    db.prepare("UPDATE users SET name = ?, bio = ?, avatar_url = ?, updated_at = datetime('now') WHERE id = ?").run(
      String(name).trim(),
      String(bio || '').slice(0, 500),
      safeAvatar,
      req.user!.id
    );
    ok(res, loadUserById(db, req.user!.id));
  });

  // ==================== MARKETPLACE CATALOG ====================
  app.get('/api/v1/categories', (_req, res) => {
    const rows = db.prepare('SELECT id, name, slug, description FROM product_categories ORDER BY name ASC').all();
    ok(res, rows);
  });

  app.get('/api/v1/products', (req: AuthedRequest, res) => {
    const search = String(req.query.q || '').trim();
    const category = String(req.query.category || '').trim();
    const sort = String(req.query.sort || 'featured');
    const includeUnpublished = String(req.query.mine || '') === '1' && Boolean(req.user);
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 24)));
    const offset = (page - 1) * limit;

    const where: string[] = ['p.deleted_at IS NULL'];
    const params: (string | number)[] = [];

    if (includeUnpublished && req.user?.sellerId) {
      where.push('p.seller_id = ?');
      params.push(req.user.sellerId);
    } else if (!(includeUnpublished && req.user?.roles.includes('admin'))) {
      where.push("p.status = 'published'");
    }

    if (search) {
      where.push('(p.title LIKE ? OR p.summary LIKE ? OR p.sku LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (category) {
      where.push('c.slug = ?');
      params.push(category);
    }

    let orderBy = 'p.is_featured DESC, p.created_at DESC';
    if (sort === 'price_asc') orderBy = 'p.price_cents ASC';
    else if (sort === 'price_desc') orderBy = 'p.price_cents DESC';
    else if (sort === 'rating') orderBy = 'p.rating_avg DESC, p.review_count DESC';

    const whereSql = where.join(' AND ');
    const countRow = db
      .prepare(
        `SELECT COUNT(*) as total FROM products p
         JOIN product_categories c ON c.id = p.category_id
         WHERE ${whereSql}`
      )
      .get(...params) as { total: number };

    const rows = db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug, s.store_name, s.user_id as seller_user_id,
                (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1) as image_url
         FROM products p
         JOIN product_categories c ON c.id = p.category_id
         JOIN sellers s ON s.id = p.seller_id
         WHERE ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const variantsStmt = db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC');
    const enriched = rows.map((row) => ({
      ...row,
      variants: variantsStmt.all(row.id as number),
    }));

    ok(res, enriched, 200, { page, limit, total: countRow.total });
  });

  app.get('/api/v1/products/:slug', (req, res) => {
    const product = db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug, s.store_name, s.user_id as seller_user_id
         FROM products p
         JOIN product_categories c ON c.id = p.category_id
         JOIN sellers s ON s.id = p.seller_id
         WHERE p.slug = ? AND p.deleted_at IS NULL`
      )
      .get(req.params.slug) as Record<string, unknown> | undefined;

    if (!product) {
      fail(res, 404, 'NOT_FOUND', 'Product not found');
      return;
    }

    const images = db
      .prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order ASC')
      .all(product.id as number);
    const variants = db
      .prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC')
      .all(product.id as number);
    const reviews = db
      .prepare(
        `SELECT r.*, u.name as author_name
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         WHERE r.product_id = ?
         ORDER BY r.created_at DESC`
      )
      .all(product.id as number);

    ok(res, { ...product, images, variants, reviews });
  });

  app.post('/api/v1/products', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
    const { categoryId, title, sku, summary, description, priceCents, compareAtCents, stockQuantity, status, imageUrl, variants } =
      req.body || {};
    if (!title || !sku || !categoryId || typeof priceCents !== 'number' || priceCents <= 0) {
      fail(res, 422, 'VALIDATION_ERROR', 'Title, SKU, categoryId, and positive priceCents are required');
      return;
    }

    let sellerId = req.user!.sellerId;
    if (!sellerId && req.user!.roles.includes('admin')) {
      const firstSeller = db.prepare('SELECT id FROM sellers ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
      sellerId = firstSeller?.id ?? null;
    }
    if (!sellerId) {
      fail(res, 403, 'SELLER_PROFILE_REQUIRED', 'Seller profile required to publish products');
      return;
    }

    const cleanSlug = `${slugify(String(title))}-${Date.now().toString().slice(-4)}`;
    const safeImg = sanitizeUrl(imageUrl) || '/src/assets/images/product_mechanical_keyboard_1797185862601.jpg';
    const validStatus = status === 'draft' ? 'draft' : 'published';

    try {
      const productId = runInTransaction(db, () => {
        const resInsert = db
          .prepare(
            `INSERT INTO products (seller_id, category_id, title, slug, sku, summary, description, price_cents, compare_at_cents, stock_quantity, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            sellerId,
            Number(categoryId),
            String(title).trim(),
            cleanSlug,
            String(sku).trim().toUpperCase(),
            String(summary || title).trim(),
            String(description || summary || title).trim(),
            Math.round(priceCents),
            compareAtCents ? Math.round(Number(compareAtCents)) : null,
            Math.max(0, Math.round(Number(stockQuantity ?? 10))),
            validStatus
          );
        const pid = Number(resInsert.lastInsertRowid);
        db.prepare('INSERT INTO product_images (product_id, url, alt_text, sort_order) VALUES (?, ?, ?, 0)').run(
          pid,
          safeImg,
          String(title).trim()
        );
        if (Array.isArray(variants) && variants.length > 0) {
          const insVar = db.prepare(
            'INSERT INTO product_variants (product_id, name, sku, price_cents, stock_quantity) VALUES (?, ?, ?, ?, ?)'
          );
          for (const v of variants) {
            insVar.run(
              pid,
              String(v.name || 'Standard'),
              String(v.sku || `${sku}-V1`),
              Math.round(Number(v.priceCents || priceCents)),
              Math.max(0, Math.round(Number(v.stockQuantity ?? stockQuantity ?? 10)))
            );
          }
        } else {
          db.prepare('INSERT INTO product_variants (product_id, name, sku, price_cents, stock_quantity) VALUES (?, ?, ?, ?, ?)').run(
            pid,
            'Standard Edition',
            `${String(sku).trim().toUpperCase()}-STD`,
            Math.round(priceCents),
            Math.max(0, Math.round(Number(stockQuantity ?? 10)))
          );
        }
        recordAuditLog(db, req.user!.id, 'product.created', 'product', pid, { sku });
        return pid;
      });
      const created = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      ok(res, created, 201);
    } catch (err) {
      fail(res, 409, 'SKU_CONFLICT', err instanceof Error ? err.message : 'Unable to create product');
    }
  });

  app.put('/api/v1/products/:id', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; seller_id: number }
      | undefined;
    if (!existing) {
      fail(res, 404, 'NOT_FOUND', 'Product not found');
      return;
    }
    if (!req.user!.roles.includes('admin') && req.user!.sellerId !== existing.seller_id) {
      fail(res, 403, 'FORBIDDEN', 'You can only update your own products');
      return;
    }

    const { title, summary, description, priceCents, stockQuantity, status } = req.body || {};
    db.prepare(
      `UPDATE products
       SET title = COALESCE(?, title),
           summary = COALESCE(?, summary),
           description = COALESCE(?, description),
           price_cents = COALESCE(?, price_cents),
           stock_quantity = COALESCE(?, stock_quantity),
           status = COALESCE(?, status),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      title ? String(title).trim() : null,
      summary ? String(summary).trim() : null,
      description ? String(description).trim() : null,
      typeof priceCents === 'number' && priceCents > 0 ? Math.round(priceCents) : null,
      typeof stockQuantity === 'number' && stockQuantity >= 0 ? Math.round(stockQuantity) : null,
      status === 'draft' || status === 'published' || status === 'archived' ? status : null,
      id
    );
    recordAuditLog(db, req.user!.id, 'product.updated', 'product', id);
    ok(res, db.prepare('SELECT * FROM products WHERE id = ?').get(id));
  });

  app.delete('/api/v1/products/:id', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, seller_id FROM products WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; seller_id: number }
      | undefined;
    if (!existing) {
      fail(res, 404, 'NOT_FOUND', 'Product not found');
      return;
    }
    if (!req.user!.roles.includes('admin') && req.user!.sellerId !== existing.seller_id) {
      fail(res, 403, 'FORBIDDEN', 'You can only delete your own products');
      return;
    }
    db.prepare("UPDATE products SET deleted_at = datetime('now'), status = 'archived' WHERE id = ?").run(id);
    recordAuditLog(db, req.user!.id, 'product.deleted', 'product', id);
    ok(res, { deleted: true });
  });

  app.post('/api/v1/products/:id/reviews', requireAuth, (req: AuthedRequest, res) => {
    const productId = Number(req.params.id);
    const { rating, title, body } = req.body || {};
    const numRating = Number(rating);
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5 || !title || !body) {
      fail(res, 422, 'VALIDATION_ERROR', 'Rating (1-5), title, and review body are required');
      return;
    }
    const prod = db.prepare('SELECT id FROM products WHERE id = ? AND deleted_at IS NULL').get(productId);
    if (!prod) {
      fail(res, 404, 'NOT_FOUND', 'Product not found');
      return;
    }

    runInTransaction(db, () => {
      db.prepare('INSERT INTO reviews (product_id, user_id, rating, title, body) VALUES (?, ?, ?, ?, ?)').run(
        productId,
        req.user!.id,
        numRating,
        String(title).trim(),
        String(body).trim()
      );
      const stats = db
        .prepare('SELECT AVG(rating) as avg_r, COUNT(*) as cnt FROM reviews WHERE product_id = ?')
        .get(productId) as { avg_r: number; cnt: number };
      db.prepare('UPDATE products SET rating_avg = ?, review_count = ? WHERE id = ?').run(
        Number((stats.avg_r || 0).toFixed(2)),
        stats.cnt,
        productId
      );
    });
    ok(res, { created: true }, 201);
  });

  // ==================== CART & CHECKOUT ====================
  function getOrCreateCart(userId: number): { id: number; promo_code: string | null } {
    let cart = db.prepare('SELECT id, promo_code FROM carts WHERE user_id = ?').get(userId) as
      | { id: number; promo_code: string | null }
      | undefined;
    if (!cart) {
      const r = db.prepare('INSERT INTO carts (user_id) VALUES (?)').run(userId);
      cart = { id: Number(r.lastInsertRowid), promo_code: null };
    }
    return cart;
  }

  function loadCartPayload(userId: number) {
    const cart = getOrCreateCart(userId);
    const rows = db
      .prepare(
        `SELECT ci.id, ci.product_id, ci.variant_id, ci.quantity,
                p.title, p.slug, p.sku as product_sku, p.price_cents as product_price_cents, p.stock_quantity as product_stock, p.seller_id,
                pv.name as variant_name, pv.sku as variant_sku, pv.price_cents as variant_price_cents, pv.stock_quantity as variant_stock,
                (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC LIMIT 1) as image_url
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         LEFT JOIN product_variants pv ON pv.id = ci.variant_id
         WHERE ci.cart_id = ? AND p.deleted_at IS NULL`
      )
      .all(cart.id) as Array<{
      id: number;
      product_id: number;
      variant_id: number | null;
      quantity: number;
      title: string;
      slug: string;
      product_sku: string;
      product_price_cents: number;
      product_stock: number;
      seller_id: number;
      variant_name: string | null;
      variant_sku: string | null;
      variant_price_cents: number | null;
      variant_stock: number | null;
      image_url: string | null;
    }>;

    const items = rows.map((r) => ({
      id: r.id,
      productId: r.product_id,
      variantId: r.variant_id,
      sellerId: r.seller_id,
      title: r.title,
      slug: r.slug,
      variantName: r.variant_name || 'Standard',
      sku: r.variant_sku || r.product_sku,
      unitPriceCents: r.variant_price_cents ?? r.product_price_cents,
      availableStock: r.variant_stock ?? r.product_stock,
      quantity: r.quantity,
      imageUrl: r.image_url || '',
    }));

    const totals = calculateCartTotals(items, cart.promo_code);
    const stockWarnings = validateCartStock(items);

    return { cartId: cart.id, items, totals, stockWarnings };
  }

  app.get('/api/v1/cart', requireAuth, (req: AuthedRequest, res) => {
    ok(res, loadCartPayload(req.user!.id));
  });

  app.post('/api/v1/cart/items', requireAuth, (req: AuthedRequest, res) => {
    const { productId, variantId, quantity } = req.body || {};
    const qty = Math.max(1, Math.round(Number(quantity || 1)));
    const prod = db
      .prepare('SELECT id, title, stock_quantity, status FROM products WHERE id = ? AND deleted_at IS NULL')
      .get(Number(productId)) as { id: number; title: string; stock_quantity: number; status: string } | undefined;

    if (!prod || prod.status !== 'published') {
      fail(res, 404, 'NOT_FOUND', 'Product unavailable');
      return;
    }

    let chosenVariantId: number | null = variantId ? Number(variantId) : null;
    let availableStock = prod.stock_quantity;
    if (chosenVariantId) {
      const v = db
        .prepare('SELECT id, stock_quantity FROM product_variants WHERE id = ? AND product_id = ?')
        .get(chosenVariantId, prod.id) as { id: number; stock_quantity: number } | undefined;
      if (!v) {
        fail(res, 422, 'INVALID_VARIANT', 'Variant not found for product');
        return;
      }
      availableStock = v.stock_quantity;
    } else {
      const defaultV = db
        .prepare('SELECT id, stock_quantity FROM product_variants WHERE product_id = ? ORDER BY id ASC LIMIT 1')
        .get(prod.id) as { id: number; stock_quantity: number } | undefined;
      if (defaultV) {
        chosenVariantId = defaultV.id;
        availableStock = defaultV.stock_quantity;
      }
    }

    const cart = getOrCreateCart(req.user!.id);
    const existing = db
      .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND (variant_id IS ? OR variant_id = ?)')
      .get(cart.id, prod.id, chosenVariantId, chosenVariantId) as { id: number; quantity: number } | undefined;

    const nextQty = (existing?.quantity || 0) + qty;
    if (nextQty > availableStock) {
      fail(res, 422, 'INSUFFICIENT_STOCK', `Only ${availableStock} units available for ${prod.title}`);
      return;
    }

    if (existing) {
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(nextQty, existing.id);
    } else {
      db.prepare('INSERT INTO cart_items (cart_id, product_id, variant_id, quantity) VALUES (?, ?, ?, ?)').run(
        cart.id,
        prod.id,
        chosenVariantId,
        qty
      );
    }
    db.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cart.id);
    ok(res, loadCartPayload(req.user!.id));
  });

  app.patch('/api/v1/cart/items/:id', requireAuth, (req: AuthedRequest, res) => {
    const itemId = Number(req.params.id);
    const qty = Math.round(Number(req.body?.quantity));
    const cart = getOrCreateCart(req.user!.id);
    const item = db
      .prepare(
        `SELECT ci.id, ci.product_id, ci.variant_id, p.stock_quantity as p_stock, pv.stock_quantity as v_stock
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         LEFT JOIN product_variants pv ON pv.id = ci.variant_id
         WHERE ci.id = ? AND ci.cart_id = ?`
      )
      .get(itemId, cart.id) as { id: number; p_stock: number; v_stock: number | null } | undefined;

    if (!item) {
      fail(res, 404, 'NOT_FOUND', 'Cart item not found');
      return;
    }
    if (qty <= 0) {
      db.prepare('DELETE FROM cart_items WHERE id = ?').run(itemId);
    } else {
      const avail = item.v_stock ?? item.p_stock;
      if (qty > avail) {
        fail(res, 422, 'INSUFFICIENT_STOCK', `Requested ${qty}, only ${avail} in stock`);
        return;
      }
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(qty, itemId);
    }
    ok(res, loadCartPayload(req.user!.id));
  });

  app.delete('/api/v1/cart/items/:id', requireAuth, (req: AuthedRequest, res) => {
    const cart = getOrCreateCart(req.user!.id);
    db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_id = ?').run(Number(req.params.id), cart.id);
    ok(res, loadCartPayload(req.user!.id));
  });

  app.post('/api/v1/cart/promo', requireAuth, (req: AuthedRequest, res) => {
    const cart = getOrCreateCart(req.user!.id);
    const code = String(req.body?.promoCode || '').trim().toUpperCase();
    if (code && !['MERIDIAN10', 'WELCOME20', 'FREESHIP'].includes(code)) {
      fail(res, 422, 'INVALID_PROMO', 'Promo code not recognized (try MERIDIAN10 or FREESHIP)');
      return;
    }
    db.prepare('UPDATE carts SET promo_code = ? WHERE id = ?').run(code || null, cart.id);
    ok(res, loadCartPayload(req.user!.id));
  });

  // Addresses
  app.get('/api/v1/addresses', requireAuth, (req: AuthedRequest, res) => {
    const rows = db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC').all(req.user!.id);
    ok(res, rows);
  });

  app.post('/api/v1/addresses', requireAuth, (req: AuthedRequest, res) => {
    const { fullName, line1, line2, city, state, postalCode, country, phone } = req.body || {};
    if (!fullName || !line1 || !city || !state || !postalCode) {
      fail(res, 422, 'VALIDATION_ERROR', 'Complete shipping address fields are required');
      return;
    }
    const r = db
      .prepare(
        'INSERT INTO addresses (user_id, full_name, line1, line2, city, state, postal_code, country, phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        req.user!.id,
        String(fullName).trim(),
        String(line1).trim(),
        String(line2 || '').trim(),
        String(city).trim(),
        String(state).trim(),
        String(postalCode).trim(),
        String(country || 'US').trim(),
        String(phone || '').trim()
      );
    ok(res, db.prepare('SELECT * FROM addresses WHERE id = ?').get(Number(r.lastInsertRowid)), 201);
  });

  // ==================== ORDERS & PAYMENTS ====================
  app.get('/api/v1/orders', requireAuth, (req: AuthedRequest, res) => {
    const scope = String(req.query.scope || 'own');
    let orders: Array<Record<string, unknown>> = [];

    if (scope === 'all' && req.user!.roles.includes('admin')) {
      orders = db
        .prepare(
          `SELECT o.*, u.name as customer_name, u.email as customer_email
           FROM orders o JOIN users u ON u.id = o.user_id
           ORDER BY o.created_at DESC`
        )
        .all() as Array<Record<string, unknown>>;
    } else if (scope === 'seller' && (req.user!.roles.includes('seller') || req.user!.roles.includes('admin'))) {
      const sellerId = req.user!.sellerId;
      orders = sellerId
        ? (db
            .prepare(
              `SELECT DISTINCT o.*, u.name as customer_name, u.email as customer_email
               FROM orders o
               JOIN order_items oi ON oi.order_id = o.id
               JOIN users u ON u.id = o.user_id
               WHERE oi.seller_id = ?
               ORDER BY o.created_at DESC`
            )
            .all(sellerId) as Array<Record<string, unknown>>)
        : [];
    } else {
      orders = db
        .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
        .all(req.user!.id) as Array<Record<string, unknown>>;
    }

    const itemsStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
    const payStmt = db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1');
    const refundStmt = db.prepare('SELECT * FROM refunds WHERE order_id = ? ORDER BY id DESC');

    ok(
      res,
      orders.map((o) => ({
        ...o,
        shippingAddress: JSON.parse(String(o.shipping_address_json || '{}')),
        items: itemsStmt.all(o.id as number),
        payment: payStmt.get(o.id as number) || null,
        refunds: refundStmt.all(o.id as number),
      }))
    );
  });

  app.post('/api/v1/orders', requireAuth, async (req: AuthedRequest, res) => {
    const { shippingAddress, billingName, notes, idempotencyKey, paymentMethodToken, paymentMethod } = req.body || {};
    const payWithWallet = paymentMethod === 'wallet';
    if (
      !shippingAddress ||
      !shippingAddress.fullName ||
      !shippingAddress.line1 ||
      !shippingAddress.city ||
      !shippingAddress.postalCode
    ) {
      fail(res, 422, 'VALIDATION_ERROR', 'Complete shipping address is required to place an order');
      return;
    }

    const idemKey = String(idempotencyKey || `order_${req.user!.id}_${Date.now()}`);
    const existingPay = db.prepare('SELECT order_id FROM payments WHERE idempotency_key = ?').get(idemKey) as
      | { order_id: number }
      | undefined;
    if (existingPay) {
      const existingOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(existingPay.order_id);
      ok(res, { order: existingOrder, deduplicated: true });
      return;
    }

    const cart = loadCartPayload(req.user!.id);
    if (cart.items.length === 0) {
      fail(res, 422, 'EMPTY_CART', 'Your shopping cart is empty');
      return;
    }
    const stockErrors = validateCartStock(cart.items);
    if (stockErrors.length > 0) {
      fail(res, 422, 'INSUFFICIENT_STOCK', stockErrors[0], { errors: stockErrors });
      return;
    }

    if (payWithWallet) {
      const uRow = db
        .prepare('SELECT wallet_balance_cents FROM users WHERE id = ?')
        .get(req.user!.id) as { wallet_balance_cents: number } | undefined;
      if (!uRow || Number(uRow.wallet_balance_cents) < cart.totals.totalCents) {
        fail(
          res,
          422,
          'INSUFFICIENT_WALLET_BALANCE',
          'Insufficient Pedro Hall wallet balance. Please top up your funds or pay by card.'
        );
        return;
      }
    }

    let createdOrderId = 0;
    let orderNumber = '';
    try {
      createdOrderId = runInTransaction(db, () => {
        const ordRes = db
          .prepare(
            `INSERT INTO orders (order_number, user_id, status, subtotal_cents, discount_cents, shipping_cents, total_cents, promo_code, shipping_address_json, billing_name, notes)
             VALUES (?, ?, 'pending_payment', ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            `TMP-${Date.now()}`,
            req.user!.id,
            cart.totals.subtotalCents,
            cart.totals.discountCents,
            cart.totals.shippingCents,
            cart.totals.totalCents,
            cart.totals.appliedPromo,
            JSON.stringify(shippingAddress),
            String(billingName || shippingAddress.fullName).trim(),
            String(notes || '').trim()
          );

        const oid = Number(ordRes.lastInsertRowid);
        orderNumber = generateOrderNumber(oid);
        db.prepare('UPDATE orders SET order_number = ? WHERE id = ?').run(orderNumber, oid);

        const insItem = db.prepare(
          `INSERT INTO order_items (order_id, product_id, seller_id, variant_id, title_snapshot, variant_snapshot, sku_snapshot, unit_price_cents, quantity, line_total_cents)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const decProduct = db.prepare(
          'UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?'
        );
        const decVariant = db.prepare(
          'UPDATE product_variants SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?'
        );

        for (const item of cart.items) {
          const lineTotal = item.unitPriceCents * item.quantity;
          insItem.run(
            oid,
            item.productId,
            item.sellerId,
            item.variantId,
            item.title,
            item.variantName,
            item.sku,
            item.unitPriceCents,
            item.quantity,
            lineTotal
          );
          if (item.variantId) {
            const r1 = decVariant.run(item.quantity, item.variantId, item.quantity);
            if (r1.changes === 0) throw new Error(`Insufficient variant stock for ${item.title}`);
          }
          const r2 = decProduct.run(item.quantity, item.productId, item.quantity);
          if (r2.changes === 0) throw new Error(`Insufficient product stock for ${item.title}`);

          // Trigger low-stock warning to seller if <= 5 remaining
          const updatedProd = db
            .prepare('SELECT p.stock_quantity, s.user_id FROM products p JOIN sellers s ON s.id = p.seller_id WHERE p.id = ?')
            .get(item.productId) as { stock_quantity: number; user_id: number } | undefined;
          if (updatedProd && updatedProd.stock_quantity <= 5) {
            createNotification(
              db,
              updatedProd.user_id,
              'inventory',
              `Low stock alert: ${item.title}`,
              `${updatedProd.stock_quantity} units left after order ${orderNumber}.`,
              'dashboard',
              realtime?.pushToUser
            );
          }
        }

        // Clear cart items on order creation
        db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.cartId);
        db.prepare('UPDATE carts SET promo_code = NULL WHERE id = ?').run(cart.cartId);
        return oid;
      });
    } catch (err) {
      fail(res, 422, 'ORDER_CREATION_FAILED', err instanceof Error ? err.message : 'Could not create order');
      return;
    }

    // Process Payment via Wallet or Provider Abstraction
    let paymentResult: {
      provider: string;
      providerRef: string;
      status: 'succeeded' | 'failed' | 'pending' | 'requires_action';
      isTestMode: boolean;
      message: string;
    };

    if (payWithWallet) {
      const deducted = runInTransaction(db, () => {
        const upd = db
          .prepare(
            'UPDATE users SET wallet_balance_cents = wallet_balance_cents - ? WHERE id = ? AND wallet_balance_cents >= ?'
          )
          .run(cart.totals.totalCents, req.user!.id, cart.totals.totalCents);
        if (upd.changes === 0) return false;
        const after = db
          .prepare('SELECT wallet_balance_cents FROM users WHERE id = ?')
          .get(req.user!.id) as { wallet_balance_cents: number };
        db.prepare(
          'INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, payment_method, reference, note) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(
          req.user!.id,
          'purchase',
          -cart.totals.totalCents,
          after.wallet_balance_cents,
          'Pedro Hall Wallet',
          orderNumber,
          `Order payment for ${orderNumber}`
        );
        return true;
      });
      if (!deducted) {
        paymentResult = {
          provider: 'wallet',
          providerRef: `wal_fail_${createdOrderId}`,
          status: 'failed',
          isTestMode: false,
          message: 'Insufficient wallet balance during settlement.',
        };
      } else {
        paymentResult = {
          provider: 'wallet',
          providerRef: `wal_${orderNumber}_${Date.now()}`,
          status: 'succeeded',
          isTestMode: false,
          message: 'Paid instantly using Pedro Hall Wallet balance.',
        };
      }
    } else {
      paymentResult = await processOrderPayment({
        orderId: createdOrderId,
        orderNumber,
        amountCents: cart.totals.totalCents,
        idempotencyKey: idemKey,
        customerEmail: req.user!.email,
        paymentMethodToken: paymentMethodToken ? String(paymentMethodToken) : undefined,
      });
    }

    const nextStatus: OrderStatus =
      paymentResult.status === 'succeeded'
        ? 'paid'
        : paymentResult.status === 'failed'
          ? 'payment_failed'
          : 'pending_payment';

    runInTransaction(db, () => {
      db.prepare(
        `INSERT INTO payments (order_id, provider, provider_ref, idempotency_key, amount_cents, status, is_test_mode)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        createdOrderId,
        paymentResult.provider,
        paymentResult.providerRef,
        idemKey,
        cart.totals.totalCents,
        paymentResult.status,
        paymentResult.isTestMode ? 1 : 0
      );

      db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
        nextStatus,
        createdOrderId
      );

      if (nextStatus === 'payment_failed') {
        // Restore stock if payment failed immediately
        const orderedItems = db
          .prepare('SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = ?')
          .all(createdOrderId) as { product_id: number; variant_id: number | null; quantity: number }[];
        for (const oi of orderedItems) {
          db.prepare('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?').run(
            oi.quantity,
            oi.product_id
          );
          if (oi.variant_id) {
            db.prepare('UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?').run(
              oi.quantity,
              oi.variant_id
            );
          }
        }
      }

      createNotification(
        db,
        req.user!.id,
        'order',
        nextStatus === 'paid' ? `Order ${orderNumber} paid` : `Order ${orderNumber} ${nextStatus}`,
        paymentResult.message,
        'dashboard',
        realtime?.pushToUser
      );
      recordAuditLog(db, req.user!.id, 'order.created', 'order', createdOrderId, {
        orderNumber,
        status: nextStatus,
        provider: paymentResult.provider,
      });
    });

    const finalOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(createdOrderId);
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(createdOrderId);
    const payment = db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(createdOrderId);

    ok(
      res,
      {
        order: { ...finalOrder, items, payment },
        paymentResult,
      },
      201
    );
  });

  app.patch('/api/v1/orders/:id/status', requireAuth, (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const targetStatus = String(req.body?.status || '') as OrderStatus;
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
      | { id: number; user_id: number; status: OrderStatus; order_number: string }
      | undefined;

    if (!order) {
      fail(res, 404, 'NOT_FOUND', 'Order not found');
      return;
    }

    const isAdmin = req.user!.roles.includes('admin');
    const isSellerForOrder =
      req.user!.sellerId &&
      Boolean(
        db
          .prepare('SELECT 1 FROM order_items WHERE order_id = ? AND seller_id = ? LIMIT 1')
          .get(orderId, req.user!.sellerId)
      );
    const isOwner = order.user_id === req.user!.id;

    if (targetStatus === 'cancelled') {
      if (!isOwner && !isAdmin && !isSellerForOrder) {
        fail(res, 403, 'FORBIDDEN', 'Not allowed to cancel this order');
        return;
      }
      if (!['pending_payment', 'paid', 'payment_failed'].includes(order.status)) {
        fail(res, 422, 'INVALID_TRANSITION', `Cannot cancel order in state ${order.status}`);
        return;
      }
    } else if (!isAdmin && !isSellerForOrder) {
      fail(res, 403, 'FORBIDDEN', 'Only seller or administrator can advance fulfillment status');
      return;
    }

    if (!canTransitionOrder(order.status, targetStatus)) {
      fail(res, 422, 'INVALID_TRANSITION', `Invalid order transition: ${order.status} -> ${targetStatus}`);
      return;
    }

    runInTransaction(db, () => {
      db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(targetStatus, orderId);
      if (targetStatus === 'cancelled') {
        const items = db
          .prepare('SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = ?')
          .all(orderId) as { product_id: number; variant_id: number | null; quantity: number }[];
        for (const it of items) {
          db.prepare('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?').run(
            it.quantity,
            it.product_id
          );
          if (it.variant_id) {
            db.prepare('UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?').run(
              it.quantity,
              it.variant_id
            );
          }
        }
      }
      createNotification(
        db,
        order.user_id,
        'order_status',
        `Order ${order.order_number} is now ${targetStatus}`,
        `Fulfillment status updated to ${targetStatus}.`,
        'dashboard',
        realtime?.pushToUser
      );
      recordAuditLog(db, req.user!.id, 'order.status_updated', 'order', orderId, {
        from: order.status,
        to: targetStatus,
      });
    });

    ok(res, db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
  });

  app.post('/api/v1/orders/:id/refund', requireRole('seller', 'admin'), async (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const reason = String(req.body?.reason || 'Customer requested refund').trim();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
      | { id: number; user_id: number; status: OrderStatus; total_cents: number; order_number: string }
      | undefined;

    if (!order) {
      fail(res, 404, 'NOT_FOUND', 'Order not found');
      return;
    }
    if (!canTransitionOrder(order.status, 'refunded')) {
      fail(res, 422, 'INVALID_TRANSITION', `Order in status ${order.status} cannot be refunded`);
      return;
    }

    const payment = db
      .prepare("SELECT * FROM payments WHERE order_id = ? AND status = 'succeeded' ORDER BY id DESC LIMIT 1")
      .get(orderId) as { id: number; provider: string; provider_ref: string; amount_cents: number } | undefined;

    if (!payment) {
      fail(res, 422, 'NO_SETTLED_PAYMENT', 'No succeeded payment found for this order');
      return;
    }

    const refundResult =
      payment.provider === 'wallet'
        ? {
            status: 'succeeded' as const,
            providerRef: `wal_ref_${orderId}_${Date.now()}`,
            message: 'Refunded directly to Pedro Hall Wallet balance.',
          }
        : await processOrderRefund(payment.provider, payment.provider_ref, payment.amount_cents, reason);
    if (refundResult.status !== 'succeeded') {
      fail(res, 502, 'REFUND_FAILED', refundResult.message);
      return;
    }

    runInTransaction(db, () => {
      db.prepare('INSERT INTO refunds (payment_id, order_id, amount_cents, reason, status, provider_ref) VALUES (?, ?, ?, ?, ?, ?)').run(
        payment.id,
        orderId,
        payment.amount_cents,
        reason,
        refundResult.status,
        refundResult.providerRef
      );
      if (payment.provider === 'wallet') {
        db.prepare('UPDATE users SET wallet_balance_cents = wallet_balance_cents + ? WHERE id = ?').run(
          payment.amount_cents,
          order.user_id
        );
        const after = db
          .prepare('SELECT wallet_balance_cents FROM users WHERE id = ?')
          .get(order.user_id) as { wallet_balance_cents: number };
        db.prepare(
          'INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, payment_method, reference, note) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(
          order.user_id,
          'refund',
          payment.amount_cents,
          after.wallet_balance_cents,
          'Pedro Hall Wallet',
          order.order_number,
          `Refund for order ${order.order_number}`
        );
      }
      db.prepare("UPDATE orders SET status = 'refunded', updated_at = datetime('now') WHERE id = ?").run(orderId);
      createNotification(
        db,
        order.user_id,
        'refund',
        `Refund issued for ${order.order_number}`,
        refundResult.message,
        'dashboard',
        realtime?.pushToUser
      );
      recordAuditLog(db, req.user!.id, 'order.refunded', 'order', orderId, { reason, amountCents: payment.amount_cents });
    });

    ok(res, { refunded: true, refundResult });
  });

  // ==================== USER WALLET & SELF TOP-UP ====================
  app.get('/api/v1/wallet', requireAuth, (req: AuthedRequest, res) => {
    const uRow = db
      .prepare('SELECT wallet_balance_cents FROM users WHERE id = ?')
      .get(req.user!.id) as { wallet_balance_cents: number } | undefined;
    const transactions = db
      .prepare('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50')
      .all(req.user!.id);
    ok(res, {
      balanceCents: Number(uRow?.wallet_balance_cents || 0),
      transactions,
    });
  });

  app.post('/api/v1/wallet/top-up', requireAuth, (req: AuthedRequest, res) => {
    const amountCents = Number(req.body?.amountCents || 0);
    const paymentMethod = String(req.body?.paymentMethod || 'Card •••• 4242').trim().slice(0, 60);
    const note = String(req.body?.note || 'Wallet fund top-up').trim().slice(0, 140);

    const check = validateTopUpCents(amountCents);
    if (!check.valid) {
      fail(res, 422, 'VALIDATION_ERROR', check.reason || 'Invalid top-up amount');
      return;
    }

    const result = runInTransaction(db, () => {
      db.prepare("UPDATE users SET wallet_balance_cents = wallet_balance_cents + ?, updated_at = datetime('now') WHERE id = ?").run(
        amountCents,
        req.user!.id
      );
      const updated = db
        .prepare('SELECT wallet_balance_cents FROM users WHERE id = ?')
        .get(req.user!.id) as { wallet_balance_cents: number };
      const ref = `TOP-${req.user!.id}-${Date.now().toString(36).toUpperCase()}`;
      const txRes = db
        .prepare(
          'INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, payment_method, reference, note) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(req.user!.id, 'top_up', amountCents, updated.wallet_balance_cents, paymentMethod, ref, note);
      const transaction = db
        .prepare('SELECT * FROM wallet_transactions WHERE id = ?')
        .get(Number(txRes.lastInsertRowid));

      createNotification(
        db,
        req.user!.id,
        'wallet',
        `Wallet topped up (+$${(amountCents / 100).toFixed(2)})`,
        `Your Pedro Hall wallet balance is now $${(updated.wallet_balance_cents / 100).toFixed(2)}.`,
        'marketplace',
        realtime?.pushToUser
      );
      recordAuditLog(db, req.user!.id, 'wallet.top_up', 'user', req.user!.id, {
        amountCents,
        paymentMethod,
        balanceAfterCents: updated.wallet_balance_cents,
      });

      return {
        balanceCents: Number(updated.wallet_balance_cents),
        transaction,
      };
    });

    ok(res, result, 201);
  });

  // ==================== HYBRID ADVERTISING SYSTEM ====================
  function expireEndedCampaigns() {
    db.prepare(
      `UPDATE campaigns
       SET status = 'expired', updated_at = datetime('now')
       WHERE status IN ('approved', 'active', 'paused')
         AND datetime(end_date) < datetime('now')`
    ).run();
  }

  app.get('/api/v1/ad-placements', (_req, res) => {
    const rows = db.prepare('SELECT * FROM advertising_placements ORDER BY id ASC').all();
    ok(res, rows);
  });

  app.post('/api/v1/ad-placements', requireRole('publisher', 'admin'), (req: AuthedRequest, res) => {
    const { name, slotType, description, baseCpmCents, baseCpcCents } = req.body || {};
    if (!name || !slotType) {
      fail(res, 422, 'VALIDATION_ERROR', 'Placement name and slotType are required');
      return;
    }
    const slug = slugify(String(name)).replace(/-/g, '_');
    const r = db
      .prepare(
        'INSERT INTO advertising_placements (slug, name, slot_type, description, base_cpm_cents, base_cpc_cents) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(
        slug,
        String(name).trim(),
        String(slotType).trim(),
        String(description || '').trim(),
        Math.max(100, Number(baseCpmCents || 1200)),
        Math.max(10, Number(baseCpcCents || 85))
      );
    recordAuditLog(db, req.user!.id, 'placement.created', 'advertising_placement', Number(r.lastInsertRowid));
    ok(res, db.prepare('SELECT * FROM advertising_placements WHERE id = ?').get(Number(r.lastInsertRowid)), 201);
  });

  app.patch('/api/v1/ad-placements/:id', requireRole('publisher', 'admin'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { isActive, baseCpmCents, baseCpcCents } = req.body || {};
    db.prepare(
      `UPDATE advertising_placements
       SET is_active = COALESCE(?, is_active),
           base_cpm_cents = COALESCE(?, base_cpm_cents),
           base_cpc_cents = COALESCE(?, base_cpc_cents)
       WHERE id = ?`
    ).run(
      typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
      typeof baseCpmCents === 'number' ? Math.round(baseCpmCents) : null,
      typeof baseCpcCents === 'number' ? Math.round(baseCpcCents) : null,
      id
    );
    ok(res, db.prepare('SELECT * FROM advertising_placements WHERE id = ?').get(id));
  });

  app.get('/api/v1/ads/serve', (req, res) => {
    expireEndedCampaigns();
    const placementSlug = String(req.query.placement || '').trim();
    const rows = db
      .prepare(
        `SELECT c.*, ap.slug as placement_slug, ap.name as placement_name,
                cc.headline, cc.body_copy, cc.cta_label, cc.target_url, cc.image_url,
                u.name as owner_name
         FROM campaigns c
         JOIN advertising_placements ap ON ap.id = c.placement_id
         JOIN campaign_creatives cc ON cc.campaign_id = c.id
         JOIN users u ON u.id = c.owner_user_id
         WHERE ap.is_active = 1
           AND (? = '' OR ap.slug = ?)
         ORDER BY c.bid_amount_cents DESC, c.id DESC`
      )
      .all(placementSlug, placementSlug) as Array<{
      id: number;
      status: CampaignStatus;
      start_date: string;
      end_date: string;
      budget_cents: number;
      spent_cents: number;
      [k: string]: unknown;
    }>;

    const now = new Date();
    const eligible = rows.filter((c) =>
      isCampaignDeliverable(
        {
          status: c.status,
          startDate: c.start_date,
          endDate: c.end_date,
          budgetCents: c.budget_cents,
          spentCents: c.spent_cents,
        },
        now
      )
    );

    ok(res, eligible.slice(0, 4));
  });

  app.post('/api/v1/ads/track', (req: AuthedRequest, res) => {
    const { campaignId, eventType, eventKey } = req.body || {};
    if (!campaignId || !['impression', 'click', 'conversion'].includes(String(eventType)) || !eventKey) {
      fail(res, 422, 'VALIDATION_ERROR', 'campaignId, valid eventType, and eventKey are required');
      return;
    }
    const cleanKey = String(eventKey).trim().slice(0, 120);
    const existing = db.prepare('SELECT id FROM advertising_events WHERE event_key = ?').get(cleanKey);
    if (existing) {
      ok(res, { recorded: false, deduplicated: true });
      return;
    }

    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(Number(campaignId)) as
      | {
          id: number;
          placement_id: number;
          status: CampaignStatus;
          bid_model: 'cpc' | 'cpm';
          bid_amount_cents: number;
          budget_cents: number;
          spent_cents: number;
          start_date: string;
          end_date: string;
        }
      | undefined;

    if (
      !campaign ||
      !isCampaignDeliverable({
        status: campaign.status,
        startDate: campaign.start_date,
        endDate: campaign.end_date,
        budgetCents: campaign.budget_cents,
        spentCents: campaign.spent_cents,
      })
    ) {
      fail(res, 422, 'CAMPAIGN_INELIGIBLE', 'Campaign is not active or budget exhausted');
      return;
    }

    const evType = String(eventType) as 'impression' | 'click' | 'conversion';
    const rawCost =
      evType === 'conversion' ? 0 : computeAdEventCostCents(evType, campaign.bid_model, campaign.bid_amount_cents);
    const remaining = Math.max(0, campaign.budget_cents - campaign.spent_cents);
    const actualCost = Math.min(remaining, rawCost);

    runInTransaction(db, () => {
      db.prepare(
        'INSERT INTO advertising_events (campaign_id, placement_id, user_id, event_type, event_key, cost_cents) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(campaign.id, campaign.placement_id, req.user?.id ?? null, evType, cleanKey, actualCost);

      const incImp = evType === 'impression' ? 1 : 0;
      const incClk = evType === 'click' ? 1 : 0;
      const incConv = evType === 'conversion' ? 1 : 0;
      const nextSpent = campaign.spent_cents + actualCost;
      const nextStatus = nextSpent >= campaign.budget_cents ? 'completed' : 'active';

      db.prepare(
        `UPDATE campaigns
         SET impressions_count = impressions_count + ?,
             clicks_count = clicks_count + ?,
             conversions_count = conversions_count + ?,
             spent_cents = ?,
             status = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(incImp, incClk, incConv, nextSpent, nextStatus, campaign.id);
    });

    ok(res, { recorded: true, deduplicated: false });
  });

  app.get('/api/v1/campaigns', requireAuth, (req: AuthedRequest, res) => {
    expireEndedCampaigns();
    const isReviewer = req.user!.roles.includes('publisher') || req.user!.roles.includes('admin');
    const where = isReviewer ? '1=1' : 'c.owner_user_id = ?';
    const params = isReviewer ? [] : [req.user!.id];

    const rows = db
      .prepare(
        `SELECT c.*, ap.name as placement_name, ap.slug as placement_slug,
                cc.headline, cc.body_copy, cc.cta_label, cc.target_url, cc.image_url,
                u.name as owner_name, p.title as product_title
         FROM campaigns c
         JOIN advertising_placements ap ON ap.id = c.placement_id
         LEFT JOIN campaign_creatives cc ON cc.campaign_id = c.id
         JOIN users u ON u.id = c.owner_user_id
         LEFT JOIN products p ON p.id = c.product_id
         WHERE ${where}
         ORDER BY c.created_at DESC`
      )
      .all(...params) as Array<{ impressions_count: number; clicks_count: number; budget_cents: number; spent_cents: number }>;

    ok(
      res,
      rows.map((r) => ({
        ...r,
        ctr: calculateCtr(r.impressions_count, r.clicks_count),
        remaining_budget_cents: Math.max(0, r.budget_cents - r.spent_cents),
      }))
    );
  });

  app.post('/api/v1/campaigns', requireRole('seller', 'advertiser', 'admin'), (req: AuthedRequest, res) => {
    const {
      name,
      placementId,
      productId,
      bidModel,
      bidAmountCents,
      budgetCents,
      startDate,
      endDate,
      headline,
      bodyCopy,
      ctaLabel,
      targetUrl,
      imageUrl,
      submitImmediately,
    } = req.body || {};

    if (!name || !placementId || !budgetCents || !startDate || !endDate || !headline || !targetUrl) {
      fail(res, 422, 'VALIDATION_ERROR', 'Campaign name, placement, budget, schedule, headline, and target URL are required');
      return;
    }

    const safeTargetUrl = sanitizeUrl(String(targetUrl));
    if (!safeTargetUrl) {
      fail(res, 422, 'VALIDATION_ERROR', 'Valid http(s) or relative target URL is required');
      return;
    }

    const advertiserType = req.user!.roles.includes('seller') && !req.user!.roles.includes('advertiser')
      ? 'internal_seller'
      : 'external_brand';
    const initialStatus: CampaignStatus = submitImmediately ? 'pending' : 'draft';

    const campaignId = runInTransaction(db, () => {
      const cRes = db
        .prepare(
          `INSERT INTO campaigns (owner_user_id, advertiser_type, name, placement_id, product_id, status, bid_model, bid_amount_cents, budget_cents, start_date, end_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.user!.id,
          advertiserType,
          String(name).trim(),
          Number(placementId),
          productId ? Number(productId) : null,
          initialStatus,
          bidModel === 'cpm' ? 'cpm' : 'cpc',
          Math.max(10, Math.round(Number(bidAmountCents || 95))),
          Math.max(1000, Math.round(Number(budgetCents))),
          String(startDate),
          String(endDate)
        );
      const cid = Number(cRes.lastInsertRowid);
      db.prepare(
        'INSERT INTO campaign_creatives (campaign_id, headline, body_copy, cta_label, target_url, image_url) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        cid,
        String(headline).trim(),
        String(bodyCopy || headline).trim(),
        String(ctaLabel || 'Learn More').trim(),
        safeTargetUrl,
        sanitizeUrl(imageUrl) || '/src/assets/images/hero_unified_commerce_1797185862759.jpg'
      );

      if (initialStatus === 'pending') {
        const publishers = db
          .prepare(
            `SELECT u.id FROM users u
             JOIN user_roles ur ON ur.user_id = u.id
             JOIN roles r ON r.id = ur.role_id
             WHERE r.slug IN ('publisher', 'admin')`
          )
          .all() as { id: number }[];
        for (const pub of publishers) {
          createNotification(
            db,
            pub.id,
            'campaign_pending',
            `Campaign submitted: ${String(name).trim()}`,
            `${req.user!.name} submitted a campaign for publisher review.`,
            'advertising',
            realtime?.pushToUser
          );
        }
      }
      recordAuditLog(db, req.user!.id, 'campaign.created', 'campaign', cid, { status: initialStatus });
      return cid;
    });

    ok(res, db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId), 201);
  });

  app.patch('/api/v1/campaigns/:id', requireRole('seller', 'advertiser', 'publisher', 'admin'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const camp = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as
      | { id: number; owner_user_id: number; status: CampaignStatus; name: string }
      | undefined;

    if (!camp) {
      fail(res, 404, 'NOT_FOUND', 'Campaign not found');
      return;
    }

    const isPrivileged = req.user!.roles.includes('publisher') || req.user!.roles.includes('admin');
    if (!isPrivileged && camp.owner_user_id !== req.user!.id) {
      fail(res, 403, 'FORBIDDEN', 'You can only update your own campaigns');
      return;
    }

    const nextStatus = req.body?.status as CampaignStatus | undefined;
    if (nextStatus && nextStatus !== camp.status) {
      if (['approved', 'rejected'].includes(nextStatus)) {
        fail(res, 403, 'USE_REVIEW_ENDPOINT', 'Use /review endpoint for publisher approval');
        return;
      }
      if (!canTransitionCampaign(camp.status, nextStatus)) {
        fail(res, 422, 'INVALID_TRANSITION', `Cannot move campaign from ${camp.status} to ${nextStatus}`);
        return;
      }
      db.prepare("UPDATE campaigns SET status = ?, updated_at = datetime('now') WHERE id = ?").run(nextStatus, id);
      recordAuditLog(db, req.user!.id, 'campaign.status_changed', 'campaign', id, { from: camp.status, to: nextStatus });
    }

    ok(res, db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id));
  });

  app.post('/api/v1/campaigns/:id/review', requireRole('publisher', 'admin'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const decision = String(req.body?.decision || '');
    const notes = String(req.body?.notes || '').trim();
    if (decision !== 'approve' && decision !== 'reject') {
      fail(res, 422, 'VALIDATION_ERROR', 'Decision must be approve or reject');
      return;
    }

    const camp = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as
      | { id: number; owner_user_id: number; status: CampaignStatus; name: string; start_date: string }
      | undefined;
    if (!camp) {
      fail(res, 404, 'NOT_FOUND', 'Campaign not found');
      return;
    }
    if (camp.status !== 'pending') {
      fail(res, 422, 'INVALID_STATE', `Only pending campaigns can be reviewed (current: ${camp.status})`);
      return;
    }

    const targetStatus: CampaignStatus =
      decision === 'approve'
        ? new Date(camp.start_date).getTime() <= Date.now()
          ? 'active'
          : 'approved'
        : 'rejected';

    runInTransaction(db, () => {
      db.prepare(
        `UPDATE campaigns
         SET status = ?, reviewed_by = ?, reviewed_at = datetime('now'), review_notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(targetStatus, req.user!.id, notes, id);

      createNotification(
        db,
        camp.owner_user_id,
        'campaign_review',
        `Campaign ${decision === 'approve' ? 'approved' : 'rejected'}: ${camp.name}`,
        notes || `Publisher set status to ${targetStatus}.`,
        'advertising',
        realtime?.pushToUser
      );
      recordAuditLog(db, req.user!.id, `campaign.${decision}d`, 'campaign', id, { targetStatus, notes });
    });

    ok(res, db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id));
  });

  // ==================== COMMUNITY FORUM ====================
  app.get('/api/v1/discussions/categories', (_req, res) => {
    ok(res, db.prepare('SELECT * FROM discussion_categories ORDER BY id ASC').all());
  });

  app.get('/api/v1/discussions', (req: AuthedRequest, res) => {
    const search = String(req.query.q || '').trim();
    const category = String(req.query.category || '').trim();
    const sort = String(req.query.sort || 'recent');
    const bookmarkedOnly = String(req.query.bookmarked || '') === '1';

    const where: string[] = ['d.deleted_at IS NULL'];
    const params: (string | number)[] = [];
    if (search) {
      where.push('(d.title LIKE ? OR d.body LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (category) {
      where.push('dc.slug = ?');
      params.push(category);
    }
    if (bookmarkedOnly && req.user) {
      where.push('EXISTS (SELECT 1 FROM bookmarks b WHERE b.discussion_id = d.id AND b.user_id = ?)');
      params.push(req.user.id);
    }

    const orderSql =
      sort === 'popular'
        ? 'd.is_pinned DESC, likes_count DESC, d.views_count DESC'
        : 'd.is_pinned DESC, d.created_at DESC';

    const rows = db
      .prepare(
        `SELECT d.*, dc.name as category_name, dc.slug as category_slug, u.name as author_name,
                (SELECT COUNT(*) FROM comments c WHERE c.discussion_id = d.id AND c.deleted_at IS NULL) as comments_count,
                (SELECT COUNT(*) FROM reactions r WHERE r.target_type = 'discussion' AND r.target_id = d.id) as likes_count
         FROM discussions d
         JOIN discussion_categories dc ON dc.id = d.category_id
         JOIN users u ON u.id = d.user_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderSql}`
      )
      .all(...params) as Array<{ id: number }>;

    const userId = req.user?.id ?? 0;
    const likedStmt = db.prepare(
      "SELECT 1 FROM reactions WHERE user_id = ? AND target_type = 'discussion' AND target_id = ?"
    );
    const bookmarkedStmt = db.prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND discussion_id = ?');

    ok(
      res,
      rows.map((r) => ({
        ...r,
        viewerLiked: userId > 0 ? Boolean(likedStmt.get(userId, r.id)) : false,
        viewerBookmarked: userId > 0 ? Boolean(bookmarkedStmt.get(userId, r.id)) : false,
      }))
    );
  });

  app.get('/api/v1/discussions/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const disc = db
      .prepare(
        `SELECT d.*, dc.name as category_name, dc.slug as category_slug, u.name as author_name, u.bio as author_bio,
                (SELECT COUNT(*) FROM reactions r WHERE r.target_type = 'discussion' AND r.target_id = d.id) as likes_count
         FROM discussions d
         JOIN discussion_categories dc ON dc.id = d.category_id
         JOIN users u ON u.id = d.user_id
         WHERE d.id = ? AND d.deleted_at IS NULL`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!disc) {
      fail(res, 404, 'NOT_FOUND', 'Discussion not found');
      return;
    }

    db.prepare('UPDATE discussions SET views_count = views_count + 1 WHERE id = ?').run(id);
    const comments = db
      .prepare(
        `SELECT c.*, u.name as author_name,
                (SELECT COUNT(*) FROM reactions r WHERE r.target_type = 'comment' AND r.target_id = c.id) as likes_count
         FROM comments c
         JOIN users u ON u.id = c.user_id
         WHERE c.discussion_id = ? AND c.deleted_at IS NULL
         ORDER BY c.created_at ASC`
      )
      .all(id);

    const userId = req.user?.id ?? 0;
    const viewerLiked = userId > 0 && Boolean(db.prepare("SELECT 1 FROM reactions WHERE user_id = ? AND target_type = 'discussion' AND target_id = ?").get(userId, id));
    const viewerBookmarked = userId > 0 && Boolean(db.prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND discussion_id = ?').get(userId, id));

    ok(res, { ...disc, viewerLiked, viewerBookmarked, comments });
  });

  app.post('/api/v1/discussions', requireAuth, (req: AuthedRequest, res) => {
    const { categoryId, title, body } = req.body || {};
    if (!categoryId || !title || String(title).trim().length < 4 || !body || String(body).trim().length < 10) {
      fail(res, 422, 'VALIDATION_ERROR', 'Category, title (4+ chars), and body (10+ chars) are required');
      return;
    }
    const r = db
      .prepare('INSERT INTO discussions (category_id, user_id, title, body) VALUES (?, ?, ?, ?)')
      .run(Number(categoryId), req.user!.id, String(title).trim(), String(body).trim());
    const id = Number(r.lastInsertRowid);
    recordAuditLog(db, req.user!.id, 'discussion.created', 'discussion', id);
    ok(res, db.prepare('SELECT * FROM discussions WHERE id = ?').get(id), 201);
  });

  app.put('/api/v1/discussions/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const disc = db.prepare('SELECT id, user_id FROM discussions WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; user_id: number }
      | undefined;
    if (!disc) {
      fail(res, 404, 'NOT_FOUND', 'Discussion not found');
      return;
    }
    if (disc.user_id !== req.user!.id && !req.user!.roles.includes('admin')) {
      fail(res, 403, 'FORBIDDEN', 'Only author or administrator can edit this discussion');
      return;
    }
    const { title, body, isPinned, isLocked } = req.body || {};
    const isAdmin = req.user!.roles.includes('admin');
    db.prepare(
      `UPDATE discussions
       SET title = COALESCE(?, title),
           body = COALESCE(?, body),
           is_pinned = COALESCE(?, is_pinned),
           is_locked = COALESCE(?, is_locked),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      title ? String(title).trim() : null,
      body ? String(body).trim() : null,
      isAdmin && typeof isPinned === 'boolean' ? (isPinned ? 1 : 0) : null,
      isAdmin && typeof isLocked === 'boolean' ? (isLocked ? 1 : 0) : null,
      id
    );
    ok(res, db.prepare('SELECT * FROM discussions WHERE id = ?').get(id));
  });

  app.delete('/api/v1/discussions/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const disc = db.prepare('SELECT id, user_id FROM discussions WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; user_id: number }
      | undefined;
    if (!disc) {
      fail(res, 404, 'NOT_FOUND', 'Discussion not found');
      return;
    }
    if (disc.user_id !== req.user!.id && !req.user!.roles.includes('admin')) {
      fail(res, 403, 'FORBIDDEN', 'Only author or administrator can delete this discussion');
      return;
    }
    db.prepare("UPDATE discussions SET deleted_at = datetime('now') WHERE id = ?").run(id);
    recordAuditLog(db, req.user!.id, 'discussion.deleted', 'discussion', id);
    ok(res, { deleted: true });
  });

  app.post('/api/v1/discussions/:id/comments', requireAuth, (req: AuthedRequest, res) => {
    const discussionId = Number(req.params.id);
    const { body, parentId } = req.body || {};
    if (!body || String(body).trim().length < 2) {
      fail(res, 422, 'VALIDATION_ERROR', 'Comment text is required');
      return;
    }
    const disc = db
      .prepare('SELECT id, user_id, title, is_locked FROM discussions WHERE id = ? AND deleted_at IS NULL')
      .get(discussionId) as { id: number; user_id: number; title: string; is_locked: number } | undefined;
    if (!disc) {
      fail(res, 404, 'NOT_FOUND', 'Discussion not found');
      return;
    }
    if (disc.is_locked && !req.user!.roles.includes('admin')) {
      fail(res, 403, 'THREAD_LOCKED', 'This discussion is locked');
      return;
    }

    const r = db
      .prepare('INSERT INTO comments (discussion_id, user_id, parent_id, body) VALUES (?, ?, ?, ?)')
      .run(discussionId, req.user!.id, parentId ? Number(parentId) : null, String(body).trim());

    if (disc.user_id !== req.user!.id) {
      createNotification(
        db,
        disc.user_id,
        'discussion_reply',
        `New reply on "${disc.title}"`,
        `${req.user!.name} replied to your thread.`,
        'community',
        realtime?.pushToUser
      );
    }
    ok(
      res,
      db
        .prepare('SELECT c.*, u.name as author_name FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?')
        .get(Number(r.lastInsertRowid)),
      201
    );
  });

  app.post('/api/v1/reactions', requireAuth, (req: AuthedRequest, res) => {
    const { targetType, targetId, kind } = req.body || {};
    if (!['discussion', 'comment'].includes(String(targetType)) || !targetId) {
      fail(res, 422, 'VALIDATION_ERROR', 'Valid targetType and targetId are required');
      return;
    }
    const cleanKind = String(kind || 'like');
    const existing = db
      .prepare('SELECT id FROM reactions WHERE user_id = ? AND target_type = ? AND target_id = ? AND kind = ?')
      .get(req.user!.id, String(targetType), Number(targetId), cleanKind) as { id: number } | undefined;

    if (existing) {
      db.prepare('DELETE FROM reactions WHERE id = ?').run(existing.id);
      ok(res, { active: false });
    } else {
      db.prepare('INSERT INTO reactions (user_id, target_type, target_id, kind) VALUES (?, ?, ?, ?)').run(
        req.user!.id,
        String(targetType),
        Number(targetId),
        cleanKind
      );
      ok(res, { active: true });
    }
  });

  app.post('/api/v1/bookmarks/:discussionId', requireAuth, (req: AuthedRequest, res) => {
    const discussionId = Number(req.params.discussionId);
    const existing = db
      .prepare('SELECT id FROM bookmarks WHERE user_id = ? AND discussion_id = ?')
      .get(req.user!.id, discussionId) as { id: number } | undefined;

    if (existing) {
      db.prepare('DELETE FROM bookmarks WHERE id = ?').run(existing.id);
      ok(res, { bookmarked: false });
    } else {
      db.prepare('INSERT INTO bookmarks (user_id, discussion_id) VALUES (?, ?)').run(req.user!.id, discussionId);
      ok(res, { bookmarked: true });
    }
  });

  app.post('/api/v1/reports', requireAuth, (req: AuthedRequest, res) => {
    const { targetType, targetId, reason } = req.body || {};
    if (!['discussion', 'comment', 'product'].includes(String(targetType)) || !targetId || !reason) {
      fail(res, 422, 'VALIDATION_ERROR', 'targetType, targetId, and reason are required');
      return;
    }
    const r = db
      .prepare('INSERT INTO reports (reporter_user_id, target_type, target_id, reason) VALUES (?, ?, ?, ?)')
      .run(req.user!.id, String(targetType), Number(targetId), String(reason).trim());
    recordAuditLog(db, req.user!.id, 'content.reported', String(targetType), Number(targetId), { reason });
    ok(res, { id: Number(r.lastInsertRowid), status: 'open' }, 201);
  });

  // ==================== REAL-TIME MESSAGING ====================
  app.get('/api/v1/messages/users', requireAuth, (req: AuthedRequest, res) => {
    const onlineIds = new Set(realtime?.getOnlineUserIds() || []);
    const users = db
      .prepare(
        `SELECT u.id, u.name, u.email, GROUP_CONCAT(r.slug) as roles
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.is_active = 1 AND u.id != ?
         GROUP BY u.id
         ORDER BY u.name ASC`
      )
      .all(req.user!.id) as { id: number; name: string; email: string; roles: string }[];

    ok(
      res,
      users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        roles: u.roles.split(','),
        online: onlineIds.has(u.id),
      }))
    );
  });

  app.get('/api/v1/conversations', requireAuth, (req: AuthedRequest, res) => {
    const onlineIds = new Set(realtime?.getOnlineUserIds() || []);
    const convs = db
      .prepare(
        `SELECT c.*,
                (SELECT m.body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) as last_message,
                (SELECT m.created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) as last_message_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id != ? AND m.read_at IS NULL) as unread_count
         FROM conversations c
         JOIN conversation_participants cp ON cp.conversation_id = c.id
         WHERE cp.user_id = ?
         ORDER BY COALESCE(last_message_at, c.updated_at) DESC`
      )
      .all(req.user!.id, req.user!.id) as Array<{ id: number }>;

    const partStmt = db.prepare(
      `SELECT u.id, u.name, u.email
       FROM conversation_participants cp
       JOIN users u ON u.id = cp.user_id
       WHERE cp.conversation_id = ? AND cp.user_id != ?`
    );

    ok(
      res,
      convs.map((c) => {
        const peers = (partStmt.all(c.id, req.user!.id) as { id: number; name: string; email: string }[]).map((p) => ({
          ...p,
          online: onlineIds.has(p.id),
        }));
        return { ...c, peers };
      })
    );
  });

  app.post('/api/v1/conversations', requireAuth, (req: AuthedRequest, res) => {
    const { recipientUserId, subject } = req.body || {};
    const peerId = Number(recipientUserId);
    if (!peerId || peerId === req.user!.id) {
      fail(res, 422, 'VALIDATION_ERROR', 'Valid recipientUserId is required');
      return;
    }

    const existing = db
      .prepare(
        `SELECT cp1.conversation_id as id
         FROM conversation_participants cp1
         JOIN conversation_participants cp2 ON cp1.conversation_id = cp2.conversation_id
         WHERE cp1.user_id = ? AND cp2.user_id = ?
         LIMIT 1`
      )
      .get(req.user!.id, peerId) as { id: number } | undefined;

    if (existing) {
      ok(res, { id: existing.id, existing: true });
      return;
    }

    const convId = runInTransaction(db, () => {
      const r = db.prepare('INSERT INTO conversations (subject) VALUES (?)').run(String(subject || 'Direct Message').trim());
      const cid = Number(r.lastInsertRowid);
      db.prepare('INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)').run(cid, req.user!.id);
      db.prepare('INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)').run(cid, peerId);
      return cid;
    });

    ok(res, { id: convId, existing: false }, 201);
  });

  app.get('/api/v1/conversations/:id/messages', requireAuth, (req: AuthedRequest, res) => {
    const convId = Number(req.params.id);
    const member = db
      .prepare('SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?')
      .get(convId, req.user!.id);
    if (!member) {
      fail(res, 403, 'FORBIDDEN', 'You are not a participant in this conversation');
      return;
    }

    db.prepare("UPDATE messages SET read_at = datetime('now') WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL").run(
      convId,
      req.user!.id
    );

    const peers = db
      .prepare('SELECT user_id FROM conversation_participants WHERE conversation_id = ? AND user_id != ?')
      .all(convId, req.user!.id) as { user_id: number }[];
    for (const p of peers) {
      realtime?.pushToUser(p.user_id, { event: 'message:read', data: { conversationId: convId, readerId: req.user!.id } });
    }

    const messages = db
      .prepare(
        `SELECT m.*, u.name as sender_name
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.conversation_id = ?
         ORDER BY m.id ASC`
      )
      .all(convId);

    ok(res, messages);
  });

  app.post('/api/v1/conversations/:id/messages', requireAuth, (req: AuthedRequest, res) => {
    const convId = Number(req.params.id);
    const body = String(req.body?.body || '').trim();
    if (!body) {
      fail(res, 422, 'VALIDATION_ERROR', 'Message body cannot be empty');
      return;
    }
    const member = db
      .prepare('SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?')
      .get(convId, req.user!.id);
    if (!member) {
      fail(res, 403, 'FORBIDDEN', 'You are not a participant in this conversation');
      return;
    }

    const r = db
      .prepare('INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?)')
      .run(convId, req.user!.id, body);
    const msgId = Number(r.lastInsertRowid);
    db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(convId);

    const created = db
      .prepare('SELECT m.*, u.name as sender_name FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?')
      .get(msgId);

    const participants = db
      .prepare('SELECT user_id FROM conversation_participants WHERE conversation_id = ?')
      .all(convId) as { user_id: number }[];

    for (const p of participants) {
      realtime?.pushToUser(p.user_id, { event: 'message:created', data: created });
      if (p.user_id !== req.user!.id) {
        createNotification(
          db,
          p.user_id,
          'message',
          `New message from ${req.user!.name}`,
          body.slice(0, 90),
          'messages',
          realtime?.pushToUser
        );
      }
    }

    ok(res, created, 201);
  });

  // ==================== NOTIFICATIONS ====================
  app.get('/api/v1/notifications', requireAuth, (req: AuthedRequest, res) => {
    const items = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40')
      .all(req.user!.id);
    const prefs = db
      .prepare('SELECT * FROM notification_preferences WHERE user_id = ?')
      .get(req.user!.id);
    ok(res, { items, preferences: prefs });
  });

  app.post('/api/v1/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
      Number(req.params.id),
      req.user!.id
    );
    ok(res, { read: true });
  });

  app.post('/api/v1/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
    ok(res, { readAll: true });
  });

  app.put('/api/v1/notifications/preferences', requireAuth, (req: AuthedRequest, res) => {
    const { ordersEnabled, messagesEnabled, discussionsEnabled, campaignsEnabled } = req.body || {};
    db.prepare(
      `UPDATE notification_preferences
       SET orders_enabled = COALESCE(?, orders_enabled),
           messages_enabled = COALESCE(?, messages_enabled),
           discussions_enabled = COALESCE(?, discussions_enabled),
           campaigns_enabled = COALESCE(?, campaigns_enabled)
       WHERE user_id = ?`
    ).run(
      typeof ordersEnabled === 'boolean' ? (ordersEnabled ? 1 : 0) : null,
      typeof messagesEnabled === 'boolean' ? (messagesEnabled ? 1 : 0) : null,
      typeof discussionsEnabled === 'boolean' ? (discussionsEnabled ? 1 : 0) : null,
      typeof campaignsEnabled === 'boolean' ? (campaignsEnabled ? 1 : 0) : null,
      req.user!.id
    );
    ok(res, db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(req.user!.id));
  });

  // ==================== ROLE-BASED DASHBOARDS ====================
  app.get('/api/v1/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const roles = user.roles;
    const primaryRole: UserRole = roles.includes('admin')
      ? 'admin'
      : roles.includes('publisher')
        ? 'publisher'
        : roles.includes('advertiser')
          ? 'advertiser'
          : roles.includes('seller')
            ? 'seller'
            : 'user';

    const cartCountRow = db
      .prepare(
        `SELECT COALESCE(SUM(ci.quantity), 0) as cnt
         FROM cart_items ci
         JOIN carts c ON c.id = ci.cart_id
         WHERE c.user_id = ?`
      )
      .get(user.id) as { cnt: number };

    const unreadNotifs = db
      .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(user.id) as { cnt: number };

    const unreadMsgs = db
      .prepare(
        `SELECT COUNT(*) as cnt
         FROM messages m
         JOIN conversation_participants cp ON cp.conversation_id = m.conversation_id
         WHERE cp.user_id = ? AND m.sender_id != ? AND m.read_at IS NULL`
      )
      .get(user.id, user.id) as { cnt: number };

    const data: Record<string, unknown> = {
      primaryRole,
      roles,
      cartItemCount: cartCountRow.cnt,
      unreadNotifications: unreadNotifs.cnt,
      unreadMessages: unreadMsgs.cnt,
    };

    if (primaryRole === 'user') {
      const orderStats = db
        .prepare('SELECT COUNT(*) as count, COALESCE(SUM(total_cents), 0) as spent_cents FROM orders WHERE user_id = ?')
        .get(user.id);
      const bookmarkedCount = db
        .prepare('SELECT COUNT(*) as count FROM bookmarks WHERE user_id = ?')
        .get(user.id);
      const discussionCount = db
        .prepare('SELECT COUNT(*) as count FROM discussions WHERE user_id = ? AND deleted_at IS NULL')
        .get(user.id);
      data.userMetrics = { orderStats, bookmarkedCount, discussionCount };
    }

    if (roles.includes('seller') || roles.includes('admin')) {
      const sellerId = user.sellerId;
      const isPlatformAdmin = roles.includes('admin') && !sellerId;
      const sellerStats = sellerId
        ? db
            .prepare(
              `SELECT
                (SELECT COUNT(*) FROM products WHERE seller_id = ? AND deleted_at IS NULL) as total_products,
                (SELECT COUNT(*) FROM products WHERE seller_id = ? AND deleted_at IS NULL AND stock_quantity <= 5) as low_stock_count,
                (SELECT COUNT(DISTINCT order_id) FROM order_items WHERE seller_id = ?) as total_orders,
                (SELECT COALESCE(SUM(oi.line_total_cents), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.seller_id = ? AND o.status IN ('paid','processing','shipped','delivered')) as revenue_cents`
            )
            .get(sellerId, sellerId, sellerId, sellerId)
        : null;
      const lowStockProducts = sellerId
        ? db
            .prepare('SELECT id, title, sku, stock_quantity FROM products WHERE seller_id = ? AND deleted_at IS NULL AND stock_quantity <= 5')
            .all(sellerId)
        : isPlatformAdmin
          ? db
              .prepare('SELECT id, title, sku, stock_quantity FROM products WHERE deleted_at IS NULL AND stock_quantity <= 5 ORDER BY stock_quantity ASC LIMIT 6')
              .all()
          : [];
      const bestSelling = sellerId
        ? db
            .prepare(
              `SELECT p.id, p.title, p.sku, COALESCE(SUM(oi.quantity), 0) as units_sold, COALESCE(SUM(oi.line_total_cents), 0) as sales_cents
               FROM products p
               LEFT JOIN order_items oi ON oi.product_id = p.id
               WHERE p.seller_id = ? AND p.deleted_at IS NULL
               GROUP BY p.id
               ORDER BY units_sold DESC, sales_cents DESC
               LIMIT 5`
            )
            .all(sellerId)
        : isPlatformAdmin
          ? db
              .prepare(
                `SELECT p.id, p.title, p.sku, COALESCE(SUM(oi.quantity), 0) as units_sold, COALESCE(SUM(oi.line_total_cents), 0) as sales_cents
                 FROM products p
                 LEFT JOIN order_items oi ON oi.product_id = p.id
                 WHERE p.deleted_at IS NULL
                 GROUP BY p.id
                 ORDER BY sales_cents DESC, units_sold DESC
                 LIMIT 5`
              )
              .all()
          : [];
      data.sellerMetrics = { sellerStats, lowStockProducts, bestSelling };
    }

    if (roles.includes('advertiser') || roles.includes('seller') || roles.includes('admin')) {
      const adStats = db
        .prepare(
          `SELECT COUNT(*) as total_campaigns,
                  COALESCE(SUM(impressions_count), 0) as impressions,
                  COALESCE(SUM(clicks_count), 0) as clicks,
                  COALESCE(SUM(spent_cents), 0) as spent_cents,
                  COALESCE(SUM(budget_cents), 0) as budget_cents
           FROM campaigns WHERE owner_user_id = ?`
        )
        .get(user.id) as {
        total_campaigns: number;
        impressions: number;
        clicks: number;
        spent_cents: number;
        budget_cents: number;
      };
      data.advertiserMetrics = {
        ...adStats,
        ctr: calculateCtr(adStats.impressions, adStats.clicks),
        remaining_budget_cents: Math.max(0, adStats.budget_cents - adStats.spent_cents),
      };
    }

    if (roles.includes('publisher') || roles.includes('admin')) {
      const pubStats = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM campaigns WHERE status = 'pending') as pending_campaigns,
            (SELECT COUNT(*) FROM campaigns WHERE status IN ('approved', 'active')) as active_campaigns,
            (SELECT COALESCE(SUM(impressions_count), 0) FROM campaigns) as total_impressions,
            (SELECT COALESCE(SUM(clicks_count), 0) FROM campaigns) as total_clicks,
            (SELECT COALESCE(SUM(spent_cents), 0) FROM campaigns) as ad_revenue_cents`
        )
        .get();
      data.publisherMetrics = pubStats;
    }

    if (roles.includes('admin')) {
      const adminStats = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM users) as total_users,
            (SELECT COUNT(*) FROM sellers) as total_sellers,
            (SELECT COUNT(*) FROM advertisers) as total_advertisers,
            (SELECT COUNT(*) FROM products WHERE deleted_at IS NULL) as total_products,
            (SELECT COUNT(*) FROM orders) as total_orders,
            (SELECT COALESCE(SUM(total_cents), 0) FROM orders WHERE status IN ('paid','processing','shipped','delivered')) as gmv_cents,
            (SELECT COALESCE(SUM(wallet_balance_cents), 0) FROM users) as total_wallet_cents,
            (SELECT COUNT(*) FROM campaigns WHERE status = 'pending') as pending_approvals,
            (SELECT COUNT(*) FROM reports WHERE status = 'open') as open_reports`
        )
        .get() as Record<string, number>;
      const recentOrdersSeries = db
        .prepare(
          `SELECT id, order_number, total_cents, status, created_at
           FROM orders
           ORDER BY id DESC
           LIMIT 10`
        )
        .all();
      data.adminMetrics = { ...adminStats, recent_orders_series: recentOrdersSeries };
    }

    ok(res, data);
  });

  // ==================== ADMIN GOVERNANCE ====================
  app.get('/api/v1/admin/users', requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.wallet_balance_cents, u.is_active, u.last_seen_at, u.created_at, GROUP_CONCAT(r.slug) as roles
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         GROUP BY u.id
         ORDER BY u.id ASC`
      )
      .all() as Array<{ roles: string | null }>;
    ok(res, rows.map((r) => ({ ...r, roles: r.roles ? r.roles.split(',') : [] })));
  });

  app.post('/api/v1/admin/users/:id/wallet-credit', requireRole('admin'), (req: AuthedRequest, res) => {
    const targetUserId = Number(req.params.id);
    const amountCents = Number(req.body?.amountCents || 0);
    const note = String(req.body?.note || 'Administrative wallet credit').trim().slice(0, 140);
    const check = validateTopUpCents(amountCents);
    if (!check.valid) {
      fail(res, 422, 'VALIDATION_ERROR', check.reason || 'Invalid credit amount');
      return;
    }
    const target = db.prepare('SELECT id, name FROM users WHERE id = ?').get(targetUserId) as
      | { id: number; name: string }
      | undefined;
    if (!target) {
      fail(res, 404, 'NOT_FOUND', 'User not found');
      return;
    }
    const updatedBalance = runInTransaction(db, () => {
      db.prepare("UPDATE users SET wallet_balance_cents = wallet_balance_cents + ?, updated_at = datetime('now') WHERE id = ?").run(
        amountCents,
        targetUserId
      );
      const after = db
        .prepare('SELECT wallet_balance_cents FROM users WHERE id = ?')
        .get(targetUserId) as { wallet_balance_cents: number };
      db.prepare(
        'INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, payment_method, reference, note) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(
        targetUserId,
        'admin_credit',
        amountCents,
        after.wallet_balance_cents,
        'Admin Credit',
        `ADM-${req.user!.id}-${Date.now().toString(36).toUpperCase()}`,
        note
      );
      createNotification(
        db,
        targetUserId,
        'wallet',
        `Admin wallet credit (+$${(amountCents / 100).toFixed(2)})`,
        note,
        'marketplace',
        realtime?.pushToUser
      );
      recordAuditLog(db, req.user!.id, 'wallet.admin_credit', 'user', targetUserId, {
        amountCents,
        balanceAfterCents: after.wallet_balance_cents,
      });
      return Number(after.wallet_balance_cents);
    });
    ok(res, { id: targetUserId, walletBalanceCents: updatedBalance });
  });

  app.patch('/api/v1/admin/users/:id/role', requireRole('admin'), (req: AuthedRequest, res) => {
    const targetUserId = Number(req.params.id);
    const roleSlug = String(req.body?.role || '') as UserRole;
    const roleRow = db.prepare('SELECT id FROM roles WHERE slug = ?').get(roleSlug) as { id: number } | undefined;
    if (!roleRow) {
      fail(res, 422, 'INVALID_ROLE', 'Unknown role slug');
      return;
    }
    runInTransaction(db, () => {
      db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(targetUserId);
      db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(targetUserId, roleRow.id);
      if (roleSlug === 'seller') {
        const exists = db.prepare('SELECT id FROM sellers WHERE user_id = ?').get(targetUserId);
        if (!exists) {
          const u = db.prepare('SELECT name FROM users WHERE id = ?').get(targetUserId) as { name: string };
          db.prepare('INSERT INTO sellers (user_id, store_name, slug) VALUES (?, ?, ?)').run(
            targetUserId,
            `${u.name} Store`,
            `seller-${targetUserId}`
          );
        }
      } else if (roleSlug === 'advertiser') {
        const exists = db.prepare('SELECT id FROM advertisers WHERE user_id = ?').get(targetUserId);
        if (!exists) {
          const u = db.prepare('SELECT name FROM users WHERE id = ?').get(targetUserId) as { name: string };
          db.prepare('INSERT INTO advertisers (user_id, brand_name) VALUES (?, ?)').run(targetUserId, `${u.name} Brand`);
        }
      }
      recordAuditLog(db, req.user!.id, 'user.role_updated', 'user', targetUserId, { role: roleSlug });
    });
    ok(res, loadUserById(db, targetUserId));
  });

  app.patch('/api/v1/admin/users/:id/status', requireRole('admin'), (req: AuthedRequest, res) => {
    const targetUserId = Number(req.params.id);
    if (targetUserId === req.user!.id) {
      fail(res, 422, 'CANNOT_SELF_SUSPEND', 'Cannot suspend your own admin account');
      return;
    }
    const isActive = Boolean(req.body?.isActive);
    db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, targetUserId);
    recordAuditLog(db, req.user!.id, isActive ? 'user.activated' : 'user.suspended', 'user', targetUserId);
    ok(res, { id: targetUserId, isActive });
  });

  app.get('/api/v1/admin/reports', requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT r.*, u.name as reporter_name
         FROM reports r
         JOIN users u ON u.id = r.reporter_user_id
         ORDER BY r.status = 'open' DESC, r.created_at DESC`
      )
      .all();
    ok(res, rows);
  });

  app.patch('/api/v1/admin/reports/:id', requireRole('admin'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const status = String(req.body?.status || '');
    if (!['resolved', 'dismissed'].includes(status)) {
      fail(res, 422, 'VALIDATION_ERROR', 'Status must be resolved or dismissed');
      return;
    }
    db.prepare('UPDATE reports SET status = ?, resolved_by = ? WHERE id = ?').run(status, req.user!.id, id);
    recordAuditLog(db, req.user!.id, 'report.moderated', 'report', id, { status });
    ok(res, { id, status });
  });

  app.get('/api/v1/admin/audit-logs', requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT a.*, u.name as actor_name, u.email as actor_email
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         ORDER BY a.id DESC
         LIMIT 100`
      )
      .all();
    ok(res, rows);
  });

  app.get('/api/v1/admin/settings', requireRole('admin'), (_req, res) => {
    ok(res, db.prepare('SELECT key, value, updated_at FROM publisher_settings ORDER BY key ASC').all());
  });

  app.put('/api/v1/admin/settings', requireRole('admin'), (req: AuthedRequest, res) => {
    const updates = req.body?.settings;
    if (!updates || typeof updates !== 'object') {
      fail(res, 422, 'VALIDATION_ERROR', 'Settings object is required');
      return;
    }
    const upsert = db.prepare(
      `INSERT INTO publisher_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    );
    runInTransaction(db, () => {
      for (const [k, v] of Object.entries(updates)) {
        upsert.run(String(k), String(v));
      }
      recordAuditLog(db, req.user!.id, 'settings.updated', 'system', 'settings', updates as Record<string, unknown>);
    });
    ok(res, db.prepare('SELECT key, value, updated_at FROM publisher_settings ORDER BY key ASC').all());
  });

  // ==================== PROJECT ZIP DOWNLOAD (ADMIN ONLY) ====================
  app.get('/api/v1/export/project.zip', requireRole('admin'), (_req, res) => {
    const rootDir = path.resolve(process.cwd());
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="pedro-hall-platform.zip"');

    const archive = new ZipArchive({ zlib: { level: 6 } });
    archive.on('error', (err: Error) => {
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: { code: 'ZIP_ERROR', message: err.message } });
      }
    });
    archive.pipe(res);

    archive.glob('**/*', {
      cwd: rootDir,
      ignore: [
        'node_modules/**',
        'dist/**',
        '.git/**',
        '.aistudio/**',
        '.playwright-cli/**',
        'data/**',
        '**/*.sqlite*',
        '.env',
        '.env.local',
      ],
      dot: true,
    });
    archive.finalize();
  });

  return app;
}
