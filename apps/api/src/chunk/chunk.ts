import { getTokenCounter } from "../embeddings";
import type { Page } from "../parse";

export const MAX_TOKENS = 512;

const TARGET_TOKENS = 450;
const OVERLAP_TOKENS = Math.round(TARGET_TOKENS * 0.15);
const SPECIAL_TOKENS = 2;
const MAX_HEADING_CHARS = 100;

export type Chunk = { ord: number; pageStart: number | null; pageEnd: number | null; heading: string | null; text: string };

type Unit = { text: string; tokens: number; page: number | null; table: boolean };
type Section = { heading: string | null; page: number | null; blocks: { kind: string; text: string; page: number | null }[] };

export const embeddingInput = (name: string, heading: string | null, text: string) =>
  `${heading ? `${name} > ${heading}` : name}\n\n${text}`;

const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);

function toSections(pages: Page[]) {
  const sections: Section[] = [{ heading: null, page: null, blocks: [] }];

  for (const { page, blocks } of pages) {
    for (const block of blocks) {
      if (block.kind === "heading") {
        sections.push({ heading: block.text.slice(0, MAX_HEADING_CHARS), page, blocks: [] });
      } else {
        sections.at(-1)!.blocks.push({ ...block, page });
      }
    }
  }

  return sections.filter((section) => section.heading || section.blocks.length);
}

function pageRange(units: Unit[]) {
  const pages = units.flatMap((unit) => (unit.page === null ? [] : [unit.page]));

  return pages.length ? { pageStart: Math.min(...pages), pageEnd: Math.max(...pages) } : { pageStart: null, pageEnd: null };
}

export async function chunkDocument(name: string, pages: Page[]): Promise<Chunk[]> {
  const count = await getTokenCounter();

  function pack(parts: string[], max: number, separator: string) {
    const pieces: string[] = [];
    let current: string[] = [];
    let tokens = 0;

    for (const part of parts) {
      const partTokens = count(part);

      if (current.length && tokens + partTokens > max) {
        pieces.push(current.join(separator));
        current = [];
        tokens = 0;
      }

      current.push(part);
      tokens += partTokens;
    }

    if (current.length) pieces.push(current.join(separator));

    return pieces;
  }

  const splitText = (text: string, max: number) =>
    pack(
      sentences(text).flatMap((sentence) => (count(sentence) > max ? pack(sentence.split(/\s+/), max, " ") : [sentence])),
      max,
      " ",
    );

  function splitTable(text: string, max: number) {
    const lines = text.split("\n");
    const header = lines.slice(0, 2).join("\n");
    const room = max - count(header);
    const rows = lines.slice(2).flatMap((row) => (count(row) > room ? splitText(row, room) : [row]));

    return pack(rows, room, "\n").map((rows) => `${header}\n${rows}`);
  }

  function toUnits(section: Section, max: number): Unit[] {
    const blocks = section.blocks.length ? section.blocks : [{ kind: "text", text: section.heading!, page: section.page }];

    return blocks.flatMap(({ kind, text, page }) => {
      const table = kind === "table";
      const tokens = count(text);
      const pieces = tokens <= max ? [text] : table ? splitTable(text, max) : splitText(text, max);

      return pieces.map((piece) => ({ text: piece, tokens: count(piece), page, table }));
    });
  }

  function overlapFrom(units: Unit[], room: number): Unit[] {
    const last = units.at(-1)!;

    if (last.table) return [];

    const tail: string[] = [];
    let tokens = 0;

    for (const sentence of sentences(last.text).reverse()) {
      const sentenceTokens = count(sentence);

      if (tokens + sentenceTokens > Math.min(OVERLAP_TOKENS, room)) break;

      tail.unshift(sentence);
      tokens += sentenceTokens;
    }

    return tail.length ? [{ ...last, text: tail.join(" "), tokens }] : [];
  }

  const chunks: Chunk[] = [];

  for (const section of toSections(pages)) {
    const prefixTokens = count(embeddingInput(name, section.heading, ""));
    const max = Math.min(TARGET_TOKENS, MAX_TOKENS - SPECIAL_TOKENS - prefixTokens - 1);
    let current: Unit[] = [];
    let tokens = 0;

    const emit = () =>
      chunks.push({
        ord: chunks.length,
        heading: section.heading,
        text: current.map((unit) => unit.text).join("\n\n"),
        ...pageRange(current),
      });

    for (const unit of toUnits(section, max)) {
      if (current.length && tokens + unit.tokens > max) {
        emit();
        current = overlapFrom(current, max - unit.tokens);
        tokens = current.reduce((sum, unit) => sum + unit.tokens, 0);
      }

      current.push(unit);
      tokens += unit.tokens;
    }

    if (current.length) emit();
  }

  return chunks;
}
