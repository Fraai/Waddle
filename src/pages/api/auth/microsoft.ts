import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getMicrosoftAuthUrl, microsoftTenant } from '../../../utils/auth';

export const GET: APIRoute = async ({ request }) => {
  const tenant = microsoftTenant(env.AUTH_MICROSOFT_ID, env.AUTH_MICROSOFT_TENANT);
  if (!tenant) {
    return new Response('Microsoft sign-in is not configured', { status: 404 });
  }
  const origin = new URL(request.url).origin;
  const redirectUri = `${origin}/api/auth/callback/microsoft`;
  const state = crypto.randomUUID();
  const url = getMicrosoftAuthUrl(env.AUTH_MICROSOFT_ID, redirectUri, state, tenant);
  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      'Set-Cookie': `oauth-state=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600; Secure`,
    },
  });
};
