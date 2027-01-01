/// <reference lib="dom" />
// What a page holds that `measureRoom` (measure.ts) does not measure, each a fault a user saw on 1
// January 2027 (#715): text cut short, letters under 13px, like parts out of line, a column name
// covered once scrolled, a wrong field's message hard on what is beside it, and what paper loses.
// `npm run sweep` (../sweep.ts) drives it over every page, pages-states.spec.ts on pages drawn for it.
import type { StateFinding } from './states.ts';

export interface Faults {
  /** How a part is said in a finding: its class and those of the two boxes around it. */
  name: (element: Element) => string;
  shown: (element: Element) => boolean;
  /** Folded away, or said to a screen reader only: not seen. */
  folded: (element: Element) => boolean;
  /** Text, values and choices cut short, in `within` alone when given. */
  cut: (within?: string) => StateFinding[];
  small: () => StateFinding[];
  /** Text not set in the font of the application, such as the Arial of a plain button (#777). */
  fonts: () => StateFinding[];
  uneven: () => StateFinding[];
  /** To be asked once the page is scrolled. */
  heads: () => StateFinding[];
  /** Messages of wrong fields hard on a text or a field. */
  crowded: () => StateFinding[];
  /** A lane under a line grid whose content is taller than its box, which only a scroll shows. */
  lanes: () => StateFinding[];
  /** To be asked with the page in print. */
  paper: () => StateFinding[];
}

declare global {
  interface Window {
    faults: Faults;
  }
}

/** Runs inside the page (`page.addInitScript`), so it holds all it uses. */
export function installFaults() {
  /** A Pelanggan or an Akun may be longer than its column; one up to this long reads whole. */
  const longestName = 25;
  const smallest = 13;
  const appFont = 'Instrument Sans';
  const styleOf = (element: Element) => getComputedStyle(element);
  const boxOf = (element: Element) => element.getBoundingClientRect();
  const px = (value: number) => `${String(Math.round(value * 10) / 10)}px`;

  const classed = (element: Element) => {
    const own = [...element.classList].flatMap(
      (name) => /^_(.+)_[A-Za-z\d]{5}_\d+$/.exec(name)?.[1] ?? [],
    );
    const antd = [...element.classList].find(
      (name) => name.startsWith('ant-') && !name.includes('css-var'),
    );
    const names = own.length > 0 ? own.join('.') : antd;
    const tag = element.tagName.toLowerCase();
    return names === undefined ? tag : `${tag}.${names}`;
  };
  const name = (element: Element) => {
    const said = [classed(element)];
    for (let at = element.parentElement; at !== null && said.length < 3; at = at.parentElement) {
      if (at === document.body) {
        break;
      }
      if (classed(at).includes('.')) {
        said.unshift(classed(at));
      }
    }
    return said.join('>');
  };
  const folded = (element: Element) => {
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
      if (styleOf(at).clipPath.startsWith('inset(50%')) {
        return true;
      }
    }
    return false;
  };
  const shown = (element: Element) => {
    const { width, height, right, bottom } = boxOf(element);
    return (
      width > 2 &&
      height > 2 &&
      right + scrollX > 0 &&
      bottom + scrollY > 0 &&
      element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      !folded(element)
    );
  };
  const all = (within = 'body') =>
    [...document.querySelectorAll(`${within}, ${within} *`)].filter(
      (element) => element.parentElement?.closest('svg') === null && shown(element),
    );
  const ownWords = (element: Element) =>
    [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .trim()
      .replace(/\s+/g, ' ');
  const textRects = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter(({ width, height }) => width > 2 && height > 4);
  };

  const cut = (within?: string) => {
    const context = document.createElement('canvas').getContext('2d');
    const found: StateFinding[] = [];
    const say = (element: Element, words: string, room: number, needed: number) => {
      // "SINAR — PT Sinar Jaya": the name is what stands after the code.
      const subject = words.split(' — ').at(-1) ?? words;
      if (subject.length > longestName) {
        return;
      }
      found.push({
        kind: 'terpotong',
        element: name(element),
        detail: `"${words.slice(0, 40)}" ${String(Math.round(room))} dari ${px(Math.round(needed))}`,
      });
    };
    for (const element of all(within)) {
      // The Deskripsi of a line is one line until it is typed in.
      if (element instanceof HTMLTextAreaElement) {
        const hidden =
          element.scrollHeight > element.clientHeight + 2 ||
          element.scrollWidth > element.clientWidth + 1;
        if (hidden && element.closest('td') === null) {
          say(
            element,
            element.value || element.placeholder,
            element.clientWidth,
            element.scrollWidth,
          );
        }
        continue;
      }
      const style = styleOf(element);
      if (element instanceof HTMLInputElement) {
        const words = element.value || element.placeholder;
        if (['checkbox', 'radio'].includes(element.type) || words === '' || context === null) {
          continue;
        }
        context.font = style.font;
        const room =
          element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const needed = context.measureText(words).width;
        if (needed > room + 1) {
          say(element, words, room, needed);
        }
        continue;
      }
      const words = element.textContent.trim().replace(/\s+/g, ' ');
      if (
        words !== '' &&
        style.textOverflow === 'ellipsis' &&
        style.overflowX !== 'visible' &&
        element.scrollWidth > element.clientWidth + 1
      ) {
        say(element, words, element.clientWidth, element.scrollWidth);
      }
    }
    return found;
  };

  const small = () =>
    all().flatMap((element): StateFinding[] => {
      const words = ownWords(element);
      const size = parseFloat(styleOf(element).fontSize);
      return words === '' || size > smallest - 0.05
        ? []
        : [
            {
              kind: 'huruf kecil',
              element: name(element),
              detail: `${px(size)} "${words.slice(0, 24)}"`,
            },
          ];
    });

  // Paper takes the fonts of the device it is printed on.
  const fonts = () =>
    all().flatMap((element): StateFinding[] => {
      const words =
        element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
          ? element.value || element.placeholder
          : ownWords(element);
      const family = styleOf(element).fontFamily;
      return words === '' || family.includes(appFont) || element.closest('.printed-report') !== null
        ? []
        : [
            {
              kind: 'huruf lain',
              element: name(element),
              detail: `${family} "${words.slice(0, 24)}"`,
            },
          ];
    });

  /** The top of the first line of `element`'s own text. */
  const lineTop = (element: Element) => {
    const node = [...element.childNodes].find(
      (each) => each.nodeType === Node.TEXT_NODE && (each.textContent ?? '').trim() !== '',
    );
    return node === undefined ? undefined : textRects(node).at(0)?.top;
  };
  const uneven = () => {
    const found: StateFinding[] = [];
    const like = (element: Element) => `${element.tagName}.${element.getAttribute('class') ?? ''}`;
    for (const parent of all()) {
      const groups = new Map<string, Element[]>();
      for (const child of parent.children) {
        if (shown(child) && !child.matches('tr, td, th, option')) {
          groups.set(like(child), [...(groups.get(like(child)) ?? []), child]);
        }
      }
      for (const group of groups.values()) {
        group.slice(1).forEach((right, at) => {
          const left = group[at] ?? right;
          const [a, b] = [boxOf(left), boxOf(right)];
          if (Math.abs(a.top - b.top) > 1 || a.right > b.left + 1) {
            return;
          }
          const others = [right, ...right.querySelectorAll('*')];
          for (const part of [left, ...left.querySelectorAll('*')]) {
            const other = others.find(
              (each) => like(each) === like(part) && each !== parent && ownWords(each) !== '',
            );
            const [one, two] = [lineTop(part), other === undefined ? undefined : lineTop(other)];
            if (one === undefined || two === undefined || other === undefined || !shown(part)) {
              continue;
            }
            // Far apart, the two are not one row.
            const by = Math.abs(two - one);
            if (by > 1 && by < 24) {
              found.push({
                kind: 'tidak sebaris',
                element: name(part),
                detail: `selisih ${px(by)}: "${ownWords(part)}" dan "${ownWords(other)}"`,
              });
            }
          }
        });
      }
    }
    return found;
  };

  const heads = () =>
    [...document.querySelectorAll('thead th')].flatMap((head): StateFinding[] => {
      const { left, top, width, height } = boxOf(head);
      const [x, y] = [left + width / 2, top + height / 2];
      if (!shown(head) || width < 8 || x > innerWidth || y > innerHeight) {
        return [];
      }
      const hit = document.elementFromPoint(x, y);
      const table = head.closest('.ant-table') ?? head.closest('table');
      // Under what stands over the page, such as a bar, it is scrolled away, not covered.
      return hit === null || head.contains(hit) || table?.contains(hit) !== true
        ? []
        : [
            {
              kind: 'kepala tabel tertutup',
              element: name(head),
              detail: `kepala "${head.textContent.trim()}" tertutup isi tabel`,
            },
          ];
    });

  const fields = 'input, textarea, .ant-select, .ant-picker, .ant-input-affix-wrapper';
  const crowded = () => {
    const others: { element: Element; words: string; rect: DOMRect }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const holder = node.parentElement;
      const words = (node.textContent ?? '').trim().replace(/\s+/g, ' ');
      if (holder !== null && words !== '' && shown(holder)) {
        others.push(...textRects(node).map((rect) => ({ element: holder, words, rect })));
      }
    }
    for (const field of document.querySelectorAll(fields)) {
      // The box around an isian stands for what is in it.
      if (shown(field) && field.parentElement?.closest(fields) === null) {
        const words =
          field.getAttribute('aria-label') ?? field.getAttribute('placeholder') ?? classed(field);
        others.push({ element: field, words, rect: boxOf(field) });
      }
    }
    return [...document.querySelectorAll('.ant-form-item-explain-error')].flatMap(
      (message): StateFinding[] => {
        // A message of a cell of the lines floats under it, over the next line.
        if (!shown(message) || message.closest('td') !== null) {
          return [];
        }
        const item = message.closest('.ant-form-item');
        const lines = textRects(message);
        const near = others.flatMap(({ element, words, rect }) => {
          if (item?.contains(element) === true || message.contains(element)) {
            return [];
          }
          const gaps = lines.map((line) => {
            const across = Math.max(rect.left - line.right, line.left - rect.right);
            const down = Math.max(rect.top - line.bottom, line.top - rect.bottom);
            return across > -2 && down > -2 ? Infinity : Math.max(across, down);
          });
          const gap = Math.min(...gaps);
          // What is scrolled under a bar is not beside the message, though its box is.
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          const seen =
            hit === null || element.contains(hit) || hit.contains(element) || message.contains(hit);
          return gap < 3.5 && seen ? [{ words, gap }] : [];
        });
        const worst = near.sort((a, b) => a.gap - b.gap).at(0);
        return worst === undefined
          ? []
          : [
              {
                kind: 'pesan salah menempel',
                element: `«${message.textContent.trim().slice(0, 40)}»`,
                detail: `${px(worst.gap)} dari «${worst.words.slice(0, 28)}»`,
              },
            ];
      },
    );
  };

  /** Whether a button is drawn as one, not as a word of the page. */
  const drawn = (element: Element) => {
    const { borderTopWidth, borderTopColor, backgroundColor } = styleOf(element);
    const clear = (color: string) => color === 'transparent' || color.endsWith(', 0)');
    return (parseFloat(borderTopWidth) > 0 && !clear(borderTopColor)) || !clear(backgroundColor);
  };
  const lanes = (): StateFinding[] =>
    [...document.querySelectorAll('[data-lane-box]')]
      .filter((lane) => shown(lane) && lane.scrollHeight > lane.clientHeight + 1)
      .map((lane) => ({
        kind: 'lajur terpotong',
        element: name(lane),
        detail: `isinya ${px(lane.scrollHeight)}, kotaknya ${px(lane.clientHeight)}`,
      }));
  const paper = () => {
    const found: StateFinding[] = [];
    const say = (element: string, detail: string) => {
      found.push({ kind: 'kertas', element, detail });
    };
    for (const button of document.querySelectorAll('main button')) {
      if (shown(button) && drawn(button)) {
        say(`tombol ${name(button)}`, `tombol «${button.textContent.trim()}» tercetak`);
      }
    }
    // A tick of AntD is drawn on a background, which paper leaves out unless told.
    for (const box of document.querySelectorAll('.ant-checkbox-checked, input:checked')) {
      const parts = [box, ...box.querySelectorAll('*')];
      if (shown(box) && !parts.some((part) => styleOf(part).printColorAdjust === 'exact')) {
        say('centang', `centang ${name(box)} hilang tanpa latar`);
      }
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const words = (node.textContent ?? '').trim();
      if (!/^([A-Z]+(\/[A-Z\d]+)+|DRAFT-\d+)$/.test(words)) {
        continue;
      }
      const holder = node.parentElement;
      const lines = new Set(textRects(node).map(({ bottom }) => Math.round(bottom)));
      if (holder !== null && lines.size > 1) {
        say(`nomor ${name(holder)}`, `${words} patah ${String(lines.size)} baris`);
      }
    }
    return found;
  };

  window.faults = { name, shown, folded, cut, small, fonts, uneven, heads, crowded, lanes, paper };
}
