import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./config/auth.js";
import { getDB } from "./config/db.js";
import { databaseMiddleware } from "./middleware/databaseMiddleware.js";
import { verifyToken } from "./middleware/verifyToken.js";
import { verifyOfficialId } from "./module/auth/official-id.js";
import aiRoutes from "./module/ai/route.js";
import analyticsRoutes from "./module/analytics/route.js";
import categoryRoutes from "./module/category/route.js";
import orderRoutes from "./module/order/route.js";
import paymentRoutes, {
  paymentWebhookRouter,
} from "./module/payment/route.js";
import reviewRoutes from "./module/review/route.js";
import productRoutes, {
  adminProductRouter,
} from "./module/product/route.js";
import sellerApplicationRoutes from "./module/sellerApplication/route.js";
import uploadRoutes from "./module/upload/route.js";

const app = express();

const clientOrigin = new URL(process.env.CLIENT_URL!).origin;

app.use(
  cors({
    origin: clientOrigin,
    credentials: true,
  })
);
app.get("/health", async (_req, res) => {
  try {
    await getDB().command({ ping: 1 });
    res.status(200).json({
      success: true,
      data: { status: "ok", database: "connected" },
    });
  } catch {
    res.status(503).json({
      success: false,
      data: { status: "unavailable", database: "unavailable" },
    });
  }
});

// Login Test

app.use("/api/auth", (req, _res, next) => {
  console.log("[Auth IP diagnostic]", {
    forwardedFor: req.headers["x-forwarded-for"],
    realIp: req.headers["x-real-ip"],
    cfConnectingIp: req.headers["cf-connecting-ip"],
    remoteAddress: req.socket.remoteAddress,
  });

  next();
});





app.use(databaseMiddleware);

app.post("/api/auth/verify-official-id", verifyToken, verifyOfficialId);
app.all("/api/auth/*splat", toNodeHandler(auth));
app.use(paymentWebhookRouter);
app.use(express.json());
app.use(sellerApplicationRoutes);
app.use(categoryRoutes);
app.use(orderRoutes);
app.use(paymentRoutes);
app.use(reviewRoutes);
app.use(uploadRoutes);
app.use(analyticsRoutes);
app.use(aiRoutes);
app.use(adminProductRouter);

app.get("/", (req, res) => {
  res.send("Hello World from PH.. Modular Server");
});

app.use("/products", productRoutes);

export default app;
