import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull().unique(),
    passwordHash: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [check("users_email_lowercase", sql`${t.email} = lower(${t.email})`)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.userId)],
);

export const documents = pgTable(
  "documents",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text().notNull(),
    currentVersionId: uuid().references((): AnyPgColumn => documentVersions.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.userId, t.name)],
);

export const versionStatus = pgEnum("version_status", ["processing", "ready", "failed"]);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: uuid().primaryKey().defaultRandom(),
    documentId: uuid()
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    versionNo: integer().notNull(),
    mime: text().notNull(),
    size: integer().notNull(),
    file: bytea().notNull(),
    status: versionStatus().notNull().default("processing"),
    error: text(),
    summary: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex().on(t.documentId, t.versionNo),
    uniqueIndex("document_versions_one_processing").on(t.documentId).where(sql`${t.status} = 'processing'`),
  ],
);

export const chunks = pgTable(
  "chunks",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    versionId: uuid()
      .notNull()
      .references(() => documentVersions.id, { onDelete: "cascade" }),
    ord: integer().notNull(),
    pageStart: integer(),
    pageEnd: integer(),
    heading: text(),
    text: text().notNull(),
    embedding: vector({ dimensions: 384 }).notNull(),
    tsv: tsvector().generatedAlwaysAs(
      (): ReturnType<typeof sql> => sql`to_tsvector('english', coalesce(${chunks.heading}, '') || ' ' || ${chunks.text})`,
    ),
  },
  (t) => [
    uniqueIndex().on(t.versionId, t.ord),
    index().on(t.userId),
    index().using("hnsw", t.embedding.op("vector_cosine_ops")),
    index().using("gin", t.tsv),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.createdAt)],
);

export type Citation =
  | {
      n: number;
      documentId: string;
      name: string;
      pageStart: number | null;
      pageEnd: number | null;
      heading: string | null;
      text: string;
    }
  | { n: number; removed: true };

export const messageRole = pgEnum("message_role", ["user", "assistant"]);

export const messages = pgTable(
  "messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: messageRole().notNull(),
    content: text().notNull(),
    citations: jsonb().$type<Citation[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.conversationId, t.createdAt), index().using("gin", t.citations.op("jsonb_path_ops"))],
);
