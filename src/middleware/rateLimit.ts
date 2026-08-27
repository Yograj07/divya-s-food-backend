import type { Request } from "express";
import {
  ipKeyGenerator,
  rateLimit,
} from "express-rate-limit";

// ==========================================
// CLIENT IP
// ==========================================
//
// Express normally provides req.ip.
//
// We first use req.ip because it respects the
// application's trust-proxy configuration.
//
// socket.remoteAddress is only a fallback for
// unusual requests where Express has no IP.
//
// We intentionally do NOT read
// x-forwarded-for directly.
//

const getClientIp = (req: Request): string => {
  if (typeof req.ip === "string" && req.ip.length > 0) {
    return req.ip;
  }

  const remoteAddress = req.socket?.remoteAddress;

  if (
    typeof remoteAddress === "string" &&
    remoteAddress.length > 0
  ) {
    return remoteAddress;
  }

  // This should be extremely unusual.
  //
  // Returning a request-specific key prevents
  // unrelated requests from sharing one bucket.
  return `request-${Date.now()}-${Math.random()}`;
};

// ==========================================
// RATE-LIMIT KEY
// ==========================================
//
// ipKeyGenerator() is important because it
// normalizes IPv4/IPv6 addresses correctly.
//

const getClientRateLimitKey = (
  req: Request,
): string => {
  const ip = getClientIp(req);

  if (ip.startsWith("request-")) {
    return ip;
  }

  return ipKeyGenerator(ip, 56);
};

// ==========================================
// GENERAL PUBLIC API
// ==========================================

export const publicApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 120,

  keyGenerator: getClientRateLimitKey,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many requests. Please try again later.",
  },
});

// ==========================================
// ORDER CREATION
// ==========================================
//
// Order creation can:
// - create database records
// - reserve inventory
// - create payment state
//
// Keep this significantly tighter than the
// general public API.
//

export const orderCreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 20,

  keyGenerator: getClientRateLimitKey,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many order requests. Please wait before trying again.",
  },
});

// ==========================================
// ORDER TRACKING
// ==========================================
//
// Tracking is public and accepts identifying
// information, so it gets its own limiter.
//

export const orderTrackingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 30,

  keyGenerator: getClientRateLimitKey,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many tracking requests. Please wait before trying again.",
  },
});

// ==========================================
// PAYMENT OPERATIONS
// ==========================================
//
// Applies only to payment creation/verification.
//
// Do NOT apply this to the Razorpay webhook.
//

export const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 30,

  keyGenerator: getClientRateLimitKey,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many payment requests. Please wait before trying again.",
  },
});

// ==========================================
// ADMIN API
// ==========================================
//
// Authentication and authorization are still
// handled separately by requireAdmin.
//
// This limiter is an additional protection layer.
//

export const adminApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 120,

  keyGenerator: getClientRateLimitKey,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many admin requests. Please try again later.",
  },
});

export const shipmentWebhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  keyGenerator: getClientRateLimitKey,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many webhook requests. Please try again later.",
  },
});
