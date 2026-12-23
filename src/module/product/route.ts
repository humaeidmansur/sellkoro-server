import express from "express";
import {
  createProduct,
  approveProduct,
  getAllProducts,
  getAdminProduct,
  getAdminProducts,
  getFeaturedProducts,
  getProductById,
  rejectProduct,
  searchProducts,
  updateProduct,
  deleteProduct,
  getMyListings,
} from "./controller.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifySeller } from "../../middleware/verifySeller.js";

const router = express.Router();
const adminRouter = express.Router();

router.post("/", verifyToken, verifySeller, createProduct);
router.get("/seller/mine", verifyToken, verifySeller, getMyListings);
router.get("/featured", getFeaturedProducts);
router.get("/search", searchProducts);
router.get("/", getAllProducts);
router.get("/:id", getProductById);
router.put("/:id", verifyToken, verifySeller, updateProduct);
router.delete("/:id", verifyToken, verifySeller, deleteProduct);

adminRouter.get("/admin/products", verifyToken, verifyAdmin, getAdminProducts);
adminRouter.get(
  "/admin/products/:id",
  verifyToken,
  verifyAdmin,
  getAdminProduct
);
adminRouter.patch(
  "/admin/products/:id/approve",
  verifyToken,
  verifyAdmin,
  approveProduct
);
adminRouter.patch(
  "/admin/products/:id/reject",
  verifyToken,
  verifyAdmin,
  rejectProduct
);

export default router;
export { adminRouter as adminProductRouter };
