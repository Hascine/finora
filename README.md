<div align="center">

<img src="app/public/icon-512.png" alt="Finora logo" width="96" />

# Finora

**A family money manager with budgets that follow the real pay cycle.**

[Features](#features) · [Tech Stack](#tech-stack) · [Screenshots](#screenshots) · [Run Locally](#running-locally) · [Tests](#tests)

![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express_5-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![Tests](https://img.shields.io/badge/tests-65_passing-success)
![Status](https://img.shields.io/badge/status-in_daily_use-success)

<img src="docs/screenshots/03_beranda.png" alt="Finora home screen" width="300" />

</div>

## Overview

Finora is a mobile-first money manager for personal and family finances. Several people can share a "space", record transactions, and see each other's updates.

Most budgeting apps reset on the 1st of the month. Finora's budget resets on **payday**, the way the household's money actually flows. The app is used daily by my family.

| | |
|---|---|
| **Users** | Family members sharing one or more spaces |
| **Status** | In daily use (private deployment) |
| **Platform** | Installable PWA for phones, with a desktop layout |

## Features

- **Shared spaces**: personal and family spaces with roles (owner / admin / member / viewer) and invite links
- **Accounts and transactions**: income, expenses, and transfers between accounts with consistent balances
- **Budget pots by pay period**:
  - the budget period runs from the latest salary to the next one
  - pot balances accumulate across periods
  - the last allocation is remembered
  - pots can be topped up manually
- **Reports**: monthly breakdown by category and trends
- **Search, categories, and settings**, including Indonesian / English and dark mode
- **Admin-assisted password reset** with one-time tokens and a strict origin check
- **Installable PWA** for daily use on phones
- **Data migration**: imported and reconciled all data from the previous Supabase-based version

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js, Express 5, `pg`, bcryptjs, session cookies |
| Frontend | Vanilla JavaScript PWA with service worker and i18n |
| Database | PostgreSQL with SQL migrations ([`app/migrations`](app/migrations)) |
| Testing | 65 automated tests with the Node.js test runner (`node --test`) against a dedicated test database |
| Deployment | Self-hosted with watchdog / auto-restart and daily database backup |

## Screenshots

> All screenshots use synthetic demo data.

**Mobile**

| Transactions | Add transaction | Budget pots | Reports |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/04_transaksi.png" width="200" /> | <img src="docs/screenshots/05_tambah_transaksi.png" width="200" /> | <img src="docs/screenshots/08_pot.png" width="200" /> | <img src="docs/screenshots/09_laporan.png" width="200" /> |

**Desktop and settings**

| Desktop (dark mode) | Settings (English) |
|:---:|:---:|
| <img src="docs/screenshots/xd01_desktop_beranda_gelap.png" width="420" /> | <img src="docs/screenshots/e12_settings_en_light.png" width="200" /> |

## Running Locally

**Requirements:** Node.js 20+ and PostgreSQL.

```bash
cd app
npm install
cp .env.example .env      # set DATABASE_URL, TEST_DATABASE_URL, SESSION_SECRET
npm run migrate
npm run create-user -- <username> [password] [name]
npm start
```

## Tests

The tests use `TEST_DATABASE_URL` only and never touch the main database.

```bash
npm run make-test-db
npm test
```

The main flow suite also verifies the data migration, so it expects the private export from the previous version (`FINORA_IMPORT_DIR`). That dataset is not included in this repository; family usernames in the tests have been replaced with placeholders.

Demo data for screenshots: `npm run seed-demo` (test database only).

## Project Structure

```
app/
├── src/          Express server, auth, access control, pay-period logic
│   └── routes/   accounts, transactions, transfers, pots, reports, spaces
├── public/       PWA frontend
├── migrations/   SQL migrations
├── scripts/      CLI tools (migrate, import, seed, screenshots)
└── test/         automated tests
docs/
└── screenshots/
```

---

<div align="center">
Built by <a href="https://github.com/Hascine">Badzlin Maladzi</a>
</div>
