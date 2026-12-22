import express from "express";
import cors from "cors";
import productRoutes from "./module/product/route.js";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Hello World from PH.. Modular Server");
});

app.use("/products", productRoutes);

export default app;