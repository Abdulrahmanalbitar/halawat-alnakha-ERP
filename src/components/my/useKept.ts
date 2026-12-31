import { useState } from 'react';
import { useLocation } from 'react-router-dom';

const PLACE = 'hn-erp-form';
/**
 * What is typed into a form comes back when the phone threw the page away meanwhile, as it does when another app needs the room.
 * A form that is opened anew is empty.
 */
export function useKept<T>(first: () => T): [T, (x: T) => void] {
  const { key, search } = useLocation(),
    mine = key + search,
    [value, setValue] = useState<T>(() => {
      try {
        const was = JSON.parse(sessionStorage.getItem(PLACE) ?? '');
        if (was.mine === mine) return was.value;
      } catch {
        // Nothing was kept
      }
      return first();
    });
  const set = (x: T) => {
    setValue(x);
    try {
      sessionStorage.setItem(PLACE, JSON.stringify({ mine, value: x }));
    } catch {
      // A full or closed storage must not stop him from typing
    }
  };
  return [value, set];
}
