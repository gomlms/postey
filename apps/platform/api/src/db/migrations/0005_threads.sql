-- Precomputed conversation id. thread_id is the id of the thread's root (the
-- first message in the exchange, msg_ or inb_), stamped on every row at
-- insert time, so a conversation is one indexed lookup instead of a
-- recursive walk over the reply links. Existing rows are backfilled here by
-- walking the links once: reply_to_message_id (inbound -> our send) and
-- in_reply_to_inbox_id (our send -> inbound) alternate up to the root.
ALTER TABLE messages ADD COLUMN thread_id TEXT;
ALTER TABLE inbox_messages ADD COLUMN thread_id TEXT;
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, created_at);
CREATE INDEX IF NOT EXISTS idx_inbox_messages_thread ON inbox_messages(thread_id, created_at);

WITH RECURSIVE up(id, node, nkind, depth) AS MATERIALIZED (
  SELECT id, id, 'inb', 0 FROM inbox_messages
  UNION ALL
  SELECT u.id, im.reply_to_message_id, 'msg', u.depth + 1
    FROM up u JOIN inbox_messages im ON im.id = u.node
    WHERE u.nkind = 'inb' AND im.reply_to_message_id IS NOT NULL AND u.depth < 60
  UNION ALL
  SELECT u.id, m.in_reply_to_inbox_id, 'inb', u.depth + 1
    FROM up u JOIN messages m ON m.id = u.node
    WHERE u.nkind = 'msg' AND m.in_reply_to_inbox_id IS NOT NULL AND u.depth < 60
),
ranked AS (
  SELECT id, node, ROW_NUMBER() OVER (PARTITION BY id ORDER BY depth DESC) AS rn FROM up
)
UPDATE inbox_messages SET thread_id = ranked.node
  FROM ranked WHERE ranked.id = inbox_messages.id AND ranked.rn = 1 AND inbox_messages.thread_id IS NULL;

WITH RECURSIVE up(id, node, nkind, depth) AS MATERIALIZED (
  SELECT id, id, 'msg', 0 FROM messages
  UNION ALL
  SELECT u.id, im.reply_to_message_id, 'msg', u.depth + 1
    FROM up u JOIN inbox_messages im ON im.id = u.node
    WHERE u.nkind = 'inb' AND im.reply_to_message_id IS NOT NULL AND u.depth < 60
  UNION ALL
  SELECT u.id, m.in_reply_to_inbox_id, 'inb', u.depth + 1
    FROM up u JOIN messages m ON m.id = u.node
    WHERE u.nkind = 'msg' AND m.in_reply_to_inbox_id IS NOT NULL AND u.depth < 60
),
ranked AS (
  SELECT id, node, ROW_NUMBER() OVER (PARTITION BY id ORDER BY depth DESC) AS rn FROM up
)
UPDATE messages SET thread_id = ranked.node
  FROM ranked WHERE ranked.id = messages.id AND ranked.rn = 1 AND messages.thread_id IS NULL;
