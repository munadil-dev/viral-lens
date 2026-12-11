import { describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import { embeddingInput } from "../chunk/chunk";
import { db } from "../db";
import { chunks, documents, documentVersions, users } from "../db/schema";
import { embed } from "../embeddings";
import { search } from "./search";

type Section = { heading: string | null; text: string };

async function seedUser() {
  const [user] = await db
    .insert(users)
    .values({ email: `search-${crypto.randomUUID()}@example.com`, passwordHash: "unused" })
    .returning({ id: users.id });

  return user!.id;
}

async function addVersion(userId: string, documentId: string, versionNo: number, name: string, sections: Section[]) {
  const [version] = await db
    .insert(documentVersions)
    .values({ documentId, versionNo, mime: "text/plain", size: 0, file: Buffer.alloc(0), status: "ready" })
    .returning({ id: documentVersions.id });

  const vectors = await embed(sections.map((section) => embeddingInput(name, section.heading, section.text)));

  await db.insert(chunks).values(
    sections.map((section, ord) => ({ ...section, userId, versionId: version!.id, ord, embedding: vectors[ord]! })),
  );

  return version!.id;
}

async function seedDocument(userId: string, name: string, sections: Section[]) {
  const [document] = await db.insert(documents).values({ userId, name }).returning({ id: documents.id });
  const versionId = await addVersion(userId, document!.id, 1, name, sections);

  await db.update(documents).set({ currentVersionId: versionId }).where(eq(documents.id, document!.id));

  return document!.id;
}

describe("search", async () => {
  const owner = await seedUser();
  const stranger = await seedUser();

  const handbookSections = [
    { heading: "Leave policy", text: "Employees receive 25 days of paid annual leave each calendar year. Up to five unused days carry over." },
    { heading: "Expenses", text: "Travel expenses must be submitted within 30 days, with receipts attached." },
    { heading: "Security", text: "Laptops must use full-disk encryption and lock after five minutes of inactivity." },
  ];

  const handbook = await seedDocument(owner, "handbook.txt", handbookSections);
  const pricing = await seedDocument(owner, "pricing.txt", [
    { heading: "Plans", text: "The Starter plan costs $19 per month and includes 3 seats. SKU-7731 is the enterprise add-on." },
  ]);
  const foreign = await seedDocument(stranger, "other-handbook.txt", [
    { heading: "Leave policy", text: "Employees receive 40 days of paid annual leave every year." },
  ]);

  test("a paraphrase finds the right chunk first", async () => {
    const hits = await search(owner, "How much vacation time do I get?");

    expect(hits[0]).toMatchObject({ documentId: handbook, name: "handbook.txt", heading: "Leave policy" });
    expect(hits[0]!.similarity).toBeGreaterThan(0);
    expect(hits[0]!.similarity).toBeLessThanOrEqual(1);
    expect(hits.length).toBeLessThanOrEqual(6);
  }, 60_000);

  test("an exact term finds its chunk first", async () => {
    const hits = await search(owner, "SKU-7731");

    expect(hits[0]!.documentId).toBe(pricing);
  }, 60_000);

  test("another user's chunks never appear", async () => {
    const mine = await search(owner, "paid annual leave days");
    const theirs = await search(stranger, "paid annual leave days");

    expect(mine.every((hit) => hit.documentId !== foreign)).toBe(true);
    expect(theirs.every((hit) => hit.documentId === foreign)).toBe(true);
  }, 60_000);

  test("a document filter limits the results", async () => {
    const hits = await search(owner, "How much vacation time do I get?", [pricing]);

    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.documentId === pricing)).toBe(true);
    expect(await search(owner, "vacation", [])).toEqual([]);
  }, 60_000);

  test("only the current version is searched", async () => {
    await addVersion(owner, handbook, 2, "handbook.txt", [
      { heading: "Leave policy", text: "Employees receive 99 days of paid annual leave each calendar year." },
    ]);

    const hits = await search(owner, "How many days of paid annual leave?");

    expect(hits.some((hit) => hit.text.includes("99 days"))).toBe(false);
    expect(hits.some((hit) => hit.text.includes("25 days"))).toBe(true);
  }, 60_000);
});
