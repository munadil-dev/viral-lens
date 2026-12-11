import { and, desc, eq, sql } from "drizzle-orm";
import type { Request, Response } from "express";
import { z } from "zod";

import { db } from "../db";
import { conversations, documents, documentVersions, messages } from "../db/schema";
import { detectMime } from "./file-type";
import { enqueueIngestion } from "./ingest";

const MAX_NAME_LENGTH = 200;

function cleanName(originalName: string) {
  const base = originalName.split(/[\\/]/).pop() ?? "";

  return base.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(-MAX_NAME_LENGTH);
}

type Executor = Pick<typeof db, "insert">;

async function addVersion(executor: Executor, documentId: string, mime: string, file: Buffer) {
  const [version] = await executor
    .insert(documentVersions)
    .values({
      documentId,
      versionNo: sql`(select coalesce(max(${documentVersions.versionNo}), 0) + 1 from ${documentVersions} where ${documentVersions.documentId} = ${documentId})`,
      mime,
      size: file.length,
      file,
    })
    .onConflictDoNothing()
    .returning({ id: documentVersions.id, versionNo: documentVersions.versionNo, status: documentVersions.status });

  return version;
}

function accepted(
  res: Response,
  document: { id: string; name: string },
  version: { id: string; versionNo: number; status: string } | undefined,
) {
  if (!version) {
    res.status(409).json({ error: "A version of this document is still processing" });

    return;
  }

  enqueueIngestion(version.id);

  res.status(202).json({ document: { ...document, versionId: version.id, versionNo: version.versionNo, status: version.status } });
}

export async function uploadDocument(req: Request, res: Response) {
  const name = req.file ? cleanName(req.file.originalname) : "";
  const mime = req.file && name ? detectMime(name, req.file.buffer) : undefined;

  if (!req.file || !mime) {
    res.status(400).json({ error: "Upload a PDF, DOCX, TXT or MD file whose content matches its extension" });

    return;
  }

  const { buffer } = req.file;

  const { documentId, version } = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(documents)
      .values({ userId: req.userId!, name })
      .onConflictDoNothing()
      .returning({ id: documents.id });

    const [document] = created
      ? [created]
      : await tx
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.userId, req.userId!), eq(documents.name, name)));

    if (!document) return { documentId: "", version: undefined };

    const version = await addVersion(tx, document.id, mime, buffer);

    if (created && version) {
      await tx.update(documents).set({ currentVersionId: version.id }).where(eq(documents.id, document.id));
    }

    return { documentId: document.id, version };
  });

  accepted(res, { id: documentId, name }, version);
}

export async function replaceDocument(req: Request, res: Response) {
  const id = z.uuid().safeParse(req.params.id);

  const [document] = id.success
    ? await db
        .select({ id: documents.id, name: documents.name })
        .from(documents)
        .where(and(eq(documents.id, id.data), eq(documents.userId, req.userId!)))
    : [];

  if (!document) {
    res.status(404).json({ error: "Not found" });

    return;
  }

  const mime = req.file ? detectMime(document.name, req.file.buffer) : undefined;

  if (!req.file || !mime) {
    res.status(400).json({ error: "Upload a file of the same type as the document" });

    return;
  }

  accepted(res, document, await addVersion(db, document.id, mime, req.file.buffer));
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

async function stripCitations(executor: Pick<typeof db, "execute">, userId: string, documentId: string) {
  await executor.execute(sql`
    update ${messages} m
    set citations = (
      select jsonb_agg(
        case when c->>'documentId' = ${documentId} then jsonb_build_object('n', c->'n', 'removed', true) else c end
        order by i
      )
      from jsonb_array_elements(m.citations) with ordinality as e(c, i)
    )
    from ${conversations} cv
    where cv.id = m.conversation_id
      and cv.user_id = ${userId}
      and m.citations @> ${JSON.stringify([{ documentId }])}::jsonb
  `);
}

export async function deleteDocument(req: Request, res: Response) {
  const id = z.uuid().safeParse(req.params.id);

  const [deleted] = id.success
    ? await db.transaction(async (tx) => {
        const rows = await tx
          .delete(documents)
          .where(and(eq(documents.id, id.data), eq(documents.userId, req.userId!)))
          .returning({ id: documents.id });

        if (rows.length) {
          await stripCitations(tx, req.userId!, id.data);
        }

        return rows;
      })
    : [];

  if (!deleted) {
    res.status(404).json({ error: "Not found" });

    return;
  }

  res.status(204).end();
}

export async function listDocuments(req: Request, res: Response) {
  const rows = await db
    .select({
      id: documents.id,
      name: documents.name,
      createdAt: documents.createdAt,
      currentVersionId: documents.currentVersionId,
      version: {
        id: documentVersions.id,
        versionNo: documentVersions.versionNo,
        mime: documentVersions.mime,
        size: documentVersions.size,
        status: documentVersions.status,
        error: documentVersions.error,
        summary: documentVersions.summary,
        createdAt: documentVersions.createdAt,
      },
    })
    .from(documents)
    .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
    .where(eq(documents.userId, req.userId!))
    .orderBy(desc(documents.createdAt), desc(documentVersions.versionNo));

  const byId = Map.groupBy(rows, (row) => row.id);

  const list = [...byId.values()].map((versions) => {
    const { id, name, createdAt, currentVersionId } = versions[0]!;
    const current = versions.find((row) => row.version.id === currentVersionId)?.version ?? null;
    const newest = versions[0]!.version;

    return { id, name, createdAt, current, pending: newest.id === current?.id ? null : newest };
  });

  res.json({ documents: list });
}
