import type { Block } from "./types";

export function toMarkdownTable(rows: string[][]) {
  const width = Math.max(...rows.map((row) => row.length));

  const format = (row: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => (row[i] ?? "").replaceAll("|", "\\|")).join(" | ")} |`;

  return [format(rows[0]!), format(Array(width).fill("---")), ...rows.slice(1).map(format)].join("\n");
}

export function parseMarkdown(markdown: string): Block[] {
  const blocks: Block[] = [];
  let open: Block | undefined;

  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const heading = /^#{1,6}\s+(.+)$/.exec(line);

    if (heading) {
      blocks.push({ kind: "heading", text: heading[1]!.trim() });
      open = undefined;

      continue;
    }

    if (!line.trim()) {
      open = undefined;

      continue;
    }

    const kind = line.trimStart().startsWith("|") ? "table" : "text";

    if (open?.kind === kind) {
      open.text += `\n${line}`;
    } else {
      open = { kind, text: line };
      blocks.push(open);
    }
  }

  return blocks;
}
