import { connectDB } from "../config/db.js";
export async function databaseMiddleware(req, res, next) {
    try {
        await connectDB();
        next();
    }
    catch (error) {
        console.error("MongoDB connection error:", error instanceof Error ? error.message : "Unknown database error");
        res.status(500).json({
            message: "Service temporarily unavailable",
        });
    }
}
