import { useEffect } from 'react';

/** Tells what holds the component of `value`, once it is on screen and whenever it changes. */
export function useReport<Value>(value: Value, report: (value: Value) => void) {
  useEffect(() => {
    report(value);
  }, [value, report]);
}
