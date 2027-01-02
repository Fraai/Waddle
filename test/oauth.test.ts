import { describe, expect, it } from 'vitest';
import { createExecutionContext, env } from 'cloudflare:test';
import { withOAuth } from '../src/lib/oauth';
import { completeOAuthLogin, signJWT } from '../src/utils/auth';
import { provisionUser } from '../src/lib/users';
import * as db from '../src/lib/db';

const origin = 'https://todo.test';
const redirectUri = 'https://claude.ai/api/mcp/auth_callback';

function send(path: string, init?: RequestInit) {
  return withOAuth(new Request(origin + path, init), env, createExecutionContext(), () => new Response('app'));
}

const form = (body: Record<string, string>, cookie = '') => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
  body: new URLSearchParams(body).toString(),
});

function rpc(token: string, method: string, params: object = {}) {
  return send('/api/mcp', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
}

async function tool(token: string, name: string, args: object = {}) {
  const body = await (await rpc(token, 'tools/call', { name, arguments: args })).json() as any;
  return JSON.parse(body.result.content[0].text);
}

async function authorizePath() {
  const registered = await send('/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: '<b>Claude</b>', redirect_uris: [redirectUri], token_endpoint_auth_method: 'none' }),
  });
  const { client_id } = await registered.json() as any;
  const verifier = crypto.randomUUID() + crypto.randomUUID();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const query = new URLSearchParams({
    response_type: 'code', client_id, redirect_uri: redirectUri, state: 's1', scope: 'tasks',
    code_challenge: challenge, code_challenge_method: 'S256', resource: `${origin}/api/mcp`,
  });
  return { path: `/authorize?${query}`, clientId: client_id, verifier };
}

describe('OAuth for /api/mcp', () => {
  it('points an unauthenticated client at the OAuth metadata', async () => {
    const res = await rpc('wrong', 'tools/list');
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('resource_metadata');
    const meta = await (await send('/.well-known/oauth-authorization-server')).json() as any;
    expect(meta.authorization_endpoint).toBe(`${origin}/authorize`);
  });

  it('leaves every other path to the app', async () => {
    expect(await (await send('/app/today')).text()).toBe('app');
  });

  it('sends a signed-out visitor to sign in, and back to the consent page after', async () => {
    const { path } = await authorizePath();
    const res = await send(path);
    expect(res.headers.get('location')).toBe('/login');
    const returnTo = res.headers.get('set-cookie')!.split(';')[0];
    const signedIn = await completeOAuthLogin(env.DB, env.JWT_SECRET, env.ALLOWED_EMAILS, origin, { email: 'back@example.com', name: null }, returnTo);
    expect(signedIn.headers.get('location')).toBe(origin + path);
  });

  it('ignores a return address that is not the consent page', async () => {
    const res = await completeOAuthLogin(env.DB, env.JWT_SECRET, env.ALLOWED_EMAILS, origin, { email: 'owner@example.com', name: null }, `return-to=${encodeURIComponent('//evil.example')}`);
    expect(res.headers.get('location')).toBe(`${origin}/app/today`);
  });

  it('gives a client a token for the person who clicked Allow, and only their tasks', async () => {
    const user = await provisionUser(env.DB, 'oauth@example.com', null);
    const session = `auth-token=${await signJWT({ sub: String(user.id), email: user.email }, env.JWT_SECRET)}`;
    const { path, clientId, verifier } = await authorizePath();

    const consent = await send(path, { headers: { cookie: session } });
    const html = await consent.text();
    expect(html).toContain('claude.ai');
    expect(html).not.toContain('<b>Claude</b>'); // the client's own name is escaped
    const handle = html.match(/name="handle" value="([^"]+)"/)![1];
    const binding = consent.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

    const approved = await send('/authorize', form({ handle, decision: 'approve' }, `${session}; ${binding}`));
    const code = new URL(approved.headers.get('location')!).searchParams.get('code')!;
    const tokenRes = await send('/oauth/token', form({
      grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: redirectUri, code_verifier: verifier,
    }));
    const { access_token } = await tokenRes.json() as any;

    const created = await tool(access_token, 'create_task', { title: 'Follow up', dueDate: '2027-01-04' });
    await tool(access_token, 'update_task', { taskId: created.id, dueDate: '2027-01-08' });
    const tasks = await db.listOpenDatedTasks(env.DB, user.id);
    expect(tasks.map((t) => [t.title, t.due_date])).toEqual([['Follow up', '2027-01-08']]);

    await tool(access_token, 'update_task', { taskId: created.id, dueDate: null });
    expect(await db.listOpenDatedTasks(env.DB, user.id)).toEqual([]);
  });

  it('marks which tools only read and which destroy', async () => {
    await provisionUser(env.DB, 'owner@example.com', null);
    const body = await (await rpc('test-mcp-token', 'tools/list')).json() as any;
    const named = (hint: string) => body.result.tools.filter((t: any) => t.annotations?.[hint]).map((t: any) => t.name).sort();
    expect(named('readOnlyHint')).toEqual(['list_project_tasks', 'list_projects', 'list_today', 'list_upcoming']);
    expect(named('destructiveHint')).toEqual(['delete_task']);
  });

  it('still accepts MCP_TOKEN', async () => {
    await provisionUser(env.DB, 'owner@example.com', null);
    const projects = await tool('test-mcp-token', 'list_projects');
    expect(projects[0].name).toBe('Inbox');
  });
});
