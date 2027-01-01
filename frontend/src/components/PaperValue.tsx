/**
 * What an isian holds, written out whole on a page of settings, master, or Role printed by Ctrl P: a
 * box ends what is longer than itself, and paper cannot be scrolled (#753). It stands after its
 * control, which gives way to it there (theme.css). The words are the style sheet's, so the page
 * never holds them twice, to be heard or found.
 */
export function PaperValue({
  value,
  className,
}: {
  value: string;
  className?: string | undefined;
}) {
  return <span className={className} data-on-paper={value === '' ? '—' : value} />;
}
