import { MODEL, MODEL_DIR, MODEL_REVISION } from "../embeddings";

const FILES = ["config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model_quantized.onnx"];

for (const file of FILES) {
  const res = await fetch(`https://huggingface.co/${MODEL}/resolve/${MODEL_REVISION}/${file}`);

  if (!res.ok) throw new Error(`${file}: ${res.status}`);

  await Bun.write(`${MODEL_DIR}${MODEL}/${file}`, res);
}

console.log(`model saved to ${MODEL_DIR}`);
