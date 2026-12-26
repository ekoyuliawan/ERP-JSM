// AntD's own icons of a message and of a question are read out by their English names, such as
// "check-circle" (#383). These say nothing: the words beside them do.
import type { Icon } from '@phosphor-icons/react';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { InfoIcon } from '@phosphor-icons/react/dist/csr/Info';
import { SpinnerGapIcon } from '@phosphor-icons/react/dist/csr/SpinnerGap';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { XCircleIcon } from '@phosphor-icons/react/dist/csr/XCircle';

import { messages } from '../lib/messages';

// `anticon` is what AntD's styles size and space an icon by.
function decorative(Glyph: Icon) {
  return (
    <span className="anticon" aria-hidden>
      <Glyph weight="fill" size="1em" />
    </span>
  );
}

/** The icon of each kind of Alert, set once for the whole application. */
export const alertIcons = {
  successIcon: decorative(CheckCircleIcon),
  infoIcon: decorative(InfoIcon),
  warningIcon: decorative(WarningCircleIcon),
  errorIcon: decorative(XCircleIcon),
};

/** The icon beside the question a ConfirmButton asks. */
export const questionIcon = decorative(WarningCircleIcon);

/**
 * The spinner of a busy button, set once for the whole application. Unlike the icons above it
 * speaks: its name joins the button's, so "memproses Ya, posting" says the button is busy, where
 * AntD's own says "loading". `anticon-spin` is what AntD turns an icon by.
 */
export const busyIcon = (
  <span className="anticon anticon-spin" role="img" aria-label={messages.busy}>
    <SpinnerGapIcon size="1em" />
  </span>
);
