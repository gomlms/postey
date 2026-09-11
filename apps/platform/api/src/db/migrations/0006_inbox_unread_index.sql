-- Unread mail is a small set, so index only those rows. The sidebar asks
-- "does this address have anything unread?" per address; with this partial
-- index that is one probe into an index holding only unread rows, whatever
-- the size of the inbox.
CREATE INDEX IF NOT EXISTS idx_inbox_messages_unread ON inbox_messages(address_id) WHERE read_at IS NULL;
