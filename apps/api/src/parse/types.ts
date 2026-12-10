export type Block = { kind: "heading" | "text" | "table"; text: string };

export type Page = { page: number | null; blocks: Block[] };

export class ParseError extends Error {}
