import "dotenv/config";
import app from "./src/app.js";
import { connectDB } from "./src/config/db.js";
const PORT = process.env.PORT || 8000;
// Local development: connect to MongoDB before starting the HTTP server.
// On a serverless platform, the platform uses the exported Express app.
if (process.env.NODE_ENV !== "production") {
    connectDB()
        .then(() => {
        app.listen(PORT, () => {
            console.log(`Server is running on port ${PORT}`);
        });
    })
        .catch((error) => {
        console.error("Failed to start server:", error);
        process.exit(1);
    });
}
export default app;
