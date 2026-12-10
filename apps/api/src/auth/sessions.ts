import { createHash, randomBytes } from "node:crypto";

import { and, eq, gt } from "drizzle-orm";
import type { CookieOptions, NextFunction, Request, Response } from "express";

import { db } from "../db";
import { sessions } from "../db/schema";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

const SESSION_COOKIE = "session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const cookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function readSessionId(req: Request) {
  const token = new Bun.CookieMap(req.headers.cookie ?? "").get(SESSION_COOKIE);

  return token ? hashToken(token) : undefined;
}

export async function startSession(res: Response, userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt });

  res.cookie(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
}

export async function endSession(req: Request, res: Response) {
  const sessionId = readSessionId(req);

  if (sessionId) {
    await db.delete(sessions).where(eq(sessions.id, sessionId));
  }

  res.clearCookie(SESSION_COOKIE, cookieOptions);
}

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const sessionId = readSessionId(req);

  const [session] = sessionId
    ? await db
        .select({ userId: sessions.userId })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, new Date())))
    : [];

  if (!session) {
    res.status(401).json({ error: "Not logged in" });

    return;
  }

  req.userId = session.userId;

  next();
}
