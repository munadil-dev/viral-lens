import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

export const EMBEDDING_DIM = 384;

const MODEL = "Xenova/bge-small-en-v1.5";
const MODEL_REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3";

let extractor: Promise<FeatureExtractionPipeline> | undefined;

function getExtractor() {
  extractor ??= pipeline("feature-extraction", MODEL, {
    revision: MODEL_REVISION,
    dtype: "q8",
  }).catch((error) => {
    extractor = undefined;

    throw error;
  });

  return extractor;
}

export async function embed(texts: string[]): Promise<number[][]> {
  const run = await getExtractor();
  const output = await run(texts, { pooling: "cls", normalize: true });

  return output.tolist() as number[][];
}
