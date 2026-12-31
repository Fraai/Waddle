import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getUserByEmail, type User } from '../../lib/users';
import { mcpPreflight, serveMcp } from '../../lib/mcp';
import { timingSafeEqual } from '../../utils/auth';

// The route for deployments without OAuth (no OAUTH_KV binding); with it,
// lib/oauth.ts answers /api/mcp before Astro sees the request.
// A single token maps to a single account (env.MCP_USER_EMAIL).
async function authenticate(request: Request): Promise<User | null> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !timingSafeEqual(token, env.MCP_TOKEN)) return null;
  return getUserByEmail(env.DB, env.MCP_USER_EMAIL);
}

export const OPTIONS: APIRoute = async () => mcpPreflight();

export const ALL: APIRoute = async ({ request }) => {
  if (!env.MCP_TOKEN || !env.MCP_USER_EMAIL) {
    return new Response('MCP is not configured on this deployment (missing MCP_TOKEN/MCP_USER_EMAIL).', { status: 503 });
  }

  const user = await authenticate(request);
  if (!user) {
    return new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } });
  }
  return serveMcp(request, user);
};
