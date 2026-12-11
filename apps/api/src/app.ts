import express, { type ErrorRequestHandler } from "express";

import { authRouter } from "./auth/auth.routes";
import { conversationsRouter } from "./conversations/conversations.routes";
import { documentsRouter } from "./documents/documents.routes";
import { logError } from "./log-error";

export const app = express();

app.disable("x-powered-by");

app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 0));

app.use(express.json({ limit: "10kb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.use("/auth", authRouter);
app.use("/documents", documentsRouter);
app.use("/conversations", conversationsRouter);

const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = typeof err?.status === "number" && err.status < 500 ? err.status : 500;

  if (status === 500) {
    logError(err);
  }

  res.status(status).json({ error: status === 500 ? "Something went wrong" : "Bad request" });
};

app.use(handleError);
