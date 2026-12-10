export const mimeByExtension = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
  ".md": "text/markdown",
} as const;

type Extension = keyof typeof mimeByExtension;

const utf8 = new TextDecoder("utf-8", { fatal: true });

function isUtf8Text(file: Buffer) {
  if (file.includes(0)) return false;

  try {
    utf8.decode(file);

    return true;
  } catch {
    return false;
  }
}

const matchesContent: Record<Extension, (file: Buffer) => boolean> = {
  ".pdf": (file) => file.subarray(0, 5).toString("latin1") === "%PDF-",
  ".docx": (file) => file.subarray(0, 4).equals(Buffer.from("PK\x03\x04")) && file.includes("word/document.xml"),
  ".txt": isUtf8Text,
  ".md": isUtf8Text,
};

export function detectMime(name: string, file: Buffer) {
  const extension = name.slice(name.lastIndexOf(".")).toLowerCase();

  if (!Object.hasOwn(mimeByExtension, extension)) return undefined;

  return matchesContent[extension as Extension](file) ? mimeByExtension[extension as Extension] : undefined;
}
