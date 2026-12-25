import express from "express";
import { verifySeller } from "../../middleware/verifySeller.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  removeProductImage,
  removeProfileImage,
  uploadProductImages,
  uploadProfileImage,
} from "./controller.js";
import { imageUpload } from "./middleware.js";

const router = express.Router();

router.post(
  "/uploads/profile",
  verifyToken,
  imageUpload(3 * 1024 * 1024, "image"),
  uploadProfileImage
);
router.delete("/uploads/profile", verifyToken, removeProfileImage);
router.post(
  "/products/:id/images",
  verifyToken,
  verifySeller,
  imageUpload(5 * 1024 * 1024, "images", true),
  uploadProductImages
);
router.delete("/products/:id/images", verifyToken, verifySeller, removeProductImage);

export default router;
