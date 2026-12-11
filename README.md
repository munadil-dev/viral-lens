# Chat with your documents

Upload your documents, ask questions, get answers grounded only in your own files, with a citation on every claim. If the answer isn't in your documents, it says so instead of guessing.

## Run it

One command, needs Docker:

```bash
cp .env.example .env
```

Fill in `GROQ_API_KEY` ([console.groq.com](https://console.groq.com), free) and `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN` ([Workers AI token](https://developers.cloudflare.com/workers-ai/get-started/rest-api/), free), then:

```bash
docker compose up --build
```

Open http://localhost:3000. Postgres, the API and the web app all start; migrations run on API start.

For development: `bun install`, `docker compose up db`, then `bun run dev` in `apps/api` and in `apps/web`. Tests: `cd apps/api && bun run test`. Eval: `bun run eval`.

## How it works

```mermaid
flowchart LR
  B[Browser] -->|/api/* rewrite, first-party cookie| W[Next.js on Vercel]
  W --> A[Express API on Render]
  A --> P[(Postgres + pgvector on Neon)]
  A -->|chunks, questions| E[Cloudflare Workers AI<br/>bge-small-en-v1.5]
  A -->|top chunks + question| G[Groq<br/>gpt-oss-120b]
```

**Upload.** The file is checked by magic bytes (PDF, DOCX, TXT, MD, up to 20 MB) and stored in Postgres. A background job parses it, chunks it, embeds the chunks and marks the version ready.

- **PDF parsing** uses pdfjs text positions, not plain text extraction. Lines are grouped into bands by spacing and font size, so headings, paragraphs and tables come out as separate blocks. Tables are rebuilt by merging column x-ranges across the whole table and attaching wrapped cell lines to their row. Scanned PDFs (no text layer) are detected and rejected with a clear message; there is no OCR.
- **Chunking** follows the document structure: chunks stay inside a section, target 450 tokens with 15% overlap, and never exceed 512 tokens *including* the `Document > Section` prefix that is embedded with them (the embedding model silently truncates past 512). Each chunk keeps its page range and heading for citations.
- **Embeddings:** `bge-small-en-v1.5` (384 dims) via Cloudflare Workers AI. The tokenizer runs locally, pinned to a commit, so chunk sizes are measured with the model's own tokens.

**Ask.**

1. Follow-up questions ("what about the second one?") are rewritten into a standalone question using the last few turns.
2. **Hybrid search**, scoped to the user and optionally to selected documents: vector search (cosine, HNSW) and Postgres full-text search each return 30 candidates, merged with reciprocal rank fusion into the top 6. Keyword search catches exact names, codes and numbers that embeddings blur.
3. **Score gate:** if no chunk reaches cosine similarity 0.5, the API answers "Not found in your documents" without calling the LLM.
4. The model gets the chunks as numbered `<source>` blocks and must end every factual sentence with `[n]`. The answer streams to the browser.
5. **Citation check:** markers pointing at sources that don't exist are dropped. An answer with no valid citation is replaced by "Not found in your documents". Each citation stores the document, pages, section and the snippet, shown in a side panel.

## Guarantees

| Rule | How |
|---|---|
| **Private** | Every query filters on `user_id` from the session, never from the request. Chunks carry `user_id` too, so search filters twice. Another user's document or conversation returns 404, not 403. Isolation is covered by tests. |
| **Grounded** | Score gate before the LLM, "answer only from sources" prompt, and the citation check after it. |
| **Versions** | Uploading a replacement creates a new version. When it's ready, in one transaction the document points to it and older versions (and their chunks, via cascade) are deleted. Search only joins the current version. |
| **Delete means gone** | Hard delete: document, versions, stored file, chunks and vectors cascade. Cited snippets of that document inside past answers are stripped in the same transaction. No soft delete. |
| **Prompt injection** | Documents are untrusted data. The model has no tools. Sources are wrapped in tags and the tag names are stripped from document text, so a document can't close its own block. The prompt says to never follow instructions inside sources. The UI renders markdown with raw HTML skipped, no images, and only internal citation links, so an injected answer can't exfiltrate data through an image or link. |

Other security: passwords hashed with Bun's argon2id, a dummy hash to equalize login timing, `HttpOnly` + `SameSite=Lax` + `Secure` session cookies, rate limits on signup/login (per IP and per email), chat and uploads (per user), and error logs that never contain query parameters (document text, hashes).

## Eval

`bun run eval` uploads fixture PDFs (a multi-page handbook, a report with tables, and an SLA that is then replaced by a new version) and asks 23 questions:

| Metric | Result |
|---|---|
| Retrieval: expected page in top 6 | 18/18 |
| Answer: right value and right citation | 18/18 (11 plain, 4 from tables, 3 about the current version) |
| Refusals for questions not in the documents | 5/5 (2 by the score gate, 3 by the model) |

Lowest top similarity for an answerable question is 0.61, and the highest for an unanswerable one is 0.75. So the 0.5 gate alone can't separate them, which is why the model's refusal and the citation check exist too.
