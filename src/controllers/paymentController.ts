import type {
  NextFunction,
  Request,
  Response,
} from "express";

import {
  createRazorpayOrder,
  processRazorpayWebhook,
  verifyRazorpayPayment,
} from "../services/paymentService.js";

// ==========================================
// CREATE RAZORPAY ORDER
// ==========================================

export const createPaymentController =
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const payment =
        await createRazorpayOrder(
          req.body.orderId,
        );

      res.status(201).json({
        success: true,
        data: payment,
      });
    } catch (error) {
      next(error);
    }
  };

// ==========================================
// VERIFY RAZORPAY PAYMENT
// ==========================================

export const verifyPaymentController =
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const payment =
        await verifyRazorpayPayment(
          req.body,
        );

      res.status(200).json({
        success: true,
        data: payment,
      });
    } catch (error) {
      next(error);
    }
  };


// ==========================================
// RAZORPAY WEBHOOK
// ==========================================

export const razorpayWebhookController =
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const signature =
        req.headers[
          "x-razorpay-signature"
        ];

      const eventId =
        req.headers[
          "x-razorpay-event-id"
        ];

      const webhookSignature =
        typeof signature ===
        "string"
          ? signature
          : undefined;

      const razorpayEventId =
        typeof eventId ===
        "string"
          ? eventId
          : undefined;

      const result =
        await processRazorpayWebhook(
          req.body as Buffer,
          webhookSignature,
          razorpayEventId,
        );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };