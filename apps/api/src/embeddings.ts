import { existsSync } from "node:fs";

import { AutoTokenizer, env } from "@huggingface/transformers";

export const EMBEDDING_DIM = 384;

export const MODEL = "Xenova/bge-small-en-v1.5";
export const MODEL_REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3";
export const MODEL_DIR = `${import.meta.dir}/../models/`;

if (existsSync(MODEL_DIR)) {
  env.localModelPath = MODEL_DIR;
  env.allowRemoteModels = false;
}

function cached<T>(load: () => Promise<T>) {
  let value: Promise<T> | undefined;

  return () => {
    value ??= load().catch((error) => {
      value = undefined;

      throw error;
    });

    return value;
  };
}

const getTokenizer = cached(() => AutoTokenizer.from_pretrained(MODEL, { revision: MODEL_REVISION }));

export async function getTokenCounter() {
  const tokenizer = await getTokenizer();

  return (text: string) => tokenizer.encode(text, { add_special_tokens: false }).length;
}

export async function embed(texts: string[]): Promise<number[][]> {
  const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN } = process.env;

  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_API_TOKEN) throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required");

  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/baai/bge-small-en-v1.5`, {
    method: "POST",
    headers: { authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ text: texts, pooling: "cls" }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) throw new Error(`embedding request failed: ${res.status}`);

  const { result } = (await res.json()) as { result: { data: number[][] } };

  return result.data;
}

const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

export async function embedQuery(query: string) {
  const [vector] = await embed([QUERY_PREFIX + query]);

  return vector!;
}
