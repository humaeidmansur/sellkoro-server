import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { chatWithShoppingAssistant } from "./controller.js";

const router = express.Router();

router.post("/ai/chat", verifyToken, chatWithShoppingAssistant);

export default router;
