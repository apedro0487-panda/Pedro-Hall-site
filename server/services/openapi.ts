export function buildOpenApiSpec(baseUrl = 'http://localhost:3000') {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Pedro Hall Unified Community & Commerce API',
      version: '1.0.0',
      description:
        'Versioned REST API powering Pedro Hall Marketplace Commerce, User Wallets, Hybrid Advertising, Community Forum, Real-Time Messaging, and Admin Command Governance.',
    },
    servers: [{ url: baseUrl, description: 'Active Pedro Hall Server' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'SessionToken',
        },
      },
    },
    tags: [
      { name: 'Auth', description: 'Registration, login, sessions, and profile management' },
      { name: 'Marketplace', description: 'Catalog, variants, reviews, cart, checkout, orders, payments' },
      { name: 'Advertising', description: 'Hybrid internal/external campaigns, placements, approval, idempotent tracking' },
      { name: 'Community', description: 'Discussions, nested comments, reactions, bookmarks, moderation' },
      { name: 'Messaging', description: '1:1 conversations, real-time WebSocket delivery, read status' },
      { name: 'Governance', description: 'Role dashboards, notifications, audit logs, platform settings, ZIP export' },
    ],
    paths: {
      '/api/v1/auth/register': {
        post: { tags: ['Auth'], summary: 'Register a new user, seller, or advertiser account' },
      },
      '/api/v1/auth/login': {
        post: { tags: ['Auth'], summary: 'Authenticate and receive a Bearer session token' },
      },
      '/api/v1/auth/me': {
        get: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Get authenticated user profile and roles' },
      },
      '/api/v1/products': {
        get: { tags: ['Marketplace'], summary: 'List/filter/sort published products' },
        post: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'Create product (Seller/Admin)' },
      },
      '/api/v1/products/{slug}': {
        get: { tags: ['Marketplace'], summary: 'Get product details, variants, images, and reviews' },
      },
      '/api/v1/cart': {
        get: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'Get current cart with calculated totals' },
      },
      '/api/v1/cart/items': {
        post: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'Add item to cart with stock check' },
      },
      '/api/v1/orders': {
        get: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'List user or seller/admin orders' },
        post: {
          tags: ['Marketplace'],
          security: [{ bearerAuth: [] }],
          summary: 'Create order transactionally and process payment (Stripe or Test Mode)',
        },
      },
      '/api/v1/orders/{id}/status': {
        patch: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'Advance order lifecycle status' },
      },
      '/api/v1/orders/{id}/refund': {
        post: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'Issue order refund' },
      },
      '/api/v1/payments/webhook': {
        post: { tags: ['Marketplace'], summary: 'Verified Stripe webhook handler' },
      },
      '/api/v1/ad-placements': {
        get: { tags: ['Advertising'], summary: 'List configurable advertising placements' },
        post: { tags: ['Advertising'], security: [{ bearerAuth: [] }], summary: 'Create placement (Publisher/Admin)' },
      },
      '/api/v1/ads/serve': {
        get: { tags: ['Advertising'], summary: 'Fetch eligible active ad creatives for a placement slot' },
      },
      '/api/v1/ads/track': {
        post: {
          tags: ['Advertising'],
          summary: 'Idempotently record impression, click, or conversion with eventKey deduplication',
        },
      },
      '/api/v1/campaigns': {
        get: { tags: ['Advertising'], security: [{ bearerAuth: [] }], summary: 'List role-scoped campaigns' },
        post: { tags: ['Advertising'], security: [{ bearerAuth: [] }], summary: 'Create internal seller or external brand campaign' },
      },
      '/api/v1/campaigns/{id}/review': {
        post: { tags: ['Advertising'], security: [{ bearerAuth: [] }], summary: 'Approve or reject pending campaign (Publisher/Admin)' },
      },
      '/api/v1/discussions': {
        get: { tags: ['Community'], summary: 'Search and filter community discussion threads' },
        post: { tags: ['Community'], security: [{ bearerAuth: [] }], summary: 'Create a new discussion thread' },
      },
      '/api/v1/discussions/{id}/comments': {
        post: { tags: ['Community'], security: [{ bearerAuth: [] }], summary: 'Post top-level or nested reply comment' },
      },
      '/api/v1/conversations': {
        get: { tags: ['Messaging'], security: [{ bearerAuth: [] }], summary: 'List user conversations with unread counts' },
        post: { tags: ['Messaging'], security: [{ bearerAuth: [] }], summary: 'Start or open a 1:1 conversation' },
      },
      '/api/v1/conversations/{id}/messages': {
        get: { tags: ['Messaging'], security: [{ bearerAuth: [] }], summary: 'Fetch conversation history and mark read' },
        post: { tags: ['Messaging'], security: [{ bearerAuth: [] }], summary: 'Send message and broadcast via WebSocket' },
      },
      '/api/v1/wallet': {
        get: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'Get current user wallet balance and ledger' },
      },
      '/api/v1/wallet/top-up': {
        post: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'Top up authenticated user wallet balance' },
      },
      '/api/v1/dashboard': {
        get: { tags: ['Governance'], security: [{ bearerAuth: [] }], summary: 'Fetch real SQL metrics tailored to authenticated role' },
      },
      '/api/v1/admin/audit-logs': {
        get: { tags: ['Governance'], security: [{ bearerAuth: [] }], summary: 'Inspect platform audit trail (Admin)' },
      },
      '/api/v1/export/project.zip': {
        get: { tags: ['Governance'], summary: 'Download complete platform source & Windows/Laravel-Vue bundle ZIP' },
      },
    },
  };
}

export function renderSwaggerHtml(): string {
  const spec = buildOpenApiSpec('');
  const pathsJson = JSON.stringify(spec);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pedro Hall API Documentation (OpenAPI 3.0)</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; }
    header { background: #0f172a; color: #f8fafc; padding: 20px 32px; display: flex; justify-content: space-between; align-items: center; }
    header a { color: #93c5fd; text-decoration: none; font-size: 14px; }
    main { max-width: 1080px; margin: 28px auto; padding: 0 24px 48px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; margin-bottom: 14px; padding: 16px 20px; }
    .method { display: inline-block; font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 5px; margin-right: 10px; text-transform: uppercase; }
    .get { background: #dbeafe; color: #1d4ed8; }
    .post { background: #dcfce7; color: #15803d; }
    .patch { background: #fef3c7; color: #b45309; }
    .put { background: #e0e7ff; color: #4338ca; }
    .delete { background: #fee2e2; color: #b91c1c; }
    .path { font-family: ui-monospace, monospace; font-weight: 600; font-size: 14px; }
    .summary { color: #475569; font-size: 14px; margin-top: 6px; }
    .tag { font-size: 12px; color: #64748b; }
    .btn { background: #2563eb; color: #fff; border: none; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-size: 13px; }
    pre { background: #0f172a; color: #e2e8f0; padding: 14px; border-radius: 8px; overflow: auto; font-size: 12px; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1 style="margin:0;font-size:20px;">Pedro Hall OpenAPI 3.0 Reference</h1>
      <div style="font-size:13px;color:#94a3b8;margin-top:4px;">Versioned REST API (/api/v1/...) &amp; WebSocket Gateway (/ws)</div>
    </div>
    <div style="display:flex;gap:16px;align-items:center;">
      <a href="/api/v1/openapi.json" target="_blank">Raw OpenAPI JSON</a>
      <a href="/">Back to App</a>
    </div>
  </header>
  <main>
    <div id="endpoints"></div>
  </main>
  <script>
    const spec = ${pathsJson};
    const root = document.getElementById('endpoints');
    Object.entries(spec.paths).forEach(([path, methods]) => {
      Object.entries(methods).forEach(([method, meta]) => {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML =
          '<div><span class="method ' + method + '">' + method + '</span>' +
          '<span class="path">' + path + '</span>' +
          '<span class="tag"> · ' + (meta.tags || []).join(', ') + (meta.security ? ' · Bearer Auth' : '') + '</span></div>' +
          '<div class="summary">' + (meta.summary || '') + '</div>' +
          (method === 'get' && !path.includes('{') && !meta.security
            ? '<div style="margin-top:10px;"><button class="btn" onclick="tryGet(this, \'' + path + '\')">Try GET</button><div class="out"></div></div>'
            : '');
        root.appendChild(card);
      });
    });
    async function tryGet(btn, path) {
      const out = btn.nextElementSibling;
      out.innerHTML = '<div style="font-size:12px;color:#64748b;margin-top:8px;">Loading...</div>';
      try {
        const res = await fetch(path);
        const json = await res.json();
        out.innerHTML = '<pre>' + JSON.stringify(json, null, 2).slice(0, 1400) + '</pre>';
      } catch (e) {
        out.innerHTML = '<pre>' + String(e) + '</pre>';
      }
    }
  </script>
</body>
</html>`;
}
