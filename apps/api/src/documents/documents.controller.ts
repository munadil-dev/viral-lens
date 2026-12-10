import { and, eq } from "drizzle-orm";
import type { Request, Response } from "express";
import { z } from "zod";

import { db } from "../db";
import { documents, documentVersions } from "../db/schema";
import { detectMime } from "./file-type";
import { enqueueIngestion } from "./ingest";

const MAX_NAME_LENGTH = 200;

function cleanName(originalName: string) {
  const base = originalName.split(/[\\/]/).pop() ?? "";

  return base.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(-MAX_NAME_LENGTH);
}

export async function uploadDocument(req: Request, res: Response) {
  const name = req.file ? cleanName(req.file.originalname) : "";
  const mime = req.file && name ? detectMime(name, req.file.buffer) : undefined;

  if (!req.file || !mime) {
    res.status(400).json({ error: "Upload a PDF, DOCX, TXT or MD file whose content matches its extension" });

    return;
  }

  const { buffer } = req.file;

  const created = await db.transaction(async (tx) => {
    const [document] = await tx
      .insert(documents)
      .values({ userId: req.userId!, name })
      .onConflictDoNothing()
      .returning({ id: documents.id });

    if (!document) return undefined;

    const [version] = await tx
      .insert(documentVersions)
      .values({ documentId: document.id, versionNo: 1, mime, size: buffer.length, file: buffer })
      .returning({ id: documentVersions.id, status: documentVersions.status });

    await tx.update(documents).set({ currentVersionId: version!.id }).where(eq(documents.id, document.id));

    return { id: document.id, name, versionId: version!.id, status: version!.status };
  });

  if (!created) {
    res.status(409).json({ error: "A document with this name already exists" });

    return;
  }

  enqueueIngestion(created.versionId);

  res.status(202).json({ document: created });
}

export async function downloadFile(req: Request, res: Response) {
  const id = z.uuid().safeParse(req.params.id);

  const [found] = id.success
    ? await db
        .select({ name: documents.name, mime: documentVersions.mime, file: documentVersions.file })
        .from(documents)
        .innerJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
        .where(and(eq(documents.id, id.data), eq(documents.userId, req.userId!)))
    : [];

  if (!found) {
    res.status(404).json({ error: "Not found" });

    return;
  }

  res.attachment(found.name);
  res.type(found.mime);
  res.set({ "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" });
  res.send(found.file);
}
