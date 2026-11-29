import { useCallback, useState } from "react";
import { loadList, saveList, type ListPref } from "../../ui/prefs.ts";

/** A saved name list (favourites, buddies): localStorage, decoded with valibot on load. */
export function useList(key: ListPref): [readonly string[], (next: readonly string[]) => void] {
  const [list, setList] = useState<readonly string[]>(() => loadList(key));

  const update = useCallback(
    (next: readonly string[]) => {
      saveList(key, next);
      setList(next);
    },
    [key],
  );

  return [list, update];
}
