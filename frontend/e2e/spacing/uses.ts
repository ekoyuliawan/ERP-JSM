/// <reference lib="dom" />
// What only shows while a page is used or while it loads (#715): the focused part changing size,
// covering another, or framed too short; parts shifting as the answers come in; a question that says
// it is no dialog; choices that change height; a hint of the arrows that do nothing. The functions
// that drive a page are run by `npm run sweep` (../sweep.ts) and by pages-states.spec.ts alike.
// It needs faults.ts and states.ts on the page.
import type { Page, Route } from '@playwright/test';

import type { StateFinding } from './states.ts';

export interface Uses {
  /** The parts moved while the page loaded. */
  shifts: () => StateFinding[];
  /** Takes the page as it is now for what the focus changes. */
  hold: () => void;
  /** Whether something is not where `hold` saw it. */
  suspect: () => boolean;
  /** A frame of the focused part shorter than the part. */
  frameCut: () => StateFinding[];
  /** Keeps the page with the focus, for `blurred` to compare with. */
  holdFocused: () => void;
  /** What the focus changed, asked once it is taken away. */
  blurred: () => StateFinding[];
  /** Questions and panels opened by `opener` that are no named dialog. */
  asks: (opener: string) => StateFinding[];
  /** The heights of the choices on screen. */
  heights: () => number[];
  /** Whether the page says the arrows move through its rows. */
  hintsArrows: () => boolean;
  onRow: () => boolean;
}

declare global {
  interface Window {
    uses: Uses;
  }
}

/** Runs inside the page (`page.addInitScript`), so it holds all it uses. */
export function installUses() {
  /** Less than this is not seen to move. */
  const least = 3;
  const px = (value: number) => `${String(Math.round(value * 10) / 10)}px`;
  const parts = () =>
    [...document.body.querySelectorAll('*')].filter(
      (element) => element.parentElement?.closest('svg') === null && window.faults.shown(element),
    );
  const boxes = () => new Map(parts().map((each) => [each, each.getBoundingClientRect()]));
  const apart = (a: DOMRect, b: DOMRect) =>
    Math.max(
      Math.abs(a.left - b.left),
      Math.abs(a.top - b.top),
      Math.abs(a.width - b.width),
      Math.abs(a.height - b.height),
    );

  // A move is kept with the box the part had: once it is gone, it cannot be named.
  const moved: { node: Node; from: DOMRectReadOnly; to: DOMRectReadOnly }[] = [];
  interface Shift extends PerformanceEntry {
    hadRecentInput: boolean;
    sources: { node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[];
  }
  const keep = (entries: PerformanceEntry[]) => {
    for (const entry of entries as Shift[]) {
      for (const { node, previousRect, currentRect } of entry.hadRecentInput ? [] : entry.sources) {
        if (node !== null) {
          moved.push({ node, from: previousRect, to: currentRect });
        }
      }
    }
  };
  const observer = new PerformanceObserver((list) => {
    keep(list.getEntries());
  });
  observer.observe({ type: 'layout-shift', buffered: true });
  // A font that arrives moves text too, and once it is cached not at all: what moved until the
  // second frame after it is drawn does not count. `loadFaults` holds the answers back until then.
  document.fonts.addEventListener('loadingdone', () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        observer.takeRecords();
        moved.length = 0;
      });
    });
  });

  /** Whether the box itself is seen: its words, its ground or its edge, or what it draws. */
  const drawn = (element: Element) => {
    const { backgroundColor, borderTopWidth, boxShadow } = getComputedStyle(element);
    return (
      element.matches('button, input, textarea, select, img, svg') ||
      [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
      ) ||
      (backgroundColor !== 'rgba(0, 0, 0, 0)' && backgroundColor !== 'transparent') ||
      parseFloat(borderTopWidth) > 0 ||
      boxShadow !== 'none'
    );
  };

  const shifts = () => {
    keep(observer.takeRecords());
    return moved.flatMap(({ node, from, to }): StateFinding[] => {
      const element = node instanceof Element ? node : node.parentElement;
      // The rows that take the place of their outline are the loading itself.
      if (element?.closest('tbody, .ant-skeleton') !== null) {
        return [];
      }
      const [x, y] = [to.x - from.x, to.y - from.y];
      const by = Math.max(
        Math.abs(x),
        Math.abs(y),
        Math.abs(to.width - from.width),
        Math.abs(to.height - from.height),
      );
      // An undrawn box that only grew towards its start moved nothing: what arrived is new, and what
      // was there ends where it did. What did move is kept on its own.
      const grewBack =
        !drawn(element) &&
        to.width > from.width &&
        Math.abs(to.right - from.right) < least &&
        Math.abs(y) < least;
      // One that was not drawn yet did not move.
      return from.width === 0 || to.width === 0 || by < least || grewBack
        ? []
        : [
            {
              kind: 'bergeser saat memuat',
              element: window.faults.name(element),
              detail: `geser ${String(Math.round(x))},${px(Math.round(y))}, lebar ${String(Math.round(from.width))} jadi ${String(Math.round(to.width))}`,
            },
          ];
    });
  };

  let rest = new Map<Element, DOMRect>();
  const hold = () => {
    rest = boxes();
  };
  const suspect = () => {
    const now = boxes();
    return [...rest].some(([element, box]) => {
      const here = now.get(element);
      return here !== undefined && apart(box, here) >= least;
    });
  };

  const frameCut = () => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body) {
      return [];
    }
    const { height } = focused.getBoundingClientRect();
    const found: StateFinding[] = [];
    for (let at: Element | null = focused; at !== null && at !== document.body;) {
      for (const pseudo of ['::before', '::after']) {
        const style = getComputedStyle(at, pseudo);
        const edge = parseFloat(style.borderTopWidth);
        if (style.content === 'none' || style.position !== 'absolute' || !(edge >= 2)) {
          continue;
        }
        const frame = parseFloat(style.height) + 2 * edge;
        if (height > frame + least) {
          found.push({
            kind: 'bingkai fokus memotong',
            element: window.faults.name(focused),
            detail: `bingkai ${px(frame)}, kotak ${px(height)}`,
          });
        }
      }
      at = at.parentElement;
    }
    return found;
  };

  let held: { focused: Element; boxes: Map<Element, DOMRect> } | null = null;
  const holdFocused = () => {
    const focused = document.activeElement;
    held = focused === null || focused === document.body ? null : { focused, boxes: boxes() };
  };
  const overlap = (a: DOMRect, b: DOMRect) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > least &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > least;
  const words = (element: Element) =>
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.placeholder
      : element.textContent
    )
      .trim()
      .replace(/\s+/g, ' ');
  const blurred = () => {
    if (held === null) {
      return [];
    }
    const { focused, boxes: with_ } = held;
    held = null;
    const without = boxes();
    const [on, off] = [with_.get(focused), without.get(focused)];
    // A field folded away opens by the focus, on purpose (FoldedFields).
    if (on === undefined || off === undefined) {
      return [];
    }
    // A text of several lines opens over what is under it, on purpose (LineGrid, HeaderFields).
    const opensDown =
      focused instanceof HTMLTextAreaElement &&
      Math.abs(on.left - off.left) < least &&
      Math.abs(on.top - off.top) < least &&
      Math.abs(on.width - off.width) < least;
    const changed = [...without].flatMap(([element, box]) => {
      const here = with_.get(element);
      const within = focused.contains(element) && element !== focused;
      const by = here === undefined || within ? 0 : apart(box, here);
      return by < least || (opensDown && element === focused) ? [] : [{ element, by }];
    });
    const found: StateFinding[] = [];
    const element = window.faults.name(focused);
    const worst = changed.sort((a, b) => b.by - a.by).at(0);
    if (worst !== undefined) {
      found.push({
        kind: 'berubah saat fokus',
        element,
        detail: `${String(changed.length)} bagian, paling jauh ${px(worst.by)}: ${window.faults.name(worst.element)}`,
      });
    }
    const covered = opensDown
      ? undefined
      : [...without].find(
          ([other, box]) =>
            !other.contains(focused) &&
            !focused.contains(other) &&
            other.matches('input, textarea, label, th, .ant-select, .ant-picker') &&
            overlap(on, box) &&
            !overlap(off, box),
        )?.[0];
    if (covered !== undefined) {
      found.push({
        kind: 'menutupi saat fokus',
        element,
        detail: `menutupi ${window.faults.name(covered)} «${words(covered).slice(0, 24)}»`,
      });
    }
    return found;
  };

  const choosing =
    '.ant-select-dropdown, .ant-picker-dropdown, .ant-dropdown, [role="menu"], [role="listbox"], .ant-message, .ant-notification';
  const asks = (opener: string) =>
    window.probe.surfaces().flatMap((surface): StateFinding[] => {
      const buttons = [...surface.querySelectorAll('button')].filter(window.faults.shown);
      // A panel as tall as the window, and a module of the menu, ask nothing.
      if (
        buttons.length === 0 ||
        surface.getBoundingClientRect().height > innerHeight * 0.75 ||
        surface.closest(choosing) !== null ||
        surface.closest('nav, aside') !== null ||
        surface.querySelector('[role="menu"], [role="listbox"]') !== null
      ) {
        return [];
      }
      const dialog =
        surface.closest('[role="dialog"], [role="alertdialog"]') ??
        surface.querySelector('[role="dialog"], [role="alertdialog"]');
      const named =
        (dialog?.getAttribute('aria-label') ?? '') !== '' ||
        (dialog?.getAttribute('aria-labelledby') ?? '')
          .split(' ')
          .some((id) => (document.getElementById(id)?.textContent ?? '').trim() !== '');
      const role = surface.closest('[role]') ?? surface.querySelector('[role]');
      return named
        ? []
        : [
            {
              kind: 'tanya tanpa peran',
              element: opener,
              detail:
                dialog === null
                  ? `berperan ${role?.getAttribute('role') ?? 'tidak ada'}, bukan dialog`
                  : 'dialog tanpa nama',
            },
          ];
    });

  const heights = () =>
    [...document.querySelectorAll('.ant-select-item-option, [role="option"]')]
      .filter(window.faults.shown)
      .map((option) => Math.round(option.getBoundingClientRect().height));

  const hintsArrows = () =>
    [...document.querySelectorAll('kbd')].some(
      (key) => key.textContent.includes('↑↓') && window.faults.shown(key),
    );
  const onRow = () =>
    (document.activeElement?.closest('tbody tr') ?? null) !== null ||
    document.querySelector('tbody tr[aria-selected="true"]') !== null;

  window.uses = {
    shifts,
    hold,
    suspect,
    frameCut,
    holdFocused,
    blurred,
    asks,
    heights,
    hintsArrows,
    onRow,
  };
}

/** Waits for what is still on its way in or out, 800ms at most: one that repeats never ends. */
export async function settle(page: Page) {
  await page.waitForTimeout(50);
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((each) => each.effect?.getComputedTiming().endTime !== Infinity)
          .map((each) => each.finished.catch(() => null)),
      ),
      new Promise((done) => setTimeout(done, 800)),
    ]),
  );
}

/**
 * What the focus, just moved, changed. A part not where `window.uses.hold` saw it is asked again
 * with the focus taken away, so a page that only scrolled says nothing. Tab goes on from there.
 */
export async function focusFaults(page: Page) {
  await settle(page);
  const found = await page.evaluate(() => window.uses.frameCut());
  if (!(await page.evaluate(() => window.uses.suspect()))) {
    return found;
  }
  await page.evaluate(() => {
    window.uses.holdFocused();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await settle(page);
  found.push(...(await page.evaluate(() => window.uses.blurred())));
  await page.evaluate(() => {
    window.uses.hold();
  });
  return found;
}

/**
 * What moves while `load` opens a page whose answers come one at a time: the first after 200ms, each
 * next one 150ms after the one before. In turn, and never two at once, so a run sees what the one
 * before it saw. Every face of every font is in before the first answer, the one saying who is signed
 * in included: a face asked for only when its first letter is drawn moves text as it arrives.
 */
export async function loadFaults(page: Page, load: () => Promise<unknown>) {
  let turn = Promise.resolve();
  let wait = 200;
  const api = (url: URL) => url.pathname.startsWith('/api/');
  const late = async (route: Route) => {
    await page.evaluate(() => Promise.all([...document.fonts].map((face) => face.load())));
    // Without who is signed in, there is no page to shift.
    if (new URL(route.request().url()).pathname !== '/api/v1/me') {
      const after = wait;
      wait = 150;
      turn = turn.then(() => new Promise<void>((done) => setTimeout(done, after)));
      await turn;
    }
    await route.fallback();
  };
  await page.route(api, late);
  try {
    await load();
    return await page.evaluate(() => window.uses.shifts());
  } finally {
    await page.unroute(api, late);
  }
}

/** How many amounts of a form are typed in: those of its head, its first line, and their lane. */
const typedIn = 8;

/**
 * The foot of a form moved by what is typed in an isian, and a lane that then holds more than its
 * box shows (#773). Typing an amount brings out what the form says of it.
 */
export async function footFaults(page: Page): Promise<StateFinding[]> {
  const amounts = page
    .locator('main form input[inputmode="decimal"]:not([readonly], :disabled)')
    .filter({ visible: true });
  /** Where the bar, its buttons, and the lane with its isian stand. */
  const foot = () =>
    page.evaluate(() =>
      [
        '[data-form-bar]',
        // The buttons that save, not a link to the rest of what is said, which comes and goes.
        '[data-form-bar] button:not(.ant-btn-link)',
        '[data-lane-box]',
        '[data-lane-box] input',
      ].map((part) =>
        [...document.querySelectorAll(part)]
          .filter((each) => window.faults.shown(each))
          .map((each) => {
            const { top, height } = each.getBoundingClientRect();
            return `${String(Math.round(top))}/${String(Math.round(height))}`;
          })
          .join(' '),
      ),
    );
  const found: StateFinding[] = [];
  const count = Math.min(await amounts.count(), typedIn);
  for (let at = 0; at < count; at += 1) {
    const amount = amounts.nth(at);
    await amount.focus({ timeout: 1500 });
    await settle(page);
    const before = await foot();
    const element =
      (await amount.getAttribute('aria-label')) ??
      (await amount.evaluate((input) =>
        input instanceof HTMLInputElement ? (input.labels?.[0]?.textContent ?? input.id) : '',
      ));
    await amount.fill('1', { timeout: 1500 });
    // What is worked out of it follows a moment later.
    await page.waitForTimeout(400);
    await settle(page);
    const after = await foot();
    if (after.join('|') !== before.join('|')) {
      const detail = `${before.join(' | ')} lalu ${after.join(' | ')}`;
      found.push({ kind: 'kaki form bergeser', element, detail });
    }
    found.push(...(await page.evaluate(() => window.faults.lanes())));
  }
  return found;
}

/** Whether the choices on screen keep their heights while the arrow moves through them. */
export async function choiceFaults(page: Page, element: string): Promise<StateFinding[]> {
  const heights = () => page.evaluate(() => window.uses.heights().slice(0, 8).join(', '));
  const first = await heights();
  if (first === '') {
    return [];
  }
  for (let press = 0; press < 2; press += 1) {
    await page.keyboard.press('ArrowDown');
    await settle(page);
    const now = await heights();
    // A list may scroll to other choices; one that grew is what is looked for.
    if (now !== first) {
      return [{ kind: 'pilihan berubah tinggi', element, detail: `${first} lalu ${now}` }];
    }
  }
  return [];
}

/** Whether the arrow the page names picks a row, on a page just opened. */
export async function arrowFaults(page: Page): Promise<StateFinding[]> {
  if (!(await page.evaluate(() => window.uses.hintsArrows()))) {
    return [];
  }
  await page.keyboard.press('ArrowDown');
  await settle(page);
  return (await page.evaluate(() => window.uses.onRow()))
    ? []
    : [
        {
          kind: 'petunjuk tidak bekerja',
          element: 'daftar',
          detail: 'panah bawah tidak memilih baris',
        },
      ];
}
