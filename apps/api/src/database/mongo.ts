import { MongoClient, type Db } from "mongodb";
import { env } from "../config/env.js";

let dbPromise: Promise<Db> | null = null;

/** Shared connection. A failed attempt isn't kept, so the next request tries again. */
export function getMongoDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = connect().catch((error: unknown) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

async function connect(): Promise<Db> {
  const client = new MongoClient(env.MONGODB_URI);
  try {
    await client.connect();
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
  return client.db(env.MONGODB_DB_NAME);
}
