import "dotenv/config";
import bcrypt from "bcryptjs";
import cors from "cors";
import crypto from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import jwt from "jsonwebtoken";
import morgan from "morgan";
import { EnquiryStatus, ListingStatus, Prisma, PrismaClient, Role, TransactionType, VisitStatus } from "@prisma/client";
import { z } from "zod";

type AuthenticatedUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

const app = express();
const prisma = process.env.DATABASE_URL ? new PrismaClient() : null;
const isProduction = process.env.NODE_ENV === "production";
const accessSecret = process.env.JWT_ACCESS_SECRET ?? "development-access-secret-change-me";
const refreshSecret = process.env.JWT_REFRESH_SECRET ?? "development-refresh-secret-change-me";
const refreshCookie = "estatehub_refresh";
const refreshLifetimeMs = 7 * 24 * 60 * 60 * 1000;

if (isProduction && (
  !process.env.DATABASE_URL
  || !process.env.JWT_ACCESS_SECRET
  || process.env.JWT_ACCESS_SECRET.length < 32
  || !process.env.JWT_REFRESH_SECRET
  || process.env.JWT_REFRESH_SECRET.length < 32
  || !process.env.FRONTEND_URL
)) {
  throw new Error("Production requires DATABASE_URL, a FRONTEND_URL, and JWT secrets of at least 32 characters.");
}

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin: (process.env.FRONTEND_URL ?? "http://localhost:3000").split(",").map((origin) => origin.trim()),
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));
app.use(morgan("dev"));

const propertyInclude = {
  locality: { include: { city: true } },
  images: { orderBy: { sortOrder: "asc" as const } },
  amenities: { include: { amenity: true } },
} satisfies Prisma.PropertyInclude;

type PropertyWithRelations = Prisma.PropertyGetPayload<{ include: typeof propertyInclude }>;

function getDatabase(res: Response): PrismaClient | null {
  if (!prisma) {
    res.status(503).json({ success: false, error: "Database is not configured. Set DATABASE_URL to enable application data." });
    return null;
  }
  return prisma;
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid request";
}

function pathParam(req: Request, name: string): string {
  const value = req.params[name];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function safeUser(user: { id: string; name: string; email: string; phone: string | null; role: Role }) {
  return { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role };
}

function signAccessToken(user: AuthenticatedUser): string {
  return jwt.sign({ sub: user.id }, accessSecret, { expiresIn: "15m" });
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(refreshCookie, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/api/auth",
    maxAge: refreshLifetimeMs,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(refreshCookie, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/api/auth",
  });
}

function getRefreshCookie(req: Request): string | undefined {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return undefined;
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${refreshCookie}=`));
  if (!cookie) return undefined;
  try {
    return decodeURIComponent(cookie.slice(refreshCookie.length + 1));
  } catch {
    return undefined;
  }
}

async function createSession(user: AuthenticatedUser, res: Response) {
  const db = getDatabase(res);
  if (!db) return null;
  const token = crypto.randomBytes(48).toString("base64url");
  await db.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + refreshLifetimeMs),
    },
  });
  setRefreshCookie(res, token);
  return { accessToken: signAccessToken(user), user };
}

async function resolveBearerUser(req: Request, res: Response, next: NextFunction, required: boolean): Promise<void> {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    if (required) res.status(401).json({ success: false, error: "Authentication required" });
    else next();
    return;
  }

  const db = getDatabase(res);
  if (!db) return;

  let subject: string;
  try {
    const payload = jwt.verify(authorization.slice(7), accessSecret);
    if (typeof payload === "string" || typeof payload.sub !== "string") {
      res.status(401).json({ success: false, error: "Invalid or expired token" });
      return;
    }
    subject = payload.sub;
  } catch {
    res.status(401).json({ success: false, error: "Invalid or expired token" });
    return;
  }

  const user = await db.user.findFirst({
    where: { id: subject, suspended: false, deletedAt: null },
    select: { id: true, name: true, email: true, role: true },
  });
  if (!user) {
    res.status(401).json({ success: false, error: "Account is unavailable" });
    return;
  }
  req.user = user;
  next();
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  void resolveBearerUser(req, res, next, true).catch(next);
}

function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  void resolveBearerUser(req, res, next, false).catch(next);
}

function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ success: false, error: "Insufficient permissions" });
      return;
    }
    next();
  };
}

function isAdmin(role: Role): boolean {
  return role === Role.ADMIN || role === Role.SUPER_ADMIN;
}

function serializeProperty(property: PropertyWithRelations) {
  return {
    id: property.id,
    slug: property.slug,
    title: property.title,
    description: property.description,
    category: property.category,
    transactionType: property.transactionType,
    price: property.price,
    monthlyRent: property.monthlyRent,
    address: property.address,
    locality: property.locality.name,
    city: property.locality.city.name,
    state: property.locality.city.state,
    pinCode: property.pinCode,
    latitude: property.latitude,
    longitude: property.longitude,
    bhk: property.bhk,
    bathrooms: property.bathrooms,
    balconies: property.balconies,
    carpetArea: property.carpetArea,
    builtUpArea: property.builtUpArea,
    plotArea: property.plotArea,
    furnishing: property.furnishing,
    parking: property.parking,
    propertyAge: property.propertyAge,
    possessionStatus: property.possessionStatus,
    status: property.status,
    verified: property.verified,
    featured: property.featured,
    viewCount: property.viewCount,
    amenities: property.amenities.map(({ amenity }) => amenity.name),
    images: property.images.map(({ url }) => url),
    createdAt: property.createdAt,
  };
}

function slugify(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

const adminRoles = [Role.ADMIN, Role.SUPER_ADMIN];
const listingRoles = [Role.OWNER, Role.AGENT, Role.ADMIN, Role.SUPER_ADMIN];

const authRateLimit = new Map<string, { count: number; resetAt: number }>();
function limitRequests(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = `${req.ip}:${req.baseUrl}${req.path}`;
    const current = authRateLimit.get(key);
    if (!current || current.resetAt <= now) {
      if (authRateLimit.size >= 10000) {
        for (const [bucketKey, bucket] of authRateLimit) {
          if (bucket.resetAt <= now) authRateLimit.delete(bucketKey);
        }
      }
      authRateLimit.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (current.count >= maxRequests) {
      res.setHeader("Retry-After", Math.ceil((current.resetAt - now) / 1000));
      res.status(429).json({ success: false, error: "Too many requests. Please try again later." });
      return;
    }
    current.count += 1;
    next();
  };
}

class EmailProviderError extends Error {}

function emailProviderConfigured(): boolean {
  return process.env.EMAIL_PROVIDER === "resend" && Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  if (!emailProviderConfigured()) throw new EmailProviderError("Configure EMAIL_PROVIDER=resend, RESEND_API_KEY, and EMAIL_FROM.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text }),
  });
  if (!response.ok) throw new EmailProviderError(`Email delivery failed with HTTP ${response.status}.`);
}

function verificationUrl(token: string): string {
  const frontendOrigin = (process.env.FRONTEND_URL ?? "http://localhost:3000").split(",")[0].trim();
  return `${frontendOrigin}/verify-email?token=${encodeURIComponent(token)}`;
}

function passwordResetUrl(token: string): string {
  const frontendOrigin = (process.env.FRONTEND_URL ?? "http://localhost:3000").split(",")[0].trim();
  return `${frontendOrigin}/reset-password?token=${encodeURIComponent(token)}`;
}

app.get("/api/health", async (_req, res) => {
  if (!prisma) {
    res.status(503).json({ success: false, data: { status: "unavailable", database: "not-configured" } });
    return;
  }
  await prisma.$queryRaw`SELECT 1`;
  res.json({ success: true, data: { status: "ok", database: "connected" } });
});

app.use("/api", (req, res, next) => {
  if (!prisma && req.path !== "/health") {
    res.status(503).json({ success: false, error: "Database is not configured. Set DATABASE_URL to enable application data." });
    return;
  }
  next();
});

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(7).max(24).optional(),
  password: z.string().min(12).max(128),
  role: z.enum(["BUYER", "OWNER", "AGENT"]).default("BUYER"),
});

app.post("/api/auth/register", limitRequests(5, 15 * 60 * 1000), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  if (!emailProviderConfigured()) {
    return res.status(503).json({ success: false, error: "Email verification is unavailable. Configure the email provider before registering." });
  }

  const existing = await db.user.findFirst({
    where: { OR: [{ email: parsed.data.email }, ...(parsed.data.phone ? [{ phone: parsed.data.phone }] : [])] },
    select: { id: true },
  });
  if (existing) return res.status(409).json({ success: false, error: "Email or phone is already registered" });

  const token = crypto.randomBytes(32).toString("base64url");
  const user = await db.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone,
        passwordHash: await bcrypt.hash(parsed.data.password, 12),
        role: parsed.data.role as Role,
      },
      select: { id: true, name: true, email: true, phone: true, role: true },
    });
    await tx.emailVerificationToken.create({
      data: { userId: created.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    const admins = await tx.user.findMany({ where: { role: { in: adminRoles }, suspended: false, deletedAt: null }, select: { id: true } });
    if (admins.length) {
      await tx.notification.createMany({
        data: admins.map(({ id }) => ({ userId: id, title: "New customer registration", body: `A new account registered with ${created.email}.` })),
      });
    }
    return created;
  });
  try {
    await sendEmail(user.email, "Verify your EstateHub account", `Verify your email address: ${verificationUrl(token)}`);
  } catch (error) {
    console.error("Registration verification email failed", error);
    return res.status(error instanceof EmailProviderError ? 502 : 503).json({
      success: false,
      error: "Your account was created but the verification email could not be sent. Request a new verification email to continue.",
    });
  }
  res.status(201).json({ success: true, data: { email: user.email, verificationRequired: true } });
});

app.post("/api/auth/verification/resend", limitRequests(5, 15 * 60 * 1000), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = z.object({ email: z.string().trim().email().transform((value) => value.toLowerCase()) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  if (!emailProviderConfigured()) return res.status(503).json({ success: false, error: "Email verification is not configured." });
  const user = await db.user.findUnique({ where: { email: parsed.data.email }, select: { id: true, email: true, emailVerified: true } });
  if (!user || user.emailVerified) return res.status(202).json({ success: true, data: { accepted: true } });
  const token = crypto.randomBytes(32).toString("base64url");
  await db.$transaction(async (tx) => {
    await tx.emailVerificationToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
    await tx.emailVerificationToken.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
  });
  try {
    await sendEmail(user.email, "Verify your EstateHub account", `Verify your email address: ${verificationUrl(token)}`);
  } catch (error) {
    console.error("Verification email resend failed", error);
    return res.status(502).json({ success: false, error: "The verification email could not be sent. Please try again later." });
  }
  res.status(202).json({ success: true, data: { accepted: true } });
});

app.post("/api/auth/verify-email", async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = z.object({ token: z.string().min(20).max(200) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: "Verification token is invalid or expired" });
  const verification = await db.emailVerificationToken.findUnique({
    where: { tokenHash: hashToken(parsed.data.token) },
    include: { user: { select: { emailVerified: true } } },
  });
  if (!verification) {
    return res.status(400).json({ success: false, error: "Verification token is invalid or expired" });
  }
  if (verification.usedAt && verification.user.emailVerified) return res.json({ success: true, data: { verified: true } });
  if (verification.usedAt || verification.expiresAt <= new Date()) return res.status(400).json({ success: false, error: "Verification token is invalid or expired" });
  const verified = await db.$transaction(async (tx) => {
    const claimed = await tx.emailVerificationToken.updateMany({
      where: { id: verification.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) return false;
    await tx.user.update({ where: { id: verification.userId }, data: { emailVerified: true } });
    return true;
  });
  if (!verified) return res.status(400).json({ success: false, error: "Verification token is invalid or expired" });
  res.json({ success: true, data: { verified: true } });
});

app.post("/api/auth/forgot-password", limitRequests(5, 15 * 60 * 1000), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = z.object({ email: z.string().trim().email().transform((value) => value.toLowerCase()) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  if (!emailProviderConfigured()) return res.status(503).json({ success: false, error: "Password recovery is not configured." });
  const user = await db.user.findUnique({ where: { email: parsed.data.email }, select: { id: true, email: true } });
  if (user) {
    const token = crypto.randomBytes(32).toString("base64url");
    await db.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
      await tx.passwordResetToken.create({
        data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
      });
    });
    try {
      await sendEmail(user.email, "Reset your EstateHub password", `Reset your password: ${passwordResetUrl(token)}`);
    } catch (error) {
      console.error("Password reset email failed", error);
      return res.status(502).json({ success: false, error: "The reset email could not be sent. Please try again later." });
    }
  }
  res.json({ success: true, data: { accepted: true } });
});

app.post("/api/auth/reset-password", limitRequests(5, 15 * 60 * 1000), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = z.object({ token: z.string().min(20).max(200), password: z.string().min(12).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const reset = await db.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(parsed.data.token) },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });
  if (!reset || reset.usedAt || reset.expiresAt <= new Date()) {
    return res.status(400).json({ success: false, error: "Reset token is invalid or expired" });
  }
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  const changed = await db.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: reset.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) return false;
    await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } });
    await tx.refreshSession.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return true;
  });
  if (!changed) return res.status(400).json({ success: false, error: "Reset token is invalid or expired" });
  res.json({ success: true, data: { passwordReset: true } });
});

const loginSchema = z.object({
  email: z.string().trim().email().transform((value) => value.toLowerCase()).optional(),
  phone: z.string().trim().min(7).max(24).optional(),
  password: z.string().min(1).max(128),
}).refine((value) => Boolean(value.email || value.phone), { message: "Enter an email address or phone number" });

app.post("/api/auth/login", limitRequests(10, 15 * 60 * 1000), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const identifiers: Prisma.UserWhereInput[] = [];
  if (parsed.data.email) identifiers.push({ email: parsed.data.email });
  if (parsed.data.phone) identifiers.push({ phone: parsed.data.phone });
  const user = await db.user.findFirst({
    where: { OR: identifiers, suspended: false, deletedAt: null },
    select: { id: true, name: true, email: true, phone: true, role: true, passwordHash: true, emailVerified: true },
  });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    return res.status(401).json({ success: false, error: "Invalid email/phone or password" });
  }
  if (!user.emailVerified) return res.status(403).json({ success: false, error: "Verify your email address before signing in." });
  const session = await createSession(user, res);
  if (!session) return;
  res.json({ success: true, data: session });
});

app.post("/api/auth/refresh", async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const rawToken = getRefreshCookie(req);
  if (!rawToken) return res.status(401).json({ success: false, error: "Refresh session is required" });
  const session = await db.refreshSession.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date() || session.user.suspended || session.user.deletedAt) {
    clearRefreshCookie(res);
    return res.status(401).json({ success: false, error: "Refresh session is invalid or expired" });
  }

  const nextToken = crypto.randomBytes(48).toString("base64url");
  const rotated = await db.$transaction(async (tx) => {
    const revoked = await tx.refreshSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (revoked.count !== 1) return false;
    await tx.refreshSession.create({
      data: { userId: session.userId, tokenHash: hashToken(nextToken), expiresAt: new Date(Date.now() + refreshLifetimeMs) },
    });
    return true;
  });
  if (!rotated) {
    clearRefreshCookie(res);
    return res.status(401).json({ success: false, error: "Refresh session has already been used" });
  }

  const user = safeUser(session.user);
  setRefreshCookie(res, nextToken);
  res.json({ success: true, data: { accessToken: signAccessToken(user), user } });
});

app.post("/api/auth/logout", async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const rawToken = getRefreshCookie(req);
  if (rawToken) {
    await db.refreshSession.updateMany({
      where: { tokenHash: hashToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  clearRefreshCookie(res);
  res.json({ success: true, data: { loggedOut: true } });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ success: true, data: { user: req.user } });
});

app.post("/api/auth/change-password", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(12).max(128),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const account = await db.user.findUnique({ where: { id: req.user.id }, select: { passwordHash: true } });
  if (!account || !(await bcrypt.compare(parsed.data.currentPassword, account.passwordHash))) {
    return res.status(401).json({ success: false, error: "Current password is incorrect" });
  }
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: req.user!.id }, data: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12) } });
    await tx.refreshSession.updateMany({ where: { userId: req.user!.id, revokedAt: null }, data: { revokedAt: new Date() } });
  });
  const user = await db.user.findUnique({
    where: { id: req.user.id },
    select: { id: true, name: true, email: true, phone: true, role: true },
  });
  if (!user) return res.status(404).json({ success: false, error: "Account not found" });
  const session = await createSession(user, res);
  if (!session) return;
  res.json({ success: true, data: session });
});

app.get("/api/profile", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const user = await db.user.findUnique({
    where: { id: req.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      emailVerified: true,
      profile: { select: { avatarUrl: true, bio: true, address: true } },
    },
  });
  if (!user) return res.status(404).json({ success: false, error: "Account not found" });
  res.json({ success: true, data: user });
});

app.put("/api/profile", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.union([z.string().trim().min(7).max(24), z.null()]).optional(),
    bio: z.string().trim().max(1000).nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  if (!Object.keys(parsed.data).length) return res.status(400).json({ success: false, error: "Provide at least one profile field to update" });
  const { bio, address, ...userFields } = parsed.data;
  try {
    const updated = await db.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: req.user!.id },
        data: userFields,
        select: { id: true, name: true, email: true, phone: true, role: true, emailVerified: true },
      });
      const profile = await tx.userProfile.upsert({
        where: { userId: req.user!.id },
        create: { userId: req.user!.id, bio: bio ?? null, address: address ?? null },
        update: { ...(bio === undefined ? {} : { bio }), ...(address === undefined ? {} : { address }) },
        select: { avatarUrl: true, bio: true, address: true },
      });
      return { ...user, profile };
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    if (isUniqueConstraintError(error)) return res.status(409).json({ success: false, error: "That phone number is already in use" });
    throw error;
  }
});

const propertyQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  q: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  locality: z.string().trim().max(100).optional(),
  pinCode: z.string().trim().max(12).optional(),
  transactionType: z.nativeEnum(TransactionType).optional(),
  category: z.string().trim().max(80).optional(),
  bhk: z.coerce.number().int().min(0).max(20).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  minArea: z.coerce.number().min(0).optional(),
  maxArea: z.coerce.number().min(0).optional(),
  furnishing: z.enum(["UNFURNISHED", "SEMIFURNISHED", "FURNISHED"]).optional(),
  amenity: z.string().trim().max(80).optional(),
  sort: z.enum(["newest", "price_asc", "price_desc"]).default("newest"),
}).refine((value) => value.minPrice === undefined || value.maxPrice === undefined || value.minPrice <= value.maxPrice, {
  message: "Minimum price must not exceed maximum price",
});

function buildPublicPropertyWhere(filters: z.infer<typeof propertyQuerySchema>): Prisma.PropertyWhereInput {
  const where: Prisma.PropertyWhereInput = { status: ListingStatus.PUBLISHED, deletedAt: null };
  const and: Prisma.PropertyWhereInput[] = [];

  if (filters.city) and.push({ locality: { is: { city: { is: { name: { contains: filters.city, mode: "insensitive" } } } } } });
  if (filters.locality) and.push({ locality: { is: { name: { contains: filters.locality, mode: "insensitive" } } } });
  if (filters.pinCode) and.push({ pinCode: { contains: filters.pinCode } });
  if (filters.transactionType) and.push({ transactionType: filters.transactionType });
  if (filters.category) and.push({ category: { equals: filters.category, mode: "insensitive" } });
  if (filters.bhk !== undefined) and.push({ bhk: filters.bhk });
  if (filters.minArea !== undefined) and.push({ carpetArea: { gte: filters.minArea } });
  if (filters.maxArea !== undefined) and.push({ carpetArea: { lte: filters.maxArea } });
  if (filters.furnishing) and.push({ furnishing: filters.furnishing });
  if (filters.amenity) and.push({ amenities: { some: { amenity: { name: { equals: filters.amenity, mode: "insensitive" } } } } });
  if (filters.minPrice !== undefined) {
    and.push({
      OR: [
        { transactionType: TransactionType.RENT, monthlyRent: { gte: filters.minPrice } },
        { transactionType: { not: TransactionType.RENT }, price: { gte: filters.minPrice } },
      ],
    });
  }
  if (filters.maxPrice !== undefined) {
    and.push({
      OR: [
        { transactionType: TransactionType.RENT, monthlyRent: { lte: filters.maxPrice } },
        { transactionType: { not: TransactionType.RENT }, price: { lte: filters.maxPrice } },
      ],
    });
  }
  if (filters.q) {
    and.push({
      OR: [
        { title: { contains: filters.q, mode: "insensitive" } },
        { description: { contains: filters.q, mode: "insensitive" } },
        { address: { contains: filters.q, mode: "insensitive" } },
        { pinCode: { contains: filters.q } },
        { locality: { is: { name: { contains: filters.q, mode: "insensitive" } } } },
        { locality: { is: { city: { is: { name: { contains: filters.q, mode: "insensitive" } } } } } },
      ],
    });
  }
  if (and.length) where.AND = and;
  return where;
}

app.get("/api/properties/mine", requireAuth, requireRole(...listingRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const items = await db.property.findMany({
    where: { ownerId: req.user.id, deletedAt: null },
    include: propertyInclude,
    orderBy: { updatedAt: "desc" },
  });
  res.json({ success: true, data: items.map(serializeProperty) });
});

app.get("/api/properties", async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = propertyQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const filters = parsed.data;
  const where = buildPublicPropertyWhere(filters);
  const orderBy: Prisma.PropertyOrderByWithRelationInput =
    filters.sort === "price_asc" ? { price: "asc" } :
      filters.sort === "price_desc" ? { price: "desc" } :
        { createdAt: "desc" };
  const [items, total] = await Promise.all([
    db.property.findMany({
      where,
      include: propertyInclude,
      orderBy,
      skip: (filters.page - 1) * filters.limit,
      take: filters.limit,
    }),
    db.property.count({ where }),
  ]);
  res.json({
    success: true,
    data: {
      items: items.map(serializeProperty),
      pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
    },
  });
});

app.get("/api/properties/featured", async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 6));
  const items = await db.property.findMany({
    where: { status: ListingStatus.PUBLISHED, deletedAt: null, featured: true },
    include: propertyInclude,
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  res.json({ success: true, data: items.map(serializeProperty) });
});

app.get("/api/search/suggestions", async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const query = String(req.query.q ?? "").trim().slice(0, 100);
  if (!query) return res.json({ success: true, data: [] });
  const [cities, localities] = await Promise.all([
    db.city.findMany({ where: { name: { contains: query, mode: "insensitive" } }, select: { name: true }, take: 8 }),
    db.locality.findMany({ where: { name: { contains: query, mode: "insensitive" }, properties: { some: { status: ListingStatus.PUBLISHED, deletedAt: null } } }, select: { name: true }, take: 8 }),
  ]);
  res.json({ success: true, data: [...new Set([...cities.map((city) => city.name), ...localities.map((locality) => locality.name)])].slice(0, 8) });
});

app.get("/api/properties/:id", optionalAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const property = await db.property.findFirst({
    where: { OR: [{ id: pathParam(req, "id") }, { slug: pathParam(req, "id") }], deletedAt: null },
    include: propertyInclude,
  });
  if (!property) return res.status(404).json({ success: false, error: "Property not found" });
  const isPublic = property.status === ListingStatus.PUBLISHED;
  const canPreview = req.user && (isAdmin(req.user.role) || property.ownerId === req.user.id);
  if (!isPublic && !canPreview) return res.status(404).json({ success: false, error: "Property not found" });
  if (!isPublic) {
    res.json({ success: true, data: serializeProperty(property) });
    return;
  }
  const updated = await db.property.update({ where: { id: property.id }, data: { viewCount: { increment: 1 } }, include: propertyInclude });
  res.json({ success: true, data: serializeProperty(updated) });
});

const propertyCreateSchema = z.object({
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(20).max(10000),
  category: z.string().trim().min(2).max(80),
  transactionType: z.nativeEnum(TransactionType),
  price: z.number().int().positive(),
  monthlyRent: z.number().int().positive().optional(),
  address: z.string().trim().min(5).max(300),
  state: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  locality: z.string().trim().min(2).max(100),
  pinCode: z.string().trim().regex(/^[0-9A-Za-z -]{4,12}$/),
  bhk: z.number().int().min(0).max(20).optional(),
  bathrooms: z.number().int().min(0).max(30).optional(),
  balconies: z.number().int().min(0).max(30).optional(),
  carpetArea: z.number().positive().optional(),
  builtUpArea: z.number().positive().optional(),
  plotArea: z.number().positive().optional(),
  furnishing: z.enum(["UNFURNISHED", "SEMIFURNISHED", "FURNISHED"]).default("UNFURNISHED"),
  parking: z.number().int().min(0).max(50).default(0),
  propertyAge: z.number().int().min(0).max(300).optional(),
  possessionStatus: z.string().trim().max(80).optional(),
  negotiable: z.boolean().default(false),
  amenities: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  images: z.array(z.string().url().refine((value) => value.startsWith("https://"), "Image URLs must use HTTPS")).max(20).default([]),
});

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

app.post("/api/properties", requireAuth, requireRole(...listingRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = propertyCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const data = parsed.data;
  const slugBase = slugify(data.title) || "property";
  try {
    const property = await db.$transaction(async (tx) => {
      const citySlug = slugify(data.city);
      const city = await tx.city.upsert({
        where: { name: data.city },
        create: { name: data.city, slug: citySlug, state: data.state },
        update: { state: data.state },
      });
      const localitySlug = slugify(data.locality);
      const locality = await tx.locality.upsert({
        where: { cityId_slug: { cityId: city.id, slug: localitySlug } },
        create: { name: data.locality, slug: localitySlug, cityId: city.id },
        update: { name: data.locality },
      });
      const created = await tx.property.create({
        data: {
          title: data.title,
          slug: `${slugBase}-${crypto.randomBytes(4).toString("hex")}`,
          description: data.description,
          category: data.category,
          transactionType: data.transactionType,
          price: data.price,
          monthlyRent: data.monthlyRent ?? (data.transactionType === TransactionType.RENT ? data.price : undefined),
          address: data.address,
          pinCode: data.pinCode,
          bhk: data.bhk,
          bathrooms: data.bathrooms,
          balconies: data.balconies,
          carpetArea: data.carpetArea,
          builtUpArea: data.builtUpArea,
          plotArea: data.plotArea,
          furnishing: data.furnishing,
          parking: data.parking,
          propertyAge: data.propertyAge,
          possessionStatus: data.possessionStatus,
          negotiable: data.negotiable,
          status: ListingStatus.PENDING_APPROVAL,
          owner: { connect: { id: req.user!.id } },
          locality: { connect: { id: locality.id } },
          images: { create: data.images.map((url, sortOrder) => ({ url, isCover: sortOrder === 0, sortOrder })) },
          amenities: {
            create: data.amenities.map((name) => ({
              amenity: { connectOrCreate: { where: { name }, create: { name } } },
            })),
          },
        },
        include: propertyInclude,
      });
      const admins = await tx.user.findMany({ where: { role: { in: adminRoles }, suspended: false, deletedAt: null }, select: { id: true } });
      if (admins.length) {
        await tx.notification.createMany({
          data: admins.map(({ id }) => ({ userId: id, title: "Property awaiting approval", body: `"${created.title}" was submitted for review.` })),
        });
      }
      return created;
    });
    res.status(201).json({ success: true, data: serializeProperty(property) });
  } catch (error) {
    if (isUniqueConstraintError(error)) return res.status(409).json({ success: false, error: "A conflicting property record already exists" });
    throw error;
  }
});

const propertyUpdateSchema = propertyCreateSchema.partial().omit({ city: true, state: true, locality: true }).extend({
  images: z.array(z.string().url().refine((value) => value.startsWith("https://"), "Image URLs must use HTTPS")).max(20).optional(),
});

app.put("/api/properties/:id", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = propertyUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  if (!Object.keys(parsed.data).length) return res.status(400).json({ success: false, error: "Provide at least one property field to update" });
  const current = await db.property.findFirst({ where: { OR: [{ id: pathParam(req, "id") }, { slug: pathParam(req, "id") }], deletedAt: null } });
  if (!current) return res.status(404).json({ success: false, error: "Property not found" });
  if (!isAdmin(req.user.role) && current.ownerId !== req.user.id) {
    return res.status(403).json({ success: false, error: "You may only edit your own property listings" });
  }
  const { images, amenities, ...fields } = parsed.data;
  const updated = await db.$transaction(async (tx) => {
    if (images !== undefined) {
      await tx.propertyImage.deleteMany({ where: { propertyId: current.id } });
    }
    if (amenities !== undefined) {
      await tx.propertyAmenity.deleteMany({ where: { propertyId: current.id } });
    }
    return tx.property.update({
      where: { id: current.id },
      data: {
        ...fields,
        ...(!isAdmin(req.user!.role) ? { status: ListingStatus.PENDING_APPROVAL, verified: false } : {}),
        ...(images === undefined ? {} : { images: { create: images.map((url, sortOrder) => ({ url, isCover: sortOrder === 0, sortOrder })) } }),
        ...(amenities === undefined ? {} : { amenities: { create: amenities.map((name) => ({ amenity: { connectOrCreate: { where: { name }, create: { name } } } })) } }),
      },
      include: propertyInclude,
    });
  });
  res.json({ success: true, data: serializeProperty(updated) });
});

app.delete("/api/properties/:id", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const property = await db.property.findFirst({ where: { OR: [{ id: pathParam(req, "id") }, { slug: pathParam(req, "id") }], deletedAt: null } });
  if (!property) return res.status(404).json({ success: false, error: "Property not found" });
  if (!isAdmin(req.user.role) && property.ownerId !== req.user.id) {
    return res.status(403).json({ success: false, error: "You may only remove your own property listings" });
  }
  await db.property.update({ where: { id: property.id }, data: { status: ListingStatus.ARCHIVED, deletedAt: new Date() } });
  res.json({ success: true, data: { deleted: true } });
});

app.post("/api/enquiries", limitRequests(5, 60 * 60 * 1000), optionalAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const schema = z.object({
    propertyId: z.string().min(1),
    name: z.string().trim().min(2).max(100).optional(),
    email: z.string().trim().email().max(254).optional(),
    phone: z.string().trim().min(7).max(24).optional(),
    message: z.string().trim().min(5).max(3000),
    preferredContactMethod: z.enum(["EMAIL", "PHONE", "WHATSAPP"]).optional(),
    preferredContactTime: z.string().trim().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const property = await db.property.findFirst({
    where: { OR: [{ id: parsed.data.propertyId }, { slug: parsed.data.propertyId }], status: ListingStatus.PUBLISHED, deletedAt: null },
    select: { id: true, title: true },
  });
  if (!property) return res.status(404).json({ success: false, error: "Property not found" });
  const name = parsed.data.name ?? req.user?.name;
  const email = parsed.data.email ?? req.user?.email;
  const phone = parsed.data.phone ?? undefined;
  if (!name || !email || !phone) return res.status(400).json({ success: false, error: "Name, email, and phone are required" });

  const result = await db.$transaction(async (tx) => {
    const enquiry = await tx.enquiry.create({
      data: {
        propertyId: property.id,
        userId: req.user?.id,
        name,
        email,
        phone,
        message: parsed.data.message,
        preferredContactMethod: parsed.data.preferredContactMethod,
        preferredContactTime: parsed.data.preferredContactTime,
      },
    });
    await tx.enquiryActivity.create({ data: { enquiryId: enquiry.id, actorId: req.user?.id, action: "CREATED" } });
    const admins = await tx.user.findMany({ where: { role: { in: adminRoles }, suspended: false, deletedAt: null }, select: { id: true } });
    if (admins.length) {
      await tx.notification.createMany({
        data: admins.map(({ id }) => ({ userId: id, title: "New property enquiry", body: `New enquiry for ${property.title}.` })),
      });
    }
    if (req.user) {
      await tx.notification.create({
        data: { userId: req.user.id, title: "Enquiry submitted", body: `Your enquiry for ${property.title} has been received.` },
      });
    }
    return enquiry;
  });
  res.status(201).json({ success: true, data: result });
});

app.get("/api/enquiries/my", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const items = await db.enquiry.findMany({
    where: { userId: req.user.id },
    include: {
      property: { include: propertyInclude },
      activities: { where: { action: { not: "INTERNAL_NOTE" } }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ success: true, data: items });
});

const enquiryStatuses = Object.values(EnquiryStatus);
app.get("/api/admin/enquiries", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const query = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(enquiryStatuses as [string, ...string[]]).optional(),
    q: z.string().trim().max(100).optional(),
  }).safeParse(req.query);
  if (!query.success) return res.status(400).json({ success: false, error: firstIssue(query.error) });
  const where: Prisma.EnquiryWhereInput = {};
  if (query.data.status) where.status = query.data.status as EnquiryStatus;
  if (query.data.q) {
    where.OR = [
      { name: { contains: query.data.q, mode: "insensitive" } },
      { email: { contains: query.data.q, mode: "insensitive" } },
      { phone: { contains: query.data.q } },
      { property: { title: { contains: query.data.q, mode: "insensitive" } } },
    ];
  }
  const [items, total] = await Promise.all([
    db.enquiry.findMany({
      where,
      include: {
        property: { select: { id: true, title: true, slug: true } },
        user: { select: { id: true, name: true, email: true } },
        assignedTo: { select: { id: true, name: true, email: true } },
        activities: { orderBy: { createdAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
      skip: (query.data.page - 1) * query.data.limit,
      take: query.data.limit,
    }),
    db.enquiry.count({ where }),
  ]);
  res.json({ success: true, data: { items, pagination: { page: query.data.page, limit: query.data.limit, total, totalPages: Math.ceil(total / query.data.limit) } } });
});

app.patch("/api/admin/enquiries/:id/status", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({
    status: z.nativeEnum(EnquiryStatus),
    note: z.string().trim().max(2000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const current = await db.enquiry.findUnique({ where: { id: pathParam(req, "id") } });
  if (!current) return res.status(404).json({ success: false, error: "Enquiry not found" });
  const updated = await db.$transaction(async (tx) => {
    const enquiry = await tx.enquiry.update({ where: { id: current.id }, data: { status: parsed.data.status } });
    await tx.enquiryActivity.create({
      data: { enquiryId: enquiry.id, actorId: req.user!.id, action: `STATUS_${parsed.data.status}`, note: parsed.data.note },
    });
    if (enquiry.userId) {
      await tx.notification.create({
        data: { userId: enquiry.userId, title: "Enquiry status updated", body: `Your enquiry status is now ${parsed.data.status.replaceAll("_", " ").toLowerCase()}.` },
      });
    }
    return enquiry;
  });
  res.json({ success: true, data: updated });
});

app.patch("/api/admin/enquiries/:id/assign", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({ assignedToId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const [enquiry, assignee] = await Promise.all([
    db.enquiry.findUnique({ where: { id: pathParam(req, "id") }, select: { id: true } }),
    db.user.findFirst({
      where: { id: parsed.data.assignedToId, role: { in: [Role.OWNER, Role.AGENT, Role.ADMIN, Role.SUPER_ADMIN] }, suspended: false, deletedAt: null },
      select: { id: true },
    }),
  ]);
  if (!enquiry) return res.status(404).json({ success: false, error: "Enquiry not found" });
  if (!assignee) return res.status(400).json({ success: false, error: "Choose an active owner, agent, or administrator" });
  const updated = await db.$transaction(async (tx) => {
    const assigned = await tx.enquiry.update({ where: { id: enquiry.id }, data: { assignedToId: assignee.id } });
    await tx.enquiryActivity.create({ data: { enquiryId: enquiry.id, actorId: req.user!.id, action: "ASSIGNED", note: `Assigned to ${assignee.id}` } });
    return assigned;
  });
  res.json({ success: true, data: updated });
});

app.post("/api/admin/enquiries/:id/notes", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({ note: z.string().trim().min(1).max(2000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const enquiry = await db.enquiry.findUnique({ where: { id: pathParam(req, "id") }, select: { id: true } });
  if (!enquiry) return res.status(404).json({ success: false, error: "Enquiry not found" });
  const activity = await db.enquiryActivity.create({
    data: { enquiryId: enquiry.id, actorId: req.user.id, action: "INTERNAL_NOTE", note: parsed.data.note },
  });
  res.status(201).json({ success: true, data: activity });
});

const visitDateSchema = z.string().datetime().refine((value) => new Date(value).getTime() > Date.now(), "Visit date must be in the future");
const timeSlotSchema = z.string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, "Time slot must use HH:MM-HH:MM")
  .refine((value) => {
    const [start, end] = value.split("-");
    const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    return minutes(start) < minutes(end);
  }, "Time slot end must be later than its start");

async function lockVisitDay(tx: Prisma.TransactionClient, propertyId: string, date: Date): Promise<void> {
  const lockKey = `${propertyId}:${date.toISOString().slice(0, 10)}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
}

async function slotIsBooked(
  tx: Prisma.TransactionClient,
  propertyId: string,
  date: Date,
  timeSlot: string,
  excludeId?: string,
): Promise<boolean> {
  const existing = await tx.propertyVisit.findMany({
    where: {
      propertyId,
      date,
      status: { in: [VisitStatus.APPROVED, VisitStatus.SCHEDULED] },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { timeSlot: true },
  });
  const [startTime, endTime] = timeSlot.split("-").map((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
  return existing.some(({ timeSlot: existingSlot }) => {
    const [existingStart, existingEnd] = existingSlot.split("-").map((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
    return startTime < existingEnd && existingStart < endTime;
  });
}

app.post("/api/visits", requireAuth, requireRole(Role.BUYER, Role.OWNER, Role.AGENT), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({
    propertyId: z.string().min(1),
    date: visitDateSchema,
    timeSlot: timeSlotSchema,
    notes: z.string().trim().max(1000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const property = await db.property.findFirst({
    where: { OR: [{ id: parsed.data.propertyId }, { slug: parsed.data.propertyId }], status: ListingStatus.PUBLISHED, deletedAt: null },
    select: { id: true, title: true },
  });
  if (!property) return res.status(404).json({ success: false, error: "Property not found" });
  const date = new Date(parsed.data.date);
  const visit = await db.$transaction(async (tx) => {
    await lockVisitDay(tx, property.id, date);
    if (await slotIsBooked(tx, property.id, date, parsed.data.timeSlot)) return null;
    const created = await tx.propertyVisit.create({
      data: { propertyId: property.id, userId: req.user!.id, date, timeSlot: parsed.data.timeSlot, notes: parsed.data.notes },
    });
    await tx.notification.createMany({
      data: (await tx.user.findMany({ where: { role: { in: adminRoles }, suspended: false, deletedAt: null }, select: { id: true } }))
        .map(({ id }) => ({ userId: id, title: "New property visit request", body: `A visit was requested for ${property.title}.` })),
    });
    return created;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!visit) return res.status(409).json({ success: false, error: "That appointment time is already booked" });
  res.status(201).json({ success: true, data: visit });
});

app.get("/api/visits/my", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const visits = await db.propertyVisit.findMany({
    where: { userId: req.user.id },
    include: { property: { select: { id: true, title: true, slug: true, address: true } } },
    orderBy: { date: "asc" },
  });
  res.json({ success: true, data: visits });
});

app.get("/api/visits", requireAuth, requireRole(...adminRoles), async (_req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const visits = await db.propertyVisit.findMany({
    include: {
      property: { select: { id: true, title: true, slug: true } },
      user: { select: { id: true, name: true, email: true, phone: true } },
    },
    orderBy: { date: "asc" },
    take: 200,
  });
  res.json({ success: true, data: visits });
});

app.patch("/api/visits/:id", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({ date: visitDateSchema, timeSlot: timeSlotSchema }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const current = await db.propertyVisit.findUnique({ where: { id: pathParam(req, "id") } });
  if (!current) return res.status(404).json({ success: false, error: "Visit not found" });
  if (current.userId !== req.user.id) return res.status(403).json({ success: false, error: "You may only reschedule your own visits" });
  if (new Set<VisitStatus>([VisitStatus.COMPLETED, VisitStatus.CANCELLED, VisitStatus.REJECTED]).has(current.status)) {
    return res.status(409).json({ success: false, error: "This visit can no longer be rescheduled" });
  }
  const date = new Date(parsed.data.date);
  const updated = await db.$transaction(async (tx) => {
    await lockVisitDay(tx, current.propertyId, date);
    if (await slotIsBooked(tx, current.propertyId, date, parsed.data.timeSlot, current.id)) return null;
    return tx.propertyVisit.update({ where: { id: current.id }, data: { date, timeSlot: parsed.data.timeSlot, status: VisitStatus.REQUESTED } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!updated) return res.status(409).json({ success: false, error: "That appointment time is already booked" });
  res.json({ success: true, data: updated });
});

app.delete("/api/visits/:id", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const visit = await db.propertyVisit.findUnique({ where: { id: pathParam(req, "id") } });
  if (!visit) return res.status(404).json({ success: false, error: "Visit not found" });
  if (!isAdmin(req.user.role) && visit.userId !== req.user.id) {
    return res.status(403).json({ success: false, error: "You may only cancel your own visits" });
  }
  const updated = await db.propertyVisit.update({
    where: { id: visit.id },
    data: { status: VisitStatus.CANCELLED },
  });
  res.json({ success: true, data: updated });
});

app.patch("/api/admin/visits/:id", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = z.object({
    status: z.nativeEnum(VisitStatus),
    date: z.string().datetime().optional(),
    timeSlot: timeSlotSchema.optional(),
    notes: z.string().trim().max(1000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const current = await db.propertyVisit.findUnique({ where: { id: pathParam(req, "id") } });
  if (!current) return res.status(404).json({ success: false, error: "Visit not found" });
  const date = parsed.data.date ? new Date(parsed.data.date) : current.date;
  const timeSlot = parsed.data.timeSlot ?? current.timeSlot;
  if (new Set<VisitStatus>([VisitStatus.APPROVED, VisitStatus.SCHEDULED]).has(parsed.data.status) && date.getTime() <= Date.now()) {
    return res.status(400).json({ success: false, error: "Confirmed visit dates must be in the future" });
  }
  const result = await db.$transaction(async (tx) => {
    if (new Set<VisitStatus>([VisitStatus.APPROVED, VisitStatus.SCHEDULED]).has(parsed.data.status)) {
      await lockVisitDay(tx, current.propertyId, date);
      if (await slotIsBooked(tx, current.propertyId, date, timeSlot, current.id)) return null;
    }
    const updated = await tx.propertyVisit.update({
      where: { id: current.id },
      data: { status: parsed.data.status, date, timeSlot, notes: parsed.data.notes },
    });
    await tx.notification.create({
      data: { userId: current.userId, title: "Property visit updated", body: `Your visit status is now ${parsed.data.status.toLowerCase()}.` },
    });
    return updated;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!result) return res.status(409).json({ success: false, error: "That appointment time is already booked" });
  res.json({ success: true, data: result });
});

app.get("/api/favourites", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const items = await db.favourite.findMany({
    where: { userId: req.user.id, property: { status: ListingStatus.PUBLISHED, deletedAt: null } },
    include: { property: { include: propertyInclude } },
    orderBy: { createdAt: "desc" },
  });
  res.json({ success: true, data: items.map((item) => serializeProperty(item.property)) });
});

app.post("/api/favourites", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({ propertyId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const property = await db.property.findFirst({
    where: { OR: [{ id: parsed.data.propertyId }, { slug: parsed.data.propertyId }], status: ListingStatus.PUBLISHED, deletedAt: null },
    select: { id: true },
  });
  if (!property) return res.status(404).json({ success: false, error: "Property not found" });
  const favourite = await db.favourite.upsert({
    where: { userId_propertyId: { userId: req.user.id, propertyId: property.id } },
    create: { userId: req.user.id, propertyId: property.id },
    update: {},
  });
  res.status(201).json({ success: true, data: favourite });
});

app.delete("/api/favourites/:propertyId", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const property = await db.property.findFirst({ where: { OR: [{ id: pathParam(req, "propertyId") }, { slug: pathParam(req, "propertyId") }] }, select: { id: true } });
  if (property) {
    await db.favourite.deleteMany({ where: { userId: req.user.id, propertyId: property.id } });
  }
  res.json({ success: true, data: { removed: true } });
});

app.get("/api/comparisons", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const items = await db.propertyComparison.findMany({
    where: { userId: req.user.id, property: { status: ListingStatus.PUBLISHED, deletedAt: null } },
    include: { property: { include: propertyInclude } },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  res.json({ success: true, data: items.map((item) => serializeProperty(item.property)) });
});

app.post("/api/comparisons", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({ propertyId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const property = await db.property.findFirst({
    where: { OR: [{ id: parsed.data.propertyId }, { slug: parsed.data.propertyId }], status: ListingStatus.PUBLISHED, deletedAt: null },
    select: { id: true },
  });
  if (!property) return res.status(404).json({ success: false, error: "Property not found" });
  const item = await db.propertyComparison.upsert({
    where: { userId_propertyId: { userId: req.user.id, propertyId: property.id } },
    create: { userId: req.user.id, propertyId: property.id },
    update: {},
  });
  res.status(201).json({ success: true, data: item });
});

app.delete("/api/comparisons/:propertyId", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const property = await db.property.findFirst({ where: { OR: [{ id: pathParam(req, "propertyId") }, { slug: pathParam(req, "propertyId") }] }, select: { id: true } });
  if (property) await db.propertyComparison.deleteMany({ where: { userId: req.user.id, propertyId: property.id } });
  res.json({ success: true, data: { removed: true } });
});

app.get("/api/notifications", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const notifications = await db.notification.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  res.json({ success: true, data: notifications });
});

app.patch("/api/notifications/:id/read", requireAuth, async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const updated = await db.notification.updateMany({
    where: { id: pathParam(req, "id"), userId: req.user.id },
    data: { read: true, readAt: new Date() },
  });
  if (updated.count === 0) return res.status(404).json({ success: false, error: "Notification not found" });
  res.json({ success: true, data: { read: true } });
});

app.get("/api/admin/dashboard", requireAuth, requireRole(...adminRoles), async (_req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const [
    customers,
    totalProperties,
    publishedProperties,
    pendingProperties,
    soldProperties,
    rentedProperties,
    newEnquiries,
    activeEnquiries,
    pendingVisits,
    scheduledVisits,
    recentUsers,
    recentEnquiries,
  ] = await Promise.all([
    db.user.count({ where: { role: Role.BUYER, deletedAt: null } }),
    db.property.count({ where: { deletedAt: null } }),
    db.property.count({ where: { status: ListingStatus.PUBLISHED, deletedAt: null } }),
    db.property.count({ where: { status: ListingStatus.PENDING_APPROVAL, deletedAt: null } }),
    db.property.count({ where: { status: ListingStatus.SOLD, deletedAt: null } }),
    db.property.count({ where: { status: ListingStatus.RENTED, deletedAt: null } }),
    db.enquiry.count({ where: { status: EnquiryStatus.NEW } }),
    db.enquiry.count({ where: { status: { in: [EnquiryStatus.NEW, EnquiryStatus.CONTACTED, EnquiryStatus.FOLLOW_UP_REQUIRED, EnquiryStatus.INTERESTED] } } }),
    db.propertyVisit.count({ where: { status: VisitStatus.REQUESTED } }),
    db.propertyVisit.count({ where: { status: { in: [VisitStatus.APPROVED, VisitStatus.SCHEDULED] } } }),
    db.user.findMany({ where: { role: Role.BUYER, deletedAt: null }, select: { id: true, name: true, email: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.enquiry.findMany({ include: { property: { select: { title: true } } }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  res.json({
    success: true,
    data: {
      customers,
      properties: totalProperties,
      publishedProperties,
      pendingProperties,
      soldProperties,
      rentedProperties,
      newEnquiries,
      activeEnquiries,
      pendingVisits,
      scheduledVisits,
      recentUsers,
      recentEnquiries,
    },
  });
});

app.get("/api/admin/properties", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.nativeEnum(ListingStatus).optional(),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const where: Prisma.PropertyWhereInput = { deletedAt: null };
  if (parsed.data.status) where.status = parsed.data.status;
  const [items, total] = await Promise.all([
    db.property.findMany({
      where,
      include: { ...propertyInclude, owner: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      skip: (parsed.data.page - 1) * parsed.data.limit,
      take: parsed.data.limit,
    }),
    db.property.count({ where }),
  ]);
  res.json({
    success: true,
    data: {
      items: items.map((item) => ({ ...serializeProperty(item), owner: item.owner })),
      pagination: { page: parsed.data.page, limit: parsed.data.limit, total, totalPages: Math.ceil(total / parsed.data.limit) },
    },
  });
});

app.patch("/api/admin/properties/:id/status", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({
    status: z.nativeEnum(ListingStatus),
    note: z.string().trim().max(1000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const current = await db.property.findFirst({ where: { OR: [{ id: pathParam(req, "id") }, { slug: pathParam(req, "id") }], deletedAt: null } });
  if (!current) return res.status(404).json({ success: false, error: "Property not found" });
  const updated = await db.$transaction(async (tx) => {
    const property = await tx.property.update({
      where: { id: current.id },
      data: {
        status: parsed.data.status,
        verified: new Set<ListingStatus>([ListingStatus.PUBLISHED, ListingStatus.APPROVED, ListingStatus.SOLD, ListingStatus.RENTED]).has(parsed.data.status),
      },
      include: propertyInclude,
    });
    await tx.activityLog.create({
      data: {
        actorId: req.user!.id,
        action: `PROPERTY_STATUS_${parsed.data.status}`,
        entityType: "Property",
        entityId: current.id,
        details: parsed.data.note ? { note: parsed.data.note } : Prisma.JsonNull,
      },
    });
    await tx.notification.create({
      data: {
        userId: current.ownerId,
        title: "Property listing updated",
        body: `Your listing "${current.title}" is now ${parsed.data.status.replaceAll("_", " ").toLowerCase()}.`,
      },
    });
    return property;
  });
  res.json({ success: true, data: serializeProperty(updated) });
});

app.patch("/api/admin/properties/:id/featured", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({ featured: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const property = await db.property.findFirst({
    where: { OR: [{ id: pathParam(req, "id") }, { slug: pathParam(req, "id") }], deletedAt: null },
    select: { id: true, title: true, ownerId: true },
  });
  if (!property) return res.status(404).json({ success: false, error: "Property not found" });
  const updated = await db.$transaction(async (tx) => {
    const result = await tx.property.update({ where: { id: property.id }, data: { featured: parsed.data.featured }, include: propertyInclude });
    await tx.activityLog.create({
      data: {
        actorId: req.user!.id,
        action: parsed.data.featured ? "PROPERTY_FEATURED" : "PROPERTY_UNFEATURED",
        entityType: "Property",
        entityId: property.id,
      },
    });
    await tx.notification.create({
      data: {
        userId: property.ownerId,
        title: parsed.data.featured ? "Property featured" : "Property unfeatured",
        body: `Your listing "${property.title}" was ${parsed.data.featured ? "featured" : "removed from featured listings"}.`,
      },
    });
    return result;
  });
  res.json({ success: true, data: serializeProperty(updated) });
});
app.get("/api/admin/users", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const [items, total] = await Promise.all([
    db.user.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, email: true, phone: true, role: true, suspended: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.user.count({ where: { deletedAt: null } }),
  ]);
  res.json({ success: true, data: { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
});

app.patch("/api/admin/users/:id/status", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({ suspended: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const targetId = pathParam(req, "id");
  if (targetId === req.user.id && parsed.data.suspended) {
    return res.status(409).json({ success: false, error: "You cannot suspend your own account" });
  }
  const target = await db.user.findUnique({ where: { id: targetId }, select: { id: true, role: true } });
  if (!target) return res.status(404).json({ success: false, error: "User not found" });
  if (target.role === Role.SUPER_ADMIN && req.user.role !== Role.SUPER_ADMIN) {
    return res.status(403).json({ success: false, error: "Only a super administrator may manage a super-administrator account" });
  }
  if (target.role === Role.SUPER_ADMIN && parsed.data.suspended) {
    const activeSuperAdmins = await db.user.count({ where: { role: Role.SUPER_ADMIN, suspended: false, deletedAt: null } });
    if (activeSuperAdmins <= 1) return res.status(409).json({ success: false, error: "The last active super administrator cannot be suspended" });
  }
  const updated = await db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: target.id },
      data: { suspended: parsed.data.suspended },
      select: { id: true, name: true, email: true, role: true, suspended: true },
    });
    if (parsed.data.suspended) {
      await tx.refreshSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await tx.activityLog.create({
      data: { actorId: req.user!.id, action: parsed.data.suspended ? "USER_SUSPENDED" : "USER_REACTIVATED", entityType: "User", entityId: target.id },
    });
    return user;
  });
  res.json({ success: true, data: updated });
});

app.patch("/api/admin/users/:id/role", requireAuth, requireRole(Role.SUPER_ADMIN), async (req, res) => {
  const db = getDatabase(res);
  if (!db || !req.user) return;
  const parsed = z.object({ role: z.enum(["BUYER", "OWNER", "AGENT", "ADMIN"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const targetId = pathParam(req, "id");
  if (targetId === req.user.id) return res.status(409).json({ success: false, error: "Use a different super administrator to change your role" });
  const target = await db.user.findUnique({ where: { id: targetId }, select: { id: true, role: true } });
  if (!target) return res.status(404).json({ success: false, error: "User not found" });
  if (target.role === Role.SUPER_ADMIN) return res.status(409).json({ success: false, error: "Super-administrator roles are managed through the database bootstrap process" });
  const updated = await db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: target.id },
      data: { role: parsed.data.role as Role },
      select: { id: true, name: true, email: true, role: true },
    });
    await tx.activityLog.create({
      data: { actorId: req.user!.id, action: `USER_ROLE_${parsed.data.role}`, entityType: "User", entityId: target.id },
    });
    return user;
  });
  res.json({ success: true, data: updated });
});

app.get("/api/admin/contact-messages", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const [items, total] = await Promise.all([
    db.contactMessage.findMany({ orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit }),
    db.contactMessage.count(),
  ]);
  res.json({ success: true, data: { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
});

app.patch("/api/admin/contact-messages/:id/status", requireAuth, requireRole(...adminRoles), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = z.object({ status: z.enum(["NEW", "CONTACTED", "RESOLVED", "CLOSED"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const updated = await db.contactMessage.updateMany({ where: { id: pathParam(req, "id") }, data: { status: parsed.data.status } });
  if (updated.count === 0) return res.status(404).json({ success: false, error: "Contact message not found" });
  res.json({ success: true, data: { updated: true } });
});

app.post("/api/payments/create-order", requireAuth, (_req, res) => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return res.status(503).json({ success: false, error: "Razorpay is not configured. Add provider credentials to enable payments." });
  }
  res.status(501).json({ success: false, error: "Payment order creation is not implemented." });
});

app.post("/api/payments/verify", requireAuth, (_req, res) => {
  res.status(501).json({ success: false, error: "Payment verification is not implemented." });
});

app.post("/api/payments/webhook", express.raw({ type: "application/json" }), (_req, res) => {
  res.status(501).json({ success: false, error: "Payment webhooks are not implemented." });
});

app.post("/api/contact", limitRequests(5, 60 * 60 * 1000), async (req, res) => {
  const db = getDatabase(res);
  if (!db) return;
  const parsed = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
    phone: z.string().trim().min(7).max(24).optional(),
    subject: z.string().trim().max(160).optional(),
    message: z.string().trim().min(10).max(3000),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: firstIssue(parsed.error) });
  const contact = await db.$transaction(async (tx) => {
    const created = await tx.contactMessage.create({ data: parsed.data });
    const admins = await tx.user.findMany({ where: { role: { in: adminRoles }, suspended: false, deletedAt: null }, select: { id: true } });
    if (admins.length) {
      await tx.notification.createMany({
        data: admins.map(({ id }) => ({ userId: id, title: "New contact message", body: `New message from ${created.name}.` })),
      });
    }
    return created;
  });
  res.status(201).json({ success: true, data: { id: contact.id, createdAt: contact.createdAt } });
});

app.use((_req, res) => res.status(404).json({ success: false, error: "API route not found" }));

app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  console.error("API request failed", error);
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    res.status(409).json({ success: false, error: "The operation conflicted with another request. Please retry." });
    return;
  }
  res.status(500).json({ success: false, error: "Internal server error" });
});

const port = Number(process.env.PORT) || 4000;
async function startServer(): Promise<void> {
  if (prisma) await prisma.$connect();
  app.listen(port, () => {
    console.log(`Estate API listening on http://localhost:${port}`);
    if (!prisma) console.warn("DATABASE_URL is not configured; data routes will return HTTP 503.");
  });
}

void startServer().catch((error: unknown) => {
  console.error("API startup failed", error);
  process.exitCode = 1;
});
