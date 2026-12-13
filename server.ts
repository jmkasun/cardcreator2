import "dotenv/config";
import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import multer from "multer";
import pg from "pg";
import crypto from "crypto";

// Force bypass for self-signed certificates globally as a fallback
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const { Pool } = pg;

const __filename = (typeof import.meta !== 'undefined' && import.meta.url) ? fileURLToPath(import.meta.url) : '';
const __dirname = __filename ? path.dirname(__filename) : ((globalThis as any).__dirname || process.cwd());

const CANDIDATE_FONT_DIRS = Array.from(new Set([
  path.join(process.cwd(), "Fonts"),
  path.join(process.cwd(), "fonts"),
  path.join(process.cwd(), "api", "webfonts"),
  path.join(process.cwd(), "public", "fonts"),
  path.join(process.cwd(), "font"),
]));
const FONTS_DIR = CANDIDATE_FONT_DIRS.find(dir => fs.existsSync(dir) && fs.readdirSync(dir).length > 0) || path.join(process.cwd(), "public", "fonts");
const WRITABLE_FONTS_DIR = path.join(process.cwd(), "public", "fonts");
const DATA_FILE = path.join(process.cwd(), "data.json");

function isFontFilename(filename: string): boolean {
  return /\.(woff2?|ttf|otf)$/i.test(filename);
}

function stripFontExt(filename: string): string {
  return filename.replace(/\.(woff2?|ttf|otf)$/i, "");
}

function normalizeFontKey(filename: string): string {
  return stripFontExt(filename).replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function fontExtPriority(filename: string): number {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".woff2") return 0;
  if (ext === ".woff") return 1;
  if (ext === ".ttf") return 2;
  if (ext === ".otf") return 3;
  return 4;
}

function getExistingFontDirs(): string[] {
  return Array.from(new Set([...CANDIDATE_FONT_DIRS, WRITABLE_FONTS_DIR])).filter(dir => {
    try {
      return fs.existsSync(dir) && fs.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  });
}

// Ensure writable directory exists
[WRITABLE_FONTS_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Database setup
const HAS_POSTGRES = !!process.env.DATABASE_URL;

let cachedDbFontNames: string[] | null = null;
let lastFontNamesFetch = 0;
const FONT_NAMES_CACHE_TTL = 300000; // 5 minutes (invalidated on upload/delete/rename)

if (HAS_POSTGRES) {
  const sanitizedUrl = process.env.DATABASE_URL!.replace(/:[^:@/]+@/, ':****@');
  console.log(`Postgres Database URL found: ${sanitizedUrl}`);
} else {
  console.log("No remote database configured, falling back to data.json");
}

const globalForPool = globalThis as unknown as { __fontAppServerPool?: pg.Pool };
const pool =
  globalForPool.__fontAppServerPool ||
  new Pool({
    connectionString: process.env.DATABASE_URL?.split('?')[0],
    ssl: {
      rejectUnauthorized: false,
    },
    max: 1,
    idleTimeoutMillis: 1500,
    connectionTimeoutMillis: 8000,
    statement_timeout: 15000,
    lock_timeout: 4000,
    idle_in_transaction_session_timeout: 10000,
    query_timeout: 18000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
    allowExitOnIdle: true,
  });
if (!globalForPool.__fontAppServerPool) {
  globalForPool.__fontAppServerPool = pool;
}

const globalForApiCrypto = globalThis as unknown as { __fontAppApiSecretKey?: Buffer };

function getApiConfigEncryptionKeys(): Buffer[] {
  const keys: Buffer[] = [];
  const customSecret = (process.env.API_CONFIG_ENCRYPTION_KEY || "").trim();
  const dbSecret = (process.env.DATABASE_URL || "").trim();
  if (customSecret) {
    keys.push(crypto.createHash("sha256").update(`api-cfg-v1:${customSecret}`).digest());
  }
  if (dbSecret) {
    keys.push(crypto.createHash("sha256").update(`api-cfg-v1:${dbSecret}`).digest());
  }
  if (keys.length === 0) {
    if (!globalForApiCrypto.__fontAppApiSecretKey) {
      globalForApiCrypto.__fontAppApiSecretKey = crypto.randomBytes(32);
    }
    keys.push(globalForApiCrypto.__fontAppApiSecretKey);
  }
  return keys;
}

function encryptApiSecret(plaintext: string): string {
  const keys = getApiConfigEncryptionKeys();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keys[0], iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

function decryptApiSecret(payload: unknown): string | null {
  if (typeof payload !== "string" || !payload.startsWith("enc:v1:")) return null;
  const parts = payload.split(":");
  if (parts.length !== 5) return null;
  const [, , ivB64, tagB64, dataB64] = parts;
  let iv: Buffer;
  let tag: Buffer;
  let data: Buffer;
  try {
    iv = Buffer.from(ivB64, "base64");
    tag = Buffer.from(tagB64, "base64");
    data = Buffer.from(dataB64, "base64");
  } catch {
    return null;
  }
  for (const key of getApiConfigEncryptionKeys()) {
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    } catch {
      // Try next candidate key
    }
  }
  return null;
}

function maskSecretPreview(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.length <= 6) return "••••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function getDecryptedHeadersMapFromDbConfig(cfg: Record<string, any> | null | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cfg || typeof cfg !== "object") return map;
  if (typeof cfg.encryptedHeaders === "string") {
    const dec = decryptApiSecret(cfg.encryptedHeaders);
    if (dec) {
      try {
        const parsed = JSON.parse(dec);
        if (parsed && typeof parsed === "object") {
          for (const [k, v] of Object.entries(parsed)) {
            if (k && typeof v === "string") {
              map[k.trim().toLowerCase()] = v;
            }
          }
        }
      } catch {
        // ignore invalid encrypted header blob
      }
    }
  }
  if (Array.isArray(cfg.headers)) {
    for (const h of cfg.headers) {
      const k = typeof h?.key === "string" ? h.key.trim() : "";
      const v = typeof h?.value === "string" ? h.value : "";
      if (k && v && !map[k.toLowerCase()]) {
        map[k.toLowerCase()] = v;
      }
    }
  }
  return map;
}

function prepareApiConfigForDb(
  incoming: Record<string, any> | null,
  existing: Record<string, any> | null
): Record<string, any> | null {
  if (!incoming || typeof incoming !== "object") return null;

  const next: Record<string, any> = { ...incoming };
  const rawPassword = typeof next.loginPassword === "string" ? next.loginPassword : "";
  const clearPassword = Boolean(next.clearLoginPassword);
  delete next.loginPassword;
  delete next.clearLoginPassword;
  delete next.encryptedLoginPassword;
  delete next.encryptedHeaders;

  if (clearPassword) {
    next.hasSavedPassword = false;
  } else if (rawPassword.length > 0) {
    next.encryptedLoginPassword = encryptApiSecret(rawPassword);
    next.hasSavedPassword = true;
  } else if (existing?.encryptedLoginPassword) {
    next.encryptedLoginPassword = existing.encryptedLoginPassword;
    next.hasSavedPassword = true;
  } else {
    next.hasSavedPassword = false;
  }

  const prevSecretHeaders = getDecryptedHeadersMapFromDbConfig(existing);
  const nextSecretHeaders: Record<string, string> = {};
  const sanitizedHeaders: Array<{ key: string; value: string; isSecret: boolean; preview: string }> = [];

  if (Array.isArray(next.headers)) {
    for (const h of next.headers) {
      const k = typeof h?.key === "string" ? h.key.trim() : "";
      if (!k) continue;
      const lowerK = k.toLowerCase();
      const rawVal = typeof h?.value === "string" ? h.value : "";

      if (rawVal.trim().length > 0) {
        nextSecretHeaders[lowerK] = rawVal;
        sanitizedHeaders.push({
          key: k,
          value: "",
          isSecret: true,
          preview: maskSecretPreview(rawVal),
        });
      } else if (h?.isSecret && prevSecretHeaders[lowerK]) {
        nextSecretHeaders[lowerK] = prevSecretHeaders[lowerK];
        sanitizedHeaders.push({
          key: k,
          value: "",
          isSecret: true,
          preview:
            typeof h?.preview === "string" && h.preview
              ? h.preview
              : maskSecretPreview(prevSecretHeaders[lowerK]),
        });
      }
    }
  }

  next.headers = sanitizedHeaders;
  if (Object.keys(nextSecretHeaders).length > 0) {
    next.encryptedHeaders = encryptApiSecret(JSON.stringify(nextSecretHeaders));
  }

  return next;
}

function sanitizeApiConfigForClient(rawCfg: any): Record<string, any> | null {
  if (!rawCfg || typeof rawCfg !== "object") return null;
  const clean: Record<string, any> = { ...rawCfg };
  const hasPwd = Boolean(clean.encryptedLoginPassword || clean.hasSavedPassword);
  delete clean.encryptedLoginPassword;
  delete clean.encryptedHeaders;
  delete clean.loginPassword;
  delete clean.clearLoginPassword;
  clean.hasSavedPassword = hasPwd;

  if (Array.isArray(clean.headers)) {
    clean.headers = clean.headers.map((h: any) => {
      const k = typeof h?.key === "string" ? h.key.trim() : "";
      const v = typeof h?.value === "string" ? h.value : "";
      if (!k) return h;
      if (h?.isSecret || v) {
        return {
          key: k,
          value: "",
          isSecret: true,
          preview: typeof h?.preview === "string" && h.preview ? h.preview : maskSecretPreview(v),
        };
      }
      return h;
    });
  }
  return clean;
}

function isSlotExhaustedError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '53300' ||
    msg.includes('connection slots') ||
    msg.includes('too many clients') ||
    msg.includes('max_connections') ||
    msg.includes('superuser attribute')
  );
}

function isQueryTimeoutError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '57014' ||
    code === '55P03' ||
    msg.includes('statement timeout') ||
    msg.includes('lock timeout') ||
    msg.includes('query read timeout') ||
    msg.includes('canceling statement due to')
  );
}

function isReadOnlyOrDiskFullError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '25006' ||
    code === '53100' ||
    msg.includes('read-only') ||
    msg.includes('read only') ||
    msg.includes('disk full') ||
    msg.includes('no space left')
  );
}

function isTransientDbDisconnect(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    code === '08006' ||
    code === '08003' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ETIMEDOUT' ||
    msg.includes('terminating connection') ||
    msg.includes('administrator command') ||
    msg.includes('connection terminated') ||
    msg.includes('client has encountered a connection error') ||
    msg.includes('socket hang up') ||
    msg.includes('connection reset') ||
    msg.includes('econnreset')
  );
}

function handleKnownDbError(
  res: express.Response,
  err: any,
  busyMessage = "Database is temporarily busy. Please try again in a moment."
): boolean {
  if (isSlotExhaustedError(err) || isQueryTimeoutError(err)) {
    res.status(503).json({
      success: false,
      message: busyMessage,
    });
    return true;
  }
  if (isReadOnlyOrDiskFullError(err)) {
    res.status(507).json({
      success: false,
      message: "Database storage limit reached (read-only mode). Please free up space and try again.",
    });
    return true;
  }
  return false;
}

// In-memory LRU-like cache for binary project images to eliminate repeated DB reads
const projectImageCache = new Map<string, { buffer: Buffer; contentType: string }>();
const MAX_CACHED_PROJECT_IMAGES = 30;

function setCachedProjectImage(id: string, buffer: Buffer, contentType: string) {
  if (projectImageCache.size >= MAX_CACHED_PROJECT_IMAGES) {
    const oldestKey = projectImageCache.keys().next().value;
    if (oldestKey) projectImageCache.delete(oldestKey);
  }
  projectImageCache.set(id, { buffer, contentType });
}

const projectTemplateImageCache = new Map<string, { buffer: Buffer; contentType: string }>();
const MAX_CACHED_TEMPLATE_IMAGES = 60;

function setCachedTemplateImage(id: string, buffer: Buffer, contentType: string) {
  if (projectTemplateImageCache.size >= MAX_CACHED_TEMPLATE_IMAGES) {
    const oldestKey = projectTemplateImageCache.keys().next().value;
    if (oldestKey) projectTemplateImageCache.delete(oldestKey);
  }
  projectTemplateImageCache.set(id, { buffer, contentType });
}

// Helper for self-contained queries with targeted retry logic on transient connection/slot errors
async function safeQuery(text: string, params: any[] = [], retriesValue = 2): Promise<pg.QueryResult<any>> {
  const effectiveMaxRetries = Math.min(Math.max(0, retriesValue), 3);
  for (let i = 0; i <= effectiveMaxRetries; i++) {
    try {
      return await pool.query(text, params);
    } catch (err: any) {
      if (isQueryTimeoutError(err) || isReadOnlyOrDiskFullError(err)) {
        throw err;
      }
      const errMsg = err?.message?.toLowerCase() || '';
      const slotBusy = isSlotExhaustedError(err);
      const isConnError =
        isTransientDbDisconnect(err) ||
        slotBusy ||
        errMsg.includes('client is offline') ||
        errMsg.includes('connection timeout') ||
        errMsg.includes('econnreset');

      if (isConnError && i < effectiveMaxRetries) {
        const baseDelay = slotBusy ? 300 * (i + 1) : 200 * (i + 1);
        const delay = baseDelay + Math.random() * 200;
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      throw err;
    }
  }
  throw new Error("Maximum retries reached for safeQuery");
}

// Graceful shutdown
let isShuttingDown = false;
const shutdown = async () => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log("Shutting down server...");
  try {
    await pool.end();
  } catch {}
  process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

pool.on('error', (err: any) => {
  // Managed Postgres providers routinely close idle connections (57P01).
  // pg.Pool automatically evicts the closed idle client and reconnects on the next query.
  if (isTransientDbDisconnect(err) || isSlotExhaustedError(err)) {
    return;
  }
  console.warn('[DB Pool] Idle client warning:', err?.message || String(err));
});

if (!process.env.DATABASE_URL) {
  console.warn("WARNING: DATABASE_URL is not set. Database operations will fail.");
} else {
  console.log("DATABASE_URL is set. Length:", process.env.DATABASE_URL.length);
}

let isDbInitialized = false;
let dbInitPromise: Promise<void> | null = null;
let cachedLocalFontFiles: string[] | null = null;
let lastLocalFontsScan = 0;

async function runWithSchema<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    if (err?.code === "42P01" || err?.code === "42703") {
      isDbInitialized = false;
      await initDb();
      return await fn();
    }
    throw err;
  }
}

function ensureFallbackDataFile() {
  if (!fs.existsSync(DATA_FILE)) {
    try {
      fs.writeFileSync(
        DATA_FILE,
        JSON.stringify(
          {
            users: [{ username: "admin", password: "admin@1234", role: "admin" }],
            images: [],
          },
          null,
          2
        )
      );
    } catch (e) {
      console.warn("Could not write fallback data.json:", e);
    }
  }
}

if (!HAS_POSTGRES) {
  ensureFallbackDataFile();
}

async function initDb() {
  if (isDbInitialized) return;
  if (dbInitPromise) return dbInitPromise;

  dbInitPromise = (async () => {
    if (HAS_POSTGRES) {
      try {
        const readyRes = await safeQuery(`
          SELECT (
            to_regclass('public.users') IS NOT NULL
            AND to_regclass('public.font_app_images') IS NOT NULL
            AND to_regclass('public.custom_fonts') IS NOT NULL
            AND to_regclass('public.font_app_image_creations') IS NOT NULL
            AND to_regclass('public.font_app_bulk_history') IS NOT NULL
            AND to_regclass('public.font_app_project_data') IS NOT NULL
            AND to_regclass('public.font_app_project_data_settings') IS NOT NULL
            AND to_regclass('public.font_app_project_templates') IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'font_app_project_data_settings' AND column_name = 'api_config'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'font_app_project_templates' AND column_name = 'updated_at'
            )
            AND to_regclass('public.idx_creations_time') IS NOT NULL
          ) AS ready
        `);

        if (!readyRes.rows?.[0]?.ready) {
          console.log("Initializing Postgres database schema...");
          await safeQuery(`
            CREATE TABLE IF NOT EXISTS users (
              username TEXT PRIMARY KEY,
              password TEXT NOT NULL,
              role TEXT NOT NULL DEFAULT 'user',
              selected_fonts TEXT[] DEFAULT '{}',
              default_font TEXT,
              default_font_size INTEGER,
              default_font_color TEXT
            );
            ALTER TABLE users ADD COLUMN IF NOT EXISTS selected_fonts TEXT[] DEFAULT '{}';
            ALTER TABLE users ADD COLUMN IF NOT EXISTS default_font TEXT;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS default_font_size INTEGER;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS default_font_color TEXT;

            CREATE TABLE IF NOT EXISTS font_app_images (
              id TEXT PRIMARY KEY,
              username TEXT NOT NULL,
              image_url TEXT NOT NULL,
              layers JSONB NOT NULL,
              name TEXT NOT NULL,
              is_locked BOOLEAN DEFAULT FALSE,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE font_app_images ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT FALSE;
            ALTER TABLE font_app_images ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
            ALTER TABLE font_app_images ADD COLUMN IF NOT EXISTS copies_count INTEGER DEFAULT 0;
            ALTER TABLE font_app_images ADD COLUMN IF NOT EXISTS downloads_count INTEGER DEFAULT 0;
            ALTER TABLE font_app_images ADD COLUMN IF NOT EXISTS shares_count INTEGER DEFAULT 0;
            ALTER TABLE font_app_images ADD COLUMN IF NOT EXISTS image_updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

            CREATE TABLE IF NOT EXISTS custom_fonts (
              name TEXT PRIMARY KEY,
              data BYTEA NOT NULL,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_font_app_images_user_created ON font_app_images (username, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_users_lower_username ON users (LOWER(username));

            CREATE TABLE IF NOT EXISTS font_app_image_creations (
              id SERIAL PRIMARY KEY,
              image_id TEXT NOT NULL,
              type TEXT NOT NULL,
              username TEXT,
              created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE font_app_image_creations ADD COLUMN IF NOT EXISTS username TEXT;
            CREATE INDEX IF NOT EXISTS idx_creations_image_time ON font_app_image_creations (image_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_creations_user_time ON font_app_image_creations (username, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_creations_time ON font_app_image_creations (created_at DESC);

            CREATE TABLE IF NOT EXISTS font_app_bulk_history (
              id TEXT PRIMARY KEY,
              project_id TEXT NOT NULL,
              project_name TEXT NOT NULL,
              username TEXT NOT NULL,
              created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
              created_date DATE DEFAULT CURRENT_DATE,
              total_cards INTEGER NOT NULL DEFAULT 0,
              rows_data JSONB NOT NULL,
              layers_data JSONB NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_bulk_hist_proj_date ON font_app_bulk_history (project_id, created_date DESC, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_bulk_hist_user_date ON font_app_bulk_history (username, created_date DESC);

            CREATE TABLE IF NOT EXISTS font_app_project_data (
              id TEXT PRIMARY KEY,
              project_id TEXT NOT NULL,
              username TEXT NOT NULL,
              row_name TEXT NOT NULL DEFAULT '',
              row_values JSONB NOT NULL DEFAULT '{}'::jsonb,
              sort_order INTEGER NOT NULL DEFAULT 0,
              created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_project_data_proj ON font_app_project_data (project_id, sort_order ASC, created_at ASC);

            CREATE TABLE IF NOT EXISTS font_app_project_data_settings (
              project_id TEXT PRIMARY KEY,
              group_by_layer_id TEXT NOT NULL DEFAULT '',
              group_config JSONB NOT NULL DEFAULT '{}'::jsonb,
              api_config JSONB DEFAULT NULL,
              updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE font_app_project_data_settings ADD COLUMN IF NOT EXISTS api_config JSONB DEFAULT NULL;

            CREATE TABLE IF NOT EXISTS font_app_project_templates (
              id TEXT PRIMARY KEY,
              project_id TEXT NOT NULL,
              name TEXT NOT NULL,
              image_data TEXT NOT NULL,
              created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE font_app_project_templates ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
            CREATE INDEX IF NOT EXISTS idx_project_templates_proj ON font_app_project_templates (project_id, created_at ASC);

            INSERT INTO users (username, password, role) VALUES ('admin', 'admin@1234', 'admin') ON CONFLICT (username) DO UPDATE SET role = 'admin';
          `);
        }

        isDbInitialized = true;
      } catch (err) {
        console.error("Postgres initialization error:", err);
      } finally {
        dbInitPromise = null;
      }
    }
  })();

  return dbInitPromise;
}

const storage = multer.memoryStorage();
const upload = multer({ storage });

async function startServer() {
  console.log("Starting server...");
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
  });
  
  // Health check
  app.get("/api/health", async (req, res) => {
    let dbStatus = "not_configured";
    if (process.env.DATABASE_URL) {
      try {
        await safeQuery("SELECT 1");
        dbStatus = "connected";
      } catch (err) {
        dbStatus = "error: " + (err instanceof Error ? err.message : String(err));
      }
    }
    res.json({ 
      status: "ok", 
      time: new Date().toISOString(),
      database: dbStatus
    });
  });

  // Optional CORS-bypass & Cookie-Auth proxy for user-initiated external JSON API import
  app.post("/api/proxy-fetch", async (req, res) => {
    const validateExternalUrl = (raw: unknown): { parsed?: URL; error?: string } => {
      const target = typeof raw === "string" ? raw.trim() : "";
      if (!target) return { error: "Missing url" };
      let parsed: URL;
      try {
        parsed = new URL(target);
      } catch {
        return { error: "Invalid URL format" };
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return { error: "Only http and https URLs are allowed" };
      }
      const host = parsed.hostname.toLowerCase();
      if (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "0.0.0.0" ||
        host === "::1" ||
        host === "[::1]" ||
        host.endsWith(".local") ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^\[?(fe80|fc|fd|::ffff:127\.|::ffff:10\.|::ffff:192\.168\.)/i.test(host)
      ) {
        return {
          error: "Private/local network URLs cannot be proxied through the cloud server; call them directly from your browser.",
        };
      }
      return { parsed };
    };

    const extractCookiePairs = (response: globalThis.Response): string[] => {
      const hdrs = response.headers as any;
      let rawCookies: string[] = [];
      if (typeof hdrs.getSetCookie === "function") {
        rawCookies = hdrs.getSetCookie();
      } else {
        const combined = response.headers.get("set-cookie");
        if (combined) {
          rawCookies = combined.split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/);
        }
      }
      const pairs: string[] = [];
      for (const c of rawCookies) {
        const firstPart = String(c || "").split(";")[0]?.trim();
        if (firstPart && firstPart.includes("=")) {
          pairs.push(firstPart);
        }
      }
      return pairs;
    };

    const loadStoredApiConfig = async (projId: string): Promise<Record<string, any> | null> => {
      if (!projId || projId === "temp") return null;
      if (HAS_POSTGRES) {
        const cfgRes = await safeQuery(
          `SELECT api_config as "apiConfig" FROM font_app_project_data_settings WHERE project_id = $1`,
          [projId]
        );
        return cfgRes.rows[0]?.apiConfig && typeof cfgRes.rows[0].apiConfig === "object"
          ? cfgRes.rows[0].apiConfig
          : null;
      }
      ensureFallbackDataFile();
      const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
      const existing = data.projectDataSettings?.[projId]?.apiConfig;
      return existing && typeof existing === "object" ? existing : null;
    };

    const persistCapturedProxySecrets = async (
      projId: string,
      opts: { capturedCookie?: string; loginPassword?: string; loginUrl?: string; loginUsername?: string }
    ) => {
      if (!projId || projId === "temp") return null;
      const existing = (await loadStoredApiConfig(projId)) || {};
      const existingHeadersMap = getDecryptedHeadersMapFromDbConfig(existing);
      const baseHeaders: Array<{ key: string; value: string; isSecret?: boolean; preview?: string }> =
        Array.isArray(existing.headers)
          ? existing.headers.map((h: any) => ({
              key: String(h?.key || ""),
              value: typeof h?.value === "string" ? h.value : "",
              isSecret: Boolean(h?.isSecret),
              preview: typeof h?.preview === "string" ? h.preview : "",
            }))
          : [];

      if (opts.capturedCookie) {
        const cIdx = baseHeaders.findIndex(h => h.key.trim().toLowerCase() === "cookie");
        const nextCookieEntry = {
          key: "Cookie",
          value: opts.capturedCookie,
          isSecret: true,
          preview: maskSecretPreview(opts.capturedCookie),
        };
        if (cIdx >= 0) baseHeaders[cIdx] = nextCookieEntry;
        else baseHeaders.push(nextCookieEntry);
      } else {
        for (const h of baseHeaders) {
          const lk = h.key.trim().toLowerCase();
          if (!h.value && existingHeadersMap[lk]) {
            h.value = existingHeadersMap[lk];
          }
        }
      }

      const incomingPatch: Record<string, any> = {
        ...existing,
        headers: baseHeaders,
        useProxy: true,
        updatedAt: Date.now(),
      };
      if (opts.loginUrl) {
        incomingPatch.loginEnabled = true;
        incomingPatch.loginUrl = opts.loginUrl;
      }
      if (typeof opts.loginUsername === "string" && opts.loginUsername) {
        incomingPatch.loginUsername = opts.loginUsername;
      }
      if (typeof opts.loginPassword === "string" && opts.loginPassword.length > 0) {
        incomingPatch.loginPassword = opts.loginPassword;
      }

      const nextForDb = prepareApiConfigForDb(incomingPatch, existing);
      const now = new Date().toISOString();
      if (HAS_POSTGRES) {
        await safeQuery(
          `INSERT INTO font_app_project_data_settings (project_id, group_by_layer_id, group_config, api_config, updated_at)
           VALUES ($1, '', '{}'::jsonb, $2::jsonb, $3)
           ON CONFLICT (project_id) DO UPDATE
           SET api_config = EXCLUDED.api_config,
               updated_at = EXCLUDED.updated_at`,
          [projId, nextForDb ? JSON.stringify(nextForDb) : null, now]
        );
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (!data.projectDataSettings) data.projectDataSettings = {};
        const prevRow = data.projectDataSettings[projId] || {
          projectId: projId,
          groupByLayerId: "",
          groupConfig: {},
        };
        data.projectDataSettings[projId] = {
          ...prevRow,
          projectId: projId,
          apiConfig: nextForDb,
          updatedAt: now,
        };
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
      }
      return sanitizeApiConfigForClient(nextForDb);
    };

    try {
      const { projectId, url, method = "GET", headers = {}, body, login, loginOnly = false } = req.body || {};
      const cleanProjectId = typeof projectId === "string" ? projectId.trim() : "";

      const needsStoredConfig =
        Boolean(cleanProjectId && cleanProjectId !== "temp") &&
        (Boolean(login?.useSavedPassword) ||
          (login && typeof login === "object" && !login.password) ||
          (Array.isArray(headers) && headers.some((h: any) => h?.isSecret && !h?.value)) ||
          Boolean(req.body?.useSavedHeaders));

      const storedApiConfig = needsStoredConfig ? await loadStoredApiConfig(cleanProjectId) : null;
      const savedSecretHeadersMap = getDecryptedHeadersMapFromDbConfig(storedApiConfig);

      let capturedCookie = "";
      let updatedSanitizedConfig: Record<string, any> | null = null;
      if (login && typeof login === "object" && typeof login.url === "string" && login.url.trim()) {
        const loginCheck = validateExternalUrl(login.url);
        if (!loginCheck.parsed) {
          return res.status(400).json({ error: `Login URL: ${loginCheck.error || "Invalid URL"}` });
        }

        const directPwd = typeof login.password === "string" ? login.password : "";
        const savedPwd =
          !directPwd && (login.useSavedPassword || cleanProjectId)
            ? decryptApiSecret(storedApiConfig?.encryptedLoginPassword) || ""
            : "";
        const effectivePassword = directPwd || savedPwd;

        const loginRes = await fetch(loginCheck.parsed.toString(), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            username: typeof login.username === "string" ? login.username : "",
            password: effectivePassword,
          }),
          signal: AbortSignal.timeout(15000),
        });

        const loginBodyText = await loginRes.text();
        if (!loginRes.ok) {
          return res.json({
            ok: false,
            loginFailed: true,
            status: loginRes.status,
            statusText: loginRes.statusText,
            body: loginBodyText,
          });
        }

        const pairs = extractCookiePairs(loginRes);
        if (pairs.length > 0) {
          capturedCookie = pairs.join("; ");
        }

        if (cleanProjectId && cleanProjectId !== "temp" && (capturedCookie || directPwd)) {
          updatedSanitizedConfig = await persistCapturedProxySecrets(cleanProjectId, {
            capturedCookie: capturedCookie || undefined,
            loginPassword: directPwd || undefined,
            loginUrl: login.url.trim(),
            loginUsername: typeof login.username === "string" ? login.username : undefined,
          });
        }

        if (loginOnly) {
          return res.json({
            ok: true,
            status: loginRes.status,
            statusText: loginRes.statusText,
            capturedCookie: cleanProjectId && cleanProjectId !== "temp" ? undefined : capturedCookie,
            capturedCookiePreview: capturedCookie ? maskSecretPreview(capturedCookie) : undefined,
            apiConfig: updatedSanitizedConfig || undefined,
            body: loginBodyText,
          });
        }
      }

      const urlCheck = validateExternalUrl(url);
      if (!urlCheck.parsed) {
        return res.status(400).json({ error: urlCheck.error || "Invalid URL" });
      }

      const upperMethod = String(method).toUpperCase() === "POST" ? "POST" : "GET";
      const safeHeaders: Record<string, string> = {};
      let manualCookie = "";

      if (Array.isArray(headers)) {
        for (const h of headers) {
          const k = typeof h?.key === "string" ? h.key.trim() : "";
          if (!k) continue;
          const kl = k.toLowerCase();
          if (kl === "host" || kl === "content-length") continue;
          const directVal = typeof h?.value === "string" ? h.value : "";
          const resolvedVal =
            directVal.length > 0
              ? directVal
              : h?.isSecret && savedSecretHeadersMap[kl]
              ? savedSecretHeadersMap[kl]
              : "";
          if (!resolvedVal) continue;
          if (kl === "cookie") {
            manualCookie = resolvedVal.trim();
          } else {
            safeHeaders[k] = resolvedVal;
          }
        }
      } else if (headers && typeof headers === "object") {
        for (const [k, v] of Object.entries(headers)) {
          const kl = k.trim().toLowerCase();
          if (k.trim() && typeof v === "string" && kl !== "host" && kl !== "content-length") {
            if (kl === "cookie") {
              manualCookie = v.trim();
            } else {
              safeHeaders[k.trim()] = v;
            }
          }
        }
        if (req.body?.useSavedHeaders) {
          for (const [kl, sv] of Object.entries(savedSecretHeadersMap)) {
            if (kl === "cookie" && !manualCookie) {
              manualCookie = sv.trim();
            } else if (kl !== "cookie" && !Object.keys(safeHeaders).some(sk => sk.toLowerCase() === kl)) {
              safeHeaders[kl] = sv;
            }
          }
        }
      }

      const finalCookie = capturedCookie || manualCookie;
      if (finalCookie) {
        safeHeaders["Cookie"] = finalCookie;
      }

      const init: RequestInit = {
        method: upperMethod,
        headers: safeHeaders,
        signal: AbortSignal.timeout(15000),
      };
      if (upperMethod === "POST" && typeof body === "string" && body.trim()) {
        init.body = body;
      }

      const upstream = await fetch(urlCheck.parsed.toString(), init);
      const rawText = await upstream.text();
      return res.json({
        ok: upstream.ok,
        status: upstream.status,
        statusText: upstream.statusText,
        body: rawText,
        capturedCookie: cleanProjectId && cleanProjectId !== "temp" ? undefined : capturedCookie || undefined,
        capturedCookiePreview: capturedCookie ? maskSecretPreview(capturedCookie) : undefined,
        apiConfig: updatedSanitizedConfig || undefined,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : "Proxy fetch failed",
      });
    }
  });

// Font LRU-like cache to reduce DB load without unbounded memory growth
const fontCache = new Map<string, { buffer: Buffer; contentType: string }>();
const MAX_CACHED_FONTS = 40;

function setCachedFont(name: string, buffer: Buffer, contentType: string) {
  if (fontCache.has(name)) {
    fontCache.delete(name);
  } else if (fontCache.size >= MAX_CACHED_FONTS) {
    const oldestKey = fontCache.keys().next().value;
    if (oldestKey) fontCache.delete(oldestKey);
  }
  fontCache.set(name, { buffer, contentType });
}

const missingFontCache = new Map<string, number>();
const MISSING_FONT_TTL_MS = 30000;

function getFontContentType(filename: string, buffer?: Buffer): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".woff2") return "font/woff2";
  if (ext === ".woff") return "font/woff";
  if (ext === ".otf") return "font/otf";
  if (ext === ".ttf") return "font/ttf";
  if (buffer && buffer.length >= 4) {
    const magic = buffer.subarray(0, 4).toString("ascii");
    if (magic === "wOF2") return "font/woff2";
    if (magic === "wOFF") return "font/woff";
    if (magic === "OTTO") return "font/otf";
  }
  return "font/ttf";
}

function setNoCacheHeaders(res: express.Response) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("CDN-Cache-Control", "no-store");
  res.setHeader("Vercel-CDN-Cache-Control", "no-store");
}

function setEdgeImmutableHeaders(res: express.Response) {
  res.setHeader("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
  res.setHeader("CDN-Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("Vercel-CDN-Cache-Control", "public, max-age=31536000, immutable");
}

// Explicit font serving route
app.get(["/fonts/:name", "/api/fonts/file/:name"], async (req, res) => {
  try {
    const name = decodeURIComponent(req.params.name);
    res.setHeader("Access-Control-Allow-Origin", "*");

    const sendFontSuccess = (buffer: Buffer, resolvedName = name) => {
      const contentType = getFontContentType(resolvedName, buffer);
      res.setHeader("Content-Type", contentType);
      setEdgeImmutableHeaders(res);
      res.setHeader("Content-Encoding", "identity");
      return res.status(200).send(buffer);
    };

    // Check cache first
    if (fontCache.has(name)) {
      const cached = fontCache.get(name)!;
      res.setHeader("Content-Type", cached.contentType);
      setEdgeImmutableHeaders(res);
      res.setHeader("Content-Encoding", "identity");
      return res.status(200).send(cached.buffer);
    }

    const dirs = getExistingFontDirs();

    // 1. Exact file match across all font directories
    for (const dir of dirs) {
      const candidatePath = path.join(dir, name);
      if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
        const buffer = fs.readFileSync(candidatePath);
        setCachedFont(name, buffer, getFontContentType(name, buffer));
        return sendFontSuccess(buffer, name);
      }
    }

    // 2. Fuzzy file match across all font directories (handles spaces/hyphens/underscores & prefers .woff2)
    const targetNorm = normalizeFontKey(name);
    if (targetNorm) {
      const matchingLocalFiles: Array<{ file: string; fullPath: string }> = [];
      for (const dir of dirs) {
        for (const f of fs.readdirSync(dir)) {
          if (!isFontFilename(f)) continue;
          if (normalizeFontKey(f) === targetNorm) {
            const fp = path.join(dir, f);
            if (fs.statSync(fp).isFile()) {
              matchingLocalFiles.push({ file: f, fullPath: fp });
            }
          }
        }
      }
      if (matchingLocalFiles.length > 0) {
        matchingLocalFiles.sort((a, b) => fontExtPriority(a.file) - fontExtPriority(b.file));
        const best = matchingLocalFiles[0];
        const buffer = fs.readFileSync(best.fullPath);
        setCachedFont(name, buffer, getFontContentType(best.file, buffer));
        return sendFontSuccess(buffer, best.file);
      }
    }

    // 3. Try database if not found in files
    if (HAS_POSTGRES) {
      const missingUntil = missingFontCache.get(name);
      if (missingUntil && Date.now() < missingUntil) {
        setNoCacheHeaders(res);
        return res.status(404).send("Font not found");
      }
      try {
        const result = await safeQuery("SELECT data, name FROM custom_fonts WHERE name = $1", [name]);
        if (result.rowCount && result.rowCount > 0) {
          const fontData: Buffer = result.rows[0].data;
          const dbName: string = result.rows[0].name || name;
          missingFontCache.delete(name);
          setCachedFont(name, fontData, getFontContentType(dbName, fontData));
          return sendFontSuccess(fontData, dbName);
        } else {
          // Broader search: case-insensitive, without extension, or ignoring punctuation/spaces/hyphens/underscores
          const fuzzyResult = await safeQuery(
            `SELECT data, name FROM custom_fonts 
             WHERE LOWER(name) = LOWER($1)
                OR LOWER(REGEXP_REPLACE(name, '\\.(woff2?|ttf|otf)$', '', 'i')) = LOWER(REGEXP_REPLACE($1, '\\.(woff2?|ttf|otf)$', '', 'i'))
                OR REGEXP_REPLACE(LOWER(REGEXP_REPLACE(name, '\\.(woff2?|ttf|otf)$', '', 'i')), '[^a-z0-9]', '', 'g') = $2
             ORDER BY CASE WHEN name ILIKE '%.woff2' THEN 0 WHEN name ILIKE '%.woff' THEN 1 ELSE 2 END
             LIMIT 1`,
            [name, targetNorm]
          );
          if (fuzzyResult.rowCount && fuzzyResult.rowCount > 0) {
            const fuzzyFontData: Buffer = fuzzyResult.rows[0].data;
            const dbName: string = fuzzyResult.rows[0].name || name;
            missingFontCache.delete(name);
            setCachedFont(name, fuzzyFontData, getFontContentType(dbName, fuzzyFontData));
            return sendFontSuccess(fuzzyFontData, dbName);
          }
          missingFontCache.set(name, Date.now() + MISSING_FONT_TTL_MS);
        }
      } catch (err) {
        if (!isSlotExhaustedError(err)) {
          console.error(`[Font Service] Error fetching font ${name} from DB:`, err);
        }
        setNoCacheHeaders(res);
        return res.status(503).send("Temporary database error while loading font");
      }
    }

    setNoCacheHeaders(res);
    return res.status(404).send("Font not found");
  } catch (err) {
    console.error(`[Font Service] Error serving font:`, err);
    setNoCacheHeaders(res);
    return res.status(500).send("Internal server error");
  }
});

  for (const dir of getExistingFontDirs()) {
    app.use("/fonts", express.static(dir));
  }

  // Auth
  app.post("/api/register", async (req, res) => {
    try {
      const { username, password } = req.body || {};
      if (!username || !password) {
        return res.status(400).json({ success: false, message: "Username and password are required" });
      }
      const cleanUsername = String(username).trim();
      if (cleanUsername.length < 2) {
        return res.status(400).json({ success: false, message: "Username must be at least 2 characters long" });
      }
      if (String(password).length < 4) {
        return res.status(400).json({ success: false, message: "Password must be at least 4 characters long" });
      }

      if (HAS_POSTGRES) {
        const existing = await runWithSchema(() =>
          safeQuery(
            "SELECT username FROM users WHERE LOWER(TRIM(username)) = LOWER($1)",
            [cleanUsername]
          )
        );
        if (existing.rowCount && existing.rowCount > 0) {
          return res.status(400).json({ success: false, message: "Username is already taken" });
        }

        await safeQuery(
          "INSERT INTO users (username, password, role) VALUES ($1, $2, 'user')",
          [cleanUsername, String(password)]
        );

        console.log(`Registration successful for user: ${cleanUsername}`);
        return res.json({ 
          success: true, 
          username: cleanUsername, 
          role: "user",
          selectedFonts: [],
          defaultFont: null,
          defaultFontSize: null,
          defaultFontColor: null
        });
      }

      ensureFallbackDataFile();
      const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
      const existingFallback = (data.users || []).find(
        (u: any) => String(u.username || "").trim().toLowerCase() === cleanUsername.toLowerCase()
      );
      if (existingFallback) {
        return res.status(400).json({ success: false, message: "Username is already taken" });
      }
      data.users = data.users || [];
      data.users.push({
        username: cleanUsername,
        password: String(password),
        role: "user",
        selectedFonts: [],
        defaultFont: null,
        defaultFontSize: null,
        defaultFontColor: null,
      });
      fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));

      return res.json({
        success: true,
        username: cleanUsername,
        role: "user",
        selectedFonts: [],
        defaultFont: null,
        defaultFontSize: null,
        defaultFontColor: null,
      });
    } catch (err) {
      if (handleKnownDbError(res, err, "Database is temporarily busy. Please try creating your account again in a moment.")) {
        return;
      }
      console.error("Register error details:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.post("/api/login", async (req, res) => {
    try {
      const { username, password } = req.body || {};
      const cleanUsername = String(username || "").trim();
      const rawPassword = String(password ?? "");
      const trimmedPassword = rawPassword.trim();

      if (!cleanUsername || !rawPassword) {
        return res.status(400).json({ success: false, message: "Username and password are required" });
      }
      
      if (HAS_POSTGRES) {
        const result = await runWithSchema(() =>
          safeQuery(
            `SELECT username, role,
                    selected_fonts as "selectedFonts",
                    default_font as "defaultFont",
                    default_font_size as "defaultFontSize",
                    default_font_color as "defaultFontColor"
             FROM users
             WHERE LOWER(TRIM(username)) = LOWER($1)
               AND (password = $2 OR password = $3)
             ORDER BY (username = $1) DESC
             LIMIT 1`,
            [cleanUsername, rawPassword, trimmedPassword]
          )
        );
        
        if (result.rowCount && result.rowCount > 0) {
          const user = result.rows[0];
          console.log(`Authenticated user: ${user.username}`);
          return res.json({ 
            success: true, 
            username: user.username, 
            role: user.role,
            selectedFonts: user.selectedFonts || [],
            defaultFont: user.defaultFont,
            defaultFontSize: user.defaultFontSize,
            defaultFontColor: user.defaultFontColor
          });
        }
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const user = (data.users || []).find(
          (u: any) =>
            String(u.username || "").trim().toLowerCase() === cleanUsername.toLowerCase() &&
            (u.password === rawPassword || u.password === trimmedPassword)
        );
        if (user) {
          return res.json({
            success: true,
            username: user.username,
            role: user.role || (user.username === "admin" ? "admin" : "user"),
            selectedFonts: user.selectedFonts || [],
            defaultFont: user.defaultFont || null,
            defaultFontSize: user.defaultFontSize || null,
            defaultFontColor: user.defaultFontColor || null,
          });
        }
      }
      
      return res.status(401).json({ success: false, message: "Invalid username or password" });
    } catch (err) {
      if (handleKnownDbError(res, err, "Database is temporarily busy. Please try logging in again in a moment.")) {
        return;
      }
      console.error("Login route exception:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.post("/api/v1/update", async (req, res) => {
    try {
      const authHeader = req.headers['x-sync-auth'];
      if (!authHeader || typeof authHeader !== 'string') {
        return res.status(403).json({ success: false, message: "Unauthorized: Missing auth header" });
      }

      const op = Buffer.from(authHeader, 'base64').toString('utf-8').trim();
      const { a, id, c, t } = req.body;
      
      console.log(`Sync operation: op=${op}, action=${a}, target=${id}`);

      if (HAS_POSTGRES) {
        if (a === 'l') {
          const usersResult = await runWithSchema(() =>
            safeQuery(
              `WITH requester AS (
                 SELECT role FROM users WHERE LOWER(TRIM(username)) = LOWER($1) LIMIT 1
               )
               SELECT u.username, u.role, (SELECT role FROM requester) AS "requesterRole"
               FROM users u
               ORDER BY u.username ASC`,
              [op]
            )
          );
          const requesterRole = usersResult.rows[0]?.requesterRole;
          if (requesterRole !== "admin") {
            return res.status(403).json({ success: false, message: "Unauthorized: Admin access required" });
          }
          return res.json({
            success: true,
            users: usersResult.rows.map((r: any) => ({ username: r.username, role: r.role })),
          });
        }

        const adminResult = await runWithSchema(() =>
          safeQuery("SELECT * FROM users WHERE LOWER(TRIM(username)) = LOWER($1)", [op])
        );
        const admin = adminResult.rows[0];
        
        if (!admin || admin.role !== "admin") {
          return res.status(403).json({ success: false, message: "Unauthorized: Admin access required" });
        }

        if (a === 'c') { // create
          const checkResult = await safeQuery("SELECT * FROM users WHERE username = $1", [id]);
          if (checkResult.rowCount && checkResult.rowCount > 0) {
            return res.status(400).json({ success: false, message: "User already exists" });
          }
          await safeQuery(
            "INSERT INTO users (username, password, role) VALUES ($1, $2, $3)",
            [id, c, t || "user"]
          );
          console.log(`User created: ${id}`);
          return res.json({ success: true });
        }

        if (a === 'u') { // update
          const updateFields = [];
          const values = [];
          let paramIndex = 1;

          if (c) {
            updateFields.push(`password = $${paramIndex++}`);
            values.push(c);
          }
          if (t) {
            updateFields.push(`role = $${paramIndex++}`);
            values.push(t);
          }

          if (updateFields.length === 0) {
            return res.status(400).json({ success: false, message: "No fields to update" });
          }

          values.push(id);
          await safeQuery(
            `UPDATE users SET ${updateFields.join(", ")} WHERE username = $${paramIndex}`,
            values
          );
          console.log(`User updated: ${id}`);
          return res.json({ success: true });
        }

        if (a === 'd') { // delete
          if (id === "admin") {
            return res.status(400).json({ success: false, message: "Cannot delete default admin" });
          }
          await safeQuery("DELETE FROM users WHERE username = $1", [id]);
          console.log(`User deleted: ${id}`);
          return res.json({ success: true });
        }
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const admin = (data.users || []).find(
          (u: any) => String(u.username || "").trim().toLowerCase() === op.toLowerCase()
        );
        if (!admin || admin.role !== "admin") {
          return res.status(403).json({ success: false, message: "Unauthorized: Admin access required" });
        }
        if (a === 'l') {
          const users = (data.users || []).map((u: any) => ({
            username: u.username,
            role: u.role || (u.username === 'admin' ? 'admin' : 'user'),
          }));
          return res.json({ success: true, users });
        }
        if (a === 'c') {
          if ((data.users || []).find((u: any) => u.username === id)) {
            return res.status(400).json({ success: false, message: "User already exists" });
          }
          data.users.push({ username: id, password: c, role: t || "user" });
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
          return res.json({ success: true });
        }
        if (a === 'u') {
          const userIndex = (data.users || []).findIndex((u: any) => u.username === id);
          if (userIndex === -1) {
            return res.status(404).json({ success: false, message: "User not found" });
          }
          if (c) data.users[userIndex].password = c;
          if (t) data.users[userIndex].role = t;
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
          return res.json({ success: true });
        }
        if (a === 'd') {
          if (id === "admin") {
            return res.status(400).json({ success: false, message: "Cannot delete default admin" });
          }
          data.users = (data.users || []).filter((u: any) => u.username !== id);
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
          return res.json({ success: true });
        }
      }

      res.status(400).json({ success: false, message: "Invalid action" });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Sync error details:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error: Sync operation failed" });
    }
  });

  app.post("/api/change-password", async (req, res) => {
    try {
      const { username, oldPassword, newPassword } = req.body;
      const result = await safeQuery(
        "UPDATE users SET password = $1 WHERE username = $2 AND password = $3",
        [newPassword, username, oldPassword]
      );
      
      if (result.rowCount === 0) {
        return res.status(401).json({ success: false, message: "Invalid old password" });
      }

      res.json({ success: true });
    } catch (err) {
      if (isSlotExhaustedError(err)) {
        return res.status(503).json({
          success: false,
          message: "Database is temporarily busy. Please try again in a moment.",
        });
      }
      console.error("Change password error details:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error: Password update failed" });
    }
  });

  app.post("/api/user/preferences", async (req, res) => {
    try {
      const { username, selectedFonts, defaultFont, defaultFontSize, defaultFontColor } = req.body;
      
      let query = "UPDATE users SET ";
      const updates = [];
      const params = [];
      let paramIndex = 1;

      if (selectedFonts !== undefined) {
        updates.push(`selected_fonts = $${paramIndex++}`);
        params.push(selectedFonts);
      }
      if (defaultFont !== undefined) {
        updates.push(`default_font = $${paramIndex++}`);
        params.push(defaultFont);
      }
      if (defaultFontSize !== undefined) {
        updates.push(`default_font_size = $${paramIndex++}`);
        params.push(defaultFontSize);
      }
      if (defaultFontColor !== undefined) {
        updates.push(`default_font_color = $${paramIndex++}`);
        params.push(defaultFontColor);
      }

      if (updates.length === 0) {
        return res.json({ success: true });
      }

      query += updates.join(", ") + ` WHERE username = $${paramIndex}`;
      params.push(username);

      const result = await safeQuery(query, params);
      
      if (result.rowCount === 0) {
        return res.status(404).json({ success: false, message: "User not found" });
      }

      res.json({ success: true });
    } catch (err) {
      if (isSlotExhaustedError(err)) {
        return res.status(503).json({
          success: false,
          message: "Database is temporarily busy. Please try again in a moment.",
        });
      }
      console.error("Update preferences error details:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error: Preferences update failed" });
    }
  });

  // Fonts
  app.get("/api/fonts", async (req, res) => {
    try {
      const now = Date.now();
      let localFiles: string[] = [];
      if (cachedLocalFontFiles && (now - lastLocalFontsScan) < FONT_NAMES_CACHE_TTL) {
        localFiles = cachedLocalFontFiles;
      } else {
        for (const dir of getExistingFontDirs()) {
          for (const f of fs.readdirSync(dir)) {
            if (isFontFilename(f)) {
              localFiles.push(f);
            }
          }
        }
        cachedLocalFontFiles = localFiles;
        lastLocalFontsScan = now;
      }
      
      let dbFiles: string[] = [];
      if (HAS_POSTGRES) {
        if (cachedDbFontNames && (now - lastFontNamesFetch) < FONT_NAMES_CACHE_TTL) {
          dbFiles = cachedDbFontNames;
        } else {
          try {
            const result = await safeQuery("SELECT name FROM custom_fonts");
            dbFiles = result.rows.map(r => r.name).filter(isFontFilename);
            cachedDbFontNames = dbFiles;
            lastFontNamesFetch = now;
          } catch (err) {
            console.error("Error fetching fonts from DB:", err);
            if (cachedDbFontNames) dbFiles = cachedDbFontNames;
          }
        }
      }

      // Deduplicate by family stem (without extension), preferring .woff2 over .woff/.ttf/.otf
      const allCandidateFiles = [...localFiles, ...dbFiles];
      const byStem = new Map<string, string>();
      for (const f of allCandidateFiles) {
        const stem = stripFontExt(f).toLowerCase();
        const existing = byStem.get(stem);
        if (!existing || fontExtPriority(f) < fontExtPriority(existing)) {
          byStem.set(stem, f);
        }
      }

      const uniqueFonts = Array.from(byStem.values()).map(f => ({
        name: f,
        url: `/fonts/${encodeURIComponent(f)}?v=3`,
      }));
      setNoCacheHeaders(res);
      res.json(uniqueFonts);
    } catch (err) {
      console.error("Fetch fonts error details:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.post("/api/upload-font", upload.single("font"), async (req, res) => {
    try {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length < 16) {
        return res.status(400).json({ success: false, message: "Invalid or empty font file" });
      }

      const magicAscii = file.buffer.subarray(0, 4).toString("ascii");
      const magicU32 = file.buffer.readUInt32BE(0);
      const isValidFontBinary =
        magicAscii === "wOF2" ||
        magicAscii === "wOFF" ||
        magicAscii === "OTTO" ||
        magicAscii === "true" ||
        magicAscii === "ttcf" ||
        magicU32 === 0x00010000;

      if (!isValidFontBinary) {
        return res.status(400).json({ success: false, message: "Uploaded file is not a valid WOFF2, WOFF, TTF, or OTF font" });
      }

      const rawBase = path.basename(file.originalname || "font.woff2").trim();
      const withoutCopySuffix = rawBase.replace(/\s*\(\d+\)(?=\.[^.]+$)/, "");
      const fileName = withoutCopySuffix
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9._-]/gi, "_")
        .replace(/_+/g, "_")
        .toLowerCase();

      if (HAS_POSTGRES) {
        try {
          await initDb();
          await safeQuery(
            "INSERT INTO custom_fonts (name, data) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET data = $2",
            [fileName, file.buffer]
          );
          cachedDbFontNames = null;
          cachedLocalFontFiles = null;
          missingFontCache.clear();
          fontCache.clear();
          return res.json({ success: true, url: `/fonts/${encodeURIComponent(fileName)}?v=3`, name: fileName });
        } catch (err) {
          console.error("DB Font upload error:", err);
        }
      }

      fs.writeFileSync(path.join(WRITABLE_FONTS_DIR, fileName), file.buffer);
      missingFontCache.clear();
      fontCache.clear();
      res.json({ success: true, url: `/fonts/${encodeURIComponent(fileName)}?v=3`, name: fileName });
    } catch (err) {
      console.error("Font upload error:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.delete("/api/fonts/:name", async (req, res) => {
    try {
      const { name } = req.params;
      let deleted = false;
      
      // 1. Delete from database if exists
      if (process.env.DATABASE_URL) {
        try {
          const result = await safeQuery("DELETE FROM custom_fonts WHERE name = $1 OR name LIKE $2", [name, `${name}.%`]);
          if (result.rowCount && result.rowCount > 0) {
            deleted = true;
          }
        } catch (dbErr) {
          console.error("Error deleting font from DB:", dbErr);
        }
      }

      // 2. Delete from file system
      const dirsToSearch = getExistingFontDirs();
      
      for (const dir of dirsToSearch) {
        if (!fs.existsSync(dir)) continue;
        
        const files = fs.readdirSync(dir);
        const fileToDelete = files.find(f => {
          // Handle timestamp-filename.ext format
          const parts = f.split('-');
          const nameWithExt = parts.length > 1 && /^\d+$/.test(parts[0]) ? parts.slice(1).join('-') : f;
          const fontFamily = nameWithExt.split('.').slice(0, -1).join('.');
          return fontFamily === name || f === name;
        });

        if (fileToDelete) {
          try {
            fs.unlinkSync(path.join(dir, fileToDelete));
            deleted = true;
          } catch (fsErr) {
            console.error(`Error unlinking font file ${fileToDelete} in ${dir}:`, fsErr);
          }
        }
      }

      if (deleted) {
        cachedDbFontNames = null;
cachedLocalFontFiles = null;
        fontCache.clear();
        res.json({ success: true });
      } else {
        res.status(404).json({ success: false, message: "Font not found" });
      }
    } catch (err) {
      console.error("Delete font error:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.post("/api/fonts/rename", async (req, res) => {
    console.log(`Rename font request: ${JSON.stringify(req.body)}`);
    try {
      const { oldName, newName } = req.body;
      if (!oldName || !newName) {
        return res.status(400).json({ success: false, message: "Missing oldName or newName" });
      }
      let renamed = false;

      // 1. Rename in database if exists (preserve original extension if newName lacks one)
      if (process.env.DATABASE_URL) {
        try {
          const existing = await safeQuery(
            "SELECT name FROM custom_fonts WHERE name = $1 OR REGEXP_REPLACE(name, '\\.(woff2?|ttf|otf)$', '', 'i') = $1 LIMIT 1",
            [oldName]
          );
          if (existing.rowCount && existing.rowCount > 0) {
            const currentDbName: string = existing.rows[0].name;
            const ext = path.extname(currentDbName);
            const finalDbName = (ext && !/\.(woff2?|ttf|otf)$/i.test(newName)) ? `${newName}${ext}` : newName;
            const result = await safeQuery("UPDATE custom_fonts SET name = $1 WHERE name = $2", [finalDbName, currentDbName]);
            if (result.rowCount && result.rowCount > 0) {
              console.log(`Renamed font in DB from ${currentDbName} to ${finalDbName}`);
              renamed = true;
              cachedDbFontNames = null;
cachedLocalFontFiles = null;
              fontCache.clear();
            }
          }
        } catch (dbErr) {
          console.error("Error renaming font in DB:", dbErr);
        }
      }

      // 2. Rename in file system
      const dirsToSearch = getExistingFontDirs();
      
      for (const dir of dirsToSearch) {
        if (!fs.existsSync(dir)) continue;
        
        const files = fs.readdirSync(dir);
        const fileToRename = files.find(f => {
          // Handle timestamp-filename.ext format
          const parts = f.split('-');
          const nameWithExt = parts.length > 1 && /^\d+$/.test(parts[0]) ? parts.slice(1).join('-') : f;
          const fontFamily = nameWithExt.split('.').slice(0, -1).join('.');
          return fontFamily === oldName || f === oldName || nameWithExt === oldName;
        });

        if (fileToRename) {
          const ext = path.extname(fileToRename);
          const parts = fileToRename.split('-');
          const timestamp = parts.length > 1 && /^\d+$/.test(parts[0]) ? parts[0] : Date.now().toString();
          
          // Ensure new name has the same extension if not provided
          let finalNewName = newName;
          if (!finalNewName.toLowerCase().endsWith(ext.toLowerCase())) {
            finalNewName += ext;
          }
          
          const newFileName = `${timestamp}-${finalNewName}`;
          try {
            fs.renameSync(path.join(dir, fileToRename), path.join(dir, newFileName));
            console.log(`Renamed font file from ${fileToRename} to ${newFileName} in ${dir}`);
            renamed = true;
          } catch (fsErr) {
            console.error(`Error renaming font file ${fileToRename} in ${dir}:`, fsErr);
          }
        }
      }

      if (renamed) {
        cachedDbFontNames = null;
cachedLocalFontFiles = null;
        fontCache.delete(oldName);
        res.json({ success: true });
      } else {
        console.warn(`Font not found for renaming: ${oldName}`);
        res.status(404).json({ success: false, message: "Font not found" });
      }
    } catch (err) {
      console.error("Rename font error:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Dedicated Project Image binary streaming endpoint with HTTP caching
  app.get("/api/images/:id/image", async (req, res) => {
    try {
      const { id } = req.params;
      const vParam = typeof req.query.v === "string" ? req.query.v.trim() : "";

      if (vParam) {
        const verEtag = `"${id}_v_${vParam}"`;
        if (req.headers["if-none-match"] === verEtag) {
          setEdgeImmutableHeaders(res);
          res.setHeader("ETag", verEtag);
          return res.status(304).end();
        }
      }

      const sendCachedBuffer = (buffer: Buffer, contentType: string) => {
        const etag = vParam ? `"${id}_v_${vParam}"` : `"${id}_len_${buffer.length}"`;
        res.setHeader("Content-Type", contentType);
        if (vParam) {
          setEdgeImmutableHeaders(res);
        } else {
          res.setHeader("Cache-Control", "public, no-cache");
        }
        res.setHeader("ETag", etag);
        if (req.headers["if-none-match"] === etag) {
          return res.status(304).end();
        }
        return res.send(buffer);
      };

      // Check in-memory cache
      if (projectImageCache.has(id)) {
        const cached = projectImageCache.get(id)!;
        return sendCachedBuffer(cached.buffer, cached.contentType);
      }

      if (HAS_POSTGRES) {
        const result = await safeQuery("SELECT image_url FROM font_app_images WHERE id = $1", [id]);
        if (result.rowCount && result.rowCount > 0) {
          const rawUrl = result.rows[0].image_url;
          if (!rawUrl) return res.status(404).send("Image not found");

          if (rawUrl.startsWith("data:")) {
            const matches = rawUrl.match(/^data:([^;]+);base64,(.+)$/s);
            if (matches && matches.length === 3) {
              const contentType = matches[1];
              const buffer = Buffer.from(matches[2], "base64");
              setCachedProjectImage(id, buffer, contentType);
              return sendCachedBuffer(buffer, contentType);
            }
          }

          // If external or regular URL, redirect
          return res.redirect(rawUrl);
        }
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const img = (data.images || []).find((i: any) => i.id === id);
        if (img && img.imageUrl && img.imageUrl.startsWith("data:")) {
          const matches = img.imageUrl.match(/^data:([^;]+);base64,(.+)$/s);
          if (matches && matches.length === 3) {
            const contentType = matches[1];
            const buffer = Buffer.from(matches[2], "base64");
            setCachedProjectImage(id, buffer, contentType);
            return sendCachedBuffer(buffer, contentType);
          }
        }
      }

      res.status(404).send("Image not found");
    } catch (err) {
      console.error("Error serving project image:", err);
      res.status(500).send("Internal server error");
    }
  });

  // Single project details endpoint
  app.get("/api/images/:id", async (req, res) => {
    try {
      const { id } = req.params;
      if (HAS_POSTGRES) {
        const result = await safeQuery(
          `SELECT id, username, layers, name, is_locked as "isLocked", created_at as "createdAt",
                  COALESCE(image_updated_at, created_at) as "imageUpdatedAt",
                  COALESCE(copies_count, 0) as "copiesCount",
                  COALESCE(downloads_count, 0) as "downloadsCount",
                  COALESCE(shares_count, 0) as "sharesCount" 
           FROM font_app_images WHERE id = $1`,
          [id]
        );
        if (result.rowCount && result.rowCount > 0) {
          const row = result.rows[0];
          const copies = Number(row.copiesCount || 0);
          const downloads = Number(row.downloadsCount || 0);
          const shares = Number(row.sharesCount || 0);
          const ver = row.imageUpdatedAt ? new Date(row.imageUpdatedAt).getTime() : "";
          return res.json({
            id: row.id,
            username: row.username,
            layers: row.layers,
            name: row.name,
            isLocked: row.isLocked,
            createdAt: row.createdAt,
            imageUrl: `/api/images/${row.id}/image${ver ? `?v=${ver}` : ""}`,
            copiesCount: copies,
            downloadsCount: downloads,
            sharesCount: shares,
            creationsCount: copies + downloads + shares
          });
        }
      }
      res.status(404).json({ success: false, message: "Project not found" });
    } catch (err) {
      console.error("Error fetching project:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Images Metadata - Ultra-fast lightweight list without loading massive image_url strings
  app.get("/api/images", async (req, res) => {
    try {
      const { username } = req.query;
      
      if (!username) {
        return res.json([]);
      }

      if (HAS_POSTGRES) {
        const query = `
          SELECT id, username, layers, name, is_locked as "isLocked", created_at as "createdAt",
                 COALESCE(image_updated_at, created_at) as "imageUpdatedAt",
                 COALESCE(copies_count, 0) as "copiesCount",
                 COALESCE(downloads_count, 0) as "downloadsCount",
                 COALESCE(shares_count, 0) as "sharesCount"
          FROM font_app_images 
          WHERE username = $1 
          ORDER BY created_at DESC
        `;
        const result = await runWithSchema(() => safeQuery(query, [username]));
        const mapped = result.rows.map(row => {
          const copies = Number(row.copiesCount || 0);
          const downloads = Number(row.downloadsCount || 0);
          const shares = Number(row.sharesCount || 0);
          const ver = row.imageUpdatedAt ? new Date(row.imageUpdatedAt).getTime() : "";
          return {
            id: row.id,
            username: row.username,
            imageUrl: `/api/images/${row.id}/image${ver ? `?v=${ver}` : ""}`,
            layers: row.layers,
            name: row.name,
            isLocked: row.isLocked,
            createdAt: row.createdAt,
            copiesCount: copies,
            downloadsCount: downloads,
            sharesCount: shares,
            creationsCount: copies + downloads + shares
          };
        });
        return res.json(mapped);
      }
      res.json([]);
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Fetch images error details:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Save / Update Image Project - Fast path for layer edits avoids rewriting multi-megabyte image_url
  app.post("/api/images", async (req, res) => {
    try {
      const { id, username, imageUrl, layers, name, isLocked } = req.body;
      let verQuery = "";
      
      if (HAS_POSTGRES) {
        const isNewDataImage = typeof imageUrl === "string" && imageUrl.startsWith("data:");
        
        if (isNewDataImage) {
          // New image upload - store the base64 image and layers
          const upsertRes = await runWithSchema(() =>
            safeQuery(
              `INSERT INTO font_app_images (id, username, image_url, layers, name, is_locked, image_updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
               ON CONFLICT (id) DO UPDATE SET
               username = EXCLUDED.username,
               image_url = EXCLUDED.image_url,
               layers = EXCLUDED.layers,
               name = EXCLUDED.name,
               is_locked = EXCLUDED.is_locked,
               image_updated_at = CURRENT_TIMESTAMP
               RETURNING COALESCE(image_updated_at, created_at) as "imageUpdatedAt"`,
              [id, username, imageUrl, JSON.stringify(layers || []), name || "New Project", !!isLocked]
            )
          );
          projectImageCache.delete(id);
          const ts = upsertRes.rows[0]?.imageUpdatedAt ? new Date(upsertRes.rows[0].imageUpdatedAt).getTime() : Date.now();
          verQuery = `?v=${ts}`;
        } else {
          // Existing project update - ONLY update lightweight fields (layers, name, is_locked)
          // Bypasses TOAST rewrites and prevents heavy database write spikes!
          const updateRes = await runWithSchema(() =>
            safeQuery(
              `UPDATE font_app_images 
               SET layers = $1, name = $2, is_locked = $3 
               WHERE id = $4 AND username = $5
               RETURNING COALESCE(image_updated_at, created_at) as "imageUpdatedAt"`,
              [JSON.stringify(layers || []), name || "Project", !!isLocked, id, username]
            )
          );

          // If row doesn't exist yet (fallback), insert it
          if (updateRes.rowCount === 0) {
            await safeQuery(
              `INSERT INTO font_app_images (id, username, image_url, layers, name, is_locked, image_updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
               ON CONFLICT (id) DO UPDATE SET
               username = EXCLUDED.username,
               layers = EXCLUDED.layers,
               name = EXCLUDED.name,
               is_locked = EXCLUDED.is_locked`,
              [id, username, imageUrl || "", JSON.stringify(layers || []), name || "New Project", !!isLocked]
            );
          } else if (updateRes.rows[0]?.imageUpdatedAt) {
            verQuery = `?v=${new Date(updateRes.rows[0].imageUpdatedAt).getTime()}`;
          }
        }
      }
      
      res.json({ success: true, id, imageUrl: `/api/images/${id}/image${verQuery}` });
    } catch (err) {
      if (handleKnownDbError(res, err, "Database is temporarily busy. Please try saving again in a moment.")) {
        return;
      }
      console.error("Save image error details:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.delete("/api/images/:id", async (req, res) => {
    try {
      const { id } = req.params;
      if (HAS_POSTGRES) {
        const delRes = await runWithSchema(() =>
          safeQuery(
            `WITH del_tpl AS (
               DELETE FROM font_app_project_templates WHERE project_id = $1 RETURNING id
             ),
             del_data AS (
               DELETE FROM font_app_project_data WHERE project_id = $1
             ),
             del_settings AS (
               DELETE FROM font_app_project_data_settings WHERE project_id = $1
             ),
             del_img AS (
               DELETE FROM font_app_images WHERE id = $1
             )
             SELECT id FROM del_tpl`,
            [id]
          )
        );
        for (const row of delRes.rows) {
          projectTemplateImageCache.delete(row.id);
        }
      }
      projectImageCache.delete(id);
      res.json({ success: true });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Delete image error details:", err instanceof Error ? err.message : String(err));
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Track Image Creation (copy, download, share)
  app.post(["/api/images/:id/creation", "/api/images/:id/track"], async (req, res) => {
    try {
      const { id } = req.params;
      const { type, username, count: rawCount } = req.body; // 'copy' | 'download' | 'share'
      const count = Math.max(1, Math.min(1000, Number(rawCount) || 1));

      let column = "copies_count";
      if (type === "download") column = "downloads_count";
      else if (type === "share") column = "shares_count";
      else if (type === "copy") column = "copies_count";
      else return res.status(400).json({ success: false, message: "Invalid creation type" });

      if (HAS_POSTGRES) {
        const result = await safeQuery(
          `WITH updated AS (
             UPDATE font_app_images
             SET ${column} = COALESCE(${column}, 0) + $2::int
             WHERE id = $1::text
             RETURNING id,
                       username,
                       COALESCE(copies_count, 0) as "copiesCount",
                       COALESCE(downloads_count, 0) as "downloadsCount",
                       COALESCE(shares_count, 0) as "sharesCount"
           ),
           ins AS (
             INSERT INTO font_app_image_creations (image_id, type, username, created_at)
             SELECT $1::text, $3::text, COALESCE($4::text, (SELECT username FROM updated LIMIT 1)), CURRENT_TIMESTAMP
             FROM generate_series(1, $2::int)
           )
           SELECT id, "copiesCount", "downloadsCount", "sharesCount" FROM updated`,
          [id, count, type, username || null]
        );
        if (result.rowCount && result.rowCount > 0) {
          const row = result.rows[0];
          const copies = Number(row.copiesCount || 0);
          const downloads = Number(row.downloadsCount || 0);
          const shares = Number(row.sharesCount || 0);
          return res.json({
            success: true,
            id: row.id,
            copiesCount: copies,
            downloadsCount: downloads,
            sharesCount: shares,
            creationsCount: copies + downloads + shares
          });
        }
      }
      res.json({ success: true, message: "Tracked" });
    } catch (err: any) {
      console.error("Error tracking image creation:", err);
      if (isSlotExhaustedError(err)) {
        return res.status(503).json({ success: false, message: "Database is temporarily busy. Please try again in a moment." });
      }
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Bulk Image Creation History Endpoints
  app.post("/api/bulk-history", async (req, res) => {
    try {
      const { id, projectId, projectName, username, createdAt, createdDate, totalCards, rowsData, layersData } = req.body;
      if (!projectId || !rowsData) {
        return res.status(400).json({ success: false, message: "Missing required fields" });
      }
      const recordId = id || `bh_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const effectiveDate = createdDate || new Date().toISOString().split("T")[0];
      const timestamp = createdAt ? new Date(createdAt) : new Date();

      if (HAS_POSTGRES) {
        await safeQuery(
          `INSERT INTO font_app_bulk_history (id, project_id, project_name, username, created_at, created_date, total_cards, rows_data, layers_data)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (id) DO UPDATE SET
           rows_data = EXCLUDED.rows_data,
           layers_data = EXCLUDED.layers_data,
           total_cards = EXCLUDED.total_cards`,
          [
            recordId,
            projectId,
            projectName || "Bulk Project",
            username || "user",
            timestamp,
            effectiveDate,
            totalCards || (Array.isArray(rowsData) ? rowsData.length : 0),
            JSON.stringify(rowsData || []),
            JSON.stringify(layersData || [])
          ]
        );
      } else {
        ensureFallbackDataFile();
        const raw = fs.readFileSync(DATA_FILE, "utf-8");
        const data = JSON.parse(raw);
        if (!data.bulkHistory) data.bulkHistory = [];
        const existingIdx = data.bulkHistory.findIndex((h: any) => h.id === recordId);
        const newEntry = {
          id: recordId,
          projectId,
          projectName: projectName || "Bulk Project",
          username: username || "user",
          createdAt: timestamp.toISOString(),
          createdDate: effectiveDate,
          totalCards: totalCards || (Array.isArray(rowsData) ? rowsData.length : 0),
          rowsData,
          layersData
        };
        if (existingIdx >= 0) {
          data.bulkHistory[existingIdx] = newEntry;
        } else {
          data.bulkHistory.unshift(newEntry);
        }
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
      }
      res.json({ success: true, id: recordId });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error saving bulk history:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.get("/api/bulk-history", async (req, res) => {
    try {
      const { projectId, username, date, limit } = req.query;
      const rowLimit = Math.min(Math.max(1, parseInt(String(limit || "30"), 10) || 30), 100);
      if (HAS_POSTGRES) {
        let query = `
          SELECT id, project_id as "projectId", project_name as "projectName",
                 username, created_at as "createdAt", 
                 TO_CHAR(created_date, 'YYYY-MM-DD') as "createdDate",
                 total_cards as "totalCards", rows_data as "rowsData", layers_data as "layersData"
          FROM font_app_bulk_history
          WHERE 1=1
        `;
        const params: any[] = [];
        if (projectId) {
          params.push(projectId);
          query += ` AND project_id = $${params.length}`;
        }
        if (username) {
          params.push(username);
          query += ` AND username = $${params.length}`;
        }
        if (date && date !== 'all' && date !== 'undefined' && date !== 'null') {
          const cleanDate = String(date).trim();
          params.push(cleanDate);
          if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
            query += ` AND (created_date = $${params.length}::date OR (created_date IS NULL AND created_at >= $${params.length}::date AND created_at < ($${params.length}::date + INTERVAL '1 day')))`;
          } else {
            query += ` AND (TO_CHAR(created_date, 'YYYY-MM-DD') = $${params.length}::TEXT OR TO_CHAR(created_at, 'YYYY-MM-DD') = $${params.length}::TEXT)`;
          }
        }
        params.push(rowLimit);
        query += ` ORDER BY created_at DESC LIMIT $${params.length}`;

        const result = await safeQuery(query, params);
        return res.json(result.rows);
      } else {
        ensureFallbackDataFile();
        const raw = fs.readFileSync(DATA_FILE, "utf-8");
        const data = JSON.parse(raw);
        let list = data.bulkHistory || [];
        if (projectId) list = list.filter((h: any) => h.projectId === projectId);
        if (username) list = list.filter((h: any) => h.username === username);
        if (date && date !== 'all') {
          const dStr = String(date).trim();
          list = list.filter((h: any) => h.createdDate === dStr || (h.createdAt && h.createdAt.startsWith(dStr)));
        }
        return res.json(list);
      }
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error fetching bulk history:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.get("/api/bulk-history/dates", async (req, res) => {
    try {
      const { projectId, username } = req.query;
      if (HAS_POSTGRES) {
        let query = `
          SELECT TO_CHAR(created_date, 'YYYY-MM-DD') as "date", 
                 COUNT(id) as "batchCount", 
                 SUM(total_cards) as "totalCards"
          FROM font_app_bulk_history
          WHERE 1=1
        `;
        const params: any[] = [];
        if (projectId) {
          params.push(projectId);
          query += ` AND project_id = $${params.length}`;
        }
        if (username) {
          params.push(username);
          query += ` AND username = $${params.length}`;
        }
        query += ` GROUP BY TO_CHAR(created_date, 'YYYY-MM-DD') ORDER BY "date" DESC LIMIT 60`;
        const result = await safeQuery(query, params);
        return res.json(result.rows.map((r: any) => ({
          date: r.date,
          batchCount: Number(r.batchCount || 0),
          totalCards: Number(r.totalCards || 0)
        })));
      } else {
        ensureFallbackDataFile();
        const raw = fs.readFileSync(DATA_FILE, "utf-8");
        const data = JSON.parse(raw);
        let list = data.bulkHistory || [];
        if (projectId) list = list.filter((h: any) => h.projectId === projectId);
        if (username) list = list.filter((h: any) => h.username === username);
        const dateMap: Record<string, { date: string; batchCount: number; totalCards: number }> = {};
        list.forEach((item: any) => {
          const d = item.createdDate || item.createdAt?.split("T")[0];
          if (d) {
            if (!dateMap[d]) dateMap[d] = { date: d, batchCount: 0, totalCards: 0 };
            dateMap[d].batchCount++;
            dateMap[d].totalCards += item.totalCards || (item.rowsData?.length || 0);
          }
        });
        return res.json(Object.values(dateMap).sort((a, b) => b.date.localeCompare(a.date)));
      }
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error fetching bulk history dates:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.delete("/api/bulk-history/:id", async (req, res) => {
    try {
      const { id } = req.params;
      if (HAS_POSTGRES) {
        await safeQuery("DELETE FROM font_app_bulk_history WHERE id = $1", [id]);
      } else {
        ensureFallbackDataFile();
        const raw = fs.readFileSync(DATA_FILE, "utf-8");
        const data = JSON.parse(raw);
        if (data.bulkHistory) {
          data.bulkHistory = data.bulkHistory.filter((h: any) => h.id !== id);
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        }
      }
      res.json({ success: true });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error deleting bulk history item:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  function parseDateSortInfo(raw: unknown): { monthDay: string; timestamp: number } | null {
    const s = String(raw ?? "").trim();
    if (!s) return null;
    let m = s.match(/^\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|T|\s)/);
    if (m) {
      const yy = Number(m[1]);
      const mm = Number(m[2]);
      const dd = Number(m[3]);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        return {
          monthDay: `${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`,
          timestamp: Date.UTC(yy, mm - 1, dd),
        };
      }
    }
    m = s.match(/^\s*(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s*$/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const yy = Number(m[3]);
      if (a > 12 && b >= 1 && b <= 12 && a <= 31) {
        return {
          monthDay: `${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`,
          timestamp: Date.UTC(yy, b - 1, a),
        };
      }
      if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
        return {
          monthDay: `${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`,
          timestamp: Date.UTC(yy, a - 1, b),
        };
      }
    }
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return {
        monthDay: `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
        timestamp: d.getTime(),
      };
    }
    return null;
  }

  function parseMonthDayFromDateValue(raw: unknown): string | null {
    return parseDateSortInfo(raw)?.monthDay ?? null;
  }

  function sortItemsByDateAscending<T extends { rowValues?: Record<string, any> }>(
    list: T[],
    dateLayerIds: string[],
    monthDaysOrder: string[] | null
  ): T[] {
    if (!dateLayerIds.length || list.length <= 1) return list;
    const mdRank = monthDaysOrder
      ? new Map(monthDaysOrder.map((md, idx) => [md, idx]))
      : null;

    const getInfo = (item: T) => {
      for (const lid of dateLayerIds) {
        const info = parseDateSortInfo(item.rowValues?.[lid]);
        if (info) return info;
      }
      return null;
    };

    return list
      .map((item, idx) => ({ item, idx, info: getInfo(item) }))
      .sort((a, b) => {
        if (!a.info && !b.info) return a.idx - b.idx;
        if (!a.info) return 1;
        if (!b.info) return -1;
        if (mdRank) {
          const rankA = mdRank.get(a.info.monthDay) ?? 999;
          const rankB = mdRank.get(b.info.monthDay) ?? 999;
          if (rankA !== rankB) return rankA - rankB;
        }
        if (a.info.timestamp !== b.info.timestamp) {
          return a.info.timestamp - b.info.timestamp;
        }
        return a.idx - b.idx;
      })
      .map(entry => entry.item);
  }

  function parseServerPriceValue(val: unknown): number {
    if (val === undefined || val === null) return 0;
    const str = String(val)
      .replace(/(\/[-=]|\$[-=])\s*$/g, "")
      .replace(/,/g, "")
      .trim();
    if (!str) return 0;
    const match = str.match(/-?\d+(?:\.\d+)?/);
    if (!match) return 0;
    const num = parseFloat(match[0]);
    return isNaN(num) ? 0 : num;
  }

  function findLatestDataItemId(list: Array<{ id?: any; sortOrder?: any; createdAt?: any }>): string | null {
    let latest: any = null;
    for (const item of list) {
      if (!latest) {
        latest = item;
        continue;
      }
      const soA = Number(item.sortOrder ?? 0);
      const soB = Number(latest.sortOrder ?? 0);
      if (soA > soB) {
        latest = item;
      } else if (soA === soB) {
        const tA = item.createdAt ? new Date(item.createdAt).getTime() : 0;
        const tB = latest.createdAt ? new Date(latest.createdAt).getTime() : 0;
        if (tA >= tB) latest = item;
      }
    }
    return latest?.id ? String(latest.id) : null;
  }

  function computeServerPriceTotals(
    list: Array<{ rowValues?: Record<string, any> }>,
    priceLayerIds: string[]
  ): Record<string, number> {
    const totals: Record<string, number> = {};
    if (priceLayerIds.length === 0) return totals;
    for (const pid of priceLayerIds) totals[pid] = 0;
    for (const item of list) {
      for (const pid of priceLayerIds) {
        totals[pid] += parseServerPriceValue(item.rowValues?.[pid]);
      }
    }
    return totals;
  }

  // Project Saved Data List Endpoints
  app.get("/api/projects/:projectId/data-list", async (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
      const { projectId } = req.params;
      const mode = String(req.query.mode || "all");
      const rawDateLayerIds = typeof req.query.dateLayerIds === "string" ? req.query.dateLayerIds : "";
      const rawPriceLayerIds = typeof req.query.priceLayerIds === "string" ? req.query.priceLayerIds : "";
      const rawMonthDays = typeof req.query.monthDays === "string" ? req.query.monthDays : "";
      const rawMonth = typeof req.query.month === "string" ? req.query.month.trim().padStart(2, "0") : "";
      const targetMonth = /^(0[1-9]|1[0-2])$/.test(rawMonth) ? rawMonth : "";
      const searchQ = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const focusId = typeof req.query.focusId === "string" ? req.query.focusId.trim() : "";
      const groupByLayerId = typeof req.query.groupByLayerId === "string" ? req.query.groupByLayerId.trim() : "";
      const rawPage = String(req.query.page || "").trim();
      const rawLimit = String(req.query.limit || "").trim();
      const pageLimit = rawLimit && rawLimit !== "all" ? Math.max(0, parseInt(rawLimit, 10) || 0) : 0;
      const isPaged = pageLimit > 0;

      let dateLayerIds = rawDateLayerIds
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
      const priceLayerIds = rawPriceLayerIds
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
      const monthDays = rawMonthDays
        .split(",")
        .map(s => s.trim())
        .filter(s => /^\d{2}-\d{2}$/.test(s));

      const hasExplicitDateLayerIds = typeof req.query.dateLayerIds === "string";
      if (!hasExplicitDateLayerIds && dateLayerIds.length === 0) {
        if (HAS_POSTGRES) {
          const pRes = await safeQuery("SELECT layers FROM font_app_images WHERE id = $1", [projectId]);
          const pLayers = Array.isArray(pRes.rows[0]?.layers) ? pRes.rows[0].layers : [];
          dateLayerIds = pLayers.filter((l: any) => l?.type === "date" && l?.id).map((l: any) => String(l.id));
        } else {
          ensureFallbackDataFile();
          const d = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
          const proj = (d.images || []).find((p: any) => p.id === projectId);
          const pLayers = Array.isArray(proj?.layers) ? proj.layers : [];
          dateLayerIds = pLayers.filter((l: any) => l?.type === "date" && l?.id).map((l: any) => String(l.id));
        }
      }

      const useFiveDayFilter =
        (mode === "5days" || mode === "week" || mode === "7days" || mode === "days") &&
        dateLayerIds.length > 0 &&
        monthDays.length > 0;
      const useMonthFilter = mode === "month" && dateLayerIds.length > 0 && targetMonth !== "";
      const activeFilterMonthDays = useFiveDayFilter
        ? monthDays
        : useMonthFilter
        ? Array.from({ length: 31 }, (_, i) => `${targetMonth}-${String(i + 1).padStart(2, "0")}`)
        : [];
      const useDateFilter = activeFilterMonthDays.length > 0;

      if (HAS_POSTGRES) {
        const params: any[] = [projectId];
        const whereClauses: string[] = ["project_id = $1"];

        if (useDateFilter) {
          params.push(activeFilterMonthDays);
          const mdParamIdx = params.length;
          const layerPredicates = dateLayerIds.map((lid) => {
            params.push(lid);
            const pIdx = params.length;
            return `(
              (
                COALESCE(row_values->>$${pIdx}, '') ~ '^\\s*\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}'
                AND (
                  LPAD((regexp_match(row_values->>$${pIdx}, '^\\s*\\d{4}[-/](\\d{1,2})[-/](\\d{1,2})'))[1], 2, '0')
                  || '-' ||
                  LPAD((regexp_match(row_values->>$${pIdx}, '^\\s*\\d{4}[-/](\\d{1,2})[-/](\\d{1,2})'))[2], 2, '0')
                ) = ANY($${mdParamIdx}::text[])
              )
              OR
              (
                COALESCE(row_values->>$${pIdx}, '') ~ '^\\s*\\d{1,2}[-/]\\d{1,2}[-/]\\d{4}'
                AND (
                  (
                    LPAD((regexp_match(row_values->>$${pIdx}, '^\\s*(\\d{1,2})[-/](\\d{1,2})[-/]\\d{4}'))[1], 2, '0')
                    || '-' ||
                    LPAD((regexp_match(row_values->>$${pIdx}, '^\\s*(\\d{1,2})[-/](\\d{1,2})[-/]\\d{4}'))[2], 2, '0')
                  ) = ANY($${mdParamIdx}::text[])
                  OR
                  (
                    LPAD((regexp_match(row_values->>$${pIdx}, '^\\s*(\\d{1,2})[-/](\\d{1,2})[-/]\\d{4}'))[2], 2, '0')
                    || '-' ||
                    LPAD((regexp_match(row_values->>$${pIdx}, '^\\s*(\\d{1,2})[-/](\\d{1,2})[-/]\\d{4}'))[1], 2, '0')
                  ) = ANY($${mdParamIdx}::text[])
                )
              )
            )`;
          });
          whereClauses.push(`(${layerPredicates.join(" OR ")})`);
        }

        if (searchQ !== "") {
          params.push(`%${searchQ}%`);
          const qIdx = params.length;
          whereClauses.push(
            `(COALESCE(row_name, '') ILIKE $${qIdx} OR EXISTS (SELECT 1 FROM jsonb_each_text(COALESCE(row_values, '{}'::jsonb)) kv WHERE kv.value ILIKE $${qIdx}))`
          );
        }

        const whereSql = whereClauses.join(" AND ");

        // Fastest pure-SQL paging path when no date-column sort, grouping, or price summing is required
        if (isPaged && dateLayerIds.length === 0 && !groupByLayerId && priceLayerIds.length === 0) {
          let statsRow: any = {};
          if (focusId) {
            const statsParams = [...params, focusId];
            const focusParamIdx = statsParams.length;
            const statsRes = await safeQuery(
              `WITH filtered AS (
                 SELECT id, sort_order, created_at,
                        ROW_NUMBER() OVER (ORDER BY sort_order ASC, created_at ASC) - 1 AS rn
                 FROM font_app_project_data
                 WHERE ${whereSql}
               )
               SELECT
                 (SELECT COUNT(*)::int FROM font_app_project_data WHERE project_id = $1) AS total_count,
                 (SELECT COUNT(*)::int FROM filtered) AS matched_count,
                 (SELECT id FROM filtered ORDER BY sort_order DESC, created_at DESC LIMIT 1) AS latest_id,
                 (SELECT rn::int FROM filtered WHERE id = $${focusParamIdx} LIMIT 1) AS focus_rn`,
              statsParams
            );
            statsRow = statsRes.rows[0] || {};
          } else if (!useDateFilter && searchQ === "") {
            // Avoid materializing CTE or running ROW_NUMBER() window sort when no focusId lookup is needed
            const statsRes = await safeQuery(
              `SELECT
                 c.total_count,
                 c.total_count AS matched_count,
                 (SELECT id FROM font_app_project_data WHERE project_id = $1 ORDER BY sort_order DESC, created_at DESC LIMIT 1) AS latest_id,
                 NULL::int AS focus_rn
               FROM (SELECT COUNT(*)::int AS total_count FROM font_app_project_data WHERE project_id = $1) c`,
              [projectId]
            );
            statsRow = statsRes.rows[0] || {};
          } else {
            const statsRes = await safeQuery(
              `SELECT
                 (SELECT COUNT(*)::int FROM font_app_project_data WHERE project_id = $1) AS total_count,
                 (SELECT COUNT(*)::int FROM font_app_project_data WHERE ${whereSql}) AS matched_count,
                 (SELECT id FROM font_app_project_data WHERE ${whereSql} ORDER BY sort_order DESC, created_at DESC LIMIT 1) AS latest_id,
                 NULL::int AS focus_rn`,
              params
            );
            statsRow = statsRes.rows[0] || {};
          }

          const totalCount = Number(statsRow.total_count ?? 0);
          const matchedCount = Number(statsRow.matched_count ?? 0);
          const latestItemId = statsRow.latest_id ? String(statsRow.latest_id) : null;
          const totalPages = Math.max(1, Math.ceil(matchedCount / pageLimit));

          let focusFound = false;
          let targetPage = 1;
          if (focusId && statsRow.focus_rn !== null && statsRow.focus_rn !== undefined) {
            focusFound = true;
            targetPage = Math.floor(Number(statsRow.focus_rn) / pageLimit) + 1;
          } else if (rawPage === "latest" || !rawPage) {
            targetPage = totalPages;
          } else {
            targetPage = Math.min(Math.max(1, parseInt(rawPage, 10) || 1), totalPages);
          }

          const offset = Math.max(0, (targetPage - 1) * pageLimit);
          const pageParams = [...params, pageLimit, offset];
          const limitIdx = pageParams.length - 1;
          const offsetIdx = pageParams.length;
          const pageRes = await safeQuery(
            `SELECT id, project_id as "projectId", username, row_name as "rowName",
                    row_values as "rowValues", sort_order as "sortOrder",
                    created_at as "createdAt", updated_at as "updatedAt"
             FROM font_app_project_data
             WHERE ${whereSql}
             ORDER BY sort_order ASC, created_at ASC
             LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            pageParams
          );

          return res.json({
            success: true,
            items: pageRes.rows,
            page: targetPage,
            pageSize: pageLimit,
            totalPages,
            matchedCount,
            matchedGroupCount: 0,
            totalCount,
            latestItemId,
            focusFound,
            priceTotals: {},
            filteredByDate: false,
          });
        }

        // Metadata-slice paging path (fetches only lightweight fields first, then full row_values ONLY for target page IDs)
        if (isPaged) {
          const metaKeys = Array.from(
            new Set([...dateLayerIds, ...priceLayerIds, ...(groupByLayerId ? [groupByLayerId] : [])])
          );
          const metaParams = [...params];
          const metaColExprs = metaKeys.map((k, idx) => {
            metaParams.push(k);
            return `row_values->>$${metaParams.length} AS "m_${idx}"`;
          });
          const needSeparateTotal = useDateFilter || searchQ !== "";
          const totalExpr = needSeparateTotal
            ? `, (SELECT COUNT(*)::int FROM font_app_project_data WHERE project_id = $1) AS "_totalCount"`
            : "";

          const metaRes = await safeQuery(
            `SELECT id, sort_order as "sortOrder", created_at as "createdAt"
                    ${metaColExprs.length > 0 ? `, ${metaColExprs.join(", ")}` : ""}
                    ${totalExpr}
             FROM font_app_project_data
             WHERE ${whereSql}
             ORDER BY sort_order ASC, created_at ASC`,
            metaParams
          );

          let totalCount = metaRes.rows.length;
          if (needSeparateTotal) {
            if (metaRes.rows.length > 0 && metaRes.rows[0]._totalCount !== undefined) {
              totalCount = Number(metaRes.rows[0]._totalCount);
            } else {
              const cRes = await safeQuery(
                `SELECT COUNT(*)::int as total FROM font_app_project_data WHERE project_id = $1`,
                [projectId]
              );
              totalCount = Number(cRes.rows[0]?.total ?? 0);
            }
          }

          const metaList = metaRes.rows.map((r: any) => {
            const rowValues: Record<string, string> = {};
            metaKeys.forEach((k, idx) => {
              const val = r[`m_${idx}`];
              if (val !== undefined && val !== null) rowValues[k] = String(val);
            });
            return {
              id: String(r.id),
              sortOrder: r.sortOrder,
              createdAt: r.createdAt,
              rowValues,
            };
          });

          const latestItemId = findLatestDataItemId(metaList);
          const priceTotals = computeServerPriceTotals(metaList, priceLayerIds);
          const sortedMeta = sortItemsByDateAscending(
            metaList,
            dateLayerIds,
            useDateFilter ? activeFilterMonthDays : null
          );
          const matchedCount = sortedMeta.length;

          let targetPage = 1;
          let totalPages = 1;
          let matchedGroupCount = 0;
          let focusFound = false;
          let pageIds: string[] = [];

          if (groupByLayerId) {
            const bucketsMap = new Map<string, { key: string; rawValue: string; ids: string[] }>();
            for (const it of sortedMeta) {
              const rawVal = String(it.rowValues?.[groupByLayerId] ?? "").trim();
              const key = rawVal || "__empty__";
              let b = bucketsMap.get(key);
              if (!b) {
                b = { key, rawValue: rawVal, ids: [] };
                bucketsMap.set(key, b);
              }
              b.ids.push(it.id);
            }
            const buckets = Array.from(bucketsMap.values());
            if (dateLayerIds.includes(groupByLayerId)) {
              const mdRank = useDateFilter
                ? new Map(activeFilterMonthDays.map((md, idx) => [md, idx]))
                : null;
              buckets.sort((a, b) => {
                if (a.key === "__empty__" && b.key === "__empty__") return 0;
                if (a.key === "__empty__") return 1;
                if (b.key === "__empty__") return -1;
                const infoA = parseDateSortInfo(a.rawValue);
                const infoB = parseDateSortInfo(b.rawValue);
                if (!infoA && !infoB) return a.rawValue.localeCompare(b.rawValue);
                if (!infoA) return 1;
                if (!infoB) return -1;
                if (mdRank) {
                  const rA = mdRank.get(infoA.monthDay) ?? 999;
                  const rB = mdRank.get(infoB.monthDay) ?? 999;
                  if (rA !== rB) return rA - rB;
                }
                if (infoA.timestamp !== infoB.timestamp) return infoA.timestamp - infoB.timestamp;
                return a.rawValue.localeCompare(b.rawValue);
              });
            }

            matchedGroupCount = buckets.length;
            totalPages = Math.max(1, Math.ceil(matchedGroupCount / pageLimit));

            const focusBucketIdx = focusId ? buckets.findIndex(b => b.ids.includes(focusId)) : -1;
            if (focusBucketIdx >= 0) {
              focusFound = true;
              targetPage = Math.floor(focusBucketIdx / pageLimit) + 1;
            } else if (rawPage === "latest" || !rawPage) {
              const latestBucketIdx = latestItemId ? buckets.findIndex(b => b.ids.includes(latestItemId)) : -1;
              targetPage = latestBucketIdx >= 0 ? Math.floor(latestBucketIdx / pageLimit) + 1 : totalPages;
            } else {
              targetPage = Math.min(Math.max(1, parseInt(rawPage, 10) || 1), totalPages);
            }

            const startG = (targetPage - 1) * pageLimit;
            pageIds = buckets.slice(startG, startG + pageLimit).flatMap(b => b.ids);
          } else {
            totalPages = Math.max(1, Math.ceil(matchedCount / pageLimit));
            const focusIdx = focusId ? sortedMeta.findIndex(it => it.id === focusId) : -1;
            if (focusIdx >= 0) {
              focusFound = true;
              targetPage = Math.floor(focusIdx / pageLimit) + 1;
            } else if (rawPage === "latest" || !rawPage) {
              const latestIdx = latestItemId ? sortedMeta.findIndex(it => it.id === latestItemId) : -1;
              targetPage = latestIdx >= 0 ? Math.floor(latestIdx / pageLimit) + 1 : totalPages;
            } else {
              targetPage = Math.min(Math.max(1, parseInt(rawPage, 10) || 1), totalPages);
            }

            const startIdx = (targetPage - 1) * pageLimit;
            pageIds = sortedMeta.slice(startIdx, startIdx + pageLimit).map(it => it.id);
          }

          let orderedItems: any[] = [];
          if (pageIds.length > 0) {
            const fullRes = await safeQuery(
              `SELECT id, project_id as "projectId", username, row_name as "rowName",
                      row_values as "rowValues", sort_order as "sortOrder",
                      created_at as "createdAt", updated_at as "updatedAt"
               FROM font_app_project_data
               WHERE project_id = $1 AND id = ANY($2::text[])`,
              [projectId, pageIds]
            );
            const byId = new Map<string, any>(fullRes.rows.map((r: any) => [String(r.id), r]));
            orderedItems = pageIds.map(id => byId.get(id)).filter(Boolean);
          }

          return res.json({
            success: true,
            items: orderedItems,
            page: targetPage,
            pageSize: pageLimit,
            totalPages,
            matchedCount,
            matchedGroupCount,
            totalCount,
            latestItemId,
            focusFound,
            priceTotals,
            filteredByDate: useDateFilter,
          });
        }

        // Unpaged ("All") full fetch path (used by Export / Preview All / Page Size = All)
        const needTotal = useDateFilter || searchQ !== "";
        const rowsRes = await safeQuery(
          `SELECT id, project_id as "projectId", username, row_name as "rowName",
                  row_values as "rowValues", sort_order as "sortOrder",
                  created_at as "createdAt", updated_at as "updatedAt"
                  ${needTotal ? `, (SELECT COUNT(*)::int FROM font_app_project_data WHERE project_id = $1) as "_totalCount"` : ""}
           FROM font_app_project_data
           WHERE ${whereSql}
           ORDER BY sort_order ASC, created_at ASC`,
          params
        );
        let totalCount = rowsRes.rows.length;
        if (needTotal) {
          if (rowsRes.rows.length > 0 && rowsRes.rows[0]._totalCount !== undefined) {
            totalCount = Number(rowsRes.rows[0]._totalCount);
          } else {
            const countRes = await safeQuery(
              `SELECT COUNT(*)::int as total FROM font_app_project_data WHERE project_id = $1`,
              [projectId]
            );
            totalCount = Number(countRes.rows[0]?.total ?? 0);
          }
        }
        const cleanRows = rowsRes.rows.map(({ _totalCount, ...rest }: any) => rest);
        const sortedRows = sortItemsByDateAscending(
          cleanRows,
          dateLayerIds,
          useDateFilter ? activeFilterMonthDays : null
        );
        return res.json({
          success: true,
          items: sortedRows,
          page: 1,
          pageSize: 0,
          totalPages: 1,
          matchedCount: sortedRows.length,
          matchedGroupCount: 0,
          totalCount,
          latestItemId: findLatestDataItemId(sortedRows),
          focusFound: focusId ? sortedRows.some((r: any) => r.id === focusId) : false,
          priceTotals: computeServerPriceTotals(sortedRows, priceLayerIds),
          filteredByDate: useDateFilter,
        });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const allItems = (data.projectData || [])
          .filter((item: any) => item.projectId === projectId)
          .sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

        let matched = allItems;
        if (useDateFilter) {
          const mdSet = new Set(activeFilterMonthDays);
          matched = matched.filter((item: any) =>
            dateLayerIds.some((lid) => {
              const md = parseMonthDayFromDateValue(item.rowValues?.[lid]);
              return md !== null && mdSet.has(md);
            })
          );
        }
        if (searchQ !== "") {
          const qLower = searchQ.toLowerCase();
          matched = matched.filter((item: any) => {
            if (String(item.rowName || "").toLowerCase().includes(qLower)) return true;
            return Object.values(item.rowValues || {}).some((v: any) =>
              String(v ?? "").toLowerCase().includes(qLower)
            );
          });
        }

        const sortedMatched = sortItemsByDateAscending<any>(
          matched,
          dateLayerIds,
          useDateFilter ? activeFilterMonthDays : null
        );
        const latestItemId = findLatestDataItemId(sortedMatched);
        const priceTotals = computeServerPriceTotals(sortedMatched, priceLayerIds);

        if (!isPaged) {
          return res.json({
            success: true,
            items: sortedMatched,
            page: 1,
            pageSize: 0,
            totalPages: 1,
            matchedCount: sortedMatched.length,
            matchedGroupCount: 0,
            totalCount: allItems.length,
            latestItemId,
            focusFound: focusId ? sortedMatched.some((r: any) => r.id === focusId) : false,
            priceTotals,
            filteredByDate: useDateFilter,
          });
        }

        let targetPage = 1;
        let totalPages = 1;
        let matchedGroupCount = 0;
        let focusFound = false;
        let pagedItems: any[] = [];

        if (groupByLayerId) {
          const bucketsMap = new Map<string, { key: string; rawValue: string; bucketItems: any[] }>();
          for (const it of sortedMatched) {
            const rawVal = String(it.rowValues?.[groupByLayerId] ?? "").trim();
            const key = rawVal || "__empty__";
            let b = bucketsMap.get(key);
            if (!b) {
              b = { key, rawValue: rawVal, bucketItems: [] };
              bucketsMap.set(key, b);
            }
            b.bucketItems.push(it);
          }
          const buckets = Array.from(bucketsMap.values());
          matchedGroupCount = buckets.length;
          totalPages = Math.max(1, Math.ceil(matchedGroupCount / pageLimit));
          const focusBucketIdx = focusId ? buckets.findIndex(b => b.bucketItems.some(it => it.id === focusId)) : -1;
          if (focusBucketIdx >= 0) {
            focusFound = true;
            targetPage = Math.floor(focusBucketIdx / pageLimit) + 1;
          } else if (rawPage === "latest" || !rawPage) {
            const latestBucketIdx = latestItemId
              ? buckets.findIndex(b => b.bucketItems.some(it => it.id === latestItemId))
              : -1;
            targetPage = latestBucketIdx >= 0 ? Math.floor(latestBucketIdx / pageLimit) + 1 : totalPages;
          } else {
            targetPage = Math.min(Math.max(1, parseInt(rawPage, 10) || 1), totalPages);
          }
          const startG = (targetPage - 1) * pageLimit;
          pagedItems = buckets.slice(startG, startG + pageLimit).flatMap(b => b.bucketItems);
        } else {
          totalPages = Math.max(1, Math.ceil(sortedMatched.length / pageLimit));
          const focusIdx = focusId ? sortedMatched.findIndex((it: any) => it.id === focusId) : -1;
          if (focusIdx >= 0) {
            focusFound = true;
            targetPage = Math.floor(focusIdx / pageLimit) + 1;
          } else if (rawPage === "latest" || !rawPage) {
            const latestIdx = latestItemId ? sortedMatched.findIndex((it: any) => it.id === latestItemId) : -1;
            targetPage = latestIdx >= 0 ? Math.floor(latestIdx / pageLimit) + 1 : totalPages;
          } else {
            targetPage = Math.min(Math.max(1, parseInt(rawPage, 10) || 1), totalPages);
          }
          const startIdx = (targetPage - 1) * pageLimit;
          pagedItems = sortedMatched.slice(startIdx, startIdx + pageLimit);
        }

        return res.json({
          success: true,
          items: pagedItems,
          page: targetPage,
          pageSize: pageLimit,
          totalPages,
          matchedCount: sortedMatched.length,
          matchedGroupCount,
          totalCount: allItems.length,
          latestItemId,
          focusFound,
          priceTotals,
          filteredByDate: useDateFilter,
        });
      }
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error fetching project data list:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.post("/api/projects/:projectId/data-list", async (req, res) => {
    try {
      const { projectId } = req.params;
      const { username, mode = "append", item, items } = req.body;
      const inputList: Array<{ id?: string; rowName?: string; rowValues?: Record<string, string> }> =
        Array.isArray(items) ? items : item ? [item] : [];

      if (inputList.length === 0 && mode !== "replace") {
        return res.status(400).json({ success: false, message: "No items provided" });
      }

      const now = new Date().toISOString();

      if (HAS_POSTGRES) {
        if (mode !== "replace" && inputList.length === 1) {
          const entry = inputList[0];
          const rowId = entry.id || `pd_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
          const rowName = String(entry.rowName ?? "");
          const rowValues = entry.rowValues || {};
          const insRes = await safeQuery(
            `INSERT INTO font_app_project_data (id, project_id, username, row_name, row_values, sort_order, created_at, updated_at)
             VALUES (
               $1, $2, $3, $4, $5,
               (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM font_app_project_data WHERE project_id = $2),
               CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
             )
             ON CONFLICT (id) DO UPDATE SET
               row_name = EXCLUDED.row_name,
               row_values = EXCLUDED.row_values,
               updated_at = CURRENT_TIMESTAMP
             RETURNING id, project_id as "projectId", username, row_name as "rowName",
                       row_values as "rowValues", sort_order as "sortOrder",
                       created_at as "createdAt", updated_at as "updatedAt"`,
            [rowId, projectId, username || "user", rowName, JSON.stringify(rowValues)]
          );
          return res.json({ success: true, items: insRes.rows });
        }

        if (mode === "replace") {
          await safeQuery("DELETE FROM font_app_project_data WHERE project_id = $1", [projectId]);
        }

        const maxRes = await safeQuery(
          "SELECT COALESCE(MAX(sort_order), -1) as max_order FROM font_app_project_data WHERE project_id = $1",
          [projectId]
        );
        let nextOrder = Number(maxRes.rows[0]?.max_order ?? -1) + 1;

        const insertedItems: any[] = [];
        const CHUNK_SIZE = 100;
        const baseTime = Date.now();
        for (let start = 0; start < inputList.length; start += CHUNK_SIZE) {
          const chunk = inputList.slice(start, start + CHUNK_SIZE);
          const valueTuples: string[] = [];
          const batchParams: any[] = [];
          chunk.forEach((entry, idx) => {
            const rowId = entry.id || `pd_${baseTime}_${start + idx}_${Math.random().toString(36).substring(2, 8)}`;
            const rowName = String(entry.rowName ?? "");
            const rowValues = JSON.stringify(entry.rowValues || {});
            const sortOrder = nextOrder++;
            const base = idx * 6;
            valueTuples.push(
              `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}::jsonb, $${base + 6}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
            );
            batchParams.push(rowId, projectId, username || "user", rowName, rowValues, sortOrder);
          });

          const insRes = await safeQuery(
            `INSERT INTO font_app_project_data (id, project_id, username, row_name, row_values, sort_order, created_at, updated_at)
             VALUES ${valueTuples.join(", ")}
             ON CONFLICT (id) DO UPDATE SET
               row_name = EXCLUDED.row_name,
               row_values = EXCLUDED.row_values,
               sort_order = EXCLUDED.sort_order,
               updated_at = CURRENT_TIMESTAMP
             RETURNING id, project_id as "projectId", username, row_name as "rowName",
                       row_values as "rowValues", sort_order as "sortOrder",
                       created_at as "createdAt", updated_at as "updatedAt"`,
            batchParams
          );
          insertedItems.push(...insRes.rows);
        }
        return res.json({ success: true, items: insertedItems });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (!data.projectData) data.projectData = [];

        if (mode === "replace") {
          data.projectData = data.projectData.filter((d: any) => d.projectId !== projectId);
        }

        const existingForProj = data.projectData.filter((d: any) => d.projectId === projectId);
        let nextOrder = existingForProj.reduce((max: number, d: any) => Math.max(max, d.sortOrder ?? 0), -1) + 1;

        const insertedItems: any[] = [];
        for (const entry of inputList) {
          const newItem = {
            id: entry.id || `pd_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
            projectId,
            username: username || "user",
            rowName: String(entry.rowName ?? ""),
            rowValues: entry.rowValues || {},
            sortOrder: nextOrder++,
            createdAt: now,
            updatedAt: now
          };
          data.projectData.push(newItem);
          insertedItems.push(newItem);
        }
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        return res.json({ success: true, items: insertedItems });
      }
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error adding project data list items:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.get("/api/projects/:projectId/data-list/settings", async (req, res) => {
    try {
      const { projectId } = req.params;
      if (HAS_POSTGRES) {
        const result = await safeQuery(
          `SELECT project_id as "projectId", group_by_layer_id as "groupByLayerId",
                  group_config as "groupConfig", api_config as "apiConfig",
                  updated_at as "updatedAt"
           FROM font_app_project_data_settings
           WHERE project_id = $1`,
          [projectId]
        );
        const row = result.rows[0] || null;
        if (row) {
          row.apiConfig = sanitizeApiConfigForClient(row.apiConfig);
        }
        return res.json({ success: true, settings: row });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const rawSettings = (data.projectDataSettings && data.projectDataSettings[projectId]) || null;
        const settings = rawSettings
          ? { ...rawSettings, apiConfig: sanitizeApiConfigForClient(rawSettings.apiConfig) }
          : null;
        return res.json({ success: true, settings });
      }
    } catch (err) {
      console.error("Error fetching project data list settings:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.put("/api/projects/:projectId/data-list/settings", async (req, res) => {
    try {
      const { projectId } = req.params;
      const { groupByLayerId = "", groupConfig = {} } = req.body as {
        groupByLayerId?: string;
        groupConfig?: Record<string, any>;
      };
      const now = new Date().toISOString();

      if (HAS_POSTGRES) {
        const result = await safeQuery(
          `INSERT INTO font_app_project_data_settings (project_id, group_by_layer_id, group_config, updated_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (project_id) DO UPDATE
           SET group_by_layer_id = EXCLUDED.group_by_layer_id,
               group_config = EXCLUDED.group_config,
               updated_at = EXCLUDED.updated_at
           RETURNING project_id as "projectId", group_by_layer_id as "groupByLayerId",
                     group_config as "groupConfig", api_config as "apiConfig",
                     updated_at as "updatedAt"`,
          [projectId, String(groupByLayerId || ""), JSON.stringify(groupConfig || {}), now]
        );
        const row = result.rows[0];
        if (row) {
          row.apiConfig = sanitizeApiConfigForClient(row.apiConfig);
        }
        return res.json({ success: true, settings: row });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (!data.projectDataSettings) data.projectDataSettings = {};
        const existing = data.projectDataSettings[projectId] || {};
        const saved = {
          ...existing,
          projectId,
          groupByLayerId: String(groupByLayerId || ""),
          groupConfig: groupConfig || {},
          updatedAt: now,
        };
        data.projectDataSettings[projectId] = saved;
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        return res.json({
          success: true,
          settings: { ...saved, apiConfig: sanitizeApiConfigForClient(saved.apiConfig) },
        });
      }
    } catch (err) {
      console.error("Error saving project data list settings:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.put("/api/projects/:projectId/data-list/api-config", async (req, res) => {
    try {
      const { projectId } = req.params;
      const { apiConfig = null } = req.body as {
        apiConfig?: Record<string, any> | null;
      };
      const now = new Date().toISOString();

      if (HAS_POSTGRES) {
        const prevRes = await safeQuery(
          `SELECT api_config as "apiConfig" FROM font_app_project_data_settings WHERE project_id = $1`,
          [projectId]
        );
        const existingApiCfg =
          prevRes.rows[0]?.apiConfig && typeof prevRes.rows[0].apiConfig === "object"
            ? prevRes.rows[0].apiConfig
            : null;
        const encryptedForDb = prepareApiConfigForDb(apiConfig, existingApiCfg);

        const result = await safeQuery(
          `INSERT INTO font_app_project_data_settings (project_id, group_by_layer_id, group_config, api_config, updated_at)
           VALUES ($1, '', '{}'::jsonb, $2::jsonb, $3)
           ON CONFLICT (project_id) DO UPDATE
           SET api_config = EXCLUDED.api_config,
               updated_at = EXCLUDED.updated_at
           RETURNING project_id as "projectId", api_config as "apiConfig", updated_at as "updatedAt"`,
          [projectId, encryptedForDb ? JSON.stringify(encryptedForDb) : null, now]
        );
        return res.json({
          success: true,
          apiConfig: sanitizeApiConfigForClient(result.rows[0]?.apiConfig || null),
        });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (!data.projectDataSettings) data.projectDataSettings = {};
        const existing = data.projectDataSettings[projectId] || {
          projectId,
          groupByLayerId: "",
          groupConfig: {},
        };
        const existingApiCfg =
          existing.apiConfig && typeof existing.apiConfig === "object" ? existing.apiConfig : null;
        const encryptedForDb = prepareApiConfigForDb(apiConfig, existingApiCfg);
        const saved = {
          ...existing,
          projectId,
          apiConfig: encryptedForDb,
          updatedAt: now,
        };
        data.projectDataSettings[projectId] = saved;
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        return res.json({ success: true, apiConfig: sanitizeApiConfigForClient(saved.apiConfig) });
      }
    } catch (err) {
      console.error("Error saving project API config:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Project Default Canvas Image Update
  app.put("/api/projects/:projectId/default-image", async (req, res) => {
    try {
      const { projectId } = req.params;
      const { imageData } = req.body as { imageData?: string };

      if (!imageData || typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
        return res.status(400).json({ success: false, message: "Valid imageData data URL is required" });
      }

      const nowMs = Date.now();
      let ver = nowMs;

      if (HAS_POSTGRES) {
        const result = await safeQuery(
          `UPDATE font_app_images
           SET image_url = $2, image_updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
           RETURNING id, image_updated_at as "imageUpdatedAt"`,
          [projectId, imageData]
        );
        if (!result.rowCount) {
          return res.status(404).json({ success: false, message: "Project not found" });
        }
        if (result.rows[0]?.imageUpdatedAt) {
          ver = new Date(result.rows[0].imageUpdatedAt).getTime();
        }
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (!Array.isArray(data.images)) data.images = [];
        const target = data.images.find((i: any) => i.id === projectId);
        if (!target) {
          return res.status(404).json({ success: false, message: "Project not found" });
        }
        target.imageUrl = imageData;
        target.imageUpdatedAt = new Date(nowMs).toISOString();
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
      }

      projectImageCache.delete(projectId);
      return res.json({
        success: true,
        projectId,
        imageUrl: `/api/images/${encodeURIComponent(projectId)}/image?v=${ver}`,
      });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error updating project default image:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Project Alternative Template Images (within the same project)
  app.get("/api/projects/:projectId/templates", async (req, res) => {
    try {
      const { projectId } = req.params;
      if (HAS_POSTGRES) {
        const result = await safeQuery(
          `SELECT id, project_id as "projectId", name, created_at as "createdAt",
                  COALESCE(updated_at, created_at) as "updatedAt"
           FROM font_app_project_templates
           WHERE project_id = $1
           ORDER BY created_at ASC`,
          [projectId]
        );
        const templates = result.rows.map(row => {
          const ver = row.updatedAt ? new Date(row.updatedAt).getTime() : "";
          return {
            ...row,
            url: `/api/projects/${encodeURIComponent(projectId)}/templates/${encodeURIComponent(row.id)}/image${ver ? `?v=${ver}` : ""}`,
          };
        });
        return res.json({ success: true, templates });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const list = ((data.projectTemplates && data.projectTemplates[projectId]) || []) as Array<any>;
        const templates = list.map(t => {
          const verStr = t.updatedAt || t.createdAt;
          const ver = verStr ? new Date(verStr).getTime() : "";
          return {
            id: t.id,
            projectId,
            name: t.name,
            createdAt: t.createdAt,
            updatedAt: t.updatedAt || t.createdAt,
            url: `/api/projects/${encodeURIComponent(projectId)}/templates/${encodeURIComponent(t.id)}/image${ver ? `?v=${ver}` : ""}`,
          };
        });
        return res.json({ success: true, templates });
      }
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error fetching project templates:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.get("/api/projects/:projectId/templates/:tplId/image", async (req, res) => {
    try {
      const { projectId, tplId } = req.params;
      const vParam = typeof req.query.v === "string" ? req.query.v.trim() : "";

      if (vParam) {
        const verEtag = `"tpl_${tplId}_v_${vParam}"`;
        if (req.headers["if-none-match"] === verEtag) {
          setEdgeImmutableHeaders(res);
          res.setHeader("ETag", verEtag);
          return res.status(304).end();
        }
      }

      const sendCachedTpl = (buffer: Buffer, contentType: string) => {
        const etag = vParam ? `"tpl_${tplId}_v_${vParam}"` : `"tpl_${tplId}_len_${buffer.length}"`;
        res.setHeader("Content-Type", contentType);
        if (vParam) {
          setEdgeImmutableHeaders(res);
        } else {
          res.setHeader("Cache-Control", "public, no-cache");
        }
        res.setHeader("ETag", etag);
        if (req.headers["if-none-match"] === etag) {
          return res.status(304).end();
        }
        return res.send(buffer);
      };

      if (projectTemplateImageCache.has(tplId)) {
        const cached = projectTemplateImageCache.get(tplId)!;
        return sendCachedTpl(cached.buffer, cached.contentType);
      }

      let rawUrl = "";
      if (HAS_POSTGRES) {
        const result = await safeQuery(
          "SELECT image_data FROM font_app_project_templates WHERE id = $1 AND project_id = $2",
          [tplId, projectId]
        );
        if (result.rowCount && result.rowCount > 0) {
          rawUrl = result.rows[0].image_data || "";
        }
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const list = ((data.projectTemplates && data.projectTemplates[projectId]) || []) as Array<any>;
        const found = list.find(t => t.id === tplId);
        if (found) rawUrl = found.imageData || "";
      }

      if (!rawUrl) return res.status(404).send("Template image not found");

      if (rawUrl.startsWith("data:")) {
        const matches = rawUrl.match(/^data:([^;]+);base64,(.+)$/s);
        if (matches && matches.length === 3) {
          const contentType = matches[1];
          const buffer = Buffer.from(matches[2], "base64");
          setCachedTemplateImage(tplId, buffer, contentType);
          return sendCachedTpl(buffer, contentType);
        }
      }

      return res.redirect(rawUrl);
    } catch (err) {
      console.error("Error serving project template image:", err);
      res.status(500).send("Internal server error");
    }
  });

  app.post("/api/projects/:projectId/templates", async (req, res) => {
    try {
      const { projectId } = req.params;
      const { name, imageData } = req.body as { name?: string; imageData?: string };

      if (!imageData || typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
        return res.status(400).json({ success: false, message: "Valid imageData data URL is required" });
      }

      const tplId = `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const cleanName = (typeof name === "string" && name.trim()) ? name.trim().slice(0, 120) : "Template Image";
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();

      if (HAS_POSTGRES) {
        await safeQuery(
          `INSERT INTO font_app_project_templates (id, project_id, name, image_data, updated_at)
           VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
          [tplId, projectId, cleanName, imageData]
        );
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (!data.projectTemplates) data.projectTemplates = {};
        if (!Array.isArray(data.projectTemplates[projectId])) data.projectTemplates[projectId] = [];
        data.projectTemplates[projectId].push({
          id: tplId,
          projectId,
          name: cleanName,
          imageData,
          createdAt: now,
          updatedAt: now,
        });
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
      }

      return res.json({
        success: true,
        template: {
          id: tplId,
          projectId,
          name: cleanName,
          createdAt: now,
          updatedAt: now,
          url: `/api/projects/${encodeURIComponent(projectId)}/templates/${encodeURIComponent(tplId)}/image?v=${nowMs}`,
        },
      });
    } catch (err) {
      console.error("Error creating project template:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.put("/api/projects/:projectId/templates/:tplId", async (req, res) => {
    try {
      const { projectId, tplId } = req.params;
      const { name, imageData } = req.body as { name?: string; imageData?: string };
      const hasName = typeof name === "string" && name.trim().length > 0;
      const hasImage = typeof imageData === "string" && imageData.startsWith("data:image/");

      if (typeof imageData === "string" && !hasImage) {
        return res.status(400).json({ success: false, message: "Valid imageData data URL is required" });
      }
      if (!hasName && !hasImage) {
        return res.status(400).json({ success: false, message: "Provide name or imageData to update" });
      }

      const cleanName = hasName ? name!.trim().slice(0, 120) : undefined;
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      if (HAS_POSTGRES) {
        let result;
        if (cleanName && hasImage) {
          result = await safeQuery(
            `UPDATE font_app_project_templates
             SET name = $3, image_data = $4, updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND project_id = $2
             RETURNING id, project_id as "projectId", name, created_at as "createdAt", COALESCE(updated_at, created_at) as "updatedAt"`,
            [tplId, projectId, cleanName, imageData]
          );
        } else if (hasImage) {
          result = await safeQuery(
            `UPDATE font_app_project_templates
             SET image_data = $3, updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND project_id = $2
             RETURNING id, project_id as "projectId", name, created_at as "createdAt", COALESCE(updated_at, created_at) as "updatedAt"`,
            [tplId, projectId, imageData]
          );
        } else {
          result = await safeQuery(
            `UPDATE font_app_project_templates
             SET name = $3
             WHERE id = $1 AND project_id = $2
             RETURNING id, project_id as "projectId", name, created_at as "createdAt", COALESCE(updated_at, created_at) as "updatedAt"`,
            [tplId, projectId, cleanName]
          );
        }

        if (!result.rowCount) return res.status(404).json({ success: false, message: "Template not found" });
        if (hasImage) projectTemplateImageCache.delete(tplId);

        const row = result.rows[0];
        const ver = row.updatedAt ? new Date(row.updatedAt).getTime() : nowMs;
        return res.json({
          success: true,
          template: {
            ...row,
            url: `/api/projects/${encodeURIComponent(projectId)}/templates/${encodeURIComponent(tplId)}/image?v=${ver}`,
          },
        });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const list = ((data.projectTemplates && data.projectTemplates[projectId]) || []) as Array<any>;
        const target = list.find(t => t.id === tplId);
        if (!target) return res.status(404).json({ success: false, message: "Template not found" });
        if (cleanName) target.name = cleanName;
        if (hasImage) {
          target.imageData = imageData;
          target.updatedAt = nowIso;
          projectTemplateImageCache.delete(tplId);
        }
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        const verStr = target.updatedAt || target.createdAt;
        const ver = verStr ? new Date(verStr).getTime() : nowMs;
        return res.json({
          success: true,
          template: {
            id: target.id,
            projectId,
            name: target.name,
            createdAt: target.createdAt,
            updatedAt: target.updatedAt || target.createdAt,
            url: `/api/projects/${encodeURIComponent(projectId)}/templates/${encodeURIComponent(tplId)}/image?v=${ver}`,
          },
        });
      }
    } catch (err) {
      console.error("Error updating project template:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.delete("/api/projects/:projectId/templates/:tplId", async (req, res) => {
    try {
      const { projectId, tplId } = req.params;
      if (HAS_POSTGRES) {
        await safeQuery(
          "DELETE FROM font_app_project_templates WHERE id = $1 AND project_id = $2",
          [tplId, projectId]
        );
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (data.projectTemplates && Array.isArray(data.projectTemplates[projectId])) {
          data.projectTemplates[projectId] = data.projectTemplates[projectId].filter((t: any) => t.id !== tplId);
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        }
      }
      projectTemplateImageCache.delete(tplId);
      return res.json({ success: true });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error deleting project template:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.put("/api/projects/:projectId/data-list/:id", async (req, res) => {
    try {
      const { projectId, id } = req.params;
      const { rowName, rowValues, sortOrder } = req.body;

      if (HAS_POSTGRES) {
        const result = await safeQuery(
          `UPDATE font_app_project_data
           SET row_name = COALESCE($3, row_name),
               row_values = COALESCE($4::jsonb, row_values),
               sort_order = COALESCE($5, sort_order),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND project_id = $2
           RETURNING id, project_id as "projectId", username, row_name as "rowName",
                     row_values as "rowValues", sort_order as "sortOrder",
                     created_at as "createdAt", updated_at as "updatedAt"`,
          [
            id,
            projectId,
            rowName !== undefined ? String(rowName) : null,
            rowValues !== undefined ? JSON.stringify(rowValues) : null,
            sortOrder !== undefined ? Number(sortOrder) : null
          ]
        );
        if (result.rowCount === 0) {
          return res.status(404).json({ success: false, message: "Item not found" });
        }
        return res.json({ success: true, item: result.rows[0] });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (!data.projectData) data.projectData = [];
        const idx = data.projectData.findIndex((d: any) => d.id === id && d.projectId === projectId);
        if (idx < 0) {
          return res.status(404).json({ success: false, message: "Item not found" });
        }
        const existing = data.projectData[idx];
        const updated = {
          ...existing,
          rowName: rowName !== undefined ? String(rowName) : existing.rowName,
          rowValues: rowValues !== undefined ? rowValues : existing.rowValues,
          sortOrder: sortOrder !== undefined ? Number(sortOrder) : existing.sortOrder,
          updatedAt: new Date().toISOString()
        };
        data.projectData[idx] = updated;
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        return res.json({ success: true, item: updated });
      }
    } catch (err) {
      console.error("Error updating project data item:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.delete("/api/projects/:projectId/data-list/:id", async (req, res) => {
    try {
      const { projectId, id } = req.params;
      if (HAS_POSTGRES) {
        await safeQuery("DELETE FROM font_app_project_data WHERE id = $1 AND project_id = $2", [id, projectId]);
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (data.projectData) {
          data.projectData = data.projectData.filter((d: any) => !(d.id === id && d.projectId === projectId));
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        }
      }
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting project data item:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  app.post("/api/projects/:projectId/data-list/bulk-delete", async (req, res) => {
    try {
      const { projectId } = req.params;
      const { ids } = req.body as { ids?: string[] };
      if (HAS_POSTGRES) {
        if (Array.isArray(ids) && ids.length > 0) {
          await safeQuery(
            "DELETE FROM font_app_project_data WHERE project_id = $1 AND id = ANY($2::text[])",
            [projectId, ids]
          );
        } else {
          await safeQuery("DELETE FROM font_app_project_data WHERE project_id = $1", [projectId]);
        }
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        if (data.projectData) {
          if (Array.isArray(ids) && ids.length > 0) {
            const idSet = new Set(ids);
            data.projectData = data.projectData.filter((d: any) => !(d.projectId === projectId && idSet.has(d.id)));
          } else {
            data.projectData = data.projectData.filter((d: any) => d.projectId !== projectId);
          }
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        }
      }
      res.json({ success: true });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error bulk deleting project data items:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Helper to parse date ranges for creation metrics
  function parseDateRange(range?: string, startDate?: string, endDate?: string) {
    if (range === "alltime" && !startDate && !endDate) {
      return { start: null, end: null };
    }

    let start: Date | null = null;
    let end: Date | null = null;

    if (startDate) {
      start = new Date(startDate);
    }
    if (endDate) {
      end = new Date(endDate);
    }

    if (!start || !end) {
      const now = new Date();
      if (range === "today") {
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      } else if (range === "yesterday") {
        const y = new Date(now);
        y.setDate(y.getDate() - 1);
        start = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
        end = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
      } else if (range === "week") {
        start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        end = now;
      } else if (range === "month") {
        start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        end = now;
      }
    }

    return { start, end };
  }

  // Fetch Image Creation Metrics with Date Range Filter for single project
  app.get("/api/images/:id/metrics", async (req, res) => {
    try {
      const { id } = req.params;
      const { range = "alltime", startDate, endDate } = req.query as {
        range?: string;
        startDate?: string;
        endDate?: string;
      };

      if (HAS_POSTGRES) {
        const imgRes = await safeQuery(
          `SELECT id, name, 
                  COALESCE(copies_count, 0) as "copiesCount", 
                  COALESCE(downloads_count, 0) as "downloadsCount", 
                  COALESCE(shares_count, 0) as "sharesCount" 
           FROM font_app_images WHERE id = $1`,
          [id]
        );
        if (!imgRes.rowCount || imgRes.rowCount === 0) {
          return res.status(404).json({ success: false, message: "Project not found" });
        }
        const imgRow = imgRes.rows[0];
        const allCopies = Number(imgRow.copiesCount || 0);
        const allDownloads = Number(imgRow.downloadsCount || 0);
        const allShares = Number(imgRow.sharesCount || 0);

        const { start, end } = parseDateRange(range, startDate, endDate);

        if (!start || !end) {
          return res.json({
            success: true,
            id,
            range: "alltime",
            copiesCount: allCopies,
            downloadsCount: allDownloads,
            sharesCount: allShares,
            creationsCount: allCopies + allDownloads + allShares
          });
        }

        const logsRes = await safeQuery(
          `SELECT 
             COUNT(*) FILTER (WHERE type = 'copy') as copies,
             COUNT(*) FILTER (WHERE type = 'download') as downloads,
             COUNT(*) FILTER (WHERE type = 'share') as shares,
             COUNT(*) as total
           FROM font_app_image_creations
           WHERE image_id = $1 AND created_at >= $2 AND created_at <= $3`,
          [id, start.toISOString(), end.toISOString()]
        );
        const lRow = logsRes.rows[0] || {};
        const copies = Number(lRow.copies || 0);
        const downloads = Number(lRow.downloads || 0);
        const shares = Number(lRow.shares || 0);
        return res.json({
          success: true,
          id,
          range,
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          copiesCount: copies,
          downloadsCount: downloads,
          sharesCount: shares,
          creationsCount: copies + downloads + shares
        });
      }

      res.status(404).json({ success: false, message: "Not implemented" });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error fetching metrics:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Admin: View Image Creation Metrics for Each User, Each Project
  app.get("/api/admin/creation-metrics", async (req, res) => {
    try {
      const { range = "alltime", startDate, endDate, username } = req.query as {
        range?: string;
        startDate?: string;
        endDate?: string;
        username?: string;
      };

      if (!HAS_POSTGRES) {
        return res.json({
          success: true,
          range: "alltime",
          summary: {
            totalCreations: 0,
            totalCopies: 0,
            totalDownloads: 0,
            totalShares: 0,
            totalProjects: 0,
            totalUsers: 0
          },
          users: []
        });
      }

      const { start, end } = parseDateRange(range, startDate, endDate);

      // 1. Fetch Users
      let usersQuery = "SELECT username, role FROM users";
      const usersParams: any[] = [];
      if (username) {
        usersQuery += " WHERE username = $1";
        usersParams.push(username);
      }
      usersQuery += " ORDER BY username ASC";
      const usersRes = await runWithSchema(() => safeQuery(usersQuery, usersParams));

      // 2. Fetch Projects and their Metrics
      let projectsRows: any[] = [];
      if (!start || !end) {
        // All-Time metrics
        let q = `
          SELECT 
            id,
            username,
            name,
            is_locked as "isLocked",
            created_at as "createdAt",
            COALESCE(copies_count, 0) as "copiesCount",
            COALESCE(downloads_count, 0) as "downloadsCount",
            COALESCE(shares_count, 0) as "sharesCount",
            (COALESCE(copies_count, 0) + COALESCE(downloads_count, 0) + COALESCE(shares_count, 0)) as "creationsCount"
          FROM font_app_images
        `;
        const qParams: any[] = [];
        if (username) {
          q += " WHERE username = $1";
          qParams.push(username);
        }
        q += ` ORDER BY "creationsCount" DESC, created_at DESC`;
        const pRes = await safeQuery(q, qParams);
        projectsRows = pRes.rows;
      } else {
        // Date-filtered metrics using pre-aggregated creation event logs (minimizes JOIN/GROUP BY memory)
        let q = `
          WITH filtered_creations AS (
            SELECT
              image_id,
              COUNT(*) FILTER (WHERE type = 'copy') as copies_count,
              COUNT(*) FILTER (WHERE type = 'download') as downloads_count,
              COUNT(*) FILTER (WHERE type = 'share') as shares_count,
              COUNT(*) as creations_count
            FROM font_app_image_creations
            WHERE created_at >= $1 AND created_at <= $2
            GROUP BY image_id
          )
          SELECT 
            img.id,
            img.username,
            img.name,
            img.is_locked as "isLocked",
            img.created_at as "createdAt",
            COALESCE(fc.copies_count, 0) as "copiesCount",
            COALESCE(fc.downloads_count, 0) as "downloadsCount",
            COALESCE(fc.shares_count, 0) as "sharesCount",
            COALESCE(fc.creations_count, 0) as "creationsCount"
          FROM font_app_images img
          LEFT JOIN filtered_creations fc ON fc.image_id = img.id
        `;
        const qParams: any[] = [start.toISOString(), end.toISOString()];
        if (username) {
          q += " WHERE img.username = $3";
          qParams.push(username);
        }
        q += ` ORDER BY "creationsCount" DESC, img.created_at DESC`;
        const pRes = await safeQuery(q, qParams);
        projectsRows = pRes.rows;
      }

      // Group projects by user
      const projectsByUser = new Map<string, any[]>();
      for (const row of projectsRows) {
        const u = row.username;
        if (!projectsByUser.has(u)) {
          projectsByUser.set(u, []);
        }
        projectsByUser.get(u)!.push({
          id: row.id,
          name: row.name,
          imageUrl: `/api/images/${row.id}/image`,
          isLocked: !!row.isLocked,
          createdAt: row.createdAt,
          copiesCount: Number(row.copiesCount || 0),
          downloadsCount: Number(row.downloadsCount || 0),
          sharesCount: Number(row.sharesCount || 0),
          creationsCount: Number(row.creationsCount || 0)
        });
      }

      let grandTotalCreations = 0;
      let grandTotalCopies = 0;
      let grandTotalDownloads = 0;
      let grandTotalShares = 0;
      const grandTotalProjects = projectsRows.length;

      const userResults = usersRes.rows.map(userRow => {
        const uProjects = projectsByUser.get(userRow.username) || [];
        let userCreations = 0;
        let userCopies = 0;
        let userDownloads = 0;
        let userShares = 0;

        for (const p of uProjects) {
          userCreations += p.creationsCount;
          userCopies += p.copiesCount;
          userDownloads += p.downloadsCount;
          userShares += p.sharesCount;
        }

        grandTotalCreations += userCreations;
        grandTotalCopies += userCopies;
        grandTotalDownloads += userDownloads;
        grandTotalShares += userShares;

        return {
          username: userRow.username,
          role: userRow.role,
          totalCreations: userCreations,
          totalCopies: userCopies,
          totalDownloads: userDownloads,
          totalShares: userShares,
          projectCount: uProjects.length,
          projects: uProjects
        };
      });

      // Sort users by totalCreations desc, then projectCount desc
      userResults.sort((a, b) => b.totalCreations - a.totalCreations || b.projectCount - a.projectCount);

      return res.json({
        success: true,
        range,
        startDate: start ? start.toISOString() : undefined,
        endDate: end ? end.toISOString() : undefined,
        summary: {
          totalCreations: grandTotalCreations,
          totalCopies: grandTotalCopies,
          totalDownloads: grandTotalDownloads,
          totalShares: grandTotalShares,
          totalProjects: grandTotalProjects,
          totalUsers: userResults.length
        },
        users: userResults
      });
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error fetching admin creation metrics:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Admin: Copy a project (image, layers, optional saved data list & layout settings) to one or more user accounts
  app.post("/api/admin/projects/:projectId/copy", async (req, res) => {
    try {
      const authHeader = req.headers["x-sync-auth"];
      if (!authHeader || typeof authHeader !== "string") {
        return res.status(403).json({ success: false, message: "Unauthorized: Admin authentication required" });
      }

      const requester = Buffer.from(authHeader, "base64").toString("utf-8").trim();
      const { projectId } = req.params;
      const {
        targetUsername,
        targetUsernames,
        newName,
        includeDataList = true,
        includeDataSettings = true,
        preserveLock = false,
      } = req.body as {
        targetUsername?: string;
        targetUsernames?: string[];
        newName?: string;
        includeDataList?: boolean;
        includeDataSettings?: boolean;
        preserveLock?: boolean;
      };

      const rawTargets = Array.isArray(targetUsernames)
        ? targetUsernames
        : targetUsername
          ? [targetUsername]
          : [];
      const cleanTargets = Array.from(
        new Set(rawTargets.map(u => String(u || "").trim()).filter(Boolean))
      );

      if (cleanTargets.length === 0) {
        return res.status(400).json({ success: false, message: "Please select at least one target account" });
      }

      if (HAS_POSTGRES) {
        await initDb();

        // Verify requester is an admin
        const adminRes = await safeQuery(
          "SELECT username, role FROM users WHERE LOWER(TRIM(username)) = LOWER($1)",
          [requester]
        );
        const adminUser = adminRes.rows[0];
        if (!adminUser || adminUser.role !== "admin") {
          return res.status(403).json({ success: false, message: "Unauthorized: Admin access required" });
        }

        // Verify source project exists
        const sourceRes = await safeQuery(
          `SELECT id, username, image_url, layers, name, is_locked
           FROM font_app_images
           WHERE id = $1`,
          [projectId]
        );
        if (!sourceRes.rowCount || sourceRes.rowCount === 0) {
          return res.status(404).json({ success: false, message: "Source project not found" });
        }
        const source = sourceRes.rows[0];

        // Resolve canonical usernames for all requested targets
        const usersRes = await safeQuery(
          "SELECT username FROM users WHERE username = ANY($1::text[])",
          [cleanTargets]
        );
        const validUserSet = new Set(usersRes.rows.map((r: any) => r.username));
        const missingUsers = cleanTargets.filter(u => !validUserSet.has(u));
        if (missingUsers.length > 0) {
          return res.status(404).json({
            success: false,
            message: `Target account not found: ${missingUsers.join(", ")}`,
          });
        }

        // Load optional saved data list & grouping settings once
        const dataRows = includeDataList
          ? (
              await safeQuery(
                `SELECT row_name, row_values, sort_order
                 FROM font_app_project_data
                 WHERE project_id = $1
                 ORDER BY sort_order ASC, created_at ASC`,
                [projectId]
              )
            ).rows
          : [];

        const settingsRow = includeDataSettings
          ? (
              await safeQuery(
                `SELECT group_by_layer_id, group_config, api_config
                 FROM font_app_project_data_settings
                 WHERE project_id = $1`,
                [projectId]
              )
            ).rows[0] || null
          : null;

        const targetName =
          typeof newName === "string" && newName.trim()
            ? newName.trim()
            : source.name || "Copied Project";
        const targetLocked = preserveLock ? Boolean(source.is_locked) : false;
        const serializedLayers = JSON.stringify(source.layers || []);

        const copiedProjects: any[] = [];

        for (let idx = 0; idx < cleanTargets.length; idx++) {
          const targetUser = cleanTargets[idx];
          const newProjectId = `${Math.random().toString(36).slice(2, 9)}${idx}${Date.now().toString(36).slice(-4)}`;

          const insertRes = await safeQuery(
            `INSERT INTO font_app_images
               (id, username, image_url, layers, name, is_locked, copies_count, downloads_count, shares_count)
             VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0)
             RETURNING id, username, layers, name, is_locked as "isLocked", created_at as "createdAt"`,
            [
              newProjectId,
              targetUser,
              source.image_url || "",
              serializedLayers,
              targetName,
              targetLocked,
            ]
          );

          const inserted = insertRes.rows[0];

          if (dataRows.length > 0) {
            const CHUNK_SIZE = 100;
            const baseTime = Date.now().toString(36);
            for (let start = 0; start < dataRows.length; start += CHUNK_SIZE) {
              const chunk = dataRows.slice(start, start + CHUNK_SIZE);
              const valueTuples: string[] = [];
              const batchParams: any[] = [];
              chunk.forEach((r: any, chunkIdx: number) => {
                const rIdx = start + chunkIdx;
                const newRowId = `pdi_${baseTime}_${idx}_${rIdx}_${Math.random().toString(36).slice(2, 6)}`;
                const base = chunkIdx * 6;
                valueTuples.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}::jsonb, $${base + 6})`);
                batchParams.push(
                  newRowId,
                  newProjectId,
                  targetUser,
                  r.row_name || "",
                  JSON.stringify(r.row_values || {}),
                  Number(r.sort_order ?? rIdx)
                );
              });
              await safeQuery(
                `INSERT INTO font_app_project_data (id, project_id, username, row_name, row_values, sort_order)
                 VALUES ${valueTuples.join(", ")}`,
                batchParams
              );
            }
          }

          const templateRows = (
            await safeQuery(
              `SELECT id, name, image_data
               FROM font_app_project_templates
               WHERE project_id = $1
               ORDER BY created_at ASC`,
              [projectId]
            )
          ).rows;

          const tplIdMap = new Map<string, string>();
          if (templateRows.length > 0) {
            const tplTuples: string[] = [];
            const tplParams: any[] = [];
            const baseTime = Date.now().toString(36);
            for (let tIdx = 0; tIdx < templateRows.length; tIdx++) {
              const tpl = templateRows[tIdx];
              const newTplId = `tpl_${baseTime}_${idx}_${tIdx}_${Math.random().toString(36).slice(2, 6)}`;
              tplIdMap.set(tpl.id, newTplId);
              const base = tIdx * 4;
              tplTuples.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`);
              tplParams.push(newTplId, newProjectId, tpl.name || "Template Image", tpl.image_data || "");
            }
            await safeQuery(
              `INSERT INTO font_app_project_templates (id, project_id, name, image_data)
               VALUES ${tplTuples.join(", ")}`,
              tplParams
            );
          }

          if (settingsRow) {
            const copiedConfig = JSON.parse(JSON.stringify(settingsRow.group_config || {}));
            if (copiedConfig.imageRules && typeof copiedConfig.imageRules === "object") {
              for (const k of ["maleTemplateId", "femaleTemplateId", "multipleTemplateId", "singleFallbackTemplateId"]) {
                if (copiedConfig.imageRules[k] && tplIdMap.has(copiedConfig.imageRules[k])) {
                  copiedConfig.imageRules[k] = tplIdMap.get(copiedConfig.imageRules[k]);
                }
              }
            }
            if (copiedConfig.groupImageOverrides && typeof copiedConfig.groupImageOverrides === "object") {
              for (const gk of Object.keys(copiedConfig.groupImageOverrides)) {
                const ov = copiedConfig.groupImageOverrides[gk];
                if (ov && tplIdMap.has(ov)) {
                  copiedConfig.groupImageOverrides[gk] = tplIdMap.get(ov);
                }
              }
            }
            await safeQuery(
              `INSERT INTO font_app_project_data_settings (project_id, group_by_layer_id, group_config, api_config)
               VALUES ($1, $2, $3::jsonb, $4::jsonb)
               ON CONFLICT (project_id) DO UPDATE SET
                 group_by_layer_id = EXCLUDED.group_by_layer_id,
                 group_config = EXCLUDED.group_config,
                 api_config = EXCLUDED.api_config,
                 updated_at = CURRENT_TIMESTAMP`,
              [
                newProjectId,
                settingsRow.group_by_layer_id || "",
                JSON.stringify(copiedConfig),
                settingsRow.api_config ? JSON.stringify(settingsRow.api_config) : null,
              ]
            );
          }

          copiedProjects.push({
            id: inserted.id,
            username: inserted.username,
            imageUrl: `/api/images/${inserted.id}/image`,
            layers: inserted.layers || [],
            name: inserted.name,
            isLocked: Boolean(inserted.isLocked),
            createdAt: inserted.createdAt,
            copiesCount: 0,
            downloadsCount: 0,
            sharesCount: 0,
            creationsCount: 0,
            copiedDataCount: dataRows.length,
          });
        }

        return res.json({
          success: true,
          copiedCount: copiedProjects.length,
          copiedProjects,
          copiedDataRows: dataRows.length,
        });
      } else {
        ensureFallbackDataFile();
        const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
        const adminUser = (data.users || []).find(
          (u: any) => String(u.username || "").trim().toLowerCase() === requester.toLowerCase()
        );
        if (!adminUser || adminUser.role !== "admin") {
          return res.status(403).json({ success: false, message: "Unauthorized: Admin access required" });
        }

        const source = (data.images || []).find((img: any) => img.id === projectId);
        if (!source) {
          return res.status(404).json({ success: false, message: "Source project not found" });
        }

        const validUserSet = new Set((data.users || []).map((u: any) => u.username));
        const missingUsers = cleanTargets.filter(u => !validUserSet.has(u));
        if (missingUsers.length > 0) {
          return res.status(404).json({
            success: false,
            message: `Target account not found: ${missingUsers.join(", ")}`,
          });
        }

        const sourceDataRows = includeDataList
          ? (data.projectData || []).filter((d: any) => d.projectId === projectId)
          : [];
        const sourceSettings =
          includeDataSettings && data.projectDataSettings
            ? data.projectDataSettings[projectId] || null
            : null;

        const targetName =
          typeof newName === "string" && newName.trim()
            ? newName.trim()
            : source.name || "Copied Project";
        const targetLocked = preserveLock ? Boolean(source.isLocked) : false;

        if (!data.images) data.images = [];
        if (includeDataList && !data.projectData) data.projectData = [];
        if (includeDataSettings && !data.projectDataSettings) data.projectDataSettings = {};

        const copiedProjects: any[] = [];
        for (let idx = 0; idx < cleanTargets.length; idx++) {
          const targetUser = cleanTargets[idx];
          const newProjectId = `${Math.random().toString(36).slice(2, 9)}${idx}${Date.now().toString(36).slice(-4)}`;
          const now = new Date().toISOString();

          const newProj = {
            ...source,
            id: newProjectId,
            username: targetUser,
            name: targetName,
            isLocked: targetLocked,
            createdAt: now,
            copiesCount: 0,
            downloadsCount: 0,
            sharesCount: 0,
            layers: JSON.parse(JSON.stringify(source.layers || [])),
          };
          data.images.push(newProj);

          sourceDataRows.forEach((r: any, rIdx: number) => {
            data.projectData.push({
              ...r,
              id: `pdi_${Date.now().toString(36)}_${idx}_${rIdx}_${Math.random().toString(36).slice(2, 6)}`,
              projectId: newProjectId,
              username: targetUser,
              createdAt: now,
              updatedAt: now,
            });
          });

          if (sourceSettings) {
            data.projectDataSettings[newProjectId] = {
              ...sourceSettings,
              projectId: newProjectId,
              updatedAt: now,
            };
          }

          copiedProjects.push({
            ...newProj,
            creationsCount: 0,
            copiedDataCount: sourceDataRows.length,
          });
        }

        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        return res.json({
          success: true,
          copiedCount: copiedProjects.length,
          copiedProjects,
          copiedDataRows: sourceDataRows.length,
        });
      }
    } catch (err) {
      if (handleKnownDbError(res, err)) return;
      console.error("Error copying project to another account:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // Ensure unknown /api routes return JSON 404 instead of falling through to SPA index.html
  app.use("/api", (req, res) => {
    res.status(404).json({
      success: false,
      message: `API endpoint not found: ${req.method} ${req.url}`,
    });
  });

  // Error handler
  app.use((err: any, req: any, res: any, next: any) => {
    if (handleKnownDbError(res, err)) {
      return;
    }
    console.error("Unhandled error:", err);
    res.status(500).json({ success: false, message: "Internal server error" });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", async () => {
    await initDb();
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

console.log("Calling startServer()...");
startServer().catch(err => {
  console.error("Failed to start server:", err);
});
