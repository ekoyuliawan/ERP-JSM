import type { UseQueryResult } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import type { DefaultValues, FieldValues } from 'react-hook-form';

import { useLoadFailure } from '../hooks/useLoadFailure';
import { useDocumentFormOptions } from '../hooks/useSourceDocument';
import type { Currency } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { documentFailure } from '../lib/queryState';
import { cycleText } from '../lib/sourceDocuments';
import { type DocumentFormDeclaration, DocumentFormPage } from './DocumentFormPage';
import { Forbidden } from './Forbidden';
import type { Retriable } from './LoadFailed';
import type { CycleDocument } from './SourceDocumentPage';
import { Loading, Unavailable } from './Unavailable';

/** A query the form is filled from. */
type Load = Retriable &
  Pick<UseQueryResult, 'data' | 'errorUpdateCount' | 'isFetchedAfterMount' | 'isPlaceholderData'>;

/** Stands in for a load a form does not have, as the hooks that read one are always called. */
const NO_LOAD = { data: undefined, error: null, errorUpdateCount: 0, isPlaceholderData: false };

/** A query with data keeps an earlier failure while it loads again for this page. */
function lost(load: Load | undefined, failure: Error | null): Error | null {
  return load?.data !== undefined && !load.isFetchedAfterMount ? null : failure;
}

interface FilledDocumentFormProps<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
  Prefill,
> {
  form: DocumentFormDeclaration<Document, Options, Values, Input>;
  /** The page of the document it is filled from; Batal leads to the list when left out. */
  openedFrom?: DocumentFormDeclaration<Document, Options, Values, Input>['openedFrom'];
  /** The document the form is filled from, without which there is no form. */
  source?: { query: Load; notFound: string; loadFailed: string };
  /** A list the form is filled from, without which there is no form either. */
  list?: { query: Load; loadFailed: string };
  /** A load the form waits for, but opens without when it fails. */
  waitFor?: Pick<Load, 'isFetchedAfterMount'>;
  /** What the form is filled from, read once as it opens and kept; none until the loads hold it. */
  fill: () => Prefill | undefined;
  /** The values the form opens with, on `day` with the choices `options`. */
  values: (prefill: Prefill, options: Options, day: string) => DefaultValues<Values>;
  /** Said above the form about what it was filled from. */
  notice?: (prefill: Prefill, options: Options) => ReactNode;
  /** The values are work to lose: leaving the form asks first until it is saved. */
  filled?: boolean;
}

/**
 * The form of a new document filled from another one. It opens only once what it is filled from
 * has been read after this page opened, as a form reads its values only once. From then on a load
 * that fails says nothing, save one refused for lack of permission. What it opened with is kept,
 * so a page keys it by the id of the document it is filled from.
 */
export function FilledDocumentForm<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
  Prefill,
>({
  form,
  openedFrom,
  source,
  list,
  waitFor,
  fill,
  values,
  notice,
  filled,
}: FilledDocumentFormProps<Document, Options, Values, Input, Prefill>) {
  const options = useDocumentFormOptions(form.document, form.fetchOptions);
  const sourceError = useLoadFailure(source?.query ?? NO_LOAD);
  const listError = useLoadFailure(list?.query ?? NO_LOAD);
  const [opened, setOpened] = useState<{ prefill: Prefill }>();
  if (source?.query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (opened === undefined) {
    const noSource = lost(source?.query, sourceError);
    const noList = lost(list?.query, listError);
    const failure =
      source !== undefined && noSource !== null
        ? documentFailure(noSource, source.query, source)
        : list !== undefined && noList !== null
          ? { message: list.loadFailed, retry: [list.query] }
          : undefined;
    if (failure !== undefined) {
      // A document that is gone, which loading again cannot bring back, has no page to go back to.
      const from = failure.retry.length === 0 ? undefined : openedFrom;
      return (
        <Unavailable
          title={form.text.newTitle}
          framed
          message={failure.message}
          retry={failure.retry}
          back={from?.to ?? { to: form.document.routes.list.to }}
          backLabel={from?.backLabel ?? cycleText(form.document).backToList}
        />
      );
    }
    const loads = [source?.query, list?.query, waitFor, options];
    if (loads.some((load) => load !== undefined && !load.isFetchedAfterMount)) {
      return <Loading title={form.text.newTitle} framed />;
    }
    const prefill = fill();
    if (prefill !== undefined) {
      setOpened({ prefill });
    }
  }
  const declaration: DocumentFormDeclaration<Document, Options, Values, Input> = {
    ...form,
    ...(openedFrom !== undefined && { openedFrom }),
    ...(opened !== undefined && {
      defaults: (_, day, choices) => values(opened.prefill, choices, day),
      filled: filled === true,
      notice: options.data !== undefined && notice?.(opened.prefill, options.data),
    }),
  };
  // Without the choices, the form itself says they failed to load and offers to try again. The
  // values are worked from the choices it is given: it may draw before this component has them.
  return <DocumentFormPage form={declaration} />;
}
