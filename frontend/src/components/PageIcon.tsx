import { useRouterState } from '@tanstack/react-router';

import { pageIcon } from '../lib/navigation';
import { IconTile } from './IconTile';

/** The picture of the page open now, or of the one it is nested under, beside its title. */
export function PageIcon() {
  const Icon = useRouterState({ select: (state) => pageIcon(state.location.pathname) });
  return Icon === undefined ? null : <IconTile Icon={Icon} />;
}
