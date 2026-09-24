/**
 * zValidator with Postey's error contract. The stock hook answers
 * `{ success: false, error: ZodError }`, which the dashboard rendered as
 * "[object Object]". This answers `{ error: "field: message" }` like every
 * other route.
 */
import { zValidator } from '@hono/zod-validator';
import type { ValidationTargets } from 'hono';
import type { ZodSchema } from 'zod';

export const validate = <T extends ZodSchema, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T
) =>
  zValidator(target, schema, (result, c) => {
    if (result.success) return;
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return c.json({ error: `${where}${issue?.message ?? 'Invalid request'}` }, 400);
  });
