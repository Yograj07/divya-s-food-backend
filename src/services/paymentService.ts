import crypto from "node:crypto";

import { razorpay } from "../config/razorpay.js";
import { env } from "../config/env.js";

import type { RazorpayWebhookPayload } from "../schemas/webhookSchema.js";

import {
  createPayment,
  findOrderById,
  findPaymentByRazorpayOrderId,
  findPaymentByRazorpayPaymentId,
  markPaymentAsPaid,
  markPaymentAsPaidFromWebhook,
  markPaymentAsFailedFromWebhook,
} from "../repositories/paymentRepository.js";

import { AppError } from "../utils/AppError.js";

export const createRazorpayOrder = async (orderId: string) => {
  const order = await findOrderById(orderId);

  if (!order) {
    throw new AppError("Order not found.", 404);
  }

  if (order.paymentStatus === "PAID") {
    throw new AppError("Order has already been paid.", 400);
  }

  if (order.payment) {
    if (order.payment.status === "CREATED") {
      return {
        paymentId: order.payment.id,
        razorpayOrderId: order.payment.razorpayOrderId,
        amount: Number(order.payment.amount),
        currency: order.payment.currency,
        keyId: env.razorpayKeyId,
      };
    }
  }

  const razorpayOrder = await razorpay.orders.create({
    amount: Number(order.grandTotal) * 100,
    currency: order.currency,
    receipt: order.orderNumber,
  });

  const payment = await createPayment({
    orderId: order.id,
    razorpayOrderId: razorpayOrder.id,
    amount: Number(order.grandTotal),
    currency: order.currency,
  });

  return {
    paymentId: payment.id,
    razorpayOrderId: razorpayOrder.id,
    amount: Number(payment.amount),
    currency: payment.currency,
    keyId: env.razorpayKeyId,
  };
};

export const verifyRazorpayPayment = async (input: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) => {
  const payment = await findPaymentByRazorpayOrderId(input.razorpayOrderId);

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }

  if (payment.status === "PAID") {
    return payment;
  }

  if (
    payment.razorpayPaymentId &&
    payment.razorpayPaymentId !== input.razorpayPaymentId
  ) {
    throw new AppError("Payment ID does not match.", 400);
  }

  const existingPayment = await findPaymentByRazorpayPaymentId(
    input.razorpayPaymentId,
  );

  if (existingPayment && existingPayment.id !== payment.id) {
    throw new AppError("Payment has already been processed.", 400);
  }

  const generatedSignature = crypto
    .createHmac("sha256", env.razorpayKeySecret)
    .update(`${input.razorpayOrderId}|${input.razorpayPaymentId}`)
    .digest("hex");

  const providedSignature = input.razorpaySignature;

  const signaturesMatch =
    generatedSignature.length === providedSignature.length &&
    crypto.timingSafeEqual(
      Buffer.from(generatedSignature),
      Buffer.from(providedSignature),
    );

  if (!signaturesMatch) {
    throw new AppError("Invalid payment signature.", 400);
  }

  return markPaymentAsPaid({
    paymentId: payment.id,
    razorpayPaymentId: input.razorpayPaymentId,
    razorpaySignature: input.razorpaySignature,
  });
};

export const processRazorpayWebhook = async (
  rawBody: Buffer,
  signature: string | undefined,
) => {
  if (!signature) {
    throw new AppError("Razorpay webhook signature is missing.", 400);
  }

  const generatedSignature = crypto
    .createHmac("sha256", env.razorpayWebhookSecret)
    .update(rawBody)
    .digest("hex");

  const signaturesMatch =
    generatedSignature.length === signature.length &&
    crypto.timingSafeEqual(
      Buffer.from(generatedSignature),
      Buffer.from(signature),
    );

  if (!signaturesMatch) {
    throw new AppError("Invalid Razorpay webhook signature.", 400);
  }

  let payload: RazorpayWebhookPayload;

  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new AppError("Invalid webhook payload.", 400);
  }

  const paymentEntity = payload.payload.payment?.entity;

  const razorpayPaymentId = paymentEntity?.id;
  const razorpayOrderId = paymentEntity?.order_id;

  if (!razorpayPaymentId || !razorpayOrderId) {
    throw new AppError("Webhook payment information is incomplete.", 400);
  }

  if (payload.event === "payment.captured") {
    const payment = await findPaymentByRazorpayOrderId(razorpayOrderId);

    if (!payment) {
      throw new AppError("Local payment record not found.", 404);
    }

    if (payment.status === "PAID") {
      return {
        processed: true,
        alreadyProcessed: true,
      };
    }

    await markPaymentAsPaidFromWebhook({
      paymentId: payment.id,
      razorpayPaymentId,
    });

    return {
      processed: true,
      alreadyProcessed: false,
    };
  }

  if (payload.event === "payment.failed") {
    const payment = await findPaymentByRazorpayOrderId(razorpayOrderId);

    if (!payment) {
      throw new AppError("Local payment record not found.", 404);
    }

    if (payment.status === "PAID" || payment.status === "REFUNDED") {
      return {
        processed: true,
        alreadyProcessed: true,
      };
    }

    await markPaymentAsFailedFromWebhook({
      paymentId: payment.id,
      razorpayPaymentId,
    });

    return {
      processed: true,
      alreadyProcessed: false,
    };
  }

  return {
    processed: false,
    alreadyProcessed: false,
  };
};
