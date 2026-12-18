import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SYNCABLE_ENTITIES, type SyncPushOp } from '@ded/shared';
import type { AppContext } from '../context.js';
import { getAuth, requireAuth } from '../lib/http.js';
import { parseBody } from '../lib/validate.js';
import { pullSyncChanges, pushSyncOps } from '../services/sync.js';

const opSchema = z.object({
  entity: z.enum(SYNCABLE_ENTITIES as [string, ...string[]]),
  id: z.string().min(1).max(160),
  op: z.enum(['upsert', 'delete']),
  baseVersion: z.number().int().min(0).default(0),
  data: z.record(z.unknown()).optional(),
  clientUpdatedAt: z.string().optional(),
  force: z.boolean().optional(),
  resolution: z.enum(['local', 'server']).optional(),
});

export function registerSyncRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx;

  app.post('/push', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ ops: z.array(opSchema).max(250) }), req.body);
    const result = pushSyncOps(db, auth.userId, body.ops as unknown as SyncPushOp[]);
    return result;
  });

  app.get('/pull', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const q = req.query as { cursor?: string; limit?: string };
    const cursor = Math.max(0, Number(q.cursor ?? 0) || 0);
    const limit = Math.max(1, Math.min(500, Number(q.limit ?? 300) || 300));
    return pullSyncChanges(db, auth.userId, cursor, limit);
  });
}
