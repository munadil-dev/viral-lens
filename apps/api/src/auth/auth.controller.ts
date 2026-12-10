import { eq } from "drizzle-orm";
import type { Request, Response } from "express";
import { z } from "zod";

import { db } from "../db";
import { users } from "../db/schema";
import { endSession, startSession } from "./sessions";

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(8).max(128),
});

const dummyHash = await Bun.password.hash("timing-equalizer");

function parseCredentials(req: Request, res: Response) {
  const parsed = credentialsSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid email and a password of 8 to 128 characters" });

    return undefined;
  }

  return parsed.data;
}

export async function signup(req: Request, res: Response) {
  const credentials = parseCredentials(req, res);

  if (!credentials) return;

  const passwordHash = await Bun.password.hash(credentials.password);

  const [user] = await db
    .insert(users)
    .values({ email: credentials.email, passwordHash })
    .onConflictDoNothing()
    .returning({ id: users.id, email: users.email });

  if (!user) {
    res.status(409).json({ error: "Email already registered" });

    return;
  }

  await startSession(res, user.id);

  res.status(201).json({ user });
}

export async function login(req: Request, res: Response) {
  const credentials = parseCredentials(req, res);

  if (!credentials) return;

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, credentials.email));

  const valid = await Bun.password.verify(credentials.password, user?.passwordHash ?? dummyHash);

  if (!user || !valid) {
    res.status(401).json({ error: "Wrong email or password" });

    return;
  }

  await startSession(res, user.id);

  res.json({ user: { id: user.id, email: user.email } });
}

export async function logout(req: Request, res: Response) {
  await endSession(req, res);

  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  const [user] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, req.userId!));

  res.json({ user });
}
