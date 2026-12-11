import { existsSync } from "node:fs";

import { AutoTokenizer, env, pipeline } from "@huggingface/transformers";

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

const getExtractor = cached(() => pipeline("feature-extraction", MODEL, { revision: MODEL_REVISION, dtype: "q8" }));
const getTokenizer = cached(() => AutoTokenizer.from_pretrained(MODEL, { revision: MODEL_REVISION }));

export async function getTokenCounter() {
  const tokenizer = await getTokenizer();

  return (text: string) => tokenizer.encode(text, { add_special_tokens: false }).length;
}

export async function embed(texts: string[]): Promise<number[][]> {
  const run = await getExtractor();
  const output = await run(texts, { pooling: "cls", normalize: true });

  return output.tolist() as number[][];
}

const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

export async function embedQuery(query: string) {
  const [vector] = await embed([QUERY_PREFIX + query]);

  return vector!;
}
