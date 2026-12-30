import { useLayoutEffect, useRef, useState } from "react";

// Close natively first so focus returns immediately. Keep the last content only
// for the browser's exit transition; reopening cancels the pending removal.
export function useDialog<T>(content: T | null) {
  const ref = useRef<HTMLDialogElement>(null);
  const [last, setLast] = useState(content);
  if (content !== null && content !== last) setLast(content);
  const open = content !== null;
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      return;
    }
    dialog.close();
    const animations = dialog.getAnimations?.() ?? [];
    let cancelled = false;
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (!cancelled) setLast(null);
    });
    return () => { cancelled = true; };
  }, [open]);
  return { ref, visible: content ?? last };
}
