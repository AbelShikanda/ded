import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface AppConfig {
  env: string;
  port: number;
  host: string;
  dbPath: string;
  uploadDir: string;
  webOrigins: string[];
  appUrl: string;
  cookieSecure: boolean;
  appSecret: Buffer;
  exposeDevTokens: boolean;
  sessionTtlDays: number;
  maxUploadBytes: number;
}

function loadSecret(dataDir: string): Buffer {
  const fromEnv = process.env.APP_SECRET;
  if (fromEnv && fromEnv.length >= 32) {
    return crypto.createHash('sha256').update(fromEnv).digest();
  }
  const secretFile = path.join(dataDir, '.app-secret');
  if (fs.existsSync(secretFile)) {
    return Buffer.from(fs.readFileSync(secretFile, 'utf8').trim(), 'hex');
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const secret = crypto.randomBytes(32);
  fs.writeFileSync(secretFile, secret.toString('hex'), { mode: 0o600 });
  return secret;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const env = process.env.NODE_ENV ?? 'development';
  const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
  const isProd = env === 'production';
  const webOrigins = (process.env.WEB_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',').map((s) => s.trim()).filter(Boolean);
  const cfg: AppConfig = {
    env,
    port: Number(process.env.PORT ?? 8400),
    host: process.env.HOST ?? '0.0.0.0',
    dbPath: process.env.DB_PATH ?? path.join(dataDir, 'ded.sqlite'),
    uploadDir: process.env.UPLOAD_DIR ?? path.join(dataDir, 'uploads'),
    webOrigins,
    appUrl: (process.env.APP_URL ?? webOrigins[0] ?? 'http://localhost:5173').replace(/\/+$/, ''),
    cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
    appSecret: loadSecret(dataDir),
    exposeDevTokens: process.env.EXPOSE_DEV_TOKENS ? process.env.EXPOSE_DEV_TOKENS === 'true' : !isProd,
    sessionTtlDays: Number(process.env.SESSION_TTL_DAYS ?? 30),
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 25 * 1024 * 1024),
    ...overrides,
  };
  return cfg;
}
