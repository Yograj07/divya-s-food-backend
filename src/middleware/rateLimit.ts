import { rateLimit } from "express-rate-limit";

// ==========================================
// GENERAL PUBLIC API
// ==========================================

export const publicApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,

  standardHeaders: "draft-8",
  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many requests. Please try again later.",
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
// Do NOT apply this to the Razorpay webhook.
//

export const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,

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

  standardHeaders: "draft-8",
  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many admin requests. Please try again later.",
  },
});