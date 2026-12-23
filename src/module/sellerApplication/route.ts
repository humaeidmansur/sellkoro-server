import express from "express";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  approveSellerApplication,
  getMySellerApplication,
  getPendingSellerApplications,
  getSellerApplicationDetails,
  rejectSellerApplication,
  submitSellerApplication,
} from "./controller.js";

const router = express.Router();

router.post("/seller-applications", verifyToken, submitSellerApplication);
router.get("/seller-applications/me", verifyToken, getMySellerApplication);

router.get(
  "/admin/seller-applications",
  verifyToken,
  verifyAdmin,
  getPendingSellerApplications
);
router.get(
  "/admin/seller-applications/:id",
  verifyToken,
  verifyAdmin,
  getSellerApplicationDetails
);
router.patch(
  "/admin/seller-applications/:id/approve",
  verifyToken,
  verifyAdmin,
  approveSellerApplication
);
router.patch(
  "/admin/seller-applications/:id/reject",
  verifyToken,
  verifyAdmin,
  rejectSellerApplication
);

export default router;
