// Promise-based dirty confirmation driven by the in-app modal.

import { useCallback, useRef, useState } from "react";

export type DirtyDecision = "save" | "discard" | "cancel";

export function useDirtyPrompt() {
  const [open, setOpen] = useState(false);
  const resolver = useRef<((decision: DirtyDecision) => void) | null>(null);

  const confirm = useCallback((): Promise<DirtyDecision> => {
    return new Promise((resolve) => {
      resolver.current = resolve;
      setOpen(true);
    });
  }, []);

  const decide = useCallback((decision: DirtyDecision) => {
    setOpen(false);
    const resolve = resolver.current;
    resolver.current = null;
    resolve?.(decision);
  }, []);

  return { open, confirm, decide };
}
