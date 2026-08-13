import type { Request, Response } from "express";

import {
  findAdminOrders,
  findAdminOrderById,
  InvalidOrderStatusTransitionError,
  InvalidPaymentStatusTransitionError,
  updateAdminOrderStatus,
} from "../repositories/adminOrderRepository.js";

import type { AdminOrderStatus } from "../types/order.js";

import { AppError } from "../utils/AppError.js";

export const getAdminOrdersController = async (req: Request, res: Response) => {
  const query = req.query as {
    page?: string;
    limit?: string;
    search?: string;
    status?: string;
    paymentStatus?: string;
  };

  const page = Number(query.page ?? 1);
  const limit = Number(query.limit ?? 10);

  if (!Number.isInteger(page) || page < 1) {
    throw new AppError("Invalid page.", 400);
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new AppError("Invalid limit.", 400);
  }

  const result = await findAdminOrders({
    page,
    limit,
    search: query.search,
    status: query.status,
    paymentStatus: query.paymentStatus,
  });

  return res.status(200).json({
    success: true,
    data: result,
  });
};

export const getAdminOrderByIdController = async (
  req: Request,
  res: Response,
) => {
  const orderIdFromParams = req.params.orderId;

  const orderId = Array.isArray(orderIdFromParams)
    ? orderIdFromParams[0]
    : orderIdFromParams;

  if (!orderId) {
    throw new AppError("Order ID is required.", 400);
  }

  const order = await findAdminOrderById(orderId);

  if (!order) {
    throw new AppError("Order not found.", 404);
  }

  return res.status(200).json({
    success: true,
    data: order,
  });
};

export const updateAdminOrderStatusController = async (
  req: Request,
  res: Response,
) => {
  const orderIdFromParams = req.params.orderId;

  const orderId = Array.isArray(orderIdFromParams)
    ? orderIdFromParams[0]
    : orderIdFromParams;

  if (!orderId) {
    throw new AppError("Order ID is required.", 400);
  }

  const status = req.body.status as AdminOrderStatus;

  try {
    const order = await updateAdminOrderStatus({
      orderId,
      status,
    });

    if (!order) {
      throw new AppError("Order not found.", 404);
    }

    return res.status(200).json({
      success: true,
      message: "Order status updated successfully.",
      data: order,
    });
  } catch (error) {
    if (error instanceof InvalidOrderStatusTransitionError) {
      throw new AppError(error.message, 400);
    }

    if (error instanceof InvalidPaymentStatusTransitionError) {
      throw new AppError(error.message, 400);
    }

    throw error;
  }
};
