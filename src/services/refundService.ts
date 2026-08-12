import { razorpay } from "../config/razorpay.js";

import {
  createRefund,
  findRefundableOrder,
  markRefundFailed,
  markRefundInitiated,
} from "../repositories/refundRepository.js";

import { AppError } from "../utils/AppError.js";
import { toMinorUnits } from "../utils/money.js";

interface CancelOrderInput {
  orderId: string;
  reason?: string;
}

export const cancelOrderAndRefund = async ({
  orderId,
  reason,
}: CancelOrderInput) => {
  const order = await findRefundableOrder(orderId);

  if (!order) {
    throw new AppError("Order not found.", 404);
  }

  // ------------------------------------------
  // 1. Validate order status
  // ------------------------------------------

  const cancellableStatuses = [
    "ORDER_RECEIVED",
    "PAYMENT_CONFIRMED",
    "PACKED",
  ] as const;

  if (
    !cancellableStatuses.includes(
      order.status as (typeof cancellableStatuses)[number],
    )
  ) {
    throw new AppError(
      `Order cannot be cancelled from ${order.status} status.`,
      400,
    );
  }

  // ------------------------------------------
  // 2. Validate payment
  // ------------------------------------------

  if (!order.payment) {
    throw new AppError("Payment record not found.", 400);
  }

  if (order.payment.status !== "PAID") {
    throw new AppError("Only paid orders can be cancelled and refunded.", 400);
  }

  if (!order.payment.razorpayPaymentId) {
    throw new AppError("Razorpay payment ID is missing.", 400);
  }

  // ------------------------------------------
  // 3. Prevent duplicate refunds
  // ------------------------------------------

  const existingRefund = order.refunds[0];

  if (existingRefund) {
    if (existingRefund.status === "PENDING") {
      throw new AppError(
        "A refund is already in progress for this order.",
        409,
      );
    }

    if (existingRefund.status === "PROCESSED") {
      throw new AppError("This order has already been refunded.", 409);
    }

    if (existingRefund.status === "FAILED") {
      throw new AppError(
        "A previous refund attempt failed. Manual review is required before retrying.",
        409,
      );
    }
  }

  // ------------------------------------------
  // 4. Determine refund amount
  // ------------------------------------------

  const amount = toMinorUnits(order.payment.amount.toString());

  // ------------------------------------------
  // 5. Create local refund record
  // ------------------------------------------

  const refund = await createRefund({
    orderId: order.id,
    paymentId: order.payment.id,
    amount: Number(order.payment.amount),
    currency: order.payment.currency,
    reason,
  });

  // ------------------------------------------
  // 6. Create Razorpay refund
  // ------------------------------------------

  let razorpayRefund;

  try {
    razorpayRefund = await razorpay.payments.refund(
      order.payment.razorpayPaymentId,
      {
        amount,

        receipt: order.orderNumber,

        notes: reason
          ? {
              reason,
            }
          : undefined,
      },
    );
  } catch (error) {
    console.error("Razorpay refund failed:", error);

    try {
      await markRefundFailed({
        refundId: refund.id,
      });
    } catch (dbError) {
      console.error("Failed to mark refund as FAILED:", dbError);
    }

    throw new AppError("Unable to initiate refund.", 502);
  }

  // ------------------------------------------
  // 7. Validate Razorpay response
  // ------------------------------------------

  if (!razorpayRefund.id) {
    console.error(
      "Razorpay refund response did not contain an ID.",
      razorpayRefund,
    );

    try {
      await markRefundFailed({
        refundId: refund.id,
      });
    } catch (dbError) {
      console.error("Failed to mark refund as FAILED:", dbError);
    }

    throw new AppError("Invalid refund response from payment provider.", 502);
  }

  // ------------------------------------------
  // 8. Persist successful refund initiation
  // ------------------------------------------

  try {
    const result = await markRefundInitiated({
      refundId: refund.id,

      razorpayRefundId: razorpayRefund.id,
    });

    return {
      refund: result.refund,
      order: result.order,
      razorpayRefund,
    };
  } catch (error) {
    /*
     * IMPORTANT:
     *
     * Razorpay already accepted the refund.
     * We MUST NOT mark our refund as FAILED.
     *
     * The refund ID is available in the error logs
     * and must be reconciled/retried at the database
     * layer before another refund attempt is allowed.
     */
    console.error(
      "CRITICAL: Razorpay refund succeeded but local persistence failed.",
      {
        refundId: refund.id,
        razorpayRefundId: razorpayRefund.id,
        orderId: order.id,
      },
      error,
    );

    throw new AppError(
      "Refund was initiated but could not be fully recorded. Manual reconciliation is required.",
      503,
    );
  }
};
