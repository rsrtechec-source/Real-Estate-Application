# Real-Estate-Application

## EstateHub Elite

A premium real-estate discovery interface with a Next.js frontend and an Express API backed by Prisma and PostgreSQL.

> **Implementation status:** this is still a development-stage application, not a production-ready marketplace. Database persistence, account security, property search, favourites, comparisons, enquiries, visits, notifications, and core admin workflows are implemented, but this workspace has no configured `backend/.env` database URL. Data endpoints return HTTP 503 until PostgreSQL is configured and the migration is applied. Payments, cloud media storage/uploads, SMS/WhatsApp, OpenAPI/Swagger, and production infrastructure remain unconfigured or incomplete.

## Features currently present

- Responsive property discovery and database-backed property search.
- Email-verified customer registration, login, refresh sessions, logout, and password reset/change flows.
- Customer profile, saved properties, comparisons, enquiries, visit requests, and in-app notifications.
- Owner/agent property submission, owner-scoped edits, and admin approval/featured-listing workflows.
- Admin summaries, user suspension/role management, enquiry and visit management, and contact-message review.
- PostgreSQL schema, generated initial migration, and environment-driven super-admin bootstrap.

## Technology

| Area | Technology |
|---|---|
| Frontend | Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4 |
| Backend | Node.js, Express 5, TypeScript |
| Validation / auth | Zod, bcryptjs, JWT |
| Data layer | Prisma 6, PostgreSQL |
| UI dependencies | Lucide React, Framer Motion, React Hook Form, TanStack Query (not all are used in current pages) |
| Payment | Razorpay dependency present; endpoints return not-implemented responses |

## Architecture

```mermaid
flowchart LR
  Browser[Browser] --> Web[Next.js frontend]
  Web -->|HTTP JSON| API[Express REST API]
  API --> ORM[Prisma]
  ORM --> DB[(PostgreSQL)]
  API -. not configured .-> Payments[Razorpay]
  API -. not configured .-> Storage[Image storage]
```

See the [architecture diagrams](documentation/architecture/system-architecture.md) and [documentation index](documentation/SYSTEM_ARCHITECTURE.md).

## Repository layout

```text
.
├── backend/
│   ├── prisma/schema.prisma
│   ├── src/server.ts
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/app/                 # App Router pages and global styles
│   ├── public/
│   ├── .env.example
│   └── package.json
├── documentation/
│   └── architecture/           # Mermaid diagrams
├── .env.example
├── .gitignore
└── README.md
```

## Local development

Prerequisites: Node.js compatible with the installed Next.js version, npm, and (only when using Prisma commands) PostgreSQL connection settings.

Install the independently managed applications:

```powershell
cd frontend
npm install
npm run dev
```

In another terminal:

```powershell
cd backend
npm install
npm run dev
```

The frontend defaults to `http://localhost:3000`; the API defaults to `http://localhost:4000`. Configure PostgreSQL before using data features. Without `DATABASE_URL`, the API remains available for health checks but returns HTTP 503 for data routes; it does not fall back to sample in-memory records.

## Environment

Copy the example values and replace placeholders locally:

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
```

Set a valid PostgreSQL `DATABASE_URL` in `backend/.env`. Configure `SUPER_ADMIN_EMAIL` and a unique `SUPER_ADMIN_PASSWORD` of at least 20 characters before bootstrapping the first admin. Email registration and password recovery require a Resend API key and verified sender (`EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM`). Never put secrets in `NEXT_PUBLIC_*` variables or commit `.env` files.

## Database

The Prisma schema is at [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma). After configuring `backend/.env`, initialize the database and create the first administrator:

```powershell
cd backend
npm run prisma:generate
npx prisma migrate deploy
npm run prisma:seed
```

`migrate deploy` applies the committed initial migration to the configured database. The seed command creates a super-admin only from the environment variables above; it never creates a built-in password. Keep those values private and rotate them through the owner’s operational process.

## Build and checks

```powershell
cd frontend
npm run build
npm run lint

cd ../backend
npm run build
npx prisma validate
npx prisma generate
```

There is no configured automated test suite yet. The API has not been exercised against a configured PostgreSQL instance in this workspace.

## API summary

The API includes health, authentication, property, search, favourite, comparison, enquiry, visit, notification, profile, contact, and admin routes. Payments remain explicit not-implemented responses. See [API Documentation](documentation/API_DOCUMENTATION.md) for route access and configuration details.

## Deployment

No hosting provider, production database, storage bucket, payment account, domain, or CI/CD workflow is configured in this workspace. Follow the [Deployment Guide](documentation/DEPLOYMENT_GUIDE.md) only after implementing persistent storage, security controls, and provider integrations.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

No license has been specified. All rights are reserved unless a license is added by the project owner.
