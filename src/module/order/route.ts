import express from "express";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  cancelOrder,
  createOrder,
  getAdminOrder,
  getAdminOrders,
  getBuyerOrder,
  getMyOrders,
  getSellerOrders,
  updateSellerOrderStatus,
} from "./controller.js";

const router = express.Router();

router.post("/orders", verifyToken, createOrder);
router.get("/orders/my-orders", verifyToken, getMyOrders);
router.get("/orders/:id", verifyToken, getBuyerOrder);
router.patch("/orders/:id/cancel", verifyToken, cancelOrder);

router.get("/seller/orders", verifyToken, verifySeller, getSellerOrders);
router.patch(
  "/seller/orders/:id/status",
  verifyToken,
  verifySeller,
  updateSellerOrderStatus
);

router.get("/admin/orders", verifyToken, verifyAdmin, getAdminOrders);
router.get("/admin/orders/:id", verifyToken, verifyAdmin, getAdminOrder);

export default router;
