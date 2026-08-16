import { prisma } from "../config/database.js";

// ==========================================
// CREATE IMAGE
// ==========================================

export const createProductImage = async (data: {
  productId: number;
  url: string;
  storagePath: string;
  alt?: string | null;
  sortOrder?: number;
  isPrimary?: boolean;
}) => {
  return prisma.productImage.create({
    data: {
      productId: data.productId,
      url: data.url,
      storagePath: data.storagePath,
      alt: data.alt ?? null,
      sortOrder: data.sortOrder ?? 0,
      isPrimary: data.isPrimary ?? false,
    },
  });
};

// ==========================================
// FIND IMAGE
// ==========================================

export const findProductImage = async (productId: number, imageId: number) => {
  return prisma.productImage.findFirst({
    where: {
      id: imageId,
      productId,
    },
  });
};

// ==========================================
// GET PRODUCT IMAGES
// ==========================================

export const findProductImages = async (productId: number) => {
  return prisma.productImage.findMany({
    where: {
      productId,
    },

    orderBy: {
      sortOrder: "asc",
    },
  });
};

// ==========================================
// DELETE IMAGE
// ==========================================

export const deleteProductImage = async (imageId: number) => {
  return prisma.productImage.delete({
    where: {
      id: imageId,
    },
  });
};

// ==========================================
// PRIMARY IMAGE
// ==========================================

export const clearPrimaryImages = async (productId: number) => {
  return prisma.productImage.updateMany({
    where: {
      productId,
    },

    data: {
      isPrimary: false,
    },
  });
};

// ==========================================
// UPDATE IMAGE
// ==========================================

export const updateProductImage = async (
  imageId: number,
  data: {
    alt?: string | null;
    sortOrder?: number;
    isPrimary?: boolean;
  },
) => {
  return prisma.productImage.update({
    where: {
      id: imageId,
    },
    data,
  });
};

// ==========================================
// UPDATE IMAGE order
// ==========================================

export const updateProductImageOrders = async (
  updates: Array<{
    id: number;
    sortOrder: number;
  }>,
) => {
  return prisma.$transaction(
    updates.map((item) =>
      prisma.productImage.update({
        where: {
          id: item.id,
        },
        data: {
          sortOrder: item.sortOrder,
        },
      }),
    ),
  );
};
