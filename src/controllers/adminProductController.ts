import type { NextFunction, Request, Response } from "express";

import {
  addProduct,
  addProductPack,
  editProduct,
  editProductPack,
  getAdminProductById,
  getAdminProducts,
  removeProductPack,
} from "../services/adminProductService.js";

export const getAdminProductsController = async (
  _req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const products = await getAdminProducts();

    res.status(200).json({
      success: true,
      data: products,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// GET PRODUCT
// ==========================================

export const getAdminProductController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const product = await getAdminProductById(productId);

    res.status(200).json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// CREATE PRODUCT
// ==========================================

export const createAdminProductController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const product = await addProduct(req.body);

    res.status(201).json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// UPDATE PRODUCT
// ==========================================

export const updateAdminProductController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const product = await editProduct(productId, req.body);

    res.status(200).json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// CREATE PACK
// ==========================================

export const createAdminProductPackController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const pack = await addProductPack(productId, req.body);

    res.status(201).json({
      success: true,
      data: pack,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// UPDATE PACK
// ==========================================

export const updateAdminProductPackController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const packId = Number(req.params.packId);

    const pack = await editProductPack(productId, packId, req.body);

    res.status(200).json({
      success: true,
      data: pack,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// DELETE PACK
// ==========================================

export const deleteAdminProductPackController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const packId = Number(req.params.packId);

    await removeProductPack(productId, packId);

    res.status(200).json({
      success: true,
      message: "Product pack deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
