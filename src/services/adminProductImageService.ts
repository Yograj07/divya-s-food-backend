import { randomUUID } from "node:crypto";

import { supabase } from "../config/supabase.js";
import { env } from "../config/env.js";
import { prisma } from "../config/database.js";
import { AppError } from "../utils/AppError.js";

import {
  clearPrimaryImages,
  createProductImage,
  deleteProductImage,
  findProductImage,
  findProductImages,
  updateProductImage,
  updateProductImageOrders,
} from "../repositories/adminProductImageRepository.js";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

// ==========================================
// CREATE SIGNED UPLOAD
// ==========================================

export const createProductImageUpload = async (
  productId: number,
  data: {
    fileName: string;
    contentType: string;
    fileSize: number;
  },
) => {
  const product = await prisma.product.findUnique({
    where: {
      id: productId,
    },

    select: {
      id: true,
    },
  });

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  if (!ALLOWED_MIME_TYPES.includes(data.contentType as AllowedMimeType)) {
    throw new AppError("Only JPEG, PNG, and WebP images are allowed.", 400);
  }

  if (!Number.isInteger(data.fileSize) || data.fileSize <= 0) {
    throw new AppError("Invalid image file size.", 400);
  }

  if (data.fileSize > MAX_FILE_SIZE) {
    throw new AppError("Image size must not exceed 5 MB.", 400);
  }

  const extension =
    data.contentType === "image/jpeg"
      ? "jpg"
      : data.contentType === "image/png"
        ? "png"
        : "webp";

  const fileName = `${randomUUID()}.${extension}`;

  const storagePath = `products/${productId}/${fileName}`;

  const { data: signedUpload, error } = await supabase.storage
    .from(env.supabaseProductImagesBucket)
    .createSignedUploadUrl(storagePath);

  if (error || !signedUpload) {
    console.error("Supabase signed upload error:", error);

    throw new AppError("Unable to prepare image upload.", 500);
  }

  const { data: publicUrlData } = supabase.storage
    .from(env.supabaseProductImagesBucket)
    .getPublicUrl(storagePath);

  return {
    path: storagePath,
    token: signedUpload.token,
    url: publicUrlData.publicUrl,
  };
};

// ==========================================
// CONFIRM UPLOAD
// ==========================================

export const confirmProductImageUpload = async (
  productId: number,
  data: {
    path: string;
    alt?: string | null;
    isPrimary?: boolean;
  },
) => {
  const product = await prisma.product.findUnique({
    where: {
      id: productId,
    },

    select: {
      id: true,
    },
  });

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  const expectedPrefix = `products/${productId}/`;

  if (!data.path.startsWith(expectedPrefix)) {
    throw new AppError("Invalid product image path.", 400);
  }

  /*
   * Verify that the object actually exists
   * inside the expected product directory.
   */
  const fileName = data.path.slice(expectedPrefix.length);

  const { data: files, error } = await supabase.storage
    .from(env.supabaseProductImagesBucket)
    .list(`products/${productId}`, {
      search: fileName,
      limit: 100,
    });

  if (error) {
    console.error("Supabase image verification error:", error);

    throw new AppError("Unable to verify uploaded image.", 500);
  }

  const uploadedFile = files?.find((file) => file.name === fileName);

  if (!uploadedFile) {
    throw new AppError("Uploaded image could not be found.", 400);
  }

  const { data: publicUrlData } = supabase.storage
    .from(env.supabaseProductImagesBucket)
    .getPublicUrl(data.path);

  const imageCount = await prisma.productImage.count({
    where: {
      productId,
    },
  });

  const shouldBePrimary = data.isPrimary === true || imageCount === 0;

  if (shouldBePrimary) {
    await clearPrimaryImages(productId);
  }

  const image = await createProductImage({
    productId,
    url: publicUrlData.publicUrl,
    storagePath: data.path,
    alt: data.alt ?? null,
    sortOrder: imageCount,
    isPrimary: shouldBePrimary,
  });

  return image;
};

// ==========================================
// DELETE IMAGE
// ==========================================

export const removeProductImage = async (
  productId: number,
  imageId: number,
) => {
  const image = await findProductImage(productId, imageId);

  if (!image) {
    throw new AppError("Product image not found.", 404);
  }

  const { error } = await supabase.storage
    .from(env.supabaseProductImagesBucket)
    .remove([image.storagePath]);

  if (error) {
    console.error("Supabase image deletion error:", error);

    throw new AppError("Unable to delete image from storage.", 500);
  }

  await deleteProductImage(image.id);

  /*
   * If the deleted image was primary,
   * promote the first remaining image.
   */
  if (image.isPrimary) {
    const remainingImages = await findProductImages(productId);

    const nextImage = remainingImages[0];

    if (nextImage) {
      await clearPrimaryImages(productId);

      await updateProductImage(nextImage.id, {
        isPrimary: true,
      });
    }
  }

  return true;
};

// ==========================================
// UPDATE IMAGE
// ==========================================

export const editProductImage = async (
  productId: number,
  imageId: number,
  data: {
    alt?: string | null;
    isPrimary?: boolean;
    sortOrder?: number;
  },
) => {
  const image = await findProductImage(productId, imageId);

  if (!image) {
    throw new AppError("Product image not found.", 404);
  }

  if (data.isPrimary === true) {
    await clearPrimaryImages(productId);
  }

  return updateProductImage(imageId, data);
};

// ==========================================
// REORDER IMAGES
// ==========================================

export const reorderProductImages = async (
  productId: number,
  imageIds: number[],
) => {
  const images = await findProductImages(productId);

  if (images.length !== imageIds.length) {
    throw new AppError(
      "The image list does not match the product images.",
      400,
    );
  }

  const existingIds = new Set(images.map((image) => image.id));

  const containsInvalidImage = imageIds.some((id) => !existingIds.has(id));

  if (containsInvalidImage) {
    throw new AppError(
      "One or more images do not belong to this product.",
      400,
    );
  }

  const uniqueIds = new Set(imageIds);

  if (uniqueIds.size !== imageIds.length) {
    throw new AppError("Duplicate image IDs are not allowed.", 400);
  }

  return updateProductImageOrders(
    imageIds.map((id, index) => ({
      id,
      sortOrder: index,
    })),
  );
};
