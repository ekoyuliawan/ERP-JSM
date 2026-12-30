/// <reference lib="dom" />
// The three tasks of #289 and what was added to be heard since, done with the keyboard alone while everything the screen reader says is
// written down. After a page is opened nothing here clicks or fills through a locator: a locator
// only tells where the focus has arrived and whether the task is done.
import { type Locator, type Page, type Route, expect } from '@playwright/test';

import { messages } from '../../src/lib/messages/index.ts';
import {
  type Schemas,
  customer,
  draft,
  draftLines,
  formOptions,
  me,
  posted,
  submitted,
  summaries,
  today,
} from '../fixtures.ts';
import { responses } from '../fixtures/responses.ts';

const invoices = messages.salesInvoices;
const form = messages.documentForm;
const cycle = messages.sourceDocument(invoices.title);

/** The keys of the screen reader under test. Each one resolves with what it said to it. */
export interface Voice {
  press: (key: string) => Promise<string>;
  type: (text: string) => Promise<string>;
  /** Asks what has the focus, as NVDA+Tab does. */
  reportFocus: () => Promise<string>;
}

interface Entry {
  did: string;
  said: string;
}

/**
 * Words alone, so that a check does not hang on the punctuation a screen reader leaves out, nor on
 * how it names the "/" it does say: NVDA says "slash", or "garis miring" where it reads Indonesian.
 */
function words(text: string) {
  return text
    .toLowerCase()
    .replace(/\b(?:slash|garis miring)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Presses the keys of one task and keeps what was said to each. */
export class Listener {
  readonly entries: Entry[] = [];
  readonly #voice: Voice;

  constructor(voice: Voice) {
    this.#voice = voice;
  }

  async press(key: string) {
    return this.#keep(key, await this.#voice.press(key));
  }

  async type(text: string) {
    return this.#keep(`ketik "${text}"`, await this.#voice.type(text));
  }

  async reportFocus() {
    return this.#keep('NVDA+Tab', await this.#voice.reportFocus());
  }

  /** Presses Tab until `target` has the focus, and resolves with what was said on arriving. */
  async tabTo(target: Locator) {
    for (let presses = 0; presses < 60; presses += 1) {
      const said = await this.press('Tab');
      if (await target.evaluateAll((all) => all.some((each) => each === document.activeElement))) {
        return said;
      }
    }
    throw new Error(`Tab tidak pernah sampai di ${String(target)}`);
  }

  /** Holds `said` to the words of `expected`, and lets the task go on when they are missing. */
  heard(said: string, expected: string) {
    expect.soft(words(said), `terucap "${expected}"`).toContain(words(expected));
  }

  /** The other way round: `said` must leave out the words of `unwanted`. */
  notHeard(said: string, unwanted: string) {
    expect.soft(words(said), `tidak terucap "${unwanted}"`).not.toContain(words(unwanted));
  }

  transcript(task: string) {
    const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
    return [
      `## ${task}`,
      '',
      '| # | Tombol | Yang diucapkan NVDA |',
      '| --- | --- | --- |',
      ...this.entries.map(
        ({ did, said }, index) => `| ${String(index + 1)} | ${cell(did)} | ${cell(said)} |`,
      ),
      '',
    ].join('\n');
  }

  #keep(did: string, said: string) {
    this.entries.push({ did, said });
    return said;
  }
}

/** Who writes, submits and posts, as the staff who do all three tasks. */
const writer: Schemas['Me'] = {
  ...me,
  permissions: [...me.permissions, 'sales_invoice.submit'],
};

const { created_at, created_by, updated_at, updated_by } = posted.trail;
const { submitted_at, submitted_by } = posted.trail;

/** What a Diajukan Faktur has yet: the shared fixture keeps the number and Journal of `posted`. */
const unposted = {
  status: 'SUBMITTED' as const,
  number: undefined,
  settlement: undefined,
  trail: { created_at, created_by, updated_at, updated_by, submitted_at, submitted_by },
};

/** The Draf the second task saves, with its three lines, once it is Diajukan. */
const created: Schemas['SalesInvoice'] = {
  ...draft,
  ...unposted,
  lines: draftLines.slice(0, 3),
};

/** The Faktur of the third task before its Posting. */
const waiting: Schemas['SalesInvoice'] = { ...submitted, ...unposted };

/** The Faktur of the third task, before and after its Posting. */
const postedNow: Schemas['SalesInvoice'] = {
  ...posted,
  id: submitted.id,
  draft_code: submitted.draft_code,
  number: 'INV/2026/03/0002',
};

/**
 * Answers the API as the page checks do, but for what the tasks change: with the list narrowed by its queue
 * and a Posting that stays. Returns the writes it was sent.
 */
async function serve(page: Page) {
  const writes: string[] = [];
  const isUpdate = (write: string) => write === `PUT sales-invoices/${draft.id}`;
  let isPosted = false;
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route: Route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      const call = `${method} ${url.pathname.replace('/api/v1/', '')}`;
      if (method !== 'GET') {
        writes.push(call);
      }
      if (call === `POST sales-invoices/${submitted.id}/post`) {
        isPosted = true;
      }
      // The server keeps the Draf and refuses to submit it while a line lacks its Kuantitas (#534).
      if (call === `POST sales-invoices/${draft.id}/submit` && !writes.some(isUpdate)) {
        await route.fulfill({
          status: 422,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'VALIDATION_FAILED',
            errors: [{ field: 'lines.2.quantity', message: invoices.quantityRequired }],
          }),
        });
        return;
      }
      const status = url.searchParams.get('queue');
      const listed = summaries.filter((each) => status === null || each.status === status);
      const target = isPosted ? postedNow : waiting;
      const answers: Record<string, unknown> = {
        'GET me': writer,
        'GET sales-invoices': { items: listed, total: listed.length },
        'GET sales-invoices/filter-options': { customers: [customer] },
        'GET sales-invoices/form-options': formOptions,
        'POST sales-invoices': draft,
        [`POST sales-invoices/${draft.id}/submit`]: created,
        [`PUT sales-invoices/${draft.id}`]: draft,
        [`GET sales-invoices/${draft.id}`]: created,
        [`GET sales-invoices/${submitted.id}`]: target,
        [`POST sales-invoices/${submitted.id}/post`]: postedNow,
      };
      const body = answers[call] ?? (method === 'GET' ? responses[url.pathname] : undefined);
      if (body === undefined) {
        await route.fulfill({ status: 500, body: `no fixture for ${call}` });
        return;
      }
      await route.fulfill({ json: body });
    },
  );
  return writes;
}

export interface Task {
  name: string;
  path: string;
  /** On screen once the page is ready for the keyboard. */
  ready: (page: Page) => Locator;
  run: (page: Page, listener: Listener, writes: readonly string[]) => Promise<void>;
}

/** Opens the page of `task` with its answers in place, which is the last thing done without keys. */
export async function open(page: Page, task: Task) {
  await page.clock.setFixedTime(today);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const writes = await serve(page);
  await page.goto(task.path);
  await expect(task.ready(page)).toBeVisible();
  return writes;
}

const findInvoice: Task = {
  name: 'Mencari faktur lewat filter',
  path: '/sales/invoices',
  ready: (page) => page.getByRole('table'),
  run: async (page, listener) => {
    await listener.reportFocus();
    const list = messages.documentList;
    const arrived = await listener.tabTo(page.getByRole('radio', { name: list.allQueue }));
    listener.heard(arrived, list.queues);
    listener.heard(arrived, list.allQueue);
    // Past the queues between the two, each of which narrows the list as it is reached.
    const submittedQueue = page.getByRole('radio', { name: list.submittedQueue });
    let chosen = '';
    for (let presses = 0; presses < 5 && !(await submittedQueue.isChecked()); presses += 1) {
      chosen = await listener.press('ArrowRight');
    }
    listener.heard(chosen, list.submittedQueue);
    const left = summaries.filter((each) => each.status === 'SUBMITTED').length;
    listener.heard(chosen, invoices.total(left));

    const found = page.getByRole('link', { name: submitted.draft_code });
    await expect(found).toBeVisible();
    await expect(page.getByRole('link', { name: 'DRAFT-0001' })).toHaveCount(0);
    listener.heard(await listener.tabTo(found), submitted.draft_code);
    const opened = await listener.press('Enter');

    await expect(page.getByRole('heading', { level: 1 })).toContainText(submitted.draft_code);
    listener.heard(opened, submitted.draft_code);
    await listener.reportFocus();
  },
};

const createInvoice: Task = {
  name: 'Membuat faktur tiga baris',
  path: '/sales/invoices/new',
  ready: (page) => page.getByText(form.save, { exact: true }),
  run: async (page, listener, writes) => {
    const field = (label: string, line: number) => form.inLine(label, line);
    // The page opens with the focus on its first isian, which takes NVDA to focus mode, where
    // letters are typed.
    const buyer = page.getByRole('combobox', { name: invoices.customerLabel });
    await expect(buyer).toBeFocused();
    listener.heard(await listener.reportFocus(), invoices.customerLabel);
    await listener.type(customer.name);
    listener.heard(await listener.press('Enter'), invoices.invoiceDateLabel);
    listener.heard(await listener.press('Enter'), invoices.customerReferenceLabel);
    for (const label of [
      invoices.subjectLabel,
      invoices.servicePeriodFromLabel,
      invoices.servicePeriodToLabel,
      invoices.notesLabel,
    ]) {
      listener.heard(await listener.press('Enter'), label);
    }
    let arrived = await listener.press('Enter');

    for (const [index, sold] of formOptions.items.slice(0, 3).entries()) {
      const line = index + 1;
      listener.heard(arrived, field(invoices.itemLabel, line));
      await listener.type(sold.name);
      listener.heard(await listener.press('Tab'), field(invoices.descriptionLabel, line));
      listener.heard(await listener.press('Enter'), field(invoices.quantityLabel, line));
      // The third line is left without its Kuantitas, for the message that says so.
      if (line < 3) {
        await listener.type(String(line));
      }
      listener.heard(await listener.press('Enter'), field(invoices.unitPriceLabel, line));
      // The figures that follow from the price are not read out while it is typed (#380).
      listener.notHeard(await listener.type('1000000'), invoices.subtotalLabel);
      listener.heard(await listener.press('Enter'), field(invoices.taxCodeLabel, line));
      listener.heard(await listener.press('Enter'), field(invoices.costCenterLabel, line));
      if (line < 3) {
        arrived = await listener.press('Enter');
      }
    }

    const refused = await listener.press('Control+Enter');
    const quantity = page.getByRole('textbox', { name: field(invoices.quantityLabel, 3) });
    await expect(quantity).toBeFocused();
    // The Draf is kept all the same.
    const create = ['POST sales-invoices', `POST sales-invoices/${draft.id}/submit`];
    expect(writes).toEqual(create);
    listener.heard(refused, field(invoices.quantityLabel, 3));
    listener.heard(refused, invoices.quantityRequired);
    listener.heard(refused, form.errorCount(1));

    await listener.type('3');
    const saved = await listener.press('Control+Enter');

    await expect(page).toHaveURL(new RegExp(`/sales/invoices/${draft.id}$`));
    await expect(page.getByRole('heading', { level: 1 })).toContainText(draft.draft_code);
    await expect(page.getByRole('status').filter({ hasText: cycle.submitted })).toBeVisible();
    listener.heard(saved, cycle.submitted);
    expect(writes).toEqual([
      ...create,
      `PUT sales-invoices/${draft.id}`,
      `POST sales-invoices/${draft.id}/submit`,
    ]);
    await listener.reportFocus();
  },
};

const postInvoice: Task = {
  name: 'Memposting faktur Diajukan',
  path: `/sales/invoices/${submitted.id}`,
  ready: (page) => page.getByRole('button', { name: cycle.post, exact: true }),
  run: async (page, listener, writes) => {
    await listener.reportFocus();
    const post = page.getByRole('button', { name: cycle.post, exact: true });
    listener.heard(await listener.tabTo(post), cycle.post);
    const asked = await listener.press('Enter');
    await expect(page.getByRole('button', { name: cycle.cancel, exact: true })).toBeFocused();
    listener.heard(asked, cycle.postConfirm(submitted.draft_code));
    // Nor the English names of the icons beside the question and the message (#383).
    listener.notHeard(asked, 'circle');

    const confirm = page.getByRole('button', { name: cycle.confirmPost });
    listener.heard(await listener.tabTo(confirm), cycle.confirmPost);
    const done = await listener.press('Enter');

    // The only one that waited: were there another, the page would go on to it.
    const success = messages.documentQueue.done(submitted.draft_code, postedNow.number ?? '');
    await expect(page.getByRole('status').filter({ hasText: success })).toBeVisible();
    expect(writes).toEqual([`POST sales-invoices/${submitted.id}/post`]);
    listener.heard(done, success);
    listener.notHeard(done, 'circle');
  },
};

/** What #539 added to be heard: the Role beside the name, Bantuan, and signing in again. */
const helpAndSignIn: Task = {
  name: 'Membuka Bantuan, lalu masuk lagi sesudah sesi habis',
  path: `/sales/invoices/${submitted.id}`,
  ready: (page) => page.getByRole('button', { name: cycle.post, exact: true }),
  run: async (page, listener) => {
    await page.route(
      (url) => url.pathname.endsWith(`/sales-invoices/${submitted.id}/post`),
      (route) => route.fulfill({ status: 401, json: { message: 'sesi habis' } }),
    );
    await listener.reportFocus();

    // By the button: Shift+/ from here did not reach the page as "?".
    const bantuan = page.getByRole('button', { name: messages.help.title, exact: true });
    await listener.tabTo(bantuan);
    const opened = await listener.press('Enter');
    const help = page.getByRole('complementary', { name: messages.help.title });
    await expect(help).toBeFocused();
    listener.heard(opened, messages.help.title);
    await listener.press('Escape');
    await expect(help).toHaveCount(0);
    await expect(bantuan).toBeFocused();

    // The email is spelled out as it likes, so the Role is what is held to the words.
    const account = page.getByRole('button', { name: new RegExp(`^${me.name},`) });
    listener.heard(await listener.tabTo(account), me.roles.map((role) => role.name).join(' '));

    await listener.tabTo(page.getByRole('button', { name: cycle.post, exact: true }));
    await listener.press('Enter');
    await listener.tabTo(page.getByRole('button', { name: cycle.confirmPost }));
    const asked = await listener.press('Enter');
    await expect(page.getByText(messages.sessionExpired.title)).toBeVisible();
    listener.heard(asked, messages.sessionExpired.title);
    await listener.reportFocus();
  },
};

export const tasks = [findInvoice, createInvoice, postInvoice, helpAndSignIn];
