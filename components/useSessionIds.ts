import { useEffect, useRef, useState } from "react";

function readIds(key: string): Set<string> | null {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === "string" && id.length > 0));
  } catch { /* Keep the page usable if storage is blocked or damaged. */ }
  return null;
}

function applyChanges(ids: Set<string>, changes: Map<string, boolean>) {
  for (const [id, include] of changes) {
    if (include) ids.add(id);
    else ids.delete(id);
  }
  return ids;
}

export function useSessionIds(source: "local" | "demo", kind: "stars" | "ignored") {
  const key = `turnlog:${source}:${kind}:v1`;
  const [ids, setIds] = useState(() => readIds(key) ?? new Set<string>());
  const unsaved = useRef(new Map<string, boolean>());

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return;
      const latest = readIds(key);
      if (latest) setIds(applyChanges(latest, unsaved.current));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  function change(id: string, include: boolean) {
    // Another tab may have saved a change before its storage event arrived.
    // Keep IDs outside today's snapshot and any edits this page couldn't save.
    unsaved.current.set(id, include);
    const next = applyChanges(readIds(key) ?? new Set(ids), unsaved.current);
    setIds(next);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
      unsaved.current.clear();
      return true;
    } catch {
      return false;
    }
  }

  return [ids, change] as const;
}
