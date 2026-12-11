import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { eq } from "drizzle-orm";

import { app } from "../app";
import { cite, type Hit, isGrounded, NOT_FOUND, startAnswer } from "../chat/answer";
import { search } from "../chat/search";
import { client, db } from "../db";
import { type Citation, users } from "../db/schema";
import { GroqBusyError } from "../groq";
import { type Doc, policyPdf, QUESTIONS, type Question, reportPdf, SLA_V1, SLA_V2 } from "./fixtures";

type Answer = { text: string; citations: Citation[] };

const server = app.listen(0);

await once(server, "listening");

const base = `http://localhost:${(server.address() as AddressInfo).port}`;

const signup = await fetch(`${base}/auth/signup`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: `eval-${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }),
});

const cookie = signup.headers.get("set-cookie")!.split(";")[0]!;
const userId: string = (await signup.json()).user.id;

async function upload(name: string, content: Buffer | string) {
  const form = new FormData();

  form.append("file", new Blob([typeof content === "string" ? content : new Uint8Array(content)]), name);

  const res = await fetch(`${base}/documents`, { method: "POST", headers: { cookie }, body: form });

  if (res.status !== 202) throw new Error(`upload ${name}: ${res.status}`);

  const { document } = await res.json();

  for (let attempt = 0; attempt < 600; attempt++) {
    const { documents } = await (await fetch(`${base}/documents`, { headers: { cookie } })).json();
    const doc = documents.find((d: { id: string }) => d.id === document.id);

    if (doc.pending?.status === "failed" || doc.current?.status === "failed") throw new Error(`${name} failed`);
    if (doc.current?.versionNo === document.versionNo && doc.current.status === "ready") return;

    await Bun.sleep(500);
  }

  throw new Error(`${name} timed out`);
}

async function answer(question: string, hits: Hit[]): Promise<Answer> {
  if (!isGrounded(hits)) return { text: NOT_FOUND, citations: [] };

  try {
    let text = "";

    for await (const token of await startAnswer(question, hits)) text += token;

    return cite(text, hits);
  } catch (error) {
    if (!(error instanceof GroqBusyError)) throw error;

    await Bun.sleep(error.retryAfter * 1000);

    return answer(question, hits);
  }
}

const normalize = (text: string) =>
  text.toLowerCase().replace(/\s+/g, " ").replace(/[\u2010-\u2015]/g, "-").replace(/(\d),(\d)/g, "$1$2").replace(/ %/g, "%");

const mentions = (text: string, expected: string) => expected.split("|").some((e) => text.includes(normalize(e)));

const onPage = (page: number, from?: number | null, to?: number | null) => from != null && from <= page && page <= (to ?? from);

function score(question: Question, hits: Hit[], result: Answer, names: Record<Doc, string>, facts: Record<string, number>) {
  if (question.kind === "unanswerable") return { hit: null, correct: result.text === NOT_FOUND };

  const name = names[question.doc!];
  const page = question.fact ? facts[question.fact]! : undefined;
  const matches = (c: Citation | Hit) =>
    "name" in c && c.name === name && (page === undefined || onPage(page, c.pageStart, c.pageEnd));

  const text = normalize(result.text);

  const correct =
    result.text !== NOT_FOUND &&
    result.citations.some(matches) &&
    (question.expect ?? []).every((e) => mentions(text, e)) &&
    !(question.reject ?? []).some((r) => mentions(text, r));

  return { hit: hits.some(matches), correct };
}

try {
  const policy = await policyPdf();
  const report = await reportPdf();
  const names: Record<Doc, string> = { policy: "handbook.pdf", report: "annual-report.pdf", sla: "sla.md" };
  const facts = { ...policy.facts, ...report.facts };

  await upload(names.policy, policy.file);
  await upload(names.report, report.file);
  await upload(names.sla, SLA_V1);
  await upload(names.sla, SLA_V2);

  const rows: { kind: string; hit: boolean | null; correct: boolean; top: number; gated: boolean }[] = [];

  for (const question of QUESTIONS) {
    const hits = await search(userId, question.q);
    const result = await answer(question.q, hits);
    const { hit, correct } = score(question, hits, result, names, facts);
    const top = hits[0]?.similarity ?? 0;

    rows.push({ kind: question.kind, hit, correct, top, gated: !isGrounded(hits) });
    console.log(`${correct ? "PASS" : "FAIL"} ${question.kind.padEnd(12)} top=${top.toFixed(3)} hit=${hit ?? "-"}  ${question.q}`);
    if (!correct) console.log(`     -> ${result.text.replace(/\s+/g, " ").slice(0, 200)}`);
  }

  const share = (part: number, all: number) => `${part}/${all} (${Math.round((100 * part) / all)}%)`;
  const answerable = rows.filter((r) => r.kind !== "unanswerable");
  const unanswerable = rows.filter((r) => r.kind === "unanswerable");
  const tops = (list: typeof rows) => list.map((r) => r.top);

  console.log("");
  console.log(`Retrieval hit rate (expected page in top-k): ${share(answerable.filter((r) => r.hit).length, answerable.length)}`);
  console.log(`Answer accuracy (right value + right citation): ${share(answerable.filter((r) => r.correct).length, answerable.length)}`);

  for (const kind of ["answerable", "table", "version"]) {
    const group = rows.filter((r) => r.kind === kind);

    console.log(`  ${kind}: ${share(group.filter((r) => r.correct).length, group.length)}`);
  }

  console.log(`Refusal accuracy: ${share(unanswerable.filter((r) => r.correct).length, unanswerable.length)} (${unanswerable.filter((r) => r.gated).length} by threshold)`);
  console.log(`Top similarity: answerable min ${Math.min(...tops(answerable)).toFixed(3)}, unanswerable max ${Math.max(...tops(unanswerable)).toFixed(3)}`);
} finally {
  await db.delete(users).where(eq(users.id, userId));
  server.close();
  await client.end();
}

process.exit(0);
