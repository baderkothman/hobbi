<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Hobbi web end-to-end
- Playwright needs a production build on port 3000. `NEXT_PUBLIC_*` values are inlined at build time, and the X03 gallery tests fail without the gallery flag: `NEXT_PUBLIC_API_URL=http://localhost:3012 NEXT_PUBLIC_DEV_GALLERY=true pnpm build`, then `pnpm start --port 3000`. Stop the old server by PID (`lsof -tiTCP:3000 -sTCP:LISTEN`) first.
- Run: `E2E_API_URL=http://localhost:3012 E2E_PASSWORD=… pnpm e2e [spec]`. Projects: `chromium-desktop`, `chromium-mobile`, `webkit-desktop`. Without `E2E_API_URL` the suite targets the dev API on 3002.
