import express from "express";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  createReview,
  deleteReview,
  getAdminReviews,
  getMyReviews,
  getProductReviews,
  updateReview,
  updateReviewStatus,
} from "./controller.js";

const router = express.Router();

router.post("/reviews", verifyToken, createReview);
router.get("/reviews/product/:productId", getProductReviews);
router.get("/reviews/my-reviews", verifyToken, getMyReviews);
router.patch("/reviews/:id", verifyToken, updateReview);
router.delete("/reviews/:id", verifyToken, deleteReview);
router.get("/admin/reviews", verifyToken, verifyAdmin, getAdminReviews);
router.patch(
  "/admin/reviews/:id/status",
  verifyToken,
  verifyAdmin,
  updateReviewStatus
);

export default router;
