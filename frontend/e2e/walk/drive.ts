// `npm run walk`: one browser that stays open while a cycle is walked. POST the body of an async
// function to it and it runs with (page, h, m, expect, store); `return` what you want to read.
//
//   curl -s --noproxy 127.0.0.1 --data-binary @- http://127.0.0.1:9333/ <<'JS'
//   await h.as('pengaju'); await h.visit('Penjualan', 'Faktur Penjualan'); return h.text();
//   JS
//
// It listens on 127.0.0.1 only, and runs whatever is sent there: stop it when the walk is over.
import { mkdirSync } from 'node:fs';
import http from 'node:http';

import { type Locator, type Page, chromium, expect } from '@playwright/test';

import { messages as m } from '../../src/lib/messages/index.ts';
import { type UserKey, base, password, users } from './shared.ts';

const shots = new URL('../../../.scratch/walk/', import.meta.url).pathname;
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch(
  process.env.CLAUDE_CODE_REMOTE === 'true' ? { executablePath: '/opt/pw-browsers/chromium' } : {},
);
// Without its browser it would answer every script with the same error, and hold the port.
browser.on('disconnected', () => process.exit(1));
let log: string[] = [];
const pages = new Map<UserKey, Page>();
let page: Page;

async function open(key: UserKey): Promise<Page> {
  // A context of its own for each User: two sessions side by side, as two people have.
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    baseURL: base,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    acceptDownloads: true,
  });
  const opened = await context.newPage();
  opened.setDefaultTimeout(8000);
  opened.on('pageerror', (error) => log.push(`PAGEERROR [${key}] ${error.message}`));
  opened.on('console', (entry) => {
    if (entry.type() !== 'error' && entry.type() !== 'warning') return;
    if (!entry.text().includes('Failed to load resource'))
      log.push(`CONSOLE [${key}] ${entry.text().slice(0, 300)}`);
  });
  opened.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (!pathname.startsWith('/api/') || response.status() < 400) return;
    const line = `HTTP ${String(response.status())} [${key}] ${response.request().method()} ${pathname}`;
    void response.text().then(
      (body) => log.push(`${line} ${body.slice(0, 500)}`),
      () => log.push(line),
    );
  });
  await opened.goto('/login');
  await opened.getByLabel(m.auth.emailLabel).fill(users[key].email);
  await opened.getByLabel(m.auth.passwordLabel, { exact: true }).fill(password);
  await opened.getByRole('button', { name: m.auth.submit }).click();
  await opened.waitForURL((url) => !url.pathname.startsWith('/login'));
  pages.set(key, opened);
  return opened;
}

const h = {
  /** Switches to a User's window, signing in the first time. */
  async as(key: UserKey) {
    page = pages.get(key) ?? (await open(key));
    await page.bringToFront();
    return page;
  },
  async visit(module: string, label: string) {
    const menu = page.getByRole('navigation', { name: m.nav.menu });
    const group = menu.getByRole('group', { name: module });
    const button = menu.getByRole('button', { name: module, exact: true });
    if (!(await group.isVisible())) await button.click();
    await group.getByRole('link', { name: label, exact: true }).click();
  },
  /**
   * Chooses in a SelectInput by any part of the choice, such as an Akun's code: forms write a
   * choice differently ("1101 · Kas", "1101 — Kas"), and it may be far down a list that only
   * draws what is in view. Fails unless the field then says it holds the choice.
   */
  async pick(label: string, choice: string, scope: Page | Locator = page) {
    const box = scope.getByRole('combobox', { name: label });
    await box.click();
    if (await box.isEditable()) await box.fill(choice);
    // The options of this field only: the list of the field before may still be fading out.
    await expect(box).toHaveAttribute('aria-controls', /./);
    const list = (await box.getAttribute('aria-controls')) ?? '';
    const shown = page
      .locator('.ant-select-dropdown')
      .filter({ has: page.locator(`[id="${list}"]`) })
      .locator('.ant-select-item-option');
    const exact = shown.getByText(choice, { exact: true });
    const match = shown.filter({ hasText: choice });
    await match
      .first()
      .waitFor({ timeout: 2000 })
      .catch(() => undefined);
    if ((await exact.count()) > 0) await exact.first().click();
    else if ((await match.count()) > 0) await match.first().click();
    else {
      const active = shown.and(page.locator('.ant-select-item-option-active'));
      const wanted = choice.toLowerCase();
      let presses = 0;
      while (!(await active.innerText()).toLowerCase().includes(wanted)) {
        if (++presses > 600) throw new Error(`"${label}" tidak punya pilihan "${choice}"`);
        await box.press('ArrowDown');
      }
      await box.press('Enter');
    }
    const literal = choice.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await expect(box).toHaveAccessibleDescription(new RegExp(literal, 'i'));
  },
  async date(label: string, iso: string, scope: Page | Locator = page) {
    const [year = '', month = '', day = ''] = iso.split('-');
    const input = scope.getByLabel(label, { exact: true });
    await input.fill(`${day}/${month}/${year}`);
    await input.press('Enter');
    // Enter moves on to the next isian, which may open over the line below, as Catatan does.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
  },
  async fill(label: string, value: string, scope: Page | Locator = page) {
    // By role: a nominal's label also names what reads the figure out.
    const field = scope
      .getByRole('textbox', { name: label, exact: true })
      .or(scope.getByRole('spinbutton', { name: label, exact: true }));
    await field.fill(value);
    await field.blur();
  },
  /** Sends the open form with "Simpan & ajukan", and gives the address of its document. */
  async submit() {
    await page.getByRole('button', { name: m.documentForm.saveAndSubmit, exact: true }).click();
    await page
      .waitForURL((url) => !/\/(new|edit)$/.test(url.pathname))
      .catch(async () => {
        throw new Error(`Tidak tersimpan:\n${(await h.text()).slice(0, 1500)}`);
      });
    await page.locator('[data-status]').first().waitFor();
    return new URL(page.url()).pathname;
  },
  /** Posts a document from its own page, as `who`, and gives its title once it says Diposting. */
  async post(path: string, who: UserKey = 'pemeriksa') {
    await h.as(who);
    await page.goto(path);
    const cycle = m.sourceDocument('');
    await page.getByRole('button', { name: cycle.post, exact: true }).click();
    await page.getByRole('button', { name: new RegExp(`^${cycle.post} .+`) }).click();
    await page.locator('[data-status]', { hasText: m.documentStatus.POSTED }).first().waitFor();
    return page.locator('main h1').innerText();
  },
  /** Answers "Buang perubahan" when leaving a form asks it. */
  async discard() {
    const button = page
      .getByRole('dialog')
      .getByRole('button', { name: m.unsavedChanges.discard, exact: true });
    await button.click({ timeout: 2000 }).catch(() => undefined);
  },
  async text(selector = 'main') {
    return (await page.locator(selector).first().innerText()).replace(/\n{2,}/g, '\n');
  },
  async shot(name: string, fullPage = true) {
    const path = `${shots}${name}.png`;
    await page.screenshot({ path, fullPage });
    return path;
  },
  /** What a screen offers: the role and name of every control, as a screen reader takes them. */
  async form(scope: Locator = page.locator('main')) {
    return scope.ariaSnapshot();
  },
  /** Reads or writes through the API as the current User, for a check the screens do not show. */
  async api(path: string, method = 'GET', data?: unknown) {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      data,
      headers: { origin: base },
    });
    const body = await response.text();
    return {
      status: response.status(),
      body: body === '' ? undefined : (JSON.parse(body) as unknown),
    };
  },
  /** Opens every link the page shows, menu included, in a tab of its own: none may end on 403. */
  async links() {
    await page.waitForLoadState('networkidle');
    const hrefs = await page
      .locator('a[href^="/"]')
      .filter({ visible: true })
      .evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute('href') ?? ''))]);
    const tab = await page.context().newPage();
    const refused: string[] = [];
    for (const href of hrefs) {
      await tab.goto(href);
      await tab.waitForLoadState('networkidle');
      if ((await tab.getByText('403', { exact: true }).count()) > 0) refused.push(href);
    }
    await tab.close();
    return `${String(hrefs.length)} tautan dibuka, 403: ${refused.join(' ') || 'tidak ada'}`;
  },
};

await h.as('admin');

type Script = (
  current: Page,
  helpers: typeof h,
  messages: typeof m,
  assert: typeof expect,
  kept: Record<string, unknown>,
) => Promise<unknown>;
const AsyncFunction = (
  Object.getPrototypeOf(run) as { constructor: new (...args: string[]) => Script }
).constructor;
const store: Record<string, unknown> = {};

async function run(code: string): Promise<string> {
  log = [];
  let out: unknown;
  try {
    out = await new AsyncFunction('page', 'h', 'm', 'expect', 'store', code)(
      page,
      h,
      m,
      expect,
      store,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    out = `ERROR ${message.split('\n').slice(0, 12).join('\n')}`;
    await page.screenshot({ path: `${shots}_error.png` }).catch(() => undefined);
  }
  const text = typeof out === 'string' ? out : JSON.stringify(out ?? 'ok', null, 1);
  return `${text}${log.length > 0 ? `\n--- log ---\n${log.join('\n')}` : ''}\n`;
}

// One script at a time: they share the browser and the log.
let queue = Promise.resolve();
http
  .createServer((request, response) => {
    let code = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => (code += chunk));
    request.on('end', () => {
      // A page of another site can post here too: only a caller without an Origin, as curl is.
      if (request.headers.origin !== undefined) {
        response.writeHead(403).end();
        return;
      }
      queue = queue.then(async () => {
        response.end(await run(code));
      });
    });
  })
  .listen(9333, '127.0.0.1', () => {
    console.log('ready');
  });
