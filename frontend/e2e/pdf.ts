import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** The words on each sheet of a PDF, in the order they were drawn: what paper really holds. */
export async function sheetsOf(pdf: Uint8Array): Promise<string[]> {
  // Copied: pdf.js takes over the bytes it is given.
  const task = getDocument({ data: new Uint8Array(pdf) });
  const document = await task.promise;
  const sheets: string[] = [];
  for (let number = 1; number <= document.numPages; number += 1) {
    const { items } = await (await document.getPage(number)).getTextContent();
    const words = items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''));
    sheets.push(words.join('').replaceAll('\u00a0', ' '));
  }
  await task.destroy();
  return sheets;
}
