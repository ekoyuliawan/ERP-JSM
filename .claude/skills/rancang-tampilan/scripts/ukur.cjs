#!/usr/bin/env node
// Measures boards (HTML files) or pages that need no login, and prints what a picture hides:
// rows that fit, cut text and amounts, overlaps, controls out of reach, focus that is covered,
// contrast, and axe. It judges nothing; the numbers go to the judges of the skill.
//
//   node .claude/skills/rancang-tampilan/scripts/ukur.cjs <folder | file.html | http://…>...
//     [--ukuran 1280x600,1440x900]  windows to measure (default: the seven of the brief)
//     [--akar .app]                 the part of the page to measure (default: body)
//     [--cepat]                     windows only: no keyboard, contrast, axe, zoom or text spacing
//     [--cetak <folder>]            also print every page to PDF there
//     [--semua]                     print every finding, not the first eight of a kind
//
// Needs `npm ci` in frontend/ (axe-core) and a Playwright browser.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { parseArgs } = require('node:util');
const { pathToFileURL } = require('node:url');

const frontend = path.join(__dirname, '../../../../frontend');
const fromFrontend = createRequire(path.join(frontend, 'package.json'));
const windows = '1024x700,1200x700,1280x600,1366x650,1440x900,1536x750,1920x950';
/** Zoom 200% of 1440 × 900 (WCAG 1.4.4). */
const zoomed = [720, 450];
/** The least a reader may set (WCAG 1.4.12). */
const spacing =
  '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}';

function chromium() {
  try {
    return require('playwright').chromium;
  } catch {
    return fromFrontend('@playwright/test').chromium;
  }
}

function addresses(given) {
  return given.flatMap((one) => {
    if (/^https?:/.test(one)) return [one];
    if (!fs.existsSync(one)) throw new Error(`Tidak ada: ${one}`);
    const files = fs.statSync(one).isDirectory()
      ? fs
          .readdirSync(one)
          .filter((f) => f.endsWith('.html'))
          .sort()
          .map((f) => path.join(one, f))
      : [one];
    return files.map((f) => pathToFileURL(path.resolve(f)).href);
  });
}

const nameOf = (address) =>
  decodeURIComponent(address.split('/').pop() || address).replace(/(\.dc)?\.html$/, '');

/** Runs in the page: layout findings of the window as it is now. */
function layout(rootSelector) {
  const root = document.querySelector(rootSelector) ?? document.body;
  const found = [];
  const all = [...root.querySelectorAll('*')].filter((e) => !e.closest('svg'));
  const box = (e) => e.getBoundingClientRect();
  const styles = new Map();
  const style = (e) => styles.get(e) ?? styles.set(e, getComputedStyle(e)).get(e);
  // Text for screen readers only is one pixel wide on purpose.
  const shown = (e) => box(e).width > 2 && box(e).height > 2 && style(e).visibility !== 'hidden';
  const label = (e) =>
    `${e.tagName.toLowerCase()}${e.classList.length ? `.${[...e.classList].join('.')}` : ''} "${(e.getAttribute('aria-label') || (e.matches('[type=checkbox],[type=radio]') ? e.closest('label,td,li')?.textContent : e.value) || e.textContent).trim().replace(/\s+/g, ' ').slice(0, 32)}"`;
  const isAmount = (text) => /^[(−-]?(Rp\s*)?[\d.,]+[)%]?$/.test(text.trim());

  const reachable = (e, axis, edge) => {
    const end = box(e)[edge];
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/auto|scroll/.test(style(p)[axis])) return true;
      if (/hidden|clip/.test(style(p)[axis]) && end > box(p)[edge] + 1) return false;
    }
    const pageScrolls = ![document.documentElement, document.body].some((p) =>
      /hidden|clip/.test(style(p)[axis]),
    );
    return pageScrolls || end <= (edge === 'right' ? innerWidth : innerHeight) + 1;
  };

  if (document.documentElement.scrollWidth > innerWidth + 1)
    found.push(['halaman bergeser mendatar', `${document.documentElement.scrollWidth}px`]);

  for (const e of all) {
    if (!shown(e)) continue;
    const isInput = e.matches('input:not([type=checkbox],[type=radio],[type=hidden]),textarea');
    const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if ((isInput || ownText) && style(e).display !== 'inline') {
      const s = style(e);
      const range = document.createRange();
      range.selectNodeContents(e);
      const [text, edge] = [range.getBoundingClientRect(), box(e)];
      const room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      const past = !isInput && (text.right > edge.right + 1 || text.left < edge.left - 1);
      const short = isInput
        ? e.scrollWidth > e.clientWidth + 1
        : s.textOverflow === 'ellipsis' && text.width > room + 1.5;
      if ((short || past) && isAmount(isInput ? e.value : e.textContent))
        found.push(['ANGKA TERPOTONG', label(e)]);
      else if (short) found.push(['elipsis', label(e)]);
      else if (past && s.overflowX !== 'visible') found.push(['TEKS TERPOTONG', label(e)]);
      else if (past) found.push(['teks keluar dari kotaknya', label(e)]);
    }
    // Neighbours in a row that lie over each other.
    if (/flex|grid/.test(style(e).display)) {
      const row = [...e.children].filter(
        (c) => !c.matches('svg') && shown(c) && !/absolute|fixed|sticky/.test(style(c).position),
      );
      row.slice(1).forEach((c, i) => {
        const [a, b] = [box(row[i]), box(c)];
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 1 && y > 1) found.push(['BERTUMPUK', `${label(row[i])} dan ${label(c)}`]);
      });
    }
    // A control past the edge of the window or of a box that cuts it, where no scroll brings it back.
    if (e.matches('button,a[href],input,select,textarea,[role=button],[tabindex="0"]')) {
      const b = box(e);
      if (!reachable(e, 'overflowX', 'right') || !reachable(e, 'overflowY', 'bottom'))
        found.push(['KONTROL DI LUAR LAYAR', label(e)]);
      if (e.matches('button,[role=button],select') && (b.width < 24 || b.height < 24))
        found.push([
          'sasaran klik di bawah 24px',
          `${label(e)} ${Math.round(b.width)}x${Math.round(b.height)}`,
        ]);
    }
  }

  // Whole rows of the longest table that nothing covers: not the window, a foot, or a bar.
  const lines = (table) =>
    [...table.tBodies].flatMap((body) => [...body.rows]).filter((r) => box(r).height > 0);
  const table = [...root.querySelectorAll('table')].sort(
    (a, b) => lines(b).length - lines(a).length,
  )[0];
  let rows = null;
  if (table && lines(table).length > 0) {
    const all = lines(table);
    const seen = (r) => {
      const b = box(r);
      const [from, to] = [Math.max(b.left, 0), Math.min(b.right, innerWidth)];
      return [b.top + 2, b.bottom - 2].every((y) =>
        [0.2, 0.5, 0.8].some((at) =>
          r.contains(document.elementFromPoint(from + (to - from) * at, y)),
        ),
      );
    };
    rows = {
      'baris tampak': all.filter(seen).length,
      dari: all.length,
      'mulai di': `${Math.round(box(all[0]).top)}px`,
      tinggi: `${Math.round(box(all[0]).height)}px`,
    };
  }
  return { rows, found };
}

/**
 * Text sizes, and text whose contrast is under WCAG AA. The ground is read from a picture of the
 * page without its text, so a gradient, a photo or a neighbour behind the text counts too. Text
 * outside the window is not measured, only counted.
 */
async function contrast(page, root) {
  const colors = await page.evaluate((rootSelector) => {
    const scope = document.querySelector(rootSelector) ?? document.body;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    const out = [];
    while (walker.nextNode()) {
      const e = walker.currentNode.parentElement;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const b = range.getBoundingClientRect();
      const s = getComputedStyle(e);
      if (
        !walker.currentNode.textContent.trim() ||
        e.closest('script,style') ||
        b.width <= 2 ||
        b.height <= 2
      )
        continue;
      if (s.visibility === 'hidden' || e.getBoundingClientRect().width <= 2) continue;
      let opacity = 1;
      for (let p = e; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      out.push({
        text: walker.currentNode.textContent.trim().replace(/\s+/g, ' ').slice(0, 32),
        box: [b.left, b.top, b.width, b.height],
        color: s.color,
        opacity,
        size: parseFloat(s.fontSize),
        bold: Number(s.fontWeight) >= 700,
        off: e.closest(':disabled,[aria-disabled=true]') !== null,
        seen: top !== null && (e.contains(top) || top.contains(e)),
      });
    }
    return out;
  }, root);
  const bare = await page.addStyleTag({
    content:
      '*{color:transparent!important;-webkit-text-fill-color:transparent!important;transition:none!important}',
  });
  const picture = (await page.screenshot()).toString('base64');
  await bare.evaluate((e) => e.remove());

  const measured = await page.evaluate(
    async ([texts, png]) => {
      const image = Object.assign(new Image(), { src: `data:image/png;base64,${png}` });
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), {
        width: image.width,
        height: image.height,
      });
      const ink = canvas.getContext('2d', { willReadFrequently: true });
      ink.drawImage(image, 0, 0);
      const swatch = Object.assign(document.createElement('canvas'), {
        width: 1,
        height: 1,
      }).getContext('2d', { willReadFrequently: true });
      const parse = (color) => {
        swatch.clearRect(0, 0, 1, 1);
        swatch.fillStyle = color;
        swatch.fillRect(0, 0, 1, 1);
        return [...swatch.getImageData(0, 0, 1, 1).data];
      };
      const light = (color) => {
        const [r, g, b] = color.map((v) =>
          v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
        );
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      return texts.map((one) => {
        if (!one.seen) return null;
        const [x, y, w, h] = one.box;
        const [r, g, b, alpha] = parse(one.color);
        const ratios = [0.02, 0.25, 0.5, 0.75, 0.98].flatMap((across) =>
          [0.2, 0.5, 0.8].map((down) => {
            const ground = [...ink.getImageData(x + w * across, y + h * down, 1, 1).data].slice(
              0,
              3,
            );
            const share = (alpha / 255) * one.opacity;
            const [a, c] = [
              light([r, g, b].map((v, i) => v * share + ground[i] * (1 - share))),
              light(ground),
            ];
            return (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
          }),
        );
        return Math.min(...ratios);
      });
    },
    [colors, picture],
  );

  const sizes = {};
  const found = [];
  colors.forEach((one, i) => {
    sizes[one.size] = (sizes[one.size] ?? 0) + 1;
    const needed = one.size >= 24 || (one.size >= 18.66 && one.bold) ? 3 : 4.5;
    if (measured[i] !== null && !one.off && measured[i] < needed)
      found.push(['KONTRAS KURANG', `${measured[i].toFixed(2)}:1 "${one.text}"`]);
  });
  return { sizes, found, unseen: measured.filter((one) => one === null).length };
}

/** Tabs through the page: how many stops, and which the page itself covers. */
async function keyboard(page) {
  const found = [];
  let stops = 0;
  await page.evaluate(() => document.activeElement?.blur());
  for (; stops < 250; stops += 1) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const e = document.activeElement;
      if (!e || e === document.body || e.dataset.ukur) return null;
      e.dataset.ukur = '1';
      const b = e.getBoundingClientRect();
      const seen = [
        [0.5, 0.5],
        [0.1, 0.5],
        [0.9, 0.5],
        [0.5, 0.1],
        [0.5, 0.9],
      ].some(([x, y]) => {
        const top = document.elementFromPoint(b.left + b.width * x, b.top + b.height * y);
        return top && (e.contains(top) || top.closest('label')?.control === e);
      });
      return {
        seen,
        label: (e.getAttribute('aria-label') || e.textContent || e.id || e.tagName)
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 40),
      };
    });
    if (at === null) break;
    if (!at.seen) found.push(['FOKUS TERTUTUP', at.label]);
  }
  await page.evaluate(() =>
    document.querySelectorAll('[data-ukur]').forEach((e) => delete e.dataset.ukur),
  );
  return { stops, found };
}

async function axe(page, root) {
  await page.addScriptTag({ path: path.join(frontend, 'node_modules/axe-core/axe.min.js') });
  const violations = await page.evaluate(async (selector) => {
    const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
    const result = await window.axe.run(document.querySelector(selector) ?? document.body, {
      runOnly: { type: 'tag', values: tags },
    });
    return result.violations.map((v) => [
      v.id,
      v.impact,
      v.nodes.length,
      v.nodes[0].target.join(' '),
    ]);
  }, root);
  return violations.map(([id, impact, count, first]) => [
    `axe ${id} (${impact})`,
    `${count} kali, misalnya ${first}`,
  ]);
}

/** Findings of one kind on one line; those already printed for this page are only counted. */
function print(title, facts, found, limit, known) {
  console.log(`  ${title}: ${facts}`);
  const kinds = Map.groupBy(found, ([kind]) => kind);
  for (const [kind, all] of kinds) {
    const fresh = [...new Set(all.map(([, what]) => what))].filter(
      (what) => !known.has(`${kind}|${what}`),
    );
    fresh.forEach((what) => known.add(`${kind}|${what}`));
    const more = fresh.length > limit ? `; dan ${fresh.length - limit} lagi` : '';
    const listed = kind === 'elipsis' ? '' : fresh.slice(0, limit).join('; ') + more;
    console.log(`    ${kind}: ${all.length}${listed ? ` | ${listed}` : ''}`);
  }
}

const rowsOf = (rows) =>
  rows === null
    ? 'tanpa tabel'
    : Object.entries(rows)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ');

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ukuran: { type: 'string', default: windows },
      akar: { type: 'string', default: 'body' },
      cepat: { type: 'boolean', default: false },
      cetak: { type: 'string' },
      semua: { type: 'boolean', default: false },
    },
  });
  if (positionals.length === 0)
    throw new Error('Sebut folder, berkas HTML, atau alamat yang diukur.');
  const sizes = values.ukuran.split(',').map((one) => one.split('x').map(Number));
  if (sizes.flat().some((n) => !(n > 0)) || sizes.some((s) => s.length !== 2))
    throw new Error('Ukuran ditulis seperti 1280x600,1440x900.');
  const limit = values.semua ? Infinity : 8;
  if (values.cetak) fs.mkdirSync(values.cetak, { recursive: true });

  const browser = await chromium().launch();
  try {
    for (const address of addresses(positionals)) {
      const page = await browser.newPage();
      const open = async ([width, height]) => {
        await page.setViewportSize({ width, height });
        await page.goto(address, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
      };
      const known = new Set();
      console.log(`\n${nameOf(address)}`);
      for (const size of sizes) {
        await open(size);
        const { rows, found } = await page.evaluate(layout, values.akar);
        print(size.join('x'), rowsOf(rows), found, limit, known);
      }
      if (!values.cepat) {
        await open([1440, 900]);
        const text = await contrast(page, values.akar);
        const uses = Object.entries(text.sizes)
          .sort(([a], [b]) => a - b)
          .map(([size, n]) => `${size}px ${n}`);
        print(
          'ukuran huruf',
          `${uses.join(', ')}; ${text.unseen} teks di luar jendela tidak diukur kontrasnya`,
          text.found,
          limit,
          known,
        );
        print('axe', '1440x900', await axe(page, values.akar), limit, known);
        await page.addStyleTag({ content: spacing });
        print(
          'jarak teks WCAG',
          '1440x900',
          (await page.evaluate(layout, values.akar)).found,
          limit,
          known,
        );
        for (const [title, size] of [
          ['papan ketik 1280x600', [1280, 600]],
          ['zoom 200%', zoomed],
        ]) {
          await open(size);
          const { stops, found } = await keyboard(page);
          print(
            title,
            `${stops} perhentian Tab`,
            [...found, ...(await page.evaluate(layout, values.akar)).found],
            limit,
            known,
          );
        }
      }
      if (values.cetak) {
        await open([1440, 900]);
        const file = path.join(values.cetak, `${nameOf(address)}.pdf`);
        await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
        console.log(`  cetak: ${file}`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
