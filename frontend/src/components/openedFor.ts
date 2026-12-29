import type { Currency } from '../lib/api/client';
import type { DefaultValues, FieldValues } from 'react-hook-form';

import type { DocumentFormDeclaration } from './DocumentFormPage';
import type { CycleDocument } from './SourceDocumentPage';

/**
 * The form of a new document opened for one Pelanggan or Vendor, such as the one chosen in Ctrl K:
 * it is as empty as any new one but for what `filled` answers, which is nothing for a party the
 * form does not offer. An existing document is left as it is.
 */
export function openedFor<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
>(
  form: DocumentFormDeclaration<Document, Options, Values, Input>,
  filled: (
    options: NoInfer<Options>,
    empty: NoInfer<DefaultValues<Values>>,
  ) => NoInfer<DefaultValues<Values>>,
): DocumentFormDeclaration<Document, Options, Values, Input> {
  return {
    ...form,
    defaults: (document, day, options) => {
      const empty = form.defaults(document, day, options);
      return document === undefined ? Object.assign({}, empty, filled(options, empty)) : empty;
    },
  };
}
