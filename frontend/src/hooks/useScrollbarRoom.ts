import { useCallback, useState } from 'react';

/**
 * How wide the inside of a box is, which its table shares out among its columns, and how wide its
 * scroll bar, which what stands under the box leaves free to keep its sums under their columns.
 */
export function useScrollbarRoom() {
  const [room, setRoom] = useState({ scrollbar: 0, width: 0 });
  const box = useCallback((element: HTMLElement | null) => {
    if (element === null) {
      return undefined;
    }
    // A scroll bar that comes or goes changes the width of what it leaves, which this watches.
    const watch = new ResizeObserver(() => {
      const scrollbar = element.offsetWidth - element.clientWidth;
      const width = element.clientWidth;
      setRoom((known) =>
        known.scrollbar === scrollbar && known.width === width ? known : { scrollbar, width },
      );
    });
    watch.observe(element);
    return () => {
      watch.disconnect();
    };
  }, []);
  return [box, room.scrollbar, room.width] as const;
}
