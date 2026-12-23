import express from "express";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  createCategory,
  deleteCategory,
  getPublicCategory,
  listAdminCategories,
  listPublicCategories,
  updateCategory,
  updateCategoryStatus,
} from "./controller.js";

const router = express.Router();

router.get("/categories", listPublicCategories);
router.get("/categories/:id", getPublicCategory);

router.get("/admin/categories", verifyToken, verifyAdmin, listAdminCategories);
router.post("/admin/categories", verifyToken, verifyAdmin, createCategory);
router.patch(
  "/admin/categories/:id",
  verifyToken,
  verifyAdmin,
  updateCategory
);
router.patch(
  "/admin/categories/:id/status",
  verifyToken,
  verifyAdmin,
  updateCategoryStatus
);
router.delete(
  "/admin/categories/:id",
  verifyToken,
  verifyAdmin,
  deleteCategory
);

export default router;
