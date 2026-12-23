import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./config/auth.js";
import { databaseMiddleware } from "./middleware/databaseMiddleware.js";
import productRoutes from "./module/product/route.js";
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
app.use(express.json());
app.use(sellerApplicationRoutes);

app.get("/", (req, res) => {
  res.send("Hello World from PH.. Modular Server");
});

app.use("/products", productRoutes);

export default app;
