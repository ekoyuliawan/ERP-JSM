/// <reference lib="dom" />
// What a page does while it is used, which a picture of it at rest hides: parts that move or flash
// under the pointer or the focus, a focus that is not seen, and what a button opens over the page
// (points 6, 8 and 10 of "What every 4B screen keeps", docs/agents/ui-ticket.md).
// `npm run sweep` (../sweep.ts) drives it over every page, pages-states.spec.ts over the forms.

export type StateKind =
  | 'goyang'
  | 'kilat'
  | 'fokus tak terlihat'
  | 'huruf lain'
  | 'cincin fokus terpotong'
  | 'panel menempel'
  | 'panel menutupi barisnya'
  | 'panel di tepi jendela'
  // Those of faults.ts and uses.ts.
  | 'terpotong'
  | 'huruf kecil'
  | 'tidak sebaris'
  | 'kepala tabel tertutup'
  | 'pesan salah menempel'
  | 'kertas'
  | 'berubah saat fokus'
  | 'menutupi saat fokus'
  | 'bingkai fokus memotong'
  | 'bergeser saat memuat'
  | 'pilihan berubah tinggi'
  | 'tanya tanpa peran'
  | 'petunjuk tidak bekerja'
  | 'lajur terpotong'
  | 'kaki form bergeser';

export interface StateFinding {
  kind: StateKind;
  /** The part that was pointed at, focused or pressed. */
  element: string;
  /** What was seen, with its pixels. */
  detail: string;
}

export interface Target {
  id: string;
  name: string;
  /** What it looks like and where it stands: the same on another page of its kind. */
  look: string;
  /** Whether pressing it may open something over the page. */
  opens: boolean;
  /** Asks a form to save, so what it then calls wrong was asked for. */
  saves: boolean;
  /** In the frame around the page, which every page shares. */
  frame: boolean;
}

export interface Probe {
  /** The controls and rows in the window, one of each look. */
  targets: () => Target[];
  /** Takes the page as it is now for its rest. */
  rest: () => void;
  /** Compares every frame from now on with the rest. */
  watch: (id: string) => void;
  watched: (element: string) => StateFinding[];
  /** Marks what has the focus; null once it left the page or came back to one already marked. */
  focused: () => { id: string; name: string } | null;
  /** Whether the element looked different while it had the focus. Asked after the focus left it. */
  unfocused: (id: string, element: string) => StateFinding[];
  /** What stands open over the page and did not at its rest. */
  opened: (id: string, element: string) => { found: StateFinding[]; count: number };
  /** The boxes that lie over the page now and did not at its rest. */
  surfaces: () => Element[];
}

declare global {
  interface Window {
    probe: Probe;
  }
}

/** Runs inside the page (`page.addInitScript`), so it holds all it uses. */
export function installProbe() {
  const styleOf = (element: Element) => getComputedStyle(element);
  const boxOf = (element: Element) => element.getBoundingClientRect();
  const shown = (element: Element) => {
    const { width, height } = boxOf(element);
    return (
      width > 2 &&
      height > 2 &&
      element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    );
  };
  const parts = () =>
    [...document.body.querySelectorAll('*')].filter(
      (element) => element.parentElement?.closest('svg') === null && !(element.tagName === 'BR'),
    );
  const nameOf = (element: Element) => {
    const own = [...element.classList].flatMap(
      (name) => /^_(.+)_[A-Za-z\d]{5}_\d+$/.exec(name)?.[1] ?? [],
    );
    const antd = [...element.classList].find(
      (name) => name.startsWith('ant-') && !name.includes('css-var'),
    );
    const words = (
      element.getAttribute('aria-label') ??
      (element instanceof HTMLInputElement ? element.placeholder : element.textContent)
    )
      .trim()
      .replace(/\s+/g, ' ');
    const look = own.length > 0 ? own.join('.') : antd;
    const tag = element.tagName.toLowerCase();
    return `${tag}${look === undefined ? '' : `.${look}`} «${words.slice(0, 28)}»`;
  };
  /** The classes of an element without what differs from page to page. */
  const own = (element: Element) => `${element.tagName}.${[...element.classList].join('.')}`;
  const px = (value: number) => `${String(Math.round(value * 10) / 10)}px`;

  type Ink = readonly [number, number, number, number];
  const none: Ink = [0, 0, 0, 0];
  const inkOf = (color: string): Ink => {
    const [r = 0, g = 0, b = 0, a = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
    return color === 'transparent' || a === 0 ? none : [r * a, g * a, b * a, 255 * a];
  };
  /** What is drawn around and behind an element: its border, outline, background and shadow. */
  const paintOf = (element: Element) => {
    const style = styleOf(element);
    const drawn = (width: string, line: string, color: string) =>
      parseFloat(width) > 0 && line !== 'none' ? inkOf(color) : none;
    return {
      garis: drawn(style.borderTopWidth, style.borderTopStyle, style.borderTopColor),
      sisi: drawn(style.borderInlineStartWidth, style.borderLeftStyle, style.borderLeftColor),
      cincin: drawn(style.outlineWidth, style.outlineStyle, style.outlineColor),
      latar: inkOf(style.backgroundColor),
      bayangan: style.boxShadow === 'none' ? none : inkOf(style.boxShadow),
    };
  };
  type Paint = ReturnType<typeof paintOf>;
  const apart = (a: Ink, b: Ink) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]);

  const marked = (id: string) => document.querySelector(`[data-probe="${id}"]`);
  let marks = 0;
  const mark = (element: Element) => {
    marks += 1;
    element.setAttribute('data-probe', String(marks));
    return String(marks);
  };

  const pointed =
    'button, a[href], input, textarea, summary, tbody tr, th[aria-sort], .ant-table-column-has-sorters, .ant-select, .ant-picker, .ant-segmented-item, [role="tab"], [role="switch"], [role="checkbox"], [tabindex="0"]';
  /** One of each look: a class says how a part looks, and a table's column where it stands. */
  const targets = () => {
    const seen = new Set<string>();
    return [...document.querySelectorAll(pointed)].flatMap((element) => {
      const { left, top, width, height } = boxOf(element);
      const [x, y] = [left + width / 2, top + height / 2];
      if (!shown(element) || element.matches(':disabled') || y > innerHeight || x > innerWidth) {
        return [];
      }
      const hit = document.elementFromPoint(x, y);
      if (hit === null || !(element.contains(hit) || hit.contains(element))) {
        return [];
      }
      const cell = element.closest('td, th');
      const place = cell instanceof HTMLTableCellElement ? cell.cellIndex : '';
      // A labelled part of the page stays apart from its like; a row of a table does not.
      const words = cell === null && element.closest('tr') === null ? nameOf(element) : '';
      const look = `${element.tagName}|${element.className}|${String(place)}|${words}`;
      if (seen.has(look)) {
        return [];
      }
      seen.add(look);
      return [
        {
          id: element.getAttribute('data-probe') ?? mark(element),
          name: nameOf(element),
          look: `${place === '' ? words : String(place)}|${own(element)}`,
          opens:
            element.matches('button, .ant-select, .ant-picker, summary, [aria-haspopup]') &&
            element.closest('.ant-pagination') === null,
          saves: element.matches('[type="submit"], [data-form-bar] button'),
          frame: document.querySelector('main') !== null && element.closest('main') === null,
        },
      ];
    });
  };

  interface Kept {
    element: Element;
    box: DOMRect;
  }
  let kept: Kept[] = [];
  let open = new Set<Element>();
  const rest = () => {
    // A tooltip on its way out is no part of the page.
    const all = parts().filter(
      (element) => shown(element) && element.closest('[role="tooltip"], .ant-tooltip') === null,
    );
    kept = all.map((element) => ({ element, box: boxOf(element) }));
    open = new Set(all);
  };

  const around = (element: Element) => {
    const up = [element.parentElement, element.parentElement?.parentElement ?? null];
    return [element, ...up, ...element.querySelectorAll('*')].filter(
      (each): each is Element => each !== null && each.closest('svg') === null,
    );
  };
  let watching: {
    target: Element;
    frames: Map<Element, Paint[]>;
    moved: Map<Element, number>;
    frame: number;
  } | null = null;
  const watch = (id: string) => {
    const target = marked(id);
    if (target === null) {
      return;
    }
    const frames = new Map(around(target).map((each) => [each, [paintOf(each)]]));
    const state = { target, frames, moved: new Map<Element, number>(), frame: 0 };
    watching = state;
    const look = () => {
      for (const [each, paints] of state.frames) {
        paints.push(paintOf(each));
      }
      for (const { element, box } of kept) {
        const now = boxOf(element);
        const shift = Math.max(
          Math.abs(now.left - box.left),
          Math.abs(now.top - box.top),
          Math.abs(now.width - box.width),
          Math.abs(now.height - box.height),
        );
        if (shift > 0.5 && shift > (state.moved.get(element) ?? 0)) {
          state.moved.set(element, shift);
        }
      }
      state.frame = requestAnimationFrame(look);
    };
    state.frame = requestAnimationFrame(look);
  };
  const watched = (element: string) => {
    const state = watching;
    if (state === null) {
      return [];
    }
    watching = null;
    cancelAnimationFrame(state.frame);
    const found: StateFinding[] = [];
    if (state.moved.size > 0) {
      // The deepest say most: a box that grows takes all around it along.
      const [worst, by] = [...state.moved].reduce((a, b) => (b[1] > a[1] ? b : a));
      found.push({
        kind: 'goyang',
        element,
        detail: `${String(state.moved.size)} bagian bergeser, paling jauh ${px(by)}: ${nameOf(worst)}`,
      });
    }
    for (const [part, paints] of state.frames) {
      const [first, last] = [paints.at(0), paints.at(-1)];
      if (first === undefined || last === undefined) {
        continue;
      }
      for (const key of ['garis', 'sisi', 'cincin', 'latar', 'bayangan'] as const) {
        // Off the way from how it began to how it ends: it came and went.
        const off = Math.max(
          ...paints.map(
            (paint) =>
              apart(first[key], paint[key]) +
              apart(paint[key], last[key]) -
              apart(first[key], last[key]),
          ),
        );
        if (off > 80) {
          found.push({
            kind: 'kilat',
            element,
            detail: `${key} ${nameOf(part)} muncul lalu hilang`,
          });
          break;
        }
      }
    }
    return found;
  };

  const ringCut = (element: Element) => {
    const style = styleOf(element);
    const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    if (style.outlineStyle === 'none' || !(reach > 0)) {
      return 0;
    }
    const box = boxOf(element);
    for (let at = element.parentElement; at !== null && at !== document.body;) {
      const { overflowX, overflowY } = styleOf(at);
      const edge = boxOf(at);
      const across = Math.max(edge.left - box.left + reach, box.right + reach - edge.right);
      const down = Math.max(edge.top - box.top + reach, box.bottom + reach - edge.bottom);
      const cut = Math.max(
        overflowX === 'visible' ? 0 : across,
        overflowY === 'visible' ? 0 : down,
      );
      // More than the ring itself is a part scrolled past the edge, not a ring that is cut.
      if (cut > 1 && cut <= reach + 1) {
        return cut;
      }
      at = at.parentElement;
    }
    return 0;
  };

  const looks = new Map<string, Paint[]>();
  const cuts = new Map<string, number>();
  const focused = () => {
    const element = document.activeElement;
    if (element === null || element === document.body || element.hasAttribute('data-stop')) {
      return null;
    }
    element.setAttribute('data-stop', '');
    const id = element.getAttribute('data-probe') ?? mark(element);
    looks.set(id, around(element).map(paintOf));
    cuts.set(id, ringCut(element));
    return { id, name: nameOf(element) };
  };
  const unfocused = (id: string, element: string) => {
    const target = marked(id);
    const was = looks.get(id);
    if (target === null || was === undefined || !shown(target)) {
      return [];
    }
    const found: StateFinding[] = [];
    const cut = cuts.get(id) ?? 0;
    if (cut > 0) {
      found.push({ kind: 'cincin fokus terpotong', element, detail: `${px(cut)} tidak terlihat` });
    }
    // On to the next part of the same isian, whose frame says so for both.
    const inside = target.parentElement?.contains(document.activeElement) === true;
    const now = around(target).map(paintOf);
    const same = now.every((paint, at) => {
      const before = was.at(at);
      return (
        before === undefined ||
        (['garis', 'sisi', 'cincin', 'latar', 'bayangan'] as const).every(
          (key) => apart(before[key], paint[key]) < 20,
        )
      );
    });
    // A checkbox is drawn by its label, and a hidden field by what it opens.
    if (
      !inside &&
      same &&
      now.length === was.length &&
      !target.matches('[type="checkbox"], [type="radio"]')
    ) {
      found.push({
        kind: 'fokus tak terlihat',
        element,
        detail: 'rupanya sama dengan tanpa fokus',
      });
    }
    return found;
  };

  /** The boxes that lie over the page now and did not at its rest, without those inside another. */
  const surfaces = () => {
    const fresh = parts().filter(
      (element) =>
        shown(element) && !open.has(element) && /absolute|fixed/.test(styleOf(element).position),
    );
    return fresh
      .filter((element) => !fresh.some((other) => other !== element && other.contains(element)))
      .flatMap((element) => {
        const held = [element, ...element.querySelectorAll('*')]
          .filter((each) => shown(each) && inkOf(styleOf(each).backgroundColor)[3] > 0)
          // What floats has a shadow; a strip of the page that is only placed so has none.
          .filter((each) => element.matches('.ant-popover') || styleOf(each).boxShadow !== 'none')
          .sort((a, b) => boxOf(b).width * boxOf(b).height - boxOf(a).width * boxOf(a).height);
        const surface = held.at(0);
        const box = surface === undefined ? undefined : boxOf(surface);
        return surface === undefined || box === undefined || box.width < 40 || box.height < 20
          ? []
          : [{ surface, box }];
      });
  };
  const opened = (id: string, element: string) => {
    const found: StateFinding[] = [];
    const over = surfaces();
    const trigger = marked(id);
    for (const { surface, box } of over) {
      if (
        trigger === null ||
        surface.closest('[role="dialog"], .ant-modal-root, .ant-message, [role="tooltip"]') !== null
      ) {
        continue;
      }
      // A drawer at the side of the window belongs there, not to the button.
      const atSide = box.left <= 100 || box.right >= document.documentElement.clientWidth - 1;
      if (atSide && box.height > innerHeight * 0.75) {
        continue;
      }
      const from = boxOf(trigger);
      const across = Math.max(from.left - box.right, box.left - from.right);
      const down = Math.max(from.top - box.bottom, box.top - from.bottom);
      const gap = Math.max(across, down);
      if (gap < 2.5) {
        found.push({
          kind: 'panel menempel',
          element,
          detail:
            gap < -1
              ? `menimpa tombolnya ${px(-gap)}`
              : `berjarak ${px(Math.max(gap, 0))} dari tombolnya`,
        });
      }
      // Below or above its button a panel covers what the User has left; beside it, the fields the
      // User is in, the name of one often cut in half.
      const beside = down < 0 && across > -1 && trigger.closest('main') !== null;
      const hidden = !beside
        ? []
        : kept.filter(({ element: part, box: at }) => {
            const words = [...part.childNodes].some(
              (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
            );
            const field = part.matches('input, textarea, button, .ant-select, .ant-picker');
            return (
              (words || field) &&
              !surface.contains(part) &&
              !part.contains(surface) &&
              Math.min(at.right, box.right) - Math.max(at.left, box.left) > 2 &&
              Math.min(at.bottom, box.bottom) - Math.max(at.top, box.top) > 2
            );
          });
      if (hidden.length > 0) {
        const names = [...new Set(hidden.map(({ element: part }) => nameOf(part)))];
        found.push({
          kind: 'panel menutupi barisnya',
          element,
          detail: `menutupi ${names.slice(0, 4).join(', ')}`,
        });
      }
      const edge = Math.min(
        box.left,
        box.top,
        document.documentElement.clientWidth - box.right,
        innerHeight - box.bottom,
      );
      if (edge < 7.5) {
        found.push({
          kind: 'panel di tepi jendela',
          element,
          detail: `${px(edge)} dari tepi jendela`,
        });
      }
    }
    return { found, count: over.length };
  };

  window.probe = {
    targets,
    rest,
    watch,
    watched,
    focused,
    unfocused,
    opened,
    surfaces: () => surfaces().map(({ surface }) => surface),
  };
}
