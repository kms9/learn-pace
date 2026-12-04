import type { MemorySuggestion } from "@learn-pace/domain";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useApp } from "./AppContext";

export function useMemorySuggestions(enabled = true) {
  const { suggestions, online, snapshot } = useApp();
  const available = enabled && online && snapshot.model.configured;
  const [items, setItems] = useState<MemorySuggestion[]>([]);
  const revision = useRef(0);
  const load = useCallback(async (force = false) => {
    const request = ++revision.current;
    if (!available) { setItems([]); return; }
    const cached = await suggestions.read({ online });
    if (request !== revision.current) return;
    setItems(cached);
    if (!cached.length || force) {
      const result = await suggestions.refresh({ online, force });
      if (request === revision.current) setItems(result);
    }
  }, [available, online, suggestions]);

  useFocusEffect(useCallback(() => {
    void load();
    const unsubscribe = suggestions.subscribeInvalidation(() => { ++revision.current; setItems([]); });
    return () => { ++revision.current; unsubscribe(); setItems([]); };
  }, [load, suggestions]));
  return { items: available ? items : [], refresh: () => { void load(true); } };
}
