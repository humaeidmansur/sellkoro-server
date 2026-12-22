import { MongoClient, type Db } from "mongodb";

const DATABASE_NAME = process.env.DB_NAME || "sellkoro";

let client: MongoClient | undefined;
let database: Db | undefined;
let connectionPromise: Promise<Db> | undefined;

export async function connectDB(): Promise<Db> {
  if (database) return database;

  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not configured");
  }

  if (!connectionPromise) {
    client = new MongoClient(process.env.MONGODB_URI);

    connectionPromise = client
      .connect()
      .then(() => {
        database = client!.db(DATABASE_NAME);

        console.log("Successfully connected to MongoDB");

        return database;
      })
      .catch((error: unknown) => {
        client = undefined;
        connectionPromise = undefined;
        throw error;
      });
  }

  return connectionPromise;
}

export function getDB(): Db {
  if (!database) {
    throw new Error("Database is not connected");
  }

  return database;
}

export async function closeDB(): Promise<void> {
  const currentClient = client;
  client = undefined;
  database = undefined;
  connectionPromise = undefined;

  if (currentClient) {
    await currentClient.close();
  }
}
