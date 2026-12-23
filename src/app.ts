import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./config/auth.js";
import { databaseMiddleware } from "./middleware/databaseMiddleware.js";
import categoryRoutes from "./module/category/route.js";
import orderRoutes from "./module/order/route.js";
import paymentRoutes, {
  paymentWebhookRouter,
} from "./module/payment/route.js";
import productRoutes, {
  adminProductRouter,
} from "./module/product/route.js";
import sellerApplicationRoutes from "./module/sellerApplication/route.js";

const app = express();

const clientOrigin = new URL(process.env.CLIENT_URL!).origin;

app.use(
  cors({
    origin: clientOrigin,
    credentials: true,
  })
);
app.use(databaseMiddleware);

app.all("/api/auth/*splat", toNodeHandler(auth));
app.use(paymentWebhookRouter);
app.use(express.json());
app.use(sellerApplicationRoutes);
app.use(categoryRoutes);
app.use(orderRoutes);
app.use(paymentRoutes);
app.use(adminProductRouter);

app.get("/", (req, res) => {
  res.send("Hello World from PH.. Modular Server");
});

app.use("/products", productRoutes);

export default app;
