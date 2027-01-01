import { createContext, useEffect, useState } from 'react';

/** Whether the form around a part is on its first drawing: what the part says then was there. */
export const FirstDrawing = createContext(false);

/** True until the caller has been on the screen for a frame. */
export function useFirstDrawing(): boolean {
  const [isFirst, setIsFirst] = useState(true);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setIsFirst(false);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);
  return isFirst;
}
