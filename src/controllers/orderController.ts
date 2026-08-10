import type { NextFunction, Request, Response } from "express";
import {
  createNewOrder,
  getOrderConfirmation,
} from "../services/orderService.js";

export const createOrderController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const order = await createNewOrder(req.body);

    res.status(201).json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const getOrderConfirmationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const orderId = Array.isArray(req.params.orderId)
      ? req.params.orderId[0]
      : req.params.orderId;

    const order = await getOrderConfirmation(orderId);

    res.status(200).json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
};
