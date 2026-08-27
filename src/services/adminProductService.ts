import {
  createProduct,
  createProductPack,
  deleteProductPack,
  findAllProductsForAdmin,
  findProductByIdForAdmin,
  findProductPack,
  updateProduct,
  updateProductPack,
} from "../repositories/adminProductRepository.js";

import { prisma } from "../config/database.js";
import { AppError } from "../utils/AppError.js";

export const getAdminProducts = async () => {
  return findAllProductsForAdmin();
};

export const getAdminProductById = async (productId: number) => {
  const product = await findProductByIdForAdmin(productId);

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  return product;
};

// ==========================================
// UPDATE PRODUCT
// ==========================================

export const editProduct = async (
  productId: number,
  data: Parameters<typeof updateProduct>[1],
) => {
  const product = await findProductByIdForAdmin(productId);

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  if (data.slug) {
    const existing = await prisma.product.findFirst({
      where: {
        slug: data.slug,
        NOT: {
          id: productId,
        },
      },
      select: {
        id: true,
      },
    });

    if (existing) {
      throw new AppError("A product with this slug already exists.", 409);
    }
  }

  return updateProduct(productId, data);
};
// ==========================================
// CREATE PACK
// ==========================================

export const addProductPack = async (
  productId: number,
  data: {
    name: string;
    weight: string;
    price: number;
    originalPrice: number;
    badge?: string | null;

    stockQuantity?: number;
    lowStockThreshold?: number;

    isActive?: boolean;
  },
) => {
  const product = await findProductByIdForAdmin(productId);

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  return createProductPack(productId, {
    name: data.name,
    weight: data.weight,
    price: data.price,
    originalPrice: data.originalPrice,
    badge: data.badge ?? null,

    stockQuantity: data.stockQuantity ?? 0,
    lowStockThreshold: data.lowStockThreshold ?? 5,

    isActive: data.isActive ?? true,
  });
};

// ==========================================
// CREATE PRODUCT
// ==========================================

export const addProduct = async (data: {
  name: string;
  slug: string;
  description?: string | null;
  brand?: string | null;
  flavor?: string | null;
  codCharge?: number;
  weight?: number | null;
  length?: number | null;
  breadth?: number | null;
  height?: number | null;
  isActive?: boolean;
}) => {
  const existingProduct = await prisma.product.findUnique({
    where: {
      slug: data.slug,
    },
    select: {
      id: true,
    },
  });

  if (existingProduct) {
    throw new AppError("A product with this slug already exists.", 409);
  }

  return createProduct(data);
};

// ==========================================
// UPDATE PACK
// ==========================================

export const editProductPack = async (
  productId: number,
  packId: number,
  data: {
    name?: string;
    weight?: string;
    price?: number;
    originalPrice?: number;
    badge?: string | null;

    stockQuantity?: number;
    lowStockThreshold?: number;

    isActive?: boolean;
  },
) => {
  const pack = await findProductPack(productId, packId);

  if (!pack) {
    throw new AppError("Product pack not found.", 404);
  }

  // ========================================
  // INVENTORY SAFETY
  // ========================================
   

  // ========================================
  // PRICE VALIDATION
  // ========================================

  const nextPrice = data.price ?? Number(pack.price);

  const nextOriginalPrice =
    data.originalPrice ?? Number(pack.originalPrice);

  if (nextOriginalPrice < nextPrice) {
    throw new AppError(
      "Original price must be greater than or equal to the selling price.",
      400,
    );
  }

  // ========================================
  // UPDATE
  // ========================================

  return updateProductPack(packId, {
    name: data.name,
    weight: data.weight,
    price: data.price,
    originalPrice: data.originalPrice,
    badge: data.badge,

    stockQuantity: data.stockQuantity,
    lowStockThreshold: data.lowStockThreshold,

    isActive: data.isActive,
  });
};

// ==========================================
// DELETE PACK
// ==========================================

export const removeProductPack = async (productId: number, packId: number) => {
  const pack = await findProductPack(productId, packId);

  if (!pack) {
    throw new AppError("Product pack not found.", 404);
  }

  /*
   * OrderItem has onDelete: Restrict.
   *
   * Therefore a pack that has already
   * been referenced by an order cannot
   * safely be physically deleted.
   *
   * We return a clear error instead.
   */

  const orderItemCount = await prisma.orderItem.count({
    where: {
      packId,
    },
  });

  if (orderItemCount > 0) {
    throw new AppError(
      "This pack is already associated with an order and cannot be deleted. Deactivate it instead.",
      409,
    );
  }

  return deleteProductPack(packId);
};
