# Security policy

Postey runs inside its users' Cloudflare accounts and handles their mail, so
security reports are taken seriously and answered first.

## Reporting a vulnerability

Please **don't open a public issue**. Use GitHub's private vulnerability
reporting instead: the repository's **Security** tab → **Report a
vulnerability**. Include what you found, how to reproduce it, and what an
attacker could do with it.

You'll get an acknowledgement within a few days. Fixes ship as a normal
release that instances apply from postey.app; the changelog says what was
fixed once it's out.

## Scope

In scope:

- The platform Workers (`apps/platform/*`): the dashboard API, the send API
  and MCP server, the inbound mail handler, and the dashboard.
- The deploy wizard and its backend (`apps/home/*`), especially anything
  touching the Cloudflare token a user supplies.
- The release pipeline (`installer/`).

Out of scope: Cloudflare's own services (report those to Cloudflare), and
issues that need an attacker to already hold the instance's operator
password or an API key.

## Supported versions

Only the latest release. Instances update from postey.app.
