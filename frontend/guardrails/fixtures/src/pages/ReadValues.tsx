// An output is a live region by default, so a figure the form recomputes would be read out on
// every character typed.
export function ReadValues({ total }: { total: string }) {
  // want: no-restricted-syntax
  return <output>{total}</output>;
}
