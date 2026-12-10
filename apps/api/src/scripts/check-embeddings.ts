import { embed, EMBEDDING_DIM } from "../embeddings";

const [a, b, c] = await embed([
  "The lease ends on 31 March 2027.",
  "When does the rental agreement expire?",
  "Bananas are rich in potassium.",
]);

const dot = (x: number[], y: number[]) => x.reduce((sum, v, i) => sum + v * y[i]!, 0);

const related = dot(a!, b!);
const unrelated = dot(a!, c!);

console.log("dim", a!.length);
console.log("related", related.toFixed(3), "unrelated", unrelated.toFixed(3));

if (a!.length !== EMBEDDING_DIM || related <= unrelated) {
  console.error("embedding check failed");
  process.exit(1);
}

console.log("embedding check ok");
