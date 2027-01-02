/// <reference lib="dom" />
// The room of a page (point 8 of "What every 4B screen keeps", docs/agents/ui-ticket.md), measured
// in the browser.

export type Measure = 'tepi' | 'kolom' | 'label' | 'ikon' | 'kotak' | 'kaki' | 'timpa' | 'tegak';

export interface Finding {
  kind: Measure;
  /** Said by tag and class, so it stays when data, a CSS module's hash, or a distance changes. */
  element: string;
  /** In pixels, the smallest seen. */
  gap: number;
  /** In the frame around the page: the menu rail and the bar over the page. */
  frame: boolean;
}

/** Runs inside the page (`page.evaluate`), so it holds all it uses. */
export function measureRoom(): Finding[] {
  const tolerance = 0.5;
  const least = { side: 8, keySide: 5, end: 4, column: 16, label: 8, icon: 6, box: 8, over: 4 };
  const found = new Map<string, Finding>();
  const styleOf = (element: Element) => getComputedStyle(element);
  const shown = (element: Element) =>
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true });

  // A class of a CSS module without its hash, or the first of AntD's, or none.
  const classOf = (element: Element) => {
    const all = [...element.classList];
    const own = all.flatMap((name) => /^_(.+)_[A-Za-z\d]{5}_\d+$/.exec(name)?.[1] ?? []);
    if (own.length > 0) {
      return [...new Set(own)].slice(0, 2).join('.');
    }
    return all.find((name) => name.startsWith('ant-') && !name.includes('css-var'));
  };
  const nameOf = (element: Element) => {
    const name = classOf(element);
    const tag = element.tagName.toLowerCase();
    return name === undefined ? tag : `${tag}.${name}`;
  };
  // A bare tag says little, so it goes with the nearest ancestor that has a class.
  const signatureOf = (element: Element) => {
    if (classOf(element) !== undefined) {
      return nameOf(element);
    }
    let holder = element.parentElement;
    while (holder !== null && holder !== document.body && classOf(holder) === undefined) {
      holder = holder.parentElement;
    }
    return `${nameOf(holder ?? document.body)}>${nameOf(element)}`;
  };

  const frameOf = (element: Element) =>
    document.querySelector('main') !== null && element.closest('main') === null;

  const report = (kind: Measure, element: string, gap: number, of: Element) => {
    const frame = frameOf(of);
    const key = `${kind} ${element} ${String(frame)}`;
    const known = found.get(key);
    const rounded = Math.round(gap * 10) / 10;
    if (known === undefined || rounded < known.gap) {
      found.set(key, { kind, element, gap: rounded, frame });
    }
  };

  // What of `rect` is seen: a name cut by its ellipsis is measured to where it is cut. Null for
  // what is not seen at all: text for screen readers only, the field of a folded panel, and what a
  // box that scrolls sideways holds past its edge.
  const seenOf = (holder: Element, rect: DOMRect) => {
    const { top, bottom } = rect;
    let { left, right } = rect;
    // Said to screen readers from far off the page.
    if (right + window.scrollX <= 0 || bottom + window.scrollY <= 0) {
      return null;
    }
    for (let at: Element | null = holder; at !== null; at = at.parentElement) {
      const style = styleOf(at);
      if (style.clipPath.startsWith('inset(50%')) {
        return null;
      }
      if (
        at === document.body ||
        (style.overflowX === 'visible' && style.overflowY === 'visible')
      ) {
        continue;
      }
      const box = at.getBoundingClientRect();
      if (box.width <= 1.5 || box.height <= 1.5) {
        return null;
      }
      const hides = (value: string) => value === 'hidden' || value === 'clip';
      if (hides(style.overflowX)) {
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      if (hides(style.overflowY)) {
        // A line cut by a part of a pixel is still read; one mostly past the edge is not.
        if (Math.min(bottom, box.bottom) - Math.max(top, box.top) < (bottom - top) / 2) {
          return null;
        }
      }
      if (right - left < 2) {
        return null;
      }
      if (style.overflowX !== 'visible' && (right <= box.left || left >= box.right)) {
        return null;
      }
    }
    return { left, right, top, bottom };
  };

  interface Fragment {
    node: Node;
    holder: Element;
    words: string;
    left: number;
    right: number;
    top: number;
    bottom: number;
  }

  const textFragments = () => {
    const fragments: Fragment[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const words = (node.textContent ?? '').trim();
      const holder = node.parentElement;
      if (words === '' || holder === null || !shown(holder)) {
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        const seen = rect.width >= 2 && rect.height >= 4 ? seenOf(holder, rect) : null;
        if (seen !== null) {
          fragments.push({ node, holder, words, ...seen });
        }
      }
    }
    return fragments;
  };

  // The words of the menu's own entries say which one; those of a page are data.
  const said = ({ holder, words }: Fragment) =>
    frameOf(holder) && holder.closest('button, a') !== null
      ? `${signatureOf(holder)} «${words}»`
      : signatureOf(holder);

  const alphaOf = (color: string) => {
    if (color === 'transparent') {
      return 0;
    }
    const channels = color.match(/[\d.]+/g) ?? [];
    const last = color.startsWith('rgba') || color.includes('/') ? channels.at(-1) : undefined;
    return last === undefined ? 1 : Number(last);
  };
  const behind = (element: Element): string => {
    for (let at = element.parentElement; at !== null; at = at.parentElement) {
      const color = styleOf(at).backgroundColor;
      if (alphaOf(color) > 0) {
        return color;
      }
    }
    return 'rgb(255, 255, 255)';
  };
  // AntD hangs the shadow of a popover on the box around the one that is drawn.
  const floats = (element: Element, { boxShadow, backgroundColor }: CSSStyleDeclaration) =>
    alphaOf(backgroundColor) > 0 &&
    ((boxShadow !== 'none' && !boxShadow.includes('inset')) ||
      element.matches('.ant-popover-container'));
  type Side = 'Left' | 'Right' | 'Top' | 'Bottom';
  // What reads as the edge of a box: a border on that side, or a background of its own. A row of a
  // table takes one when hovered or marked, which makes no box of it.
  const edged = (element: Element, side: Side) => {
    const style = styleOf(element);
    if (
      parseFloat(style[`border${side}Width`]) > 0 &&
      style[`border${side}Style`] !== 'none' &&
      alphaOf(style[`border${side}Color`]) > 0
    ) {
      return true;
    }
    // What floats over the page ends at its shadow, though its colour is that of the page.
    if (style.backgroundImage.includes('gradient') || floats(element, style)) {
      return true;
    }
    const color = style.backgroundColor;
    return (
      !['TR', 'TD', 'TH'].includes(element.tagName) &&
      alphaOf(color) > 0 &&
      color !== behind(element)
    );
  };

  // A box that scrolls holds what is past its edge for later: it is not measured against the
  // boxes around it.
  const scrolledOut = (fragment: Fragment, at: Element) => {
    const style = styleOf(at);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') {
      return false;
    }
    const box = at.getBoundingClientRect();
    return (
      fragment.top < box.top - tolerance ||
      fragment.bottom > box.bottom + tolerance ||
      fragment.left < box.left - tolerance ||
      fragment.right > box.right + tolerance
    );
  };
  // A row scrolled past the edge of its grid is not drawn where the buttons under the grid are:
  // one box or text holds it for later, and the other is not in that scroll box.
  const heldAway = (fragment: Fragment, other: Element) => {
    for (let at: Element | null = fragment.holder; at !== null; at = at.parentElement) {
      if (at !== document.body && !at.contains(other) && scrolledOut(fragment, at)) {
        return true;
      }
    }
    return false;
  };
  // A count in its pill is drawn tight on purpose. From a thousand up it is written with dots.
  const countPill = (box: Element) =>
    /^\d+(\.\d{3})*\+?$/.test(box.textContent.trim()) &&
    parseFloat(styleOf(box).borderTopLeftRadius) >= box.getBoundingClientRect().height / 2 - 1;

  const insets = (fragments: Fragment[]) => {
    for (const fragment of fragments) {
      const { holder } = fragment;
      // An AntD tag keeps its own room, which the theme does not set.
      if (holder.closest('.ant-tag') !== null) {
        continue;
      }
      const side = holder.closest('kbd') === null ? least.side : least.keySide;
      for (const [at, wanted] of [
        ['Left', side],
        ['Right', side],
        ['Top', least.end],
        ['Bottom', least.end],
      ] as const) {
        let box: Element | null = holder;
        while (box !== null && box !== document.body && !edged(box, at)) {
          box = scrolledOut(fragment, box) ? null : box.parentElement;
        }
        if (
          box === null ||
          box === document.body ||
          countPill(box) ||
          (/auto|scroll/.test(styleOf(box).overflowY) && scrolledOut(fragment, box))
        ) {
          continue;
        }
        const edge = box.getBoundingClientRect();
        const gap = {
          Left: fragment.left - edge.left,
          Right: edge.right - fragment.right,
          Top: fragment.top - edge.top,
          Bottom: edge.bottom - fragment.bottom,
        }[at];
        if (gap < wanted - tolerance) {
          report('tepi', `${said(fragment)} dalam ${signatureOf(box)}`, gap, holder);
        }
      }
    }
  };

  const anyEdge = (element: Element) =>
    (['Top', 'Right', 'Bottom', 'Left'] as const).some((side) => edged(element, side));
  // An input with no edges of its own shows only what is typed in it.
  const typedIn = (input: Element) => {
    if (
      !(input instanceof HTMLInputElement) ||
      input.type === 'checkbox' ||
      input.type === 'radio'
    ) {
      return null;
    }
    const words = input.value || input.placeholder;
    const context = document.createElement('canvas').getContext('2d');
    if (words === '' || context === null) {
      return null;
    }
    const style = styleOf(input);
    context.font = style.font;
    const box = input.getBoundingClientRect();
    const start = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const end = box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    const width = Math.min(context.measureText(words).width, end - start);
    const atEnd = style.textAlign === 'right' || style.textAlign === 'end';
    const left = atEnd ? end - width : start;
    return new DOMRect(left, box.top, width, box.height);
  };

  // Whatever in a cell is seen: its words, its controls, its icons. Not what `data-reaches` says
  // runs on under the next columns by design (SheetLines), on a line they leave empty: those are
  // not two columns side by side, and words drawn over words are still found (`timpa`).
  const controls =
    'svg, .ant-checkbox, .ant-radio, .ant-btn, .ant-input, .ant-input-affix-wrapper, .ant-input-number, .ant-select-outlined, .ant-picker';
  const contentOf = (cell: Element, fragments: Fragment[]) => {
    const parts = [
      ...fragments.filter(
        ({ holder }) => cell.contains(holder) && holder.closest('[data-reaches]') === null,
      ),
      ...[...cell.querySelectorAll(controls)].filter(shown).flatMap((control) => {
        const drawn =
          control.matches('svg, .ant-checkbox, .ant-radio') || anyEdge(control)
            ? control.getBoundingClientRect()
            : typedIn(control);
        const seen = drawn === null ? null : seenOf(control, drawn);
        return seen === null ? [] : [seen];
      }),
    ];
    return parts.length === 0
      ? undefined
      : {
          left: Math.min(...parts.map(({ left }) => left)),
          right: Math.max(...parts.map(({ right }) => right)),
        };
  };
  // Where each cell of a row stands, counted in columns.
  const columnsOf = (row: HTMLTableRowElement) => {
    let column = 0;
    return [...row.cells].map((cell) => {
      const at = column;
      column += cell.colSpan;
      return { cell, at };
    });
  };
  const columns = (fragments: Fragment[]) => {
    for (const table of document.querySelectorAll('table')) {
      // A table with a head that stays is drawn as two, the head in a table of its own.
      const head = (table.closest('.ant-table') ?? table).querySelector('thead tr:last-child');
      const titles = new Map(
        head instanceof HTMLTableRowElement
          ? columnsOf(head).map(({ cell, at }) => [at, cell.textContent.trim()])
          : [],
      );
      const titleOf = (at: number) => {
        const title = titles.get(at) ?? '';
        return title === '' ? `kolom ${String(at + 1)}` : title;
      };
      for (const row of table.rows) {
        const cells = columnsOf(row).map((entry) => ({
          ...entry,
          content: shown(entry.cell) ? contentOf(entry.cell, fragments) : undefined,
        }));
        // What reaches on keeps the room of two columns from the next words on its own line.
        const inRow = fragments.filter(({ holder }) => row.contains(holder));
        for (const reaching of inRow.filter(({ holder }) => holder.closest('[data-reaches]'))) {
          const own = reaching.holder.closest('td');
          for (const next of inRow) {
            if (
              own?.contains(next.holder) === true ||
              next.left < reaching.left ||
              Math.min(next.bottom, reaching.bottom) <= Math.max(next.top, reaching.top)
            ) {
              continue;
            }
            const gap = next.left - reaching.right;
            if (gap < least.column - tolerance) {
              report('kolom', `${signatureOf(table)}: ${signatureOf(reaching.holder)}`, gap, table);
            }
          }
        }
        cells.forEach(({ content, at }, index) => {
          const next = cells.at(index + 1);
          if (content === undefined || !next?.content) {
            return;
          }
          const gap = next.content.left - content.right;
          if (gap < least.column - tolerance) {
            report(
              'kolom',
              `${signatureOf(table)}: ${titleOf(at)} | ${titleOf(next.at)}`,
              gap,
              table,
            );
          }
        });
      }
    }
  };

  // The block whose running text holds `element`.
  const flowOf = (element: Element) => {
    let at = element;
    while (['inline', 'contents'].includes(styleOf(at).display) && at.parentElement !== null) {
      at = at.parentElement;
    }
    return at;
  };
  // Words of one sentence stand a space apart, and the parts of one figure hard against each other.
  const oneText = (left: Fragment, right: Fragment, gap: number) => {
    if (flowOf(left.holder) !== flowOf(right.holder)) {
      return false;
    }
    const between = document.createRange();
    between.setStartAfter(left.node);
    between.setEndBefore(right.node);
    return (
      gap <= tolerance ||
      /\s$/.test(left.node.textContent ?? '') ||
      /^\s/.test(right.node.textContent ?? '') ||
      /\s/.test(between.toString())
    );
  };
  const sameLine = (a: { top: number; bottom: number }, b: { top: number; bottom: number }) =>
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 6;

  // Under something else, such as a page's text under the bar at its foot.
  const covered = ({ holder, left, right, top, bottom }: Fragment) => {
    const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return hit !== null && !holder.contains(hit) && !hit.contains(holder);
  };

  const surfaceOf = (element: Element) => {
    let at: Element | null = element;
    while (at !== null && !floats(at, styleOf(at))) {
      at = at.parentElement;
    }
    return at;
  };

  // A label and the value beside it: any two texts of their own on one line.
  const labels = (fragments: Fragment[]) => {
    const byLeft = fragments.filter((each) => !covered(each)).sort((a, b) => a.left - b.left);
    for (const left of byLeft) {
      const right = byLeft.find(
        (other) =>
          other.left >= left.right - 3 &&
          !left.holder.contains(other.holder) &&
          !other.holder.contains(left.holder) &&
          sameLine(left, other),
      );
      if (right === undefined) {
        continue;
      }
      // Between two columns of a table, their own measure holds.
      if (left.holder.closest('td, th') !== right.holder.closest('td, th')) {
        continue;
      }
      // Nor is a word under what floats over the page the label of a word in it.
      if (surfaceOf(left.holder) !== surfaceOf(right.holder)) {
        continue;
      }
      const gap = right.left - left.right;
      if (gap < least.label - tolerance && !oneText(left, right, gap)) {
        report('label', `${said(left)} | ${said(right)}`, gap, left.holder);
      }
    }
  };

  // An icon and its word: the nearest text on its line, in the nearest part that holds any.
  const icons = (fragments: Fragment[]) => {
    for (const icon of document.querySelectorAll('svg')) {
      // The arrow of a Select is no icon of its value: the two only meet where the value is cut.
      if (icon.parentElement?.closest('svg, .ant-tag, .ant-select-suffix') || !shown(icon)) {
        continue;
      }
      const drawn = icon.getBoundingClientRect();
      const seen = drawn.width >= 8 ? seenOf(icon, drawn) : null;
      if (seen === null) {
        continue;
      }
      let part = icon.parentElement;
      let words: Fragment[] = [];
      for (let up = 0; part !== null && up < 3; up += 1, part = part.parentElement) {
        const around = part;
        words = fragments.filter(({ holder }) => around.contains(holder));
        if (words.length > 0) {
          break;
        }
      }
      const gaps = words
        .filter((word) => sameLine(word, seen))
        .flatMap((word) => {
          if (word.left >= seen.right - 1) {
            return [word.left - seen.right];
          }
          return word.right <= seen.left + 1 ? [seen.left - word.right] : [];
        });
      const gap = Math.min(...gaps);
      if (part !== null && gap < least.icon - tolerance) {
        report('ikon', signatureOf(part), gap, part);
      }
    }
  };

  // Two boxes with edges of their own, side by side or one over the other.
  const boxed =
    'button, section, .ant-select, .ant-input, .ant-input-affix-wrapper, .ant-input-number, .ant-picker, .ant-card, .ant-alert, .ant-table-wrapper';
  const boxes = () => {
    const all = [...document.querySelectorAll(boxed)]
      // Those in a table are its columns, and those of an isian with an addon are one piece.
      .filter((box) => shown(box) && box.closest('td, th, .ant-space-compact') === null)
      .filter(anyEdge)
      .map((box) => ({ box, at: box.getBoundingClientRect() }))
      .filter(({ box, at }) => at.width > 4 && seenOf(box, at) !== null);
    for (const first of all) {
      for (const second of all) {
        // The menu rail is an edge of the window, not a box beside what the page holds.
        if (
          first === second ||
          frameOf(first.box) !== frameOf(second.box) ||
          first.box.contains(second.box) ||
          second.box.contains(first.box)
        ) {
          continue;
        }
        const across = second.at.left - first.at.right;
        const down = second.at.top - first.at.bottom;
        const besides =
          Math.min(first.at.bottom, second.at.bottom) - Math.max(first.at.top, second.at.top) > 8;
        const over =
          Math.min(first.at.right, second.at.right) - Math.max(first.at.left, second.at.left) > 8;
        for (const [along, gap] of [
          [besides, across],
          [over, down],
        ] as const) {
          if (along && gap > -4 && gap < least.box - tolerance) {
            report(
              'kotak',
              `${signatureOf(first.box)} | ${signatureOf(second.box)}`,
              gap,
              first.box,
            );
          }
        }
      }
    }
  };

  // A line of text and a box with edges of its own over or under it, such as a message over the keys
  // that save: hard against each other the two read as one.
  const overs = (fragments: Fragment[]) => {
    const all = [...document.querySelectorAll(`kbd, ${boxed}`)]
      .filter((box) => shown(box) && box.closest('td, th') === null && anyEdge(box))
      .map((box) => ({ box, at: box.getBoundingClientRect() }))
      .filter(({ box, at }) => at.width > 4 && seenOf(box, at) !== null);
    for (const fragment of fragments) {
      const { holder, left, right, top, bottom } = fragment;
      if (holder.closest('td, th') !== null || covered(fragment)) {
        continue;
      }
      for (const { box, at } of all) {
        if (
          box.contains(holder) ||
          frameOf(box) !== frameOf(holder) ||
          heldAway(fragment, box) ||
          Math.min(right, at.right) - Math.max(left, at.left) <= 8
        ) {
          continue;
        }
        // Measured to the letters: a line of text keeps half its leading over and under them.
        const gap = Math.max(at.top - bottom, top - at.bottom);
        if (gap <= -6 || gap >= least.over - tolerance) {
          continue;
        }
        // A box scrolled under the foot of a dialog is not beside the words there.
        const middle = (Math.max(left, at.left) + Math.min(right, at.right)) / 2;
        const hit = document.elementFromPoint(middle, at.top > top ? at.top + 2 : at.bottom - 2);
        if (hit !== null && (box.contains(hit) || hit.contains(box))) {
          report('tegak', `${said(fragment)} | ${signatureOf(box)}`, gap, holder);
        }
      }
    }
  };

  // The foot of a list whose page is as tall as the window stands at its end, however few the rows.
  const feet = () => {
    for (const pages of document.querySelectorAll('[data-sheet="fill"] .ant-pagination')) {
      let foot = pages.parentElement;
      while (foot !== null && !classOf(foot)?.split('.').includes('foot')) {
        foot = foot.parentElement;
      }
      const bar = foot ?? pages.parentElement;
      if (bar === null || !shown(bar)) {
        continue;
      }
      const gap = window.innerHeight - bar.getBoundingClientRect().bottom;
      if (gap > tolerance) {
        report('kaki', signatureOf(bar), gap, bar);
      }
    }
  };

  // Two texts drawn through each other. One that lies over the other on a colour of its own, such as
  // the head of a table over the rows that scroll under it, covers it instead.
  const overlaps = (fragments: Fragment[]) => {
    const coversIn = (holder: Element, common: Element) => {
      for (let at: Element | null = holder; at !== null && at !== common; at = at.parentElement) {
        if (alphaOf(styleOf(at).backgroundColor) > 0) {
          return true;
        }
      }
      return false;
    };
    const byTop = [...fragments].sort((a, b) => a.top - b.top);
    byTop.forEach((upper, index) => {
      for (const lower of byTop.slice(index + 1)) {
        if (lower.top >= upper.bottom) {
          break;
        }
        const across = Math.min(upper.right, lower.right) - Math.max(upper.left, lower.left);
        const down = Math.min(upper.bottom, lower.bottom) - lower.top;
        if (
          upper.node === lower.node ||
          across <= 2 ||
          down < 1.5 ||
          heldAway(upper, lower.holder) ||
          heldAway(lower, upper.holder)
        ) {
          continue;
        }
        const between = document.createRange();
        between.setStart(upper.node, 0);
        between.setEnd(lower.node, 0);
        if (between.collapsed) {
          between.setStart(lower.node, 0);
          between.setEnd(upper.node, 0);
        }
        const { commonAncestorContainer: shared } = between;
        const common = shared instanceof Element ? shared : shared.parentElement;
        if (common !== null && !coversIn(upper.holder, common) && !coversIn(lower.holder, common)) {
          // Lines that only touch, such as a message hard on the words under it, are drawn whole but
          // read as one; half through each other they cannot be read.
          const kind = down < 6 ? 'tegak' : 'timpa';
          report(kind, `${said(upper)} | ${said(lower)}`, -down, lower.holder);
        }
      }
    });
  };

  const fragments = textFragments();
  insets(fragments);
  columns(fragments);
  labels(fragments);
  icons(fragments);
  boxes();
  overs(fragments);
  feet();
  overlaps(fragments);
  return [...found.values()];
}
