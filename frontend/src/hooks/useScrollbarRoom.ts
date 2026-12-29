import { useCallback, useState } from 'react';

/**
 * How wide the scroll bar of a box is, so what stands under the box can leave the same room and keep
 * its sums under their columns. Returns the ref of the box and the width.
 */
export function useScrollbarRoom() {
  const [room, setRoom] = useState(0);
  const box = useCallback((element: HTMLElement | null) => {
    if (element === null) {
      return undefined;
    }
    // A scroll bar that comes or goes changes the width of what it leaves, which this watches.
    const watch = new ResizeObserver(() => {
      setRoom(element.offsetWidth - element.clientWidth);
    });
    watch.observe(element);
    return () => {
      watch.disconnect();
    };
  }, []);
  return [box, room] as const;
}
