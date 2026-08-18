import { razorpay } from "../config/razorpay.js";

import {
  createRefund,
  findRefundableOrder,
  findRefundForReconciliation,
  markRefundFailedByRazorpayId,
  markRefundInitiated,
  markRefundProcessedByRazorpayId,
} from "../repositories/refundRepository.js";

import { AppError } from "../utils/AppError.js";
import { toMinorUnits } from "../utils/money.js";

interface CancelOrderInput {
  orderId: string;
  reason?: string;
}

// ==========================================
// RAZORPAY REFUND RESPONSE
// ==========================================

interface RazorpayRefundResponse {
  id: string;
  status: "pending" | "processed" | "failed";
}

// ==========================================
// FETCH EXISTING RAZORPAY REFUND
// ==========================================
//
// IMPORTANT:
// This function ONLY fetches an existing refund.
// It NEVER creates a new refund.
//

const fetchRazorpayRefund = async (
  refundId: string,
  paymentId: string,
): Promise<RazorpayRefundResponse> => {
  return new Promise<RazorpayRefundResponse>((resolve, reject) => {
    razorpay.refunds.fetch(
      refundId,
      {
        payment_id: paymentId,
      },
      (error, data) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(data as unknown as RazorpayRefundResponse);
      },
    );
  });
};

// ==========================================
// CANCEL ORDER + CREATE RAZORPAY REFUND
// ==========================================

export const cancelOrderAndRefund = async ({
  orderId,
  reason,
}: CancelOrderInput) => {
  const order = await findRefundableOrder(orderId);

  if (!order) {
    throw new AppError("Order not found.", 404);
  }

  // ==========================================
  // 1. VALIDATE ORDER STATUS
  // ==========================================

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

  // ==========================================
  // 2. VALIDATE PAYMENT
  // ==========================================

  if (!order.payment) {
    throw new AppError("Payment record not found.", 400);
  }

  if (order.payment.status !== "PAID") {
    throw new AppError("Only paid orders can be cancelled and refunded.", 400);
  }

  if (!order.payment.razorpayPaymentId) {
    throw new AppError("Razorpay payment ID is missing.", 400);
  }

  // ==========================================
  // 3. PREVENT DUPLICATE REFUNDS
  // ==========================================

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

  // ==========================================
  // 4. DETERMINE REFUND AMOUNT
  // ==========================================

  const amount = toMinorUnits(order.payment.amount.toString());

  // ==========================================
  // 5. CREATE LOCAL REFUND RECORD
  // ==========================================

  const refundResult = await createRefund({
    orderId: order.id,
    paymentId: order.payment.id,
    amount: Number(order.payment.amount),
    currency: order.payment.currency,
    reason,
  });

  // ==========================================
  // ANOTHER REQUEST WON THE RACE
  // ==========================================

  if (!refundResult.created) {
    const existingRefund = refundResult.refund;

    if (existingRefund.status === "PENDING") {
      throw new AppError(
        "A refund is already in progress for this order.",
        409,
      );
    }

    if (existingRefund.status === "PROCESSED") {
      throw new AppError("This order has already been refunded.", 409);
    }

    throw new AppError(
      "A previous refund attempt already exists for this order.",
      409,
    );
  }

  const refund = refundResult.refund;

  // ==========================================
  // 6. CREATE RAZORPAY REFUND
  // ==========================================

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
    console.error("Unable to determine Razorpay refund result:", error);

    /*
     * IMPORTANT:
     *
     * At this point we do NOT know whether Razorpay
     * rejected the refund or accepted it and the
     * response was lost.
     *
     * Therefore we MUST NOT mark the local refund
     * as FAILED.
     *
     * The refund remains PENDING and can be resolved
     * through reconciliation.
     */

    throw new AppError(
      "Unable to determine the refund status with the payment provider. The refund remains pending and requires reconciliation.",
      503,
    );
  }

  // ==========================================
  // 7. VALIDATE RAZORPAY RESPONSE
  // ==========================================

  if (!razorpayRefund.id) {
    console.error(
      "Razorpay refund response did not contain an ID.",
      razorpayRefund,
    );

    /*
     * We received a response but cannot establish
     * a provider refund ID.
     *
     * Do not incorrectly mark the refund FAILED.
     */

    throw new AppError(
      "Invalid refund response from payment provider. Manual reconciliation is required.",
      502,
    );
  }

  // ==========================================
  // 8. PERSIST REFUND INITIATION
  // ==========================================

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
     * Razorpay already accepted the refund.
     *
     * We MUST NOT mark the local refund FAILED.
     *
     * The provider refund ID is available and can
     * be reconciled later.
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

// ==========================================
// RECONCILE EXISTING REFUND
// ==========================================
//
// This function NEVER creates a refund.
//
// It only:
// 1. Finds the local refund.
// 2. Fetches the existing Razorpay refund.
// 3. Compares its status.
// 4. Synchronizes our database.
//

export const reconcileRefund = async (refundId: string) => {
  // ==========================================
  // 1. FIND LOCAL REFUND
  // ==========================================

  const refund = await findRefundForReconciliation(refundId);

  if (!refund) {
    throw new AppError("Refund not found.", 404);
  }

  // ==========================================
  // 2. ALREADY PROCESSED
  // ==========================================

  if (refund.status === "PROCESSED") {
    return {
      synchronized: false,
      alreadyProcessed: true,
      razorpayStatus: "processed" as const,
      refund,
    };
  }

  // ==========================================
  // 3. ALREADY FAILED
  // ==========================================

  if (refund.status === "FAILED") {
    return {
      synchronized: false,
      alreadyProcessed: true,
      razorpayStatus: "failed" as const,
      refund,
    };
  }

  // ==========================================
  // 4. VALIDATE RAZORPAY PAYMENT ID
  // ==========================================

  const razorpayPaymentId = refund.payment.razorpayPaymentId;

  if (!razorpayPaymentId) {
    throw new AppError("Razorpay payment ID is missing.", 400);
  }

  // ==========================================
  // 5. VALIDATE RAZORPAY REFUND ID
  // ==========================================

  const razorpayRefundId = refund.razorpayRefundId;

  if (!razorpayRefundId) {
    throw new AppError("Razorpay refund ID is missing.", 400);
  }

  // ==========================================
  // 6. FETCH EXISTING REFUND FROM RAZORPAY
  // ==========================================

  let razorpayRefund: RazorpayRefundResponse;

  try {
    razorpayRefund = await fetchRazorpayRefund(
      razorpayRefundId,
      razorpayPaymentId,
    );
  } catch (error) {
    console.error("Failed to fetch refund from Razorpay:", error);

    throw new AppError(
      "Unable to verify refund status with payment provider.",
      502,
    );
  }

  // ==========================================
  // 7. RAZORPAY REFUND PROCESSED
  // ==========================================

  if (razorpayRefund.status === "processed") {
    const result = await markRefundProcessedByRazorpayId({
      razorpayRefundId: razorpayRefund.id,
    });

    if (!result) {
      throw new AppError("Local refund record not found.", 404);
    }

    return {
      synchronized: true,
      alreadyProcessed: result.alreadyProcessed,
      razorpayStatus: razorpayRefund.status,
      refund: result.refund,
    };
  }

  // ==========================================
  // 8. RAZORPAY REFUND FAILED
  // ==========================================

  if (razorpayRefund.status === "failed") {
    const result = await markRefundFailedByRazorpayId({
      razorpayRefundId: razorpayRefund.id,
    });

    if (!result) {
      throw new AppError("Local refund record not found.", 404);
    }

    return {
      synchronized: true,
      alreadyProcessed: result.alreadyProcessed ?? false,
      razorpayStatus: razorpayRefund.status,
      refund: result.refund,
    };
  }

  // ==========================================
  // 9. RAZORPAY REFUND STILL PENDING
  // ==========================================

  return {
    synchronized: false,
    alreadyProcessed: false,
    razorpayStatus: razorpayRefund.status,
    refund,
  };
};
