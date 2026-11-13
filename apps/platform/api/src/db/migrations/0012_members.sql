-- Members: admins manage everything; a member is an employee who signs in
-- with their own mailbox address and sees only the mailboxes in
-- inbox_access (their own, plus any shared ones an admin gives them).
-- Additive only: the previous release keeps working on this schema.

-- Everyone who exists today claimed the instance: they stay admins.
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin';
--> statement-breakpoint
-- 'invited' (no password yet), 'active', 'paused'. Only 'active' signs in.
ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
--> statement-breakpoint
-- Where invite and password-reset links go. Never used to sign in.
ALTER TABLE users ADD COLUMN contact_email TEXT;
--> statement-breakpoint
-- Who may open which inbox address. A member's own mailbox is the address
-- equal to their sign-in email; any other row is a shared inbox.
CREATE TABLE IF NOT EXISTS inbox_access (
  address_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (address_id, user_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_inbox_access_user ON inbox_access(user_id);
--> statement-breakpoint
-- Invite and password-reset links. Only the SHA-256 of the token is kept;
-- each works once and expires.
CREATE TABLE IF NOT EXISTS user_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_user_tokens_user ON user_tokens(user_id, kind);
--> statement-breakpoint
-- Key owner (NULL = an admin key from before members existed) and what the
-- key may do: 'full' = the whole API (admins only), 'inbox' = the inbox
-- routes for the owner's mailboxes. address_id narrows an inbox key to one.
ALTER TABLE api_keys ADD COLUMN user_id TEXT;
--> statement-breakpoint
ALTER TABLE api_keys ADD COLUMN scope TEXT NOT NULL DEFAULT 'full';
--> statement-breakpoint
ALTER TABLE api_keys ADD COLUMN address_id TEXT;
--> statement-breakpoint
-- Who sent a dashboard compose/reply or an inbox-key reply ("Kai replied"),
-- kept as the email at the time so it survives the person being removed.
ALTER TABLE messages ADD COLUMN sent_by TEXT;
