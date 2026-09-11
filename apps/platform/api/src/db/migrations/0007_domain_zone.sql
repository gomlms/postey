-- The Cloudflare zone that holds each domain (acme.dev for mail.acme.dev),
-- read from public DNS (SOA) when the domain is added. Lets a subdomain
-- reuse the zone_id Postey already knows, so the setup checklist can deep
-- link to the right zone's Email Routing tabs.
ALTER TABLE domains ADD COLUMN zone_name TEXT;
