-- Indexes for queries that ran as full table scans, each on a hot path.
-- Additive only: safe to apply before the new workers are live.

-- Every delivery event joins back to its message by Cloudflare's id, and
-- inbound threading looks up References against it.
CREATE INDEX IF NOT EXISTS idx_messages_provider_id ON messages(provider_message_id);
--> statement-breakpoint
-- The events fallback match (recipient + subject within 72 h).
CREATE INDEX IF NOT EXISTS idx_recipients_address ON message_recipients(address);
--> statement-breakpoint
-- The suppression check on every send. The existing unique index leads
-- with COALESCE(domain_id, ''), which a lookup by address can't use.
CREATE INDEX IF NOT EXISTS idx_suppressions_address ON suppressions(address);
--> statement-breakpoint
-- Inbox list: our replies inside the listed threads.
CREATE INDEX IF NOT EXISTS idx_messages_reply_to_inbox ON messages(in_reply_to_inbox_id)
  WHERE in_reply_to_inbox_id IS NOT NULL;
--> statement-breakpoint
-- Inbox list: "has this sent thread been answered yet?"
CREATE INDEX IF NOT EXISTS idx_inbox_reply_to_message ON inbox_messages(reply_to_message_id)
  WHERE reply_to_message_id IS NOT NULL;
--> statement-breakpoint
-- Inbox list: threads started from the dashboard (no API key, not a reply).
CREATE INDEX IF NOT EXISTS idx_messages_dashboard_sent ON messages(created_at DESC)
  WHERE api_key_id IS NULL AND in_reply_to_inbox_id IS NULL;
--> statement-breakpoint
-- Overview's "in flight" count, polled every 30 s.
CREATE INDEX IF NOT EXISTS idx_messages_in_flight ON messages(status)
  WHERE status IN ('queued', 'sending', 'scheduled', 'deferred');
