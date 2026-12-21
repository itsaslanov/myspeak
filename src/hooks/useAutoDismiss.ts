import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A message that clears itself after `ms`. `show` starts the timer; `set`
 * changes the message without one (for messages that must stay up).
 */
export function useAutoDismiss(ms = 3200) {
  const [message, set] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback(
    (text: string) => {
      set(text);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => set(""), ms);
    },
    [ms]
  );

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  return { message, show, set };
}
