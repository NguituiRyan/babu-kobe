import { config } from "../config.ts";
import { JsonFileStore } from "./json.ts";
import { PostgresStore } from "./postgres.ts";
import type { Store } from "./types.ts";

/** Postgres when DATABASE_URL is set, otherwise a JSON file under data/. */
export async function openStore(): Promise<Store> {
  if (config.storage.databaseUrl) return PostgresStore.open(config.storage.databaseUrl);
  return JsonFileStore.open(config.storage.dataFile);
}

export type { Store } from "./types.ts";
