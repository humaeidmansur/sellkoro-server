import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { chatWithShoppingAssistant } from "./controller.js";
import { translateTexts } from "./translate.js";

const router = express.Router();

router.post("/ai/chat", verifyToken, chatWithShoppingAssistant);
router.post("/api/ai/translate", express.json(), translateTexts);

export default router;
