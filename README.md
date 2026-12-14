# Meridian — Unified Community & Commerce Platform

A complete, integrated community and commerce platform combining an e-commerce marketplace, hybrid internal/external advertising engine, community discussion forum, real-time WebSocket messaging, role-based dashboards, OpenAPI documentation, and Windows native setup scripts.

## Implemented Live Platform (Node.js 22 + Express + SQLite + React + TypeScript)

- **Backend**: Express + TypeScript (`/api/v1/...`), SQLite (`node:sqlite`) with WAL mode & transactions, `scrypt` password hashing, HMAC-SHA256 bearer sessions, backend RBAC across 5 roles (`user`, `seller`, `advertiser`, `publisher`, `admin`), Stripe SDK + explicit Development Test Payment Mode, idempotent ad impression/click tracking, and WebSocket real-time hub (`/ws`).
- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (Light & Dark themes), Marketplace with variants/reviews/cart/checkout, Community forum with nested comments/reactions/bookmarks/reports, Real-Time Messaging with presence/typing/read receipts, Hybrid Advertising console with Publisher approval queue, and Role-Based Dashboards.
- **API Documentation**: Interactive OpenAPI 3.0 explorer at `/api/documentation` and raw JSON at `/api/v1/openapi.json`.
- **Downloadable Project Archive**: Available directly at `/api/v1/export/project.zip`.

## Demo Role Accounts (Password: `MeridianDemo!2026`)

- **General User**: `user@meridian.local`
- **Internal Seller**: `seller@meridian.local`
- **External Advertiser**: `advertiser@meridian.local`
- **Publisher**: `publisher@meridian.local`
- **Administrator**: `admin@meridian.local`

## Windows 10/11 Installation & Startup (No Docker Required)

1. Install **Node.js 22+** (`https://nodejs.org`).
2. In PowerShell inside the project root:
   ```powershell
   .\setup.ps1
   .\start-dev.ps1
   ```
3. Open `http://localhost:3000` (API Docs at `http://localhost:3000/api/documentation`).

## Optional Stripe Configuration

Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in `.env` to enable live Stripe PaymentIntents and webhook verification (`/api/v1/payments/webhook`). When unset, checkout explicitly operates in Development Test Payment Mode.

## Included Laravel 12 + Vue 3 + MySQL 8 Blueprint (`laravel-vue-blueprint/`)

Because PHP/Composer/MySQL are not present in the cloud preview runtime, `laravel-vue-blueprint/` provides the MySQL 8 relational schema (`database/mysql_schema.sql`), Laravel 12 `/api/v1` routes & transactional order service reference, Vue 3 + Pinia + Vue Router starter files, and Windows PowerShell setup scripts for local Laravel/MySQL deployment on Windows.
