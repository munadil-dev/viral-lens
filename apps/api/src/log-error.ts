import { DrizzleQueryError } from "drizzle-orm";

export function logError(error: unknown) {
  console.error(error instanceof DrizzleQueryError ? (error.cause ?? "Database query failed") : error);
}
