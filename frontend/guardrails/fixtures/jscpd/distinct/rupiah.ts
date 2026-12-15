// Two small helpers that share words but no shape: jscpd must stay quiet.
export function formatRupiah(amount: string): string {
  const [whole = '0', fraction = '00'] = amount.split('.');
  return `Rp ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fraction.padEnd(2, '0')}`;
}
