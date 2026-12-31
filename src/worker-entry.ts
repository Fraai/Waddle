import { handle } from '@astrojs/cloudflare/handler';
import { runNotificationSweep } from './lib/notify-sweep';
import { withOAuth } from './lib/oauth';

// Opt-in: the URL comes from the deployment's own config, so a self-hosted copy
// never sends its DASH_TOKEN anywhere it didn't choose.
async function pingDashUptime({ DASH_UPTIME_URL: url, DASH_TOKEN: token }: { DASH_UPTIME_URL?: string; DASH_TOKEN?: string }) {
  if (!url || !token) return;
  const r = await fetch(url, {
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
  // OAuth for /api/mcp needs a KV binding; without one the app runs as before.
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const astro = () => handle(request as Parameters<typeof handle>[0], env, ctx);
    return (env as { OAUTH_KV?: KVNamespace }).OAUTH_KV ? withOAuth(request, env, ctx, astro) : astro();
  },
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    // A dashboard's uptime check can borrow this cron (free accounts have few triggers).
    if (new Date(event.scheduledTime).getUTCMinutes() % 15 === 0) ctx.waitUntil(pingDashUptime(env as unknown as Parameters<typeof pingDashUptime>[0]));
    ctx.waitUntil(runNotificationSweep(env as unknown as Parameters<typeof runNotificationSweep>[0]));
  },
};
