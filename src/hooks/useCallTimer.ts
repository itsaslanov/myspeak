import { useEffect, useState } from "react";

/** Seconds spent in the call; paused while joining or disconnected. */
export function useCallTimer(joining: boolean, status: string) {
  const [callSeconds, setCallSeconds] = useState(0);

  useEffect(() => {
    if (joining || /disconnect|error/i.test(status)) return;
    const id = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [joining, status]);

  return callSeconds;
}
