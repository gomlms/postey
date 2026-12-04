# Self-hosting without postey.app

The [postey.app](https://postey.app) wizard is the easiest way to install Postey,
and the only path that gets one-click updates. If you'd rather not hand a
Cloudflare token to a website at all, you can install the same Workers yourself
with `wrangler`. This page is that path. It does by hand what the wizard's deploy
engine (`apps/home/api/src/deploy/engine.ts`) does through the Cloudflare API.

## Before you start

- A Cloudflare account on the **Workers Paid** plan (Queues and Email Sending need it).
- A **workers.dev subdomain** registered (Cloudflare dashboard → Workers & Pages).
- A domain on Cloudflare that you'll send from. You set up Email Sending and Email
  Routing on it later, from Postey's dashboard, which walks you through it.
- Bun and Node ≥ 20, and `npx wrangler login` done for that account.

The examples use the instance name `postey`. Every resource is named after it
(`postey-api`, `postey-db`, ...). To run a second instance in the same account,
pick another name and use it everywhere below.

## 1. Get the code

```sh
git clone https://github.com/shivamanupadi/postey.git && cd postey
git checkout "$(git tag --sort=-v:refname | head -1)"   # the latest release
bun install
```

## 2. Create the resources

```sh
npx wrangler d1 create postey-db                  # note the database_id it prints
npx wrangler r2 bucket create postey-bodies
npx wrangler queues create postey-events-queue
npx wrangler queues create postey-events-dlq
```

## 3. Write the Worker configs

Each platform Worker has an example config. Copy them and fill in the values
marked `<...>` (your D1 id, account id, workers.dev subdomain, sending domain).
The copies are git-ignored.

```sh
for w in api send inbound; do
  cp apps/platform/$w/wrangler.selfhost.example.toml apps/platform/$w/wrangler.selfhost.toml
done
```

## 4. Create the database schema

```sh
cd apps/platform/api
npx wrangler d1 migrations apply postey-db --remote -c wrangler.selfhost.toml
cd ../../..
```

## 5. Lock the first sign-up

Workers get predictable `workers.dev` addresses. Until someone signs up, the
dashboard's first sign-up becomes its admin. A `CLAIM_TOKEN` secret makes that
sign-up require a code only you know. Set it **before** the dashboard goes live:

```sh
openssl rand -hex 12          # keep this code: you'll enter it at first sign-up
cd apps/platform/api
npx wrangler secret put CLAIM_TOKEN -c wrangler.selfhost.toml
cd ../../..
```

If the Worker doesn't exist yet, wrangler offers to create it. Say yes.

## 6. Build and deploy

Order matters. The inbound Worker binds the dashboard Worker's Durable Object,
so the dashboard Worker goes first.

```sh
bun run --cwd apps/platform/web build              # the dashboard SPA
(cd apps/platform/send    && npx wrangler deploy -c wrangler.selfhost.toml)
(cd apps/platform/api     && npx wrangler deploy -c wrangler.selfhost.toml)
(cd apps/platform/inbound && npx wrangler deploy -c wrangler.selfhost.toml)
```

## 7. Subscribe to delivery events

This lets Postey see deliveries, bounces and complaints. Without it, sends still go
out, but their status stays at `sent`.

```sh
npx wrangler queues subscription create postey-events-queue \
  --source email.sending --zone-id <zone id of your sending domain> \
  --domain <mail.example.com> \
  --events message.delivered,message.deferred,message.bounced,message.failed,message.rejected,message.complained
```

## 8. Check it and sign up

```sh
curl https://postey-api.<your-subdomain>.workers.dev/api/health
curl https://postey-send.<your-subdomain>.workers.dev/health
```

Both answer `"ok"`. Open `https://postey-api.<your-subdomain>.workers.dev`, sign up
with the claim code from step 5, then add your domain under **Domains**. The domain
page walks you through Email Sending and Email Routing.

Optional: the wizard also stores your sending domain's zone id, which makes the
dashboard's links into the Cloudflare dashboard open the right zone. To do the
same:

```sh
cd apps/platform/api
npx wrangler d1 execute postey-db --remote -c wrangler.selfhost.toml --command \
  "INSERT INTO domains (id, name, zone_id, status, created_at)
   VALUES ('dom_' || lower(hex(randomblob(12))), 'mail.example.com', '<zone id>', 'pending', unixepoch() * 1000)
   ON CONFLICT(name) DO UPDATE SET zone_id = excluded.zone_id;"
```

## Updating

Self-hosted instances don't update from postey.app. Update from git instead:
migrations first, then the Workers. Migrations only ever add, so the running
version keeps working while you deploy.

```sh
git fetch --tags && git checkout "$(git tag --sort=-v:refname | head -1)"
bun install
(cd apps/platform/api && npx wrangler d1 migrations apply postey-db --remote -c wrangler.selfhost.toml)
bun run --cwd apps/platform/web build
(cd apps/platform/send    && npx wrangler deploy -c wrangler.selfhost.toml)
(cd apps/platform/api     && npx wrangler deploy -c wrangler.selfhost.toml)
(cd apps/platform/inbound && npx wrangler deploy -c wrangler.selfhost.toml)
```

Read [CHANGELOG.md](../CHANGELOG.md) first. A **Breaking** section, or a new
binding in an example config, means your `wrangler.selfhost.toml` needs the
same change.

## Removing

```sh
npx wrangler delete postey-inbound
npx wrangler delete postey-api
npx wrangler delete postey-send
npx wrangler queues subscription list postey-events-queue   # then delete it by id
npx wrangler queues delete postey-events-queue
npx wrangler queues delete postey-events-dlq
npx wrangler r2 bucket delete postey-bodies                 # empty it first
npx wrangler d1 delete postey-db
```

Removing Postey doesn't touch your domain's Email Routing rules. Remove the
catch-all rule yourself if you added one.
