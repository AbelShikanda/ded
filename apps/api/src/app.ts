import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import { APP_NAME, APP_VERSION } from '@ded/shared';
import type { AppContext } from './context.js';
import { HttpError } from './lib/errors.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAccountRoutes } from './routes/account.js';
import { registerSyncRoutes } from './routes/sync.js';
import { registerFileRoutes } from './routes/files.js';
import { registerKnowledgeRoutes } from './routes/knowledge.js';
import { registerSharingRoutes } from './routes/sharing.js';
import { registerAiRoutes } from './routes/ai.js';

export async function buildApp(ctx: AppContext): Promise<FastifyInstance> {
  const { config } = ctx;
  const app = Fastify({
    logger: config.env === 'test' ? false : { level: process.env.LOG_LEVEL ?? 'info' },
    bodyLimit: 8 * 1024 * 1024,
    trustProxy: true,
  });

  await app.register(cookie);
  await app.register(cors, {
    credentials: true,
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (config.webOrigins.includes(origin)) return cb(null, true);
      if (config.env !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, true);
      return cb(new Error('Origin not allowed'), false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'x-requested-with'],
  });
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: config.maxUploadBytes, files: 2 } });

  app.decorateRequest('appDb', null as any);
  app.decorateRequest('appConfig', null as any);
  app.addHook('onRequest', async (req, reply) => {
    (req as any).appDb = ctx.db;
    (req as any).appConfig = config;
    const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
    if (mutating && req.url.startsWith('/api/')) {
      if (req.headers['x-requested-with'] !== 'ded-web') {
        return reply.code(403).send({ error: { code: 'csrf_failed', message: 'Missing required request header' } });
      }
      const origin = req.headers.origin;
      if (origin && !config.webOrigins.includes(origin) && !(config.env !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
        return reply.code(403).send({ error: { code: 'origin_not_allowed', message: 'Request origin is not allowed' } });
      }
    }
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) } });
    }
    if (err?.statusCode === 429) {
      return reply.code(429).send({ error: { code: 'rate_limited', message: 'Too many requests. Please wait a moment and try again.' } });
    }
    if (err?.statusCode === 413 || err?.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({ error: { code: 'file_too_large', message: 'The uploaded file is too large.' } });
    }
    if (err?.validation) {
      return reply.code(400).send({ error: { code: 'validation_error', message: err.message } });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: { code: 'internal_error', message: 'An unexpected server error occurred.' } });
  });

  app.setNotFoundHandler((req, reply) => {
    reply.code(404).send({ error: { code: 'not_found', message: `Route not found: ${req.method} ${req.url}` } });
  });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    reply.header('X-Permitted-Cross-Domain-Policies', 'none');
    if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) {
      reply.header('Cache-Control', 'no-store');
      reply.header('Pragma', 'no-cache');
    }
    return payload;
  });

  app.get('/api/health', async () => ({
    ok: true,
    name: APP_NAME,
    version: APP_VERSION,
    time: new Date().toISOString(),
  }));

  app.get('/api/ready', async (req, reply) => {
    try {
      ctx.db.prepare('SELECT 1').get();
      return { ok: true, database: 'ready', uptimeSeconds: Math.round(process.uptime()), time: new Date().toISOString() };
    } catch (err) {
      req.log.error({ err }, 'readiness check failed');
      return reply.code(503).send({ ok: false, database: 'unavailable' });
    }
  });

  await app.register(async (scope) => registerAccountRoutes(scope, ctx), { prefix: '/api/account' });
  await app.register(async (scope) => registerSyncRoutes(scope, ctx), { prefix: '/api/sync' });
  await app.register(async (scope) => registerFileRoutes(scope, ctx), { prefix: '/api/files' });
  await app.register(async (scope) => registerKnowledgeRoutes(scope, ctx), { prefix: '/api/knowledge' });
  await app.register(async (scope) => registerSharingRoutes(scope, ctx), { prefix: '/api/sharing' });
  await app.register(async (scope) => registerAiRoutes(scope, ctx), { prefix: '/api/ai' });
  await app.register(async (scope) => registerAuthRoutes(scope, ctx), { prefix: '/api/auth' });

  return app;
}
