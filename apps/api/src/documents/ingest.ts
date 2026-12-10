import { and, eq, ne } from "drizzle-orm";

import { chunkDocument, embeddingInput } from "../chunk/chunk";
import { db } from "../db";
import { chunks, documents, documentVersions } from "../db/schema";
import { embed } from "../embeddings";
import { logError } from "../log-error";
import { ParseError, parseDocument } from "../parse";
import { summarize } from "./summary";

const EMBED_BATCH = 16;
const INSERT_BATCH = 500;
const SUMMARY_CHUNKS = 4;
const FAILED = "Could not process this document. Try uploading it again.";
const INTERRUPTED = "Processing was interrupted. Upload the file again.";

let queue = Promise.resolve();

const isProcessing = (versionId: string) =>
  and(eq(documentVersions.id, versionId), eq(documentVersions.status, "processing"));

async function embedAll(texts: string[]) {
  const vectors: number[][] = [];

  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    vectors.push(...(await embed(texts.slice(i, i + EMBED_BATCH))));
  }

  return vectors;
}

async function ingest(versionId: string) {
  const [version] = await db
    .select({ userId: documents.userId, name: documents.name, mime: documentVersions.mime, file: documentVersions.file })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(isProcessing(versionId));

  if (!version) return;

  const pieces = await chunkDocument(version.name, await parseDocument(version.mime, version.file));
  const vectors = await embedAll(pieces.map((piece) => embeddingInput(version.name, piece.heading, piece.text)));

  const rows = pieces.map((piece, i) => ({ ...piece, userId: version.userId, versionId, embedding: vectors[i]! }));

  await db.transaction(async (tx) => {
    for (let i = 0; i < rows.length; i += INSERT_BATCH) {
      await tx.insert(chunks).values(rows.slice(i, i + INSERT_BATCH));
    }

    const [ready] = await tx
      .update(documentVersions)
      .set({ status: "ready" })
      .where(isProcessing(versionId))
      .returning({ documentId: documentVersions.documentId });

    if (!ready) return;

    await tx.update(documents).set({ currentVersionId: versionId }).where(eq(documents.id, ready.documentId));
    await tx
      .delete(documentVersions)
      .where(and(eq(documentVersions.documentId, ready.documentId), ne(documentVersions.id, versionId)));
  });

  await saveSummary(versionId, version.name, pieces.slice(0, SUMMARY_CHUNKS).map((piece) => piece.text));
}

async function saveSummary(versionId: string, name: string, texts: string[]) {
  try {
    const summary = await summarize(name, texts);

    if (summary) await db.update(documentVersions).set({ summary }).where(eq(documentVersions.id, versionId));
  } catch (error) {
    logError(error);
  }
}

async function ingestOrFail(versionId: string) {
  try {
    await ingest(versionId);
  } catch (error) {
    if (!(error instanceof ParseError)) logError(error);

    const message = error instanceof ParseError ? error.message : FAILED;

    await db.update(documentVersions).set({ status: "failed", error: message }).where(isProcessing(versionId));
  }
}

export function enqueueIngestion(versionId: string) {
  queue = queue.then(() => ingestOrFail(versionId)).catch(logError);
}

export async function failInterruptedIngestions() {
  await db
    .update(documentVersions)
    .set({ status: "failed", error: INTERRUPTED })
    .where(eq(documentVersions.status, "processing"));
}
