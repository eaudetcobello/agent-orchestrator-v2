import { useCallback, useEffect, useRef, useState } from 'react';

/** Wait before a cold hover shows its highlight: a cursor passing over a card shows nothing. */
export const OPEN_DELAY = 200;
/** After a highlight ends, the next hover within this time shows at once. */
export const WARM_FOR = 300;

type HoverState<T> = { value: T | null; instant: boolean };

export type HoverIntent<T> = HoverState<T> & {
  enter: (value: T) => void;
  leave: () => void;
};

/** Hover intent with a delay that is skipped when warm. A hover shows `value` after OPEN_DELAY, or at once while a highlight is shown or ended less than WARM_FOR ago. `instant` is true when the value showed at once, so the caller can skip its animation. */
export function useHoverIntent<T>(): HoverIntent<T> {
  const [state, setState] = useState<HoverState<T>>({ value: null, instant: false });
  const shown = useRef(false);
  const warm = useRef(false);
  const openTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const coolTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback((value: T, instant: boolean): void => {
    clearTimeout(coolTimer.current);
    shown.current = true;
    warm.current = true;
    setState({ value, instant });
  }, []);

  // Leaving cancels a pending hover and ends the highlight at once.
  const leave = useCallback((): void => {
    clearTimeout(openTimer.current);
    if (!shown.current) {
      return;
    }
    shown.current = false;
    setState({ value: null, instant: false });

    clearTimeout(coolTimer.current);
    coolTimer.current = setTimeout(() => {
      warm.current = false;
    }, WARM_FOR);
  }, []);

  const enter = useCallback(
    (value: T): void => {
      clearTimeout(openTimer.current);
      if (warm.current) {
        show(value, true);
        return;
      }
      openTimer.current = setTimeout(() => show(value, false), OPEN_DELAY);
    },
    [show],
  );

  useEffect(() => {
    function clearTimers(): void {
      clearTimeout(openTimer.current);
      clearTimeout(coolTimer.current);
    }
    return clearTimers;
  }, []);

  return { ...state, enter, leave };
}
