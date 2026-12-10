import { describe, expect, test } from "bun:test";
import { getTokenCounter } from "../embeddings";
import type { Block, Page } from "../parse";
import { chunkDocument, embeddingInput, MAX_TOKENS } from "./chunk";

const count = await getTokenCounter();

const paragraph = (seed: number, sentences = 6) =>
  Array.from({ length: sentences }, (_, i) => `Clause ${seed}.${i} says the tenant pays rent of ${seed * 100 + i} dollars monthly.`).join(" ");

const text = (value: string): Block => ({ kind: "text", text: value });
const heading = (value: string): Block => ({ kind: "heading", text: value });

const header = "| Region | Q1 | Q2 |\n| --- | --- | --- |";
const rows = Array.from({ length: 200 }, (_, i) => `| Region ${i} | ${i * 7} | ${i * 11} |`);
const bigTable: Block = { kind: "table", text: `${header}\n${rows.join("\n")}` };

const name = "Lease agreement with a deliberately long file name to eat into the prefix budget.pdf";

const longDoc: Page[] = [
  { page: 1, blocks: [heading("Terms"), ...Array.from({ length: 8 }, (_, i) => text(paragraph(i)))] },
  { page: 2, blocks: [text(paragraph(20)), heading("Revenue"), bigTable] },
  { page: 3, blocks: [text(Array.from({ length: 900 }, (_, i) => `word${i}`).join(" "))] },
];

describe("chunker", async () => {
  const chunks = await chunkDocument(name, longDoc);

  test("every chunk fits the embedding model with its prefix", () => {
    expect(chunks.length).toBeGreaterThan(5);

    for (const chunk of chunks) {
      expect(count(embeddingInput(name, chunk.heading, chunk.text)) + 2).toBeLessThan(MAX_TOKENS);
    }
  });

  test("a big table is split by rows with the header repeated", () => {
    const pieces = chunks.filter((chunk) => /\| Region \d+ \|/.test(chunk.text));

    expect(pieces.length).toBeGreaterThan(1);

    for (const piece of pieces) expect(piece.text.startsWith(header)).toBe(true);

    const seen = pieces.flatMap((piece) => piece.text.split("\n").slice(2));

    expect(seen).toEqual(rows);
  });

  test("page ranges and headings follow the source", () => {
    const terms = chunks.filter((chunk) => chunk.heading === "Terms");

    expect(terms[0]).toMatchObject({ pageStart: 1 });
    expect(terms.at(-1)).toMatchObject({ pageEnd: 2 });
    expect(terms.at(-1)!.text).toContain("Clause 20.0");
    expect(chunks.filter((chunk) => chunk.heading === "Revenue").every((chunk) => chunk.pageStart === 2 || chunk.pageEnd === 3)).toBe(true);
    expect(chunks.at(-1)).toMatchObject({ heading: "Revenue", pageStart: 3, pageEnd: 3 });
    expect(chunks.map((chunk) => chunk.ord)).toEqual(chunks.map((_, i) => i));
  });

  test("consecutive chunks of one section overlap", () => {
    const [first, second] = chunks.filter((chunk) => chunk.heading === "Terms");
    const overlap = second!.text.split("\n\n")[0]!;

    expect(count(overlap)).toBeLessThanOrEqual(68);
    expect(first!.text.endsWith(overlap)).toBe(true);
  });

  test("small documents keep text before the first heading and null pages", async () => {
    const small = await chunkDocument("notes.md", [{ page: null, blocks: [text("Intro line."), heading("Only heading")] }]);

    expect(small).toEqual([
      { ord: 0, heading: null, text: "Intro line.", pageStart: null, pageEnd: null },
      { ord: 1, heading: "Only heading", text: "Only heading", pageStart: null, pageEnd: null },
    ]);
  });
});
