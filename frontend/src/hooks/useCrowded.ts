import { useCallback, useState } from 'react';

/**
 * Whether the box given `ref` is left less than a few words of room, after the space that parts it
 * from what stands before it. Its room must not depend on what is drawn in it, so this settles at
 * once.
 */
export function useCrowded() {
  const [crowded, setCrowded] = useState(false);
  const ref = useCallback((room: HTMLElement | null) => {
    if (room === null) {
      return;
    }
    const sizes = new ResizeObserver(() => {
      // Nothing is laid out, such as a folded card: there is no room to judge.
      if (room.parentElement?.clientWidth) {
        const css = getComputedStyle(room);
        const least = ['--ant-line-note-width', '--ant-margin-xs']
          .map((name) => parseFloat(css.getPropertyValue(name)))
          .reduce((sum, width) => sum + width);
        setCrowded(room.clientWidth < least);
      }
    });
    sizes.observe(room);
    return () => {
      sizes.disconnect();
    };
  }, []);
  return { ref, crowded };
}
