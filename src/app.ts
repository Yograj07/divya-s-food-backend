import { clerkMiddleware } from "@clerk/express";
import cors from "cors";
import express from "express";
import helmet from "helmet";

import {
  publicApiLimiter,
  adminApiLimiter,
} from "./middleware/rateLimit.js";

import { checkDatabaseConnection } from "./config/databaseHealth.js";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";

import productRoutes from "./routes/productRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import adminOrderRoutes from "./routes/adminOrderRoutes.js";
import adminRefundRoutes from "./routes/adminRefundRoutes.js";

import shipmentWebhookRoutes from "./routes/shipmentWebhookRoutes.js";

const app = express();

// ==========================================
// PROXY
// ==========================================
//
// Required when deployed behind a trusted
// reverse proxy/load balancer so Express can
// determine the real client IP.
//

if (env.nodeEnv === "production") {
  app.set("trust proxy", 1);
}

// ==========================================
// SECURITY HEADERS
// ==========================================

app.use(
  helmet({
    contentSecurityPolicy: false,
  }) as unknown as express.RequestHandler,
);

app.use(
  cors({
    origin: (requestOrigin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, server-to-server, curl)
      if (!requestOrigin) {
        return callback(null, true);
      }

      const normalized = requestOrigin.replace(/\/+$/, "");
      if (env.allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }

      // Reject unallowed origins without sending Access-Control-Allow-Origin
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    optionsSuccessStatus: 204,
  }),
);



// ==========================================
// RAZORPAY WEBHOOK
// ==========================================
//
// MUST remain before express.json() because
// Razorpay signature verification requires
// the raw request body.
//

app.use(
  "/api/payments/webhook",
  express.raw({
    type: "application/json",
    limit: "1mb",
  }),
);

// ==========================================
// JSON BODY LIMIT
// ==========================================

app.use(
  express.json({
    limit: "100kb",
  }),
);

// ==========================================
// CLERK
// ==========================================

app.use(clerkMiddleware());

// ==========================================
// HEALTH
// ==========================================

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Divya's Food API is running.",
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

// ==========================================
// PUBLIC API
// ==========================================

app.use(
  "/api/products",
  publicApiLimiter,
  productRoutes,
);

app.use(
  "/api/orders",
  publicApiLimiter,
  orderRoutes,
);

// ==========================================
// PAYMENTS
// ==========================================

app.use(
  "/api/payments",
  paymentRoutes,
);

// ==========================================
// ADMIN API
// ==========================================

app.use(
  "/api/admin",
  adminApiLimiter,
  adminRoutes,
);

app.use(
  "/api/admin/orders",
  adminApiLimiter,
  adminOrderRoutes,
);

app.use(
  "/api/admin",
  adminApiLimiter,
  adminRefundRoutes,
);


app.use(
  "/api/webhooks",
  shipmentWebhookRoutes,
);

// ==========================================
// ERROR HANDLER
// ==========================================

app.use(errorHandler);

export default app;