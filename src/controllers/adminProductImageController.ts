import type { NextFunction, Request, Response } from "express";

import {
  confirmProductImageUpload,
  createProductImageUpload,
  editProductImage,
  removeProductImage,
  reorderProductImages,
} from "../services/adminProductImageService.js";

// ==========================================
// CREATE UPLOAD
// ==========================================

export const createProductImageUploadController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const result = await createProductImageUpload(productId, req.body);

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// CONFIRM UPLOAD
// ==========================================

export const confirmProductImageUploadController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const image = await confirmProductImageUpload(productId, req.body);

    res.status(201).json({
      success: true,
      data: image,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// DELETE IMAGE
// ==========================================

export const deleteProductImageController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const imageId = Number(req.params.imageId);

    await removeProductImage(productId, imageId);

    res.status(200).json({
      success: true,
      message: "Product image deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// UPDATE IMAGE
// ==========================================

export const updateProductImageController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    const imageId = Number(req.params.imageId);

    const image = await editProductImage(productId, imageId, req.body);

    res.status(200).json({
      success: true,
      data: image,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// REORDER IMAGES
// ==========================================

export const reorderProductImagesController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const productId = Number(req.params.productId);

    await reorderProductImages(productId, req.body.imageIds);

    res.status(200).json({
      success: true,
      message: "Product images reordered successfully.",
    });
  } catch (error) {
    next(error);
  }
};
