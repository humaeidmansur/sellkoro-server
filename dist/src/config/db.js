import { MongoClient } from "mongodb";
const DATABASE_NAME = process.env.DB_NAME || "sellkoro";
let client;
let database;
let connectionPromise;
function getMongoClient() {
    if (!process.env.MONGODB_URI) {
        throw new Error("MONGODB_URI is not configured");
    }
    if (!client) {
        client = new MongoClient(process.env.MONGODB_URI);
    }
    return client;
}
export async function connectDB() {
    if (database)
        return database;
    if (!connectionPromise) {
        const mongoClient = getMongoClient();
        connectionPromise = mongoClient
            .connect()
            .then(() => {
            database = mongoClient.db(DATABASE_NAME);
            console.log("Successfully connected to MongoDB");
            return database;
        })
            .catch((error) => {
            client = undefined;
            connectionPromise = undefined;
            throw error;
        });
    }
    return connectionPromise;
}
export function getDB() {
    return database ?? getMongoClient().db(DATABASE_NAME);
}
export async function closeDB() {
    const currentClient = client;
    client = undefined;
    database = undefined;
    connectionPromise = undefined;
    if (currentClient) {
        await currentClient.close();
    }
}
