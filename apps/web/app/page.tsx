"use client";

import { useEffect, useState } from "react";

type Status = "checking" | "ok" | "down";

export default function Home() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    fetch("/api/health")
      .then((res) => setStatus(res.ok ? "ok" : "down"))
      .catch(() => setStatus("down"));
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2">
      <h1 className="text-2xl font-semibold">ViralLens</h1>
      <p className="text-sm text-zinc-500">API: {status}</p>
    </main>
  );
}
