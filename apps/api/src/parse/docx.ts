import { inflateRawSync } from "node:zlib";

import mammoth from "mammoth";

import { toMarkdownTable } from "./markdown";
import { type Block, ParseError } from "./types";

const MAX_UNZIPPED_BYTES = 50 * 1024 * 1024;

const unreadable = () => new ParseError("Could not read this DOCX file.");

const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

function findEndOfCentralDirectory(zip: Buffer) {
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 65557); at--) {
    if (zip.readUInt32LE(at) === 0x06054b50) return at;
  }

  throw unreadable();
}

function assertUnzippedSize(zip: Buffer) {
  const end = findEndOfCentralDirectory(zip);
  const entries = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  let budget = MAX_UNZIPPED_BYTES;

  for (let i = 0; i < entries; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw unreadable();

    const method = zip.readUInt16LE(at + 10);
    const compressedSize = zip.readUInt32LE(at + 20);
    const localHeader = zip.readUInt32LE(at + 42);
    const dataStart = localHeader + 30 + zip.readUInt16LE(localHeader + 26) + zip.readUInt16LE(localHeader + 28);
    const data = zip.subarray(dataStart, dataStart + compressedSize);

    if (method !== 0 && method !== 8) throw unreadable();

    try {
      budget -= method === 0 ? data.length : inflateRawSync(data, { maxOutputLength: budget + 1 }).length;
    } catch {
      throw new ParseError("This DOCX is too large once unzipped.");
    }

    if (budget < 0) throw new ParseError("This DOCX is too large once unzipped.");

    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
}

async function htmlToBlocks(html: string) {
  const blocks: Block[] = [];
  let block: Block | undefined;
  let rows: string[][] | undefined;

  const append = (text: string) => {
    const row = rows?.at(-1);

    if (row?.length) {
      row[row.length - 1] += text;
    } else if (!rows && block) {
      block.text += text;
    }
  };

  const startBlock = (kind: Block["kind"]): HTMLRewriterTypes.HTMLRewriterElementContentHandlers => ({
    element(el) {
      if (rows) return append(" ");

      block = { kind, text: "" };

      el.onEndTag(() => {
        blocks.push(block!);
        block = undefined;
      });
    },
  });

  await new HTMLRewriter()
    .on("h1, h2, h3, h4, h5, h6", startBlock("heading"))
    .on("p, li", startBlock("text"))
    .on("table", {
      element(el) {
        if (rows) return;

        rows = [];

        el.onEndTag(() => {
          const cleaned = rows!.map((row) => row.map((cell) => cell.replace(/\s+/g, " ").trim()));

          if (cleaned.length) blocks.push({ kind: "table", text: toMarkdownTable(cleaned) });

          rows = undefined;
        });
      },
    })
    .on("tr", { element: () => void rows?.push([]) })
    .on("td, th", { element: () => void rows?.at(-1)?.push("") })
    .onDocument({ text: (chunk) => append(chunk.text.replace(/&(amp|lt|gt|quot|#39);/g, (e) => entities[e]!)) })
    .transform(new Response(html))
    .text();

  return blocks.map((b) => (b.kind === "table" ? b : { ...b, text: b.text.replace(/\s+/g, " ").trim() }));
}

export async function parseDocx(file: Buffer) {
  try {
    assertUnzippedSize(file);
  } catch (err) {
    throw err instanceof ParseError ? err : unreadable();
  }

  const { value: html } = await mammoth
    .convertToHtml({ buffer: file }, { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) })
    .catch(() => {
      throw unreadable();
    });

  return htmlToBlocks(html);
}
