-- Indexes for queries that scanned rows on every poll or nightly job.
-- Additive only: safe to apply before the new workers are live.

-- Email log status chips and Overview's 7-day breakdown, both polled every
-- 30 s: COUNT(*) ... WHERE created_at > ? GROUP BY status, answered from
-- the index alone instead of every row in the window.
CREATE INDEX IF NOT EXISTS idx_messages_created_status ON messages(created_at, status);
--> statement-breakpoint
-- Turning receiving off / deleting a domain purges its inbox by domain (and
-- the confirmation counts it first); a domain-scoped key pages its replies
-- newest first by (created_at, id).
CREATE INDEX IF NOT EXISTS idx_inbox_messages_domain ON inbox_messages(domain_id, created_at DESC, id DESC);
--> statement-breakpoint
-- A webhook's delivery drawer (newest 50) and deleting a webhook.
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_hook ON webhook_deliveries(webhook_id, last_attempt_at DESC);
--> statement-breakpoint
-- Nightly pruning of old delivery history and event timelines.
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_attempt ON webhook_deliveries(last_attempt_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_events_created ON message_events(created_at);
