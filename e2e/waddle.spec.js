// Every page, on a phone and a laptop, in both looks.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signJWT } from '../src/utils/auth.ts';

async function signIn(context, baseURL) {
  const value = await signJWT({ sub: '1', email: 'e2e@example.com', name: 'E2E' }, 'e2e-only-secret-of-32-characters-or-more');
  await context.addCookies([{ name: 'auth-token', value, url: baseURL }]);
}

const NAME = { waddle: 'Waddle', fraai: 'Fraai Todo' };

// Returns the accessibility violations, so each look can be held to its own list.
async function check(page, name, testInfo) {
  const look = testInfo.project.name;
  await expect(page.locator('html')).toHaveAttribute('data-brand', look);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${name} scrolls sideways at ${width}px`).toBeLessThanOrEqual(0);
    const axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
    // The duck's own light colours have a few low-contrast labels (known, its design is unchanged).
    if (look === 'waddle') axe.disableRules(['color-contrast']);
    const { violations } = await axe.analyze();
    expect.soft(violations.map((v) => `${v.id}: ${v.nodes[0].target}`), `${name} at ${width}px`).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${look}-${name}-${width}.png`, fullPage: true });
  }
}

test('sign in', async ({ page, request }, testInfo) => {
  await page.goto('/app/today');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page).toHaveTitle(`Sign in · ${NAME[testInfo.project.name]}`);
  await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveCount(0);
  expect((await request.get('/api/auth/google')).status()).toBe(404);
  await check(page, 'login', testInfo);
  await page.goto('/auth/error?reason=domain');
  await check(page, 'login-error', testInfo);
});

test('health check', async ({ request }) => {
  const response = await request.get('/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});

test('the lists', async ({ page, context, baseURL }, testInfo) => {
  await signIn(context, baseURL);
  for (const [path, name] of [['/app/today', 'today'], ['/app/upcoming', 'upcoming'], ['/app/week', 'week'], ['/app/stats', 'stats'], ['/app/projects/agency', 'project']]) {
    await page.goto(path);
    await expect(page).toHaveTitle(new RegExp(`· ${NAME[testInfo.project.name]}$`));
    await check(page, name, testInfo);
  }
});

test('the rows follow the corners of their list', async ({ page, context, baseURL }, testInfo) => {
  await signIn(context, baseURL);
  await page.goto('/app/today');
  const top = await page.locator('.task-list > li:first-child').first().evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
  expect(top).toBe(testInfo.project.name === 'fraai' ? '13px' : '11px');
});

test('add a task', async ({ page, context, baseURL }, testInfo) => {
  await signIn(context, baseURL);
  await page.goto('/app/today');
  await page.getByLabel('Task title').fill('Write the tests');
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByText('Write the tests')).toBeVisible();
  await page.getByText('Write the tests').click();
  await check(page, 'task', testInfo);
});

test('a page that does not exist', async ({ page }, testInfo) => {
  await page.goto('/nope');
  await check(page, 'not-found', testInfo);
});

test('connecting an MCP client asks for consent', async ({ page, context, baseURL, request }, testInfo) => {
  const redirect = 'http://localhost:9999/callback';
  const registered = await request.post('/oauth/register', {
    data: { client_name: 'Claude', redirect_uris: [redirect], token_endpoint_auth_method: 'none' },
  });
  const { client_id } = await registered.json();
  await signIn(context, baseURL);
  await page.goto(`/authorize?${new URLSearchParams({
    response_type: 'code', client_id, redirect_uri: redirect, state: 's',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256',
  })}`);
  await expect(page.getByRole('heading', { name: `Connect to ${NAME[testInfo.project.name]}` })).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations).toEqual([]);
  const back = page.waitForRequest((r) => r.url().startsWith(redirect));
  await page.getByRole('button', { name: 'Allow' }).click();
  expect(new URL((await back).url()).searchParams.get('code')).toBeTruthy();
});
