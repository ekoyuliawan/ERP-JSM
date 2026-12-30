import { createContext } from 'react';

export interface SessionExpiryState {
  /** The Session has ended under a screen that is asking the User to sign in again. */
  expired: boolean;
  /** Goes up each time someone else signs in there: what was on screen starts over. */
  generation: number;
}

export interface SessionExpiry {
  /** Asks the screen holding the User's input to have them sign in again; false when none can. */
  expire: () => boolean;
  /** Signed in again, as `other` when it is not the User whose Session ended. */
  renew: (other: boolean) => void;
  /** Registers a screen that can ask; answers how to take it back. */
  host: () => () => void;
  subscribe: (listener: () => void) => () => void;
  state: () => SessionExpiryState;
}

export function createSessionExpiry(): SessionExpiry {
  let state: SessionExpiryState = { expired: false, generation: 0 };
  let hosts = 0;
  const listeners = new Set<() => void>();
  const change = (next: SessionExpiryState) => {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  };
  return {
    expire: () => {
      if (hosts === 0) {
        return false;
      }
      if (!state.expired) {
        change({ ...state, expired: true });
      }
      return true;
    },
    renew: (other) => {
      change({ expired: false, generation: state.generation + (other ? 1 : 0) });
    },
    host: () => {
      hosts += 1;
      return () => {
        hosts -= 1;
        // Gone to another screen, such as /login: there is nothing left to ask over.
        if (hosts === 0 && state.expired) {
          change({ ...state, expired: false });
        }
      };
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    state: () => state,
  };
}

/** The running application's; one of its own where none is given, which nothing expires. */
export const SessionExpiryContext = createContext<SessionExpiry>(createSessionExpiry());
