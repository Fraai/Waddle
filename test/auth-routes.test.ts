import { describe, expect, it } from 'vitest';
import { GET as getGoogleAuth } from '../src/pages/api/auth/google';
import { GET as getGitHubAuth } from '../src/pages/api/auth/github';

describe('auth initiation routes', () => {
  it('returns 404 for Google when Google OAuth is not configured', async () => {
    const response = await (getGoogleAuth as any)({
      request: new Request('https://todo.test/api/auth/google'),
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Google sign-in is not configured');
  });

  it('redirects to GitHub when GitHub OAuth is configured', async () => {
    const response = await (getGitHubAuth as any)({
      request: new Request('https://todo.test/api/auth/github'),
    });
    expect(response.status).toBe(302);
    const location = response.headers.get('Location');
    expect(location).toContain('https://github.com/login/oauth/authorize');
    expect(new URL(location!).searchParams.get('client_id')).toBe('test-github-client-id');
    expect(response.headers.get('Set-Cookie')).toContain('oauth-state=');
  });
});
