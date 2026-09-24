import type { EmailBinding, WebhookJob } from '@postey/shared';

export type Bindings = {
  DB: D1Database;
  BODIES: R2Bucket;
  EMAIL: EmailBinding;
  ENVIRONMENT: string;
  /** Producer on the events queue for webhook jobs; absent until the
   *  wizard adds the binding (webhooks then deliver inline). */
  WEBHOOKS?: Queue<WebhookJob>;
};
