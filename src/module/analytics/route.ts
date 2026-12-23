import express from "express";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  adminOverview,
  adminProducts,
  adminSales,
  adminUsers,
  sellerOverview,
  sellerProducts,
  sellerSales,
} from "./controller.js";

const router = express.Router();

router.get(
  "/admin/analytics/overview",
  verifyToken,
  verifyAdmin,
  adminOverview
);
router.get("/admin/analytics/sales", verifyToken, verifyAdmin, adminSales);
router.get("/admin/analytics/users", verifyToken, verifyAdmin, adminUsers);
router.get("/admin/analytics/products", verifyToken, verifyAdmin, adminProducts);

router.get(
  "/seller/analytics/overview",
  verifyToken,
  verifySeller,
  sellerOverview
);
router.get(
  "/seller/analytics/sales",
  verifyToken,
  verifySeller,
  sellerSales
);
router.get(
  "/seller/analytics/products",
  verifyToken,
  verifySeller,
  sellerProducts
);

export default router;
