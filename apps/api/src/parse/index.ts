import { mimeByExtension } from "../documents/file-type";
import { parseDocx } from "./docx";
import { parseMarkdown } from "./markdown";
import { parsePdf } from "./pdf";
import { type Page, ParseError } from "./types";

export { ParseError, type Block, type Page } from "./types";

async function parseByType(mime: string, file: Buffer): Promise<Page[]> {
  if (mime === mimeByExtension[".pdf"]) return parsePdf(file);

  const blocks = mime === mimeByExtension[".docx"] ? await parseDocx(file) : parseMarkdown(file.toString("utf8"));

  return [{ page: null, blocks }];
}

export async function parseDocument(mime: string, file: Buffer) {
  const pages = (await parseByType(mime, file)).map((page) => ({
    ...page,
    blocks: page.blocks
      .map((block) => ({ ...block, text: block.text.replaceAll("\u0000", "") }))
      .filter((block) => block.text.trim()),
  }));

  if (!pages.some((page) => page.blocks.length)) throw new ParseError("No text found in this document.");

  return pages;
}
