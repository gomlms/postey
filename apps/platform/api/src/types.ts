import type { EmailBinding } from '@postey/shared';

export type Bindings = {
  DB: D1Database;
  BODIES: R2Bucket;
  ASSETS?: Fetcher;
  /** Absent on instances deployed before v0.0.27 - update to enable test sends. */
  EMAIL?: EmailBinding;
  ENVIRONMENT: string;
  SEND_URL?: string;
  POSTEY_VERSION?: string;
  DEPLOY_INSTANCE_ID?: string;
  SENDING_DOMAIN?: string;
  /** One-time code the first sign-up must present (set by the wizard). */
  CLAIM_TOKEN?: string;
  /** The Cloudflare account and instance name, stamped by the deploy engine
   *  (absent on instances deployed before v0.0.50). */
  CF_ACCOUNT_ID?: string;
  POSTEY_INSTANCE?: string;
  /** Live inbox updates hub. Absent on instances deployed before v0.0.47. */
  INBOX_HUB?: DurableObjectNamespace;
};

export type SessionUser = {
  id: string;
  email: string;
  /** 'admin' sees and manages everything; anything else is a member. */
  role: string;
};

export type Variables = {
  user?: SessionUser;
  /** A member's mailboxes, loaded once per request (lib/access.ts). */
  access?: import('./lib/access').MailScope;
};
