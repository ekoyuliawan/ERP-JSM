// The one module that draws an output itself.
export function ReadValue({ total }: { total: string }) {
  return <output aria-live="off">{total}</output>;
}
