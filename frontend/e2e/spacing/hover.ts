/// <reference lib="dom" />
// What moves when the pointer is on something. A table that shifts by two pixels under the pointer
// is seen at once by whoever uses it, and by no check that looks at a page lying still.
import type { Page } from '@playwright/test';

/** What a pointer rests on: each is drawn as under it, all at once, which one pointer cannot. */
const pointable = [
  'a',
  'button',
  'label',
  'li',
  'tr',
  'td',
  'th',
  '[role="button"]',
  '[role="tab"]',
  '.ant-select',
  '.ant-input',
  '.ant-input-number',
  '.ant-picker',
].join(', ');

/** Runs inside the page: the size of everything, in the order of the document. */
function sizes() {
  return [...document.body.querySelectorAll('*')].map((element) => {
    const { width, height } = element.getBoundingClientRect();
    const own = [...element.classList].flatMap(
      (name) => /^_(.+)_[A-Za-z\d]{5}_\d+$/.exec(name)?.[1] ?? [],
    );
    const antd = [...element.classList].find(
      (name) => name.startsWith('ant-') && !name.includes('css-var'),
    );
    return { name: [element.tagName.toLowerCase(), ...own, antd].join('.'), width, height };
  });
}

/** The elements that are of another size under the pointer, each said once by tag and class. */
export async function grownUnderPointer(page: Page): Promise<string[]> {
  const before = await page.evaluate(sizes);
  const session = await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  const { root } = await session.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await session.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: pointable,
  });
  await Promise.all(
    nodeIds.map((nodeId) =>
      session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] }),
    ),
  );
  const after = await page.evaluate(sizes);
  // Leaves the page as it was, for what is measured next.
  await session.detach();
  return [
    ...new Set(
      before.flatMap(({ name, width, height }, at) => {
        const now = after.at(at);
        const same =
          now !== undefined &&
          Math.abs(now.width - width) < 0.5 &&
          Math.abs(now.height - height) < 0.5;
        return same ? [] : [name];
      }),
    ),
  ];
}
