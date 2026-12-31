import {
  OAuthProvider, AuthorizationError, type OAuthHelpers, type ConsentDescription,
} from '@cloudflare/workers-oauth-provider';
import { brandFor } from './brand';
import { mcpPreflight, serveMcp } from './mcp';
import { getUserByEmail } from './users';
import { parseCookies, timingSafeEqual, verifyJWT } from '../utils/auth';

// OAuth 2.1 for /api/mcp: an MCP client registers itself, the person signs in
// with their usual SSO and clicks Allow, and the client gets a token for that
// person's own tasks. MCP_TOKEN keeps working next to it.
export interface OAuthEnv {
  DB: D1Database;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  JWT_SECRET: string;
  MCP_TOKEN?: string;
  MCP_USER_EMAIL?: string;
  BRAND?: string;
}

type Props = { email: string };

export function withOAuth(
  request: Request, env: unknown, ctx: ExecutionContext, app: () => Response | Promise<Response>,
): Promise<Response> {
  const { origin } = new URL(request.url);
  const resource = `${origin}/api/mcp`;
  const provider = new OAuthProvider<OAuthEnv>({
    apiRoute: '/api/mcp',
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/oauth/register',
    scopesSupported: ['tasks'],
    resourceMetadata: { resource, authorization_servers: [origin] },
    apiHandler: {
      async fetch(req: Request, e: OAuthEnv, c: ExecutionContext) {
        if (req.method === 'OPTIONS') return mcpPreflight();
        const user = await getUserByEmail(e.DB, (c as ExecutionContext<Props>).props.email);
        return user ? serveMcp(req, user) : new Response('Unknown user', { status: 403 });
      },
    },
    defaultHandler: {
      async fetch(req: Request, e: OAuthEnv) {
        return new URL(req.url).pathname === '/authorize' ? authorize(req, e) : app();
      },
    },
    resolveExternalToken: async ({ token, env: e }) => {
      if (!e.MCP_TOKEN || !e.MCP_USER_EMAIL || !timingSafeEqual(token, e.MCP_TOKEN)) return null;
      return { props: { email: e.MCP_USER_EMAIL }, audience: resource };
    },
  });
  return provider.fetch(request, env as OAuthEnv, ctx);
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, body: string, status = 200, headers = new Headers()): Response {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  // No form-action: Chrome applies it to the redirect back to the client too.
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:26rem;margin:15vh auto;padding:0 1.5rem}
button{font:inherit;padding:.5rem 1.25rem;margin-right:.5rem;cursor:pointer}</style>
<h1>${escape(title)}</h1>${body}</html>`, { status, headers });
}

function consentBody(details: ConsentDescription, handle: string, email: string): string {
  return `<p><strong>${escape(details.clientName)}</strong> asks to read, add, change and delete the tasks of
<strong>${escape(email)}</strong>.</p>
<p>Access goes to <strong>${escape(details.redirectHost)}</strong>${details.redirectIsLoopback ? ', an app on this computer' : ''}.
Only allow it if you just started connecting from there.</p>
<form method="post"><input type="hidden" name="handle" value="${escape(handle)}">
<button name="decision" value="approve">Allow</button><button name="decision" value="deny">Deny</button></form>`;
}

async function authorize(request: Request, env: OAuthEnv): Promise<Response> {
  const url = new URL(request.url);
  const name = brandFor(env.BRAND).name;
  const oauth = env.OAUTH_PROVIDER;
  const session = await verifyJWT(parseCookies(request.headers.get('cookie'))['auth-token'] ?? '', env.JWT_SECRET);
  try {
    if (request.method === 'POST') {
      // SameSite=Lax keeps the session cookie off cross-site POSTs, and the
      // handle is bound to the browser that opened the page.
      if (!session) return page('Signed out', '<p>Start connecting again from your app.</p>', 401);
      const form = await request.formData();
      const handle = String(form.get('handle'));
      if (form.get('decision') !== 'approve') {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const approved = await oauth.approveConsent(request, handle);
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: session.sub,
        metadata: {},
        scope: approved.request.scope,
        props: { email: session.email } satisfies Props,
      });
      approved.headers.set('Location', redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }

    const authRequest = await oauth.parseAuthRequest(request);
    if (!session) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/login',
          'Set-Cookie': `return-to=${encodeURIComponent(url.pathname + url.search)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600; Secure`,
        },
      });
    }
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    return page(`Connect to ${name}`, consentBody(details, consent.handle, session.email), 200, consent.headers);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      if (error.redirectTo) return Response.redirect(error.redirectTo, 302);
      return page('Could not connect', `<p>${escape(error.description)}</p>`, 400);
    }
    throw error;
  }
}
