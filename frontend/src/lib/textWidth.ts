/**
 * How wide the widest of `words` is drawn on one line in `font`, a CSS font shorthand; 0 where
 * nothing is laid out. Measured by a span of the page itself: a canvas draws digits of their own
 * widths, and the page sets every digit as wide as the others (theme.css).
 */
export function textWidth(words: readonly string[], font: string): number {
  const probe = document.createElement('span');
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  probe.style.whiteSpace = 'pre';
  probe.style.font = font;
  // The shorthand sets it back to normal.
  probe.style.fontVariantNumeric = 'tabular-nums lining-nums';
  probe.textContent = words.join('\n');
  document.body.append(probe);
  const { width } = probe.getBoundingClientRect();
  probe.remove();
  return Math.ceil(width);
}
