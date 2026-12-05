# Our self-hosted copy

One Postey instance (`postey`) shared by all idea projects. Upstream: https://github.com/shivamanupadi/postey

```sh
bun install
with-secrets CLOUDFLARE_WORKERS_DEPLOY_TOKEN AGENTMAIL_INBOX -- node selfhost/deploy.mjs
```

The script is idempotent: it creates what is missing, applies migrations, deploys the three Workers, claims the admin,
saves `POSTEY_*` to the agent secrets file and adds the `postey` MCP server to `~/.codex/config.toml`.

Add a project's domain with `~/.paseo/bin/domain-setup apply <domain> --vercel-project <p> --inbound postey`.

Update: `git fetch upstream && git merge upstream/main`, then run the script again.
