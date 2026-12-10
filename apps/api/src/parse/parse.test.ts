import { describe, expect, test } from "bun:test";

import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";

import { mimeByExtension } from "../documents/file-type";
import { parseDocument } from ".";

const PDF = mimeByExtension[".pdf"];
const DOCX = mimeByExtension[".docx"];

async function makePdf(draw: (doc: PDFDocument) => Promise<void>) {
  const doc = await PDFDocument.create();

  await draw(doc);

  return Buffer.from(await doc.save());
}

const reportPdf = makePdf(async (doc) => {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const first = doc.addPage([600, 800]);

  first.drawText("Quarterly Revenue", { x: 50, y: 740, size: 18, font });
  first.drawText("Revenue grew in every region", { x: 50, y: 710, size: 11, font });
  first.drawText("compared with last year.", { x: 50, y: 697, size: 11, font });

  const rows = [
    ["Region", "Q1", "Q2"],
    ["North", "1,234", "98"],
    ["South", "98", "1,101"],
  ];

  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      const right = 200 + c * 100;
      const x = c === 0 ? 50 : right - font.widthOfTextAtSize(cell, 11);

      first.drawText(cell, { x, y: 660 - r * 13, size: 11, font });
    }),
  );

  const cell = (text: string, x: number, y: number) => first.drawText(text, { x, y, size: 11, font });

  cell("Project brief", 50, 560);
  cell("Item", 94, 520);
  cell("Details", 313, 520);
  cell("Deadline", 73, 478);
  cell("48 hours from now", 143, 478);
  cell("TypeScript with a Next.js frontend and an Express", 143, 436);
  cell("Stack", 73, 429);
  cell("backend, the rest is your choice", 140, 422);
  cell("AI tools", 73, 380);
  cell("Expected", 143, 380);

  doc.addPage([600, 800]).drawText("Second page notes", { x: 50, y: 740, size: 11, font });
});

function blankPdf(textPages: number, blankPages: number) {
  return makePdf(async (doc) => {
    const font = await doc.embedFont(StandardFonts.Helvetica);

    for (let i = 0; i < textPages; i++) {
      doc.addPage().drawText("Some text", { x: 50, y: 700, size: 11, font });
    }

    for (let i = 0; i < blankPages; i++) {
      doc.addPage().drawRectangle({ x: 50, y: 50, width: 400, height: 600 });
    }
  });
}

async function makeDocx(body: string, extra: Record<string, string | Buffer> = {}) {
  const zip = new JSZip();

  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );

  for (const [name, content] of Object.entries(extra)) zip.file(name, content);

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

const paragraph = (text: string, style = "") =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t>${text}</w:t></w:r></w:p>`;

const table = (rows: string[][]) =>
  `<w:tbl>${rows.map((row) => `<w:tr>${row.map((cell) => `<w:tc>${paragraph(cell)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;

describe("pdf", () => {
  test("rebuilds a dense table with left and right aligned columns", async () => {
    const [first] = await parseDocument(PDF, await reportPdf);
    const tables = first!.blocks.filter((block) => block.kind === "table");

    expect(tables[0]?.text).toBe(
      ["| Region | Q1 | Q2 |", "| --- | --- | --- |", "| North | 1,234 | 98 |", "| South | 98 | 1,101 |"].join("\n"),
    );
  });

  test("keeps a wrapped cell with a vertically centered label in one row", async () => {
    const [first] = await parseDocument(PDF, await reportPdf);
    const tables = first!.blocks.filter((block) => block.kind === "table");

    expect(tables[1]?.text).toBe(
      [
        "| Item | Details |",
        "| --- | --- |",
        "| Deadline | 48 hours from now |",
        "| Stack | TypeScript with a Next.js frontend and an Express backend, the rest is your choice |",
        "| AI tools | Expected |",
      ].join("\n"),
    );
  });

  test("finds the heading and joins wrapped lines into one paragraph", async () => {
    const [first] = await parseDocument(PDF, await reportPdf);

    expect(first!.blocks.slice(0, 2)).toEqual([
      { kind: "heading", text: "Quarterly Revenue" },
      { kind: "text", text: "Revenue grew in every region compared with last year." },
    ]);
  });

  test("keeps page numbers", async () => {
    const pages = await parseDocument(PDF, await reportPdf);

    expect(pages.map((page) => page.page)).toEqual([1, 2]);
    expect(pages[1]!.blocks).toEqual([{ kind: "text", text: "Second page notes" }]);
  });

  test("an image-only PDF is rejected as scanned", async () => {
    await expect(parseDocument(PDF, await blankPdf(0, 2))).rejects.toThrow("This PDF is scanned (no text layer). OCR is not supported.");
  });

  test("a mostly scanned PDF is rejected, a mostly text one is kept", async () => {
    await expect(parseDocument(PDF, await blankPdf(1, 2))).rejects.toThrow("scanned");
    expect((await parseDocument(PDF, await blankPdf(2, 1))).map((page) => page.blocks.length)).toEqual([1, 1, 0]);
  });

  test("a broken PDF fails with a readable message", async () => {
    await expect(parseDocument(PDF, Buffer.from("%PDF-1.7 garbage"))).rejects.toThrow("Could not read this PDF.");
  });
});

describe("docx", () => {
  test("keeps headings, paragraphs and tables", async () => {
    const styles = `<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`;
    const body =
      paragraph("Pricing", "Heading1") +
      paragraph("Prices for R&amp;D &lt;tier&gt;") +
      table([
        ["Plan", "Price"],
        ["Pro | Team", "$20"],
      ]);

    const docx = await makeDocx(body, {
      "word/styles.xml": styles,
      "word/_rels/document.xml.rels":
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    });

    expect(await parseDocument(DOCX, docx)).toEqual([
      {
        page: null,
        blocks: [
          { kind: "heading", text: "Pricing" },
          { kind: "text", text: "Prices for R&D <tier>" },
          { kind: "table", text: "| Plan | Price |\n| --- | --- |\n| Pro \\| Team | $20 |" },
        ],
      },
    ]);
  });

  test("a zip bomb is rejected before mammoth inflates it", async () => {
    const bomb = await makeDocx(paragraph("hi"), { "word/media/zeros.bin": Buffer.alloc(60 * 1024 * 1024) });

    expect(bomb.length).toBeLessThan(1024 * 1024);
    await expect(parseDocument(DOCX, bomb)).rejects.toThrow("This DOCX is too large once unzipped.");
  });

  test("a zip that is not a DOCX fails with a readable message", async () => {
    const zip = await new JSZip().file("word/document.xml", "not xml").generateAsync({ type: "nodebuffer" });

    await expect(parseDocument(DOCX, zip)).rejects.toThrow("Could not read this DOCX file.");
    await expect(parseDocument(DOCX, Buffer.from("PK\x03\x04 word/document.xml"))).rejects.toThrow("Could not read this DOCX file.");
  });
});

describe("text and markdown", () => {
  test("markdown headings, paragraphs and tables become blocks", async () => {
    const markdown = "# Guide\n\nFirst line\nsecond line\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n## Next\nMore";

    expect(await parseDocument(mimeByExtension[".md"], Buffer.from(markdown))).toEqual([
      {
        page: null,
        blocks: [
          { kind: "heading", text: "Guide" },
          { kind: "text", text: "First line\nsecond line" },
          { kind: "table", text: "| a | b |\n| - | - |\n| 1 | 2 |" },
          { kind: "heading", text: "Next" },
          { kind: "text", text: "More" },
        ],
      },
    ]);
  });

  test("an empty file fails with a readable message", async () => {
    await expect(parseDocument(mimeByExtension[".txt"], Buffer.from("  \n\n "))).rejects.toThrow("No text found in this document.");
  });
});
