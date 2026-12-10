import { describe, expect, test } from "bun:test";

import { startTestServer } from "../test-server";
import { MAX_UPLOAD_BYTES } from "./documents.routes";

const base = await startTestServer();

const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

async function signup() {
  const res = await fetch(`${base}/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: `docs-${crypto.randomUUID()}@example.com`, password: "correct-horse-battery" }),
  });

  return res.headers.get("set-cookie")!.split(";")[0]!;
}

function upload(cookie: string, name: string, content: Buffer | string) {
  const form = new FormData();

  form.append("file", new Blob([typeof content === "string" ? content : new Uint8Array(content)]), name);

  return fetch(`${base}/documents`, { method: "POST", headers: { cookie }, body: form });
}

function download(cookie: string, id: string) {
  return fetch(`${base}/documents/${id}/file`, { headers: { cookie } });
}

describe("documents", async () => {
  const owner = await signup();
  const stranger = await signup();

  test("a PDF upload is accepted as processing", async () => {
    const res = await upload(owner, "report.pdf", pdf);
    const { document } = await res.json();

    expect(res.status).toBe(202);
    expect(document).toMatchObject({ name: "report.pdf", status: "processing" });
  });

  test("the owner downloads the same bytes as an attachment", async () => {
    const { document } = await (await upload(owner, "C:\\Users\\me\\résumé.md", "# Hi\n")).json();
    const res = await download(owner, document.id);

    expect(document.name).toBe("résumé.md");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toStartWith("attachment;");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-type")).toStartWith("text/markdown");
    expect(await res.text()).toBe("# Hi\n");
  });

  test("another user's file is a 404, same as a missing one", async () => {
    const { document } = await (await upload(owner, "private.txt", "secret")).json();

    expect((await download(stranger, document.id)).status).toBe(404);
    expect((await download(owner, crypto.randomUUID())).status).toBe(404);
    expect((await download(owner, "not-a-uuid")).status).toBe(404);
  });

  test("unsupported types are rejected", async () => {
    expect((await upload(owner, "image.png", "\x89PNG\r\n")).status).toBe(400);
    expect((await upload(owner, "noextension", "plain text")).status).toBe(400);
  });

  test("content must match the extension", async () => {
    expect((await upload(owner, "fake.pdf", "just text")).status).toBe(400);
    expect((await upload(owner, "fake.docx", pdf)).status).toBe(400);
    expect((await upload(owner, "binary.txt", Buffer.from([0x68, 0x00, 0x69]))).status).toBe(400);
    expect((await upload(owner, "latin1.txt", Buffer.from([0xe9, 0x74, 0xe9]))).status).toBe(400);
  });

  test("a file over 20MB is a 413", async () => {
    expect((await upload(owner, "big.txt", Buffer.alloc(MAX_UPLOAD_BYTES + 1, "a"))).status).toBe(413);
  });

  test("the same name twice is a 409 until versions exist", async () => {
    expect((await upload(owner, "twice.txt", "one")).status).toBe(202);
    expect((await upload(owner, "twice.txt", "two")).status).toBe(409);
  });

  test("uploading needs a session", async () => {
    expect((await upload("", "report.pdf", pdf)).status).toBe(401);
  });
});
