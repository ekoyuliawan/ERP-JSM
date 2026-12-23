// A page takes its look from the shared modules, not from a style sheet.
// want: no-restricted-imports
import './Invoice.module.css';
// want: no-restricted-imports
import '../components/Widget.module.css';
// want: no-restricted-imports
import './invoice.scss';
// want: no-restricted-imports
import './invoice.css?inline';

export function StyledPage() {
  return null;
}
