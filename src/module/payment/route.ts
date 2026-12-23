import express from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import {
  createCheckoutSession,
  getMyPayments,
  getPayment,
  stripeWebhook,
} from "./controller.js";

const paymentRouter = express.Router();
const paymentWebhookRouter = express.Router();

paymentRouter.post(
  "/payments/create-checkout-session",
  verifyToken,
  createCheckoutSession
);
paymentRouter.get("/payments/my-payments", verifyToken, getMyPayments);
paymentRouter.get("/payments/:id", verifyToken, getPayment);

paymentWebhookRouter.post(
  "/payments/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  stripeWebhook
);

export default paymentRouter;
export { paymentWebhookRouter };
