import { z } from "zod";

// ==========================================
// CREATE RAZORPAY PAYMENT
// ==========================================

export const createPaymentSchema =
  z.object({
    orderId: z
      .string()
      .uuid("Invalid order ID."),
  });

export type CreatePaymentInput =
  z.infer<typeof createPaymentSchema>;

// ==========================================
// VERIFY RAZORPAY PAYMENT
// ==========================================

export const verifyPaymentSchema =
  z.object({
    razorpayOrderId: z
      .string()
      .min(
        1,
        "Razorpay order ID is required.",
      ),

    razorpayPaymentId: z
      .string()
      .min(
        1,
        "Razorpay payment ID is required.",
      ),

    razorpaySignature: z
      .string()
      .min(
        1,
        "Razorpay signature is required.",
      ),
  });

export type VerifyPaymentInput =
  z.infer<typeof verifyPaymentSchema>;