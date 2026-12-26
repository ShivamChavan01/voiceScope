"use client";

import { useEffect, useState } from "react";

export function ServerStatus() {
  const [healthy, setHealthy] = useState<boolean | null>(null);

  useEffect(() => {
    const check = () =>
      fetch("/api/v1/health")
        .then((r) => r.ok)
        .then(setHealthy)
        .catch(() => setHealthy(false));
    check();
    const id = setInterval(check, 30000);
    return () => clearInterval(id);
  }, []);

  // Only worth a mention when something is wrong.
  if (healthy !== false) return null;
  return (
    <p className="server-status" role="status">Can’t reach the server</p>
  );
}
