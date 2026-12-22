import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { connectDB } from "../config/db.js";

export async function databaseMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await connectDB();
    next();
  } catch (error: unknown) {
    console.error("MongoDB connection error:", error);

    res.status(500).json({
      message: "Database connection failed",
    });
  }
}