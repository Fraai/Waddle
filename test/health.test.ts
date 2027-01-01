import { describe, expect, it } from 'vitest';
import { GET } from '../src/pages/health';

describe('GET /health', () => {
  it('returns 200 JSON without authentication', async () => {
    const response = await (GET as any)({ request: new Request('https://todo.test/health') });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});
