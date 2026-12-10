import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentLoadingTask, TextItem } from "pdfjs-dist/types/src/display/api";

import { toMarkdownTable } from "./markdown";
import { type Block, type Page, ParseError } from "./types";

type Glyph = { text: string; x: number; y: number; end: number; size: number };

type Cell = { text: string; x: number; end: number };

type Line = { y: number; size: number; cells: Cell[] };

const SCANNED = "This PDF is scanned (no text layer). OCR is not supported.";

async function openPdf(task: PDFDocumentLoadingTask) {
  try {
    return await task.promise;
  } catch (err) {
    const locked = err instanceof Error && err.name === "PasswordException";

    throw new ParseError(locked ? "This PDF is password protected." : "Could not read this PDF.");
  }
}

function toGlyph(item: TextItem): Glyph {
  const [, , , scaleY, x, y] = item.transform as number[];

  return { text: item.str, x: x!, y: y!, end: x! + item.width, size: item.height || Math.abs(scaleY!) };
}

function toCells(glyphs: Glyph[], size: number) {
  const cells: Cell[] = [];

  for (const glyph of glyphs.sort((a, b) => a.x - b.x)) {
    const last = cells.at(-1);
    const gap = last ? glyph.x - last.end : Infinity;

    if (gap > size * 1.5) {
      cells.push({ text: glyph.text, x: glyph.x, end: glyph.end });

      continue;
    }

    last!.text += (gap > size * 0.15 ? " " : "") + glyph.text;
    last!.end = Math.max(last!.end, glyph.end);
  }

  return cells.map((cell) => ({ ...cell, text: cell.text.replace(/\s+/g, " ").trim() }));
}

function toLines(glyphs: Glyph[]) {
  const groups: Glyph[][] = [];

  for (const glyph of [...glyphs].sort((a, b) => b.y - a.y)) {
    const group = groups.at(-1);

    if (group && Math.abs(group[0]!.y - glyph.y) <= group[0]!.size * 0.5) {
      group.push(glyph);
    } else {
      groups.push([glyph]);
    }
  }

  return groups.map((group): Line => {
    const size = Math.max(...group.map((g) => g.size));

    return { y: group[0]!.y, size, cells: toCells(group, size) };
  });
}

function toColumns(cells: Cell[]) {
  const columns: { start: number; end: number }[] = [];

  for (const cell of [...cells].sort((a, b) => a.x - b.x)) {
    const last = columns.at(-1);

    if (last && cell.x <= last.end) {
      last.end = Math.max(last.end, cell.end);
    } else {
      columns.push({ start: cell.x, end: cell.end });
    }
  }

  return columns;
}

function toBands(lines: Line[]) {
  const bands: Line[][] = [];

  for (const line of lines) {
    const band = bands.at(-1);
    const previous = band?.at(-1);
    const smaller = Math.min(previous?.size ?? 0, line.size);
    const close = previous && previous.y - line.y <= smaller * 1.5 && Math.max(previous.size, line.size) <= smaller * 1.2;

    if (close) {
      band!.push(line);
    } else {
      bands.push([line]);
    }
  }

  return bands;
}

const isTabular = (band: Line[]) => toColumns(band.flatMap((line) => line.cells)).length > 1;

function toRows(bands: Line[][]) {
  const columns = toColumns(bands.flat().flatMap((line) => line.cells));
  const columnOf = (cell: Cell) => columns.findIndex((c) => cell.x >= c.start && cell.x <= c.end);
  const rows: string[][] = [];

  for (const band of bands) {
    const anchors = band.filter((line) => line.cells.some((cell) => columnOf(cell) === 0));
    const groups = new Map<Line, Line[]>((anchors.length ? anchors : [band[0]!]).map((anchor) => [anchor, []]));

    for (const line of band) {
      const nearest = [...groups.keys()].reduce((a, b) => (Math.abs(b.y - line.y) < Math.abs(a.y - line.y) ? b : a));

      groups.get(nearest)!.push(line);
    }

    for (const group of groups.values()) {
      const row = columns.map(() => "");

      for (const cell of group.flatMap((line) => line.cells)) {
        const column = columnOf(cell);

        row[column] = `${row[column]} ${cell.text}`.trim();
      }

      rows.push(row);
    }
  }

  return rows;
}

function toBlocks(lines: Line[], bodySize: number) {
  const bands = toBands(lines);
  const blocks: Block[] = [];

  for (let i = 0; i < bands.length; i++) {
    let tableEnd = i;

    while (tableEnd < bands.length && isTabular(bands[tableEnd]!)) tableEnd++;

    const table = bands.slice(i, tableEnd);

    if (table.flat().length >= 2) {
      blocks.push({ kind: "table", text: toMarkdownTable(toRows(table)) });
      i = tableEnd - 1;

      continue;
    }

    const band = bands[i]!;
    const text = band.map((line) => line.cells.map((cell) => cell.text).join(" ")).join(" ");
    const size = Math.max(...band.map((line) => line.size));

    blocks.push({ kind: size >= bodySize * 1.2 && text.length <= 200 ? "heading" : "text", text });
  }

  return blocks;
}

function median(values: number[]) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

export async function parsePdf(file: Buffer): Promise<Page[]> {
  const task = getDocument({ data: new Uint8Array(file), disableFontFace: true, verbosity: 0 });

  try {
    const pdf = await openPdf(task);
    const pages: Glyph[][] = [];

    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();

      pages.push(items.filter((item): item is TextItem => "str" in item && item.str.trim() !== "").map(toGlyph));
      page.cleanup();
    }

    const textPages = pages.filter((glyphs) => glyphs.length > 0).length;

    if (textPages === 0 || textPages < pdf.numPages / 2) throw new ParseError(SCANNED);

    const bodySize = median(pages.flat().map((glyph) => glyph.size));

    return pages.map((glyphs, i) => ({ page: i + 1, blocks: toBlocks(toLines(glyphs), bodySize) }));
  } finally {
    await task.destroy();
  }
}
