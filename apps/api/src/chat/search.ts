import { and, cosineDistance, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "../db";
import { chunks, documents } from "../db/schema";
import { embedQuery } from "../embeddings";

const CANDIDATES = 30;
const TOP_K = 6;
const RRF_K = 60;

export async function search(userId: string, query: string, documentIds?: string[]) {
  const vector = await embedQuery(query);
  const distance = cosineDistance(chunks.embedding, vector);
  const tsQuery = sql`websearch_to_tsquery('english', ${query})`;

  const fields = {
    id: chunks.id,
    documentId: documents.id,
    name: documents.name,
    pageStart: chunks.pageStart,
    pageEnd: chunks.pageEnd,
    heading: chunks.heading,
    text: chunks.text,
    similarity: sql<number>`1 - (${distance})`.mapWith(Number),
  };

  const scope = and(
    eq(chunks.userId, userId),
    eq(documents.userId, userId),
    documentIds ? inArray(documents.id, documentIds) : undefined,
  );

  const candidates = () =>
    db.select(fields).from(chunks).innerJoin(documents, eq(documents.currentVersionId, chunks.versionId));

  const [byVector, byText] = await db.transaction(async (tx) => {
    await tx.execute(sql`set local hnsw.iterative_scan = relaxed_order`);

    return Promise.all([
      candidates().where(scope).orderBy(distance).limit(CANDIDATES),
      candidates()
        .where(and(scope, sql`${chunks.tsv} @@ ${tsQuery}`))
        .orderBy(desc(sql`ts_rank_cd(${chunks.tsv}, ${tsQuery})`))
        .limit(CANDIDATES),
    ]);
  });

  byVector.sort((a, b) => b.similarity - a.similarity);

  const fused = new Map<string, { hit: (typeof byVector)[number]; score: number }>();

  for (const ranked of [byVector, byText]) {
    ranked.forEach((hit, rank) => {
      const entry = fused.get(hit.id) ?? { hit, score: 0 };

      entry.score += 1 / (RRF_K + rank + 1);
      fused.set(hit.id, entry);
    });
  }

  return [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_K)
    .map((entry) => entry.hit);
}
