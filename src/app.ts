import { clerkMiddleware } from "@clerk/express";
import cors from "cors";
import express from "express";

import { checkDatabaseConnection } from "./config/databaseHealth.js";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import productRoutes from "./routes/productRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import adminOrderRoutes from "./routes/adminOrderRoutes.js";
import adminRefundRoutes from "./routes/adminRefundRoutes.js";

const app = express();

app.use(
  cors({
    origin: env.frontendUrl,
    credentials: true,
  }),
);

app.use("/api/payments/webhook", express.raw({ type: "application/json" }));

app.use(express.json());
app.use(clerkMiddleware());

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Divya's Food API is running.",
    environment: env.nodeEnv,
  });
});

app.get("/api/health/database", async (_req, res) => {
  try {
    await checkDatabaseConnection();

    res.status(200).json({
      success: true,
      message: "Database connection is healthy.",
    });
  } catch (error) {
    console.error("Database health check failed:", error);

    res.status(503).json({
      success: false,
      message: "Database connection failed.",
    });
  }
});

app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/admin/orders", adminOrderRoutes);
app.use("/api/admin", adminRefundRoutes);

app.use(errorHandler);

export default app;
