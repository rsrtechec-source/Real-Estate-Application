# API Documentation

Local development base URL: `http://localhost:4000`. Responses use JSON; most successful responses have a `{ "success": true, "data": ... }` shape. Errors return `{ "success": false, "error": "..." }`.

## Availability and setup

The API uses Prisma with PostgreSQL. Configure `DATABASE_URL` in `backend/.env`, apply the migration, and generate the Prisma client before using data routes. Without a configured database, `GET /api/health` returns HTTP 503 with `database: "not-configured"`; other `/api` routes return HTTP 503 instead of serving volatile sample data. Health performs a database query when configured and returns success only when it can connect.

Email verification and password recovery require `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM`. The API applies process-local rate limits to selected public endpoints; use a shared rate limiter before deploying multiple API instances.

## Authentication and profile

Access tokens are sent as bearer tokens. Refresh sessions are rotated and stored in secure, HttpOnly cookies. Role names: `BUYER`, `OWNER`, `AGENT`, `ADMIN`, and `SUPER_ADMIN`.

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Register a buyer, owner, or agent; sends an email verification link. Requires configured email delivery. |
| POST | `/api/auth/verification/resend` | Public | Resend an email verification link. |
| POST | `/api/auth/verify-email` | Public | Verify the one-time token sent by email. |
| POST | `/api/auth/forgot-password` | Public | Request a password reset email. |
| POST | `/api/auth/reset-password` | Public | Set a new password with a valid reset token. |
| POST | `/api/auth/login` | Public | Authenticate and create a refresh session. |
| POST | `/api/auth/refresh` | Refresh cookie | Rotate the refresh session and issue a new access token. |
| POST | `/api/auth/logout` | Refresh cookie | Revoke the refresh session. |
| GET | `/api/auth/me` | Signed in | Return the current authenticated user. |
| POST | `/api/auth/change-password` | Signed in | Change the current user's password. |
| GET | `/api/profile` | Signed in | Read the current user's profile. |
| PUT | `/api/profile` | Signed in | Update the current user's profile. |

## Properties and search

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/properties` | Public | Search approved/published listings with pagination and supported query filters. |
| GET | `/api/properties/featured` | Public | List featured approved/published listings. |
| GET | `/api/search/suggestions?q=...` | Public | Search city/locality suggestions. |
| GET | `/api/properties/:id` | Public / optional auth | Fetch an approved/published listing by ID or slug. |
| GET | `/api/properties/mine` | Owner, agent, admin | List listings available to the signed-in user. |
| POST | `/api/properties` | Owner, agent, admin | Submit a listing for review. |
| PUT | `/api/properties/:id` | Owner or admin | Update a listing, subject to ownership/role checks. |
| DELETE | `/api/properties/:id` | Owner or admin | Soft-delete a listing, subject to ownership/role checks. |

Property creation requires core listing, address, price, and description fields. New listings are pending moderation. Image URLs can be included, but this API does not provide file upload or cloud media storage.

## Customer activity

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/enquiries` | Public / optional auth | Submit a property enquiry. |
| GET | `/api/enquiries/my` | Signed in | List the current user's enquiries. |
| GET | `/api/admin/enquiries` | Admin | List/manage enquiries. |
| PATCH | `/api/admin/enquiries/:id/status` | Admin | Update enquiry status. |
| PATCH | `/api/admin/enquiries/:id/assign` | Admin | Assign an enquiry to a user. |
| POST | `/api/admin/enquiries/:id/notes` | Admin | Add an administrative note to an enquiry. |
| POST | `/api/visits` | Signed-in buyer, owner, or agent | Request a property visit; scheduling checks prevent conflicting bookings. |
| GET | `/api/visits/my` | Signed in | List the current user's visits. |
| GET | `/api/visits` | Admin | List visits for administration. |
| PATCH | `/api/visits/:id` | Authorized participant | Update a visit according to role and ownership checks. |
| DELETE | `/api/visits/:id` | Authorized participant | Cancel a visit according to role and ownership checks. |
| PATCH | `/api/admin/visits/:id` | Admin | Update visit assignment/status. |
| GET | `/api/favourites` | Signed in | List the current user's saved properties. |
| POST | `/api/favourites` | Signed in | Save a property. |
| DELETE | `/api/favourites/:propertyId` | Signed in | Remove a saved property. |
| GET | `/api/comparisons` | Signed in | List the current user's comparison set. |
| POST | `/api/comparisons` | Signed in | Add a property to comparison. |
| DELETE | `/api/comparisons/:propertyId` | Signed in | Remove a property from comparison. |
| GET | `/api/notifications` | Signed in | List the current user's notifications. |
| PATCH | `/api/notifications/:id/read` | Signed in | Mark an owned notification as read. |

## Administration and contact

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/admin/dashboard` | Admin | Return database-backed operational summary counts. |
| GET | `/api/admin/properties` | Admin | List/manage property submissions. |
| PATCH | `/api/admin/properties/:id/status` | Admin | Moderate a listing. |
| PATCH | `/api/admin/properties/:id/featured` | Admin | Set featured status. |
| GET | `/api/admin/users` | Admin | List users. |
| PATCH | `/api/admin/users/:id/status` | Admin | Suspend or reactivate a user. |
| PATCH | `/api/admin/users/:id/role` | Super admin | Change a user's role. |
| POST | `/api/contact` | Public | Submit a contact message. |
| GET | `/api/admin/contact-messages` | Admin | List contact messages. |
| PATCH | `/api/admin/contact-messages/:id/status` | Admin | Update a contact message's status. |

The first super-admin is created through `npm run prisma:seed` using `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`; there is no built-in admin credential.

## Payments

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/payments/create-order` | Signed in | Not implemented; returns HTTP 501. |
| POST | `/api/payments/verify` | Signed in | Not implemented; returns HTTP 501. |
| POST | `/api/payments/webhook` | Public | Not implemented; returns HTTP 501. |

No payment is completed or verified through these endpoints. Do not treat client-side payment responses as proof of payment.

## Security notes

Requests use schema validation on supported inputs, bcrypt password hashes, JWT authentication, database-backed refresh-session revocation/rotation, role checks, and resource ownership checks. Selected authentication and public submission routes have process-local rate limits; these are not distributed. Payment integration, media uploads, SMS/WhatsApp, and an OpenAPI/Swagger specification are not implemented.
