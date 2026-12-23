// A page takes its look from the shared modules, not from a style sheet.
// want: no-restricted-imports
import './Invoice.module.css';
// want: no-restricted-imports
import '../components/Widget.module.css';

export function StyledPage() {
  return null;
}
