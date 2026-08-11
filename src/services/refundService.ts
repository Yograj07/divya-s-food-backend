import { razorpay } from "../config/razorpay.js";

import { AppError } from "../utils/AppError.js";

interface CreateRazorpayRefundInput {
  razorpayPaymentId: string;
  amount: number;
  receipt: string;
  reason?: string;
  idempotencyKey: string;
}

export const createRazorpayRefund = async ({
  razorpayPaymentId,
  amount,
  receipt,
  reason,
  idempotencyKey,
}: CreateRazorpayRefundInput) => {
  if (!razorpayPaymentId) {
    throw new AppError("Razorpay payment ID is missing.", 400);
  }

  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppError("Invalid refund amount.", 400);
  }

  if (idempotencyKey.length < 10) {
    throw new AppError("Invalid refund idempotency key.", 400);
  }

  try {
    const refund = await razorpay.payments.refund(razorpayPaymentId, {
      amount,
      receipt,
      notes: reason
        ? {
            reason,
          }
        : undefined,
    });

    return refund;
  } catch (error) {
    console.error("Razorpay refund failed:", error);

    throw new AppError("Unable to initiate Razorpay refund.", 502);
  }
};
