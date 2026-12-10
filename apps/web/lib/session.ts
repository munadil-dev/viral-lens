import { cookies } from "next/headers";

import { apiUrl } from "./api-url";

export type User = { id: string; email: string };

export async function getCurrentUser(): Promise<User | null> {
  const session = (await cookies()).get("session");

  if (!session) return null;

  const res = await fetch(`${apiUrl}/auth/me`, {
    headers: { cookie: `session=${session.value}` },
    cache: "no-store",
  });

  if (!res.ok) return null;

  return (await res.json()).user;
}
