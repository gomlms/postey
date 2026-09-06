-- Full RFC 5322 References chain of inbound mail. Replies re-emit it (plus the
-- inbound Message-ID) so clients that key conversations off the whole
-- ancestry - Outlook most of all - keep our answer in the original thread.
-- Rows from before this column fall back to the parent send's Message-ID.
ALTER TABLE inbox_messages ADD COLUMN references_header TEXT;
