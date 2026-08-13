import type { Request, Response } from "express";

import {
  cancelOrderAndRefund,
  reconcileRefund,
} from "../services/refundService.js";

export const cancelOrderAndRefundController = async (
  req: Request,
  res: Response,
) => {
  const orderId = Array.isArray(req.params.orderId)
    ? req.params.orderId[0]
    : req.params.orderId;

  const { reason } = req.body as {
    reason?: string;
  };

  const result = await cancelOrderAndRefund({
    orderId,
    reason,
  });

  return res.status(200).json({
    success: true,
    message: "Order cancelled and refund initiated successfully.",
    data: result,
  });
};

export const reconcileRefundController = async (
  req: Request,
  res: Response,
) => {
  const refundId = Array.isArray(req.params.refundId)
    ? req.params.refundId[0]
    : req.params.refundId;

  const result = await reconcileRefund(refundId);

  return res.status(200).json({
    success: true,
    message: result.synchronized
      ? "Refund synchronized successfully."
      : "Refund is already synchronized or still pending.",
    data: result,
  });
};
