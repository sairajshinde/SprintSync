import dotenv from "dotenv";
import crypto from "crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import mongoose, { Schema, type Document, type Types } from "mongoose";
import express, { Router, type Request, type Response, type NextFunction, type RequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import pino from "pino";
import pinoHttp from "pino-http";
import swaggerJSDoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";
import { z, type ZodTypeAny } from "zod";

dotenv.config();
export const PORT = Number(process.env.PORT || 4003);
export const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/sprintsync";
const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "dev-only-access-secret-change-in-production";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-only-refresh-secret-change-in-production";
const ORIGINS = (process.env.CORS_ORIGIN || "http://localhost:4200").split(",").map((s) => s.trim());
const COOKIE = "ss_refresh_token";
export const logger = pino({ level: process.env.LOG_LEVEL || "info" });

export interface IUser extends Document { name: string; email: string; passwordHash: string; role: "admin" | "member"; avatar: string; }
const userSchema = new Schema<IUser>({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["admin", "member"], default: "member" },
  avatar: { type: String, default: "user-1.jpg" },
}, { timestamps: true });

export interface IRefreshToken extends Document { userId: Types.ObjectId; jti: string; tokenHash: string; expiresAt: Date; revokedAt: Date | null; }
const refreshSchema = new Schema<IRefreshToken>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  jti: { type: String, required: true, unique: true },
  tokenHash: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  revokedAt: { type: Date, default: null },
});

export interface ITask extends Document { title: string; summary: string; assigneeId: Types.ObjectId; status: "todo" | "in_progress" | "done"; priority: "low" | "medium" | "high"; dueDate: Date; }
const taskSchema = new Schema<ITask>({
  title: { type: String, required: true, trim: true },
  summary: { type: String, default: "" },
  assigneeId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  status: { type: String, enum: ["todo", "in_progress", "done"], default: "todo", index: true },
  priority: { type: String, enum: ["low", "medium", "high"], default: "medium" },
  dueDate: { type: Date, required: true },
}, { timestamps: true });

export const UserModel = mongoose.model<IUser>("User", userSchema);
export const RefreshTokenModel = mongoose.model<IRefreshToken>("RefreshToken", refreshSchema);
export const TaskModel = mongoose.model<ITask>("Task", taskSchema);

export async function connectDB() { mongoose.set("strictQuery", true); await mongoose.connect(MONGO_URI); }
export async function closeDB() { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); }

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { Promise.resolve(fn(req, res, next)).catch(next); };
const validate = (schema: ZodTypeAny) => (req: Request, res: Response, next: NextFunction) => {
  const r = schema.safeParse(req.body);
  if (!r.success) { res.status(400).json({ success: false, message: "Validation failed", details: r.error.flatten().fieldErrors }); return; }
  req.body = r.data; next();
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: { id: string; role: string; email: string; name: string }; } }
}
const auth: RequestHandler = ah(async (req, res, next) => {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) { res.status(401).json({ success: false, message: "Missing token" }); return; }
  try {
    const d = jwt.verify(h.slice(7), ACCESS_SECRET) as { sub: string; role: string; email: string; name: string };
    req.user = { id: d.sub, role: d.role, email: d.email, name: d.name };
    next();
  } catch { res.status(401).json({ success: false, message: "Invalid token" }); }
});

async function issueSession(user: IUser, res: Response) {
  const jti = crypto.randomUUID();
  const accessToken = jwt.sign({ sub: user.id, email: user.email, name: user.name, role: user.role }, ACCESS_SECRET, { expiresIn: "15m" });
  const refreshToken = jwt.sign({ sub: user.id, jti }, REFRESH_SECRET, { expiresIn: "7d" });
  const expiresAt = new Date(Date.now() + 7 * 86400 * 1000);
  await RefreshTokenModel.create({ userId: user._id, jti, tokenHash: hash(refreshToken), expiresAt });
  const sameSite = (process.env.COOKIE_SAMESITE as "lax" | "none" | "strict") || "lax";
  res.cookie(COOKIE, refreshToken, { httpOnly: true, sameSite, secure: sameSite === "none" || process.env.COOKIE_SECURE === "true", path: "/api/auth", expires: expiresAt });
  return { accessToken, user: { id: user.id, name: user.name, email: user.email, role: user.role, avatar: user.avatar } };
}

export function createApp() {
  const app = express();
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: (o, cb) => (!o || ORIGINS.includes(o) ? cb(null, true) : cb(new Error("CORS"))), credentials: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(pinoHttp({ logger, autoLogging: { ignore: (r) => r.url === "/api/health" } }));
  app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 500 }));

  const spec = swaggerJSDoc({
    definition: { openapi: "3.0.3", info: { title: "SprintSync API", version: "2.0.0" }, servers: [{ url: `http://localhost:${PORT}/api` }] },
    apis: [],
  });
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(spec));

  const api = Router();
  api.get("/health", ah(async (_req, res) => {
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "error", db: ok ? "up" : "down", redis: "disabled", uptime: Math.floor(process.uptime()) });
  }));

  api.post("/auth/login", validate(z.object({ email: z.string().email().transform((v) => v.toLowerCase()), password: z.string().min(1) })), ah(async (req, res) => {
    const u = await UserModel.findOne({ email: req.body.email });
    if (!u || !(await bcrypt.compare(req.body.password, u.passwordHash))) { res.status(401).json({ success: false, message: "Invalid credentials" }); return; }
    res.json({ success: true, data: await issueSession(u, res) });
  }));

  api.post("/auth/refresh", ah(async (req, res) => {
    const raw = req.cookies?.[COOKIE] as string | undefined;
    if (!raw) { res.status(401).json({ success: false, message: "No refresh token" }); return; }
    const p = jwt.verify(raw, REFRESH_SECRET) as { sub: string; jti: string };
    const stored = await RefreshTokenModel.findOne({ jti: p.jti });
    if (!stored || stored.revokedAt || stored.tokenHash !== hash(raw)) { res.status(401).json({ success: false, message: "Token invalid" }); return; }
    const u = await UserModel.findById(p.sub);
    if (!u) { res.status(401).json({ success: false, message: "User not found" }); return; }
    stored.revokedAt = new Date(); await stored.save();
    res.json({ success: true, data: await issueSession(u, res) });
  }));

  api.post("/auth/logout", ah(async (req, res) => {
    const raw = req.cookies?.[COOKIE] as string | undefined;
    if (raw) { try { const p = jwt.verify(raw, REFRESH_SECRET) as { jti: string }; await RefreshTokenModel.updateOne({ jti: p.jti }, { $set: { revokedAt: new Date() } }); } catch { /* ignore */ } }
    res.clearCookie(COOKIE, { path: "/api/auth" });
    res.json({ success: true });
  }));

  api.get("/users", auth, ah(async (_req, res) => {
    const users = await UserModel.find().select("name email role avatar").sort({ name: 1 });
    res.json({ success: true, data: users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, avatar: u.avatar })) });
  }));

  api.get("/tasks", auth, ah(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (req.query.assigneeId) filter.assigneeId = String(req.query.assigneeId);
    if (req.query.status) filter.status = String(req.query.status);
    const tasks = await TaskModel.find(filter).populate("assigneeId", "name email avatar").sort({ dueDate: 1 });
    res.json({ success: true, data: tasks.map((t) => ({ id: t.id, title: t.title, summary: t.summary, status: t.status, priority: t.priority, dueDate: t.dueDate, assignee: t.assigneeId })) });
  }));

  api.post("/tasks", auth, validate(z.object({
    title: z.string().min(2).max(160),
    summary: z.string().max(1000).default(""),
    assigneeId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
    dueDate: z.string().min(8),
  })), ah(async (req, res) => {
    const t = await TaskModel.create({ ...req.body, dueDate: new Date(req.body.dueDate), status: "todo" });
    res.status(201).json({ success: true, data: { id: t.id, title: t.title, summary: t.summary, status: t.status, priority: t.priority, dueDate: t.dueDate } });
  }));

  api.patch("/tasks/:id", auth, validate(z.object({
    status: z.enum(["todo", "in_progress", "done"]).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    title: z.string().min(2).optional(),
    summary: z.string().optional(),
  })), ah(async (req, res) => {
    const t = await TaskModel.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true });
    if (!t) { res.status(404).json({ success: false, message: "Task not found" }); return; }
    res.json({ success: true, data: { id: t.id, title: t.title, summary: t.summary, status: t.status, priority: t.priority, dueDate: t.dueDate } });
  }));

  api.delete("/tasks/:id", auth, ah(async (req, res) => {
    await TaskModel.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  }));

  app.use("/api", api);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err }, "Error");
    res.status(500).json({ success: false, message: "Internal server error" });
  });
  return app;
}

const serverlessApp = express();
let initPromise: Promise<void> | null = null;
async function ensureConnected(): Promise<void> {
  if (!initPromise) {
    initPromise = connectDB().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}
serverlessApp.use((req, _res, next) => {
  ensureConnected()
    .then(() => next())
    .catch((err) => {
      if (req.path === "/api/health" || req.path.startsWith("/api-docs")) return next();
      return next(err);
    });
});
serverlessApp.use(createApp());
export default serverlessApp;
