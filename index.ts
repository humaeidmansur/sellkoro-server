import "dotenv/config";
import app from "./src/app.js";
import { closeDB, connectDB } from "./src/config/db.js";

const PORT = Number(process.env.PORT) || 8000;
let shuttingDown = false;

async function startServer(): Promise<void> {
  try {
    await connectDB();
  } catch (error: unknown) {
    console.error(
      "Failed to connect to MongoDB; HTTP server was not started:",
      error instanceof Error ? error.message : "Unknown database error"
    );
    process.exitCode = 1;
    return;
  }

  const server = app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });

  server.on("error", (error: Error) => {
    console.error("HTTP server failed:", error.message);
    process.exitCode = 1;
    void closeDB().catch((closeError: unknown) => {
      console.error(
        "Failed to close MongoDB after HTTP server error:",
        closeError instanceof Error ? closeError.message : "Unknown error"
      );
    });
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`Received ${signal}; shutting down gracefully`);
    server.close((serverError?: Error) => {
      if (serverError) {
        console.error("Failed to close HTTP server:", serverError.message);
        process.exitCode = 1;
      }

      void closeDB()
        .then(() => {
          console.log("MongoDB connection closed");
        })
        .catch((error: unknown) => {
          console.error(
            "Failed to close MongoDB connection:",
            error instanceof Error ? error.message : "Unknown error"
          );
          process.exitCode = 1;
        });
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void startServer();

export default app;
