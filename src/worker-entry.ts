import { handle } from '@astrojs/cloudflare/handler';
import { runNotificationSweep } from './lib/notify-sweep';

async function pingDashUptime(token?: string) {
  if (!token) return;
  const r = await fetch('https://dash.example.com/api/uptime', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  if (!r.ok) console.error('dash uptime check failed', r.status);
}

// Astro's own Cloudflare entrypoint (@astrojs/cloudflare/entrypoints/server)
// only exports `fetch` — this wraps the same `handle` it re-exports, adding
// `scheduled` for the cron-triggered push notification sweep (see
// lib/notify-sweep.ts and wrangler.toml's [triggers]).
//
// `env` is cast to match runNotificationSweep's own param type rather than
// the generated Env — like every other secret in this app (JWT_SECRET,
// MCP_TOKEN, ...), VAPID_PUBLIC_KEY etc. are set via `wrangler secret put`
// and never appear in the generated worker-configuration.d.ts.
export default {
  fetch: handle,
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    // dash.example.com's uptime check borrows this cron (the account's free triggers are used up).
    if (new Date(event.scheduledTime).getUTCMinutes() % 15 === 0) ctx.waitUntil(pingDashUptime((env as unknown as { DASH_TOKEN?: string }).DASH_TOKEN));
    ctx.waitUntil(runNotificationSweep(env as unknown as Parameters<typeof runNotificationSweep>[0]));
  },
};
