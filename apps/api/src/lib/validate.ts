import { z } from 'zod';
import { badRequest } from './errors.js';

export function parseBody<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw badRequest('Validation failed', 'validation_error', result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return result.data;
}
export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z.string().min(10, 'Password must be at least 10 characters').max(200);
export const pinSchema = z.string().regex(/^(\d{4}|\d{6})$/, 'PIN must be 4 or 6 digits');
