import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyOfficialId } from "./official-id.js";

// This route is registered before the global express.json() middleware, so
// the JSON body parser is attached here to make req.body available to the
// handler. Without it, a JSON POST is rejected with
// "Official ID is required".
const router = express.Router();
router.post("/api/auth/verify-official-id", express.json(), verifyToken, verifyOfficialId);

export default router;
