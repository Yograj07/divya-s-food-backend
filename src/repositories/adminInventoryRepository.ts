import { prisma } from "../config/database.js";

// ==========================================
// ADMIN INVENTORY LIST
// ==========================================

export const findAdminInventory = async () => {
  const packs = await prisma.productPack.findMany({
    orderBy: [
      {
        productId: "asc",
      },
      {
        id: "asc",
      },
    ],

    select: {
      id: true,
      productId: true,
      name: true,
      weight: true,

      stockQuantity: true,
      reservedQuantity: true,
      lowStockThreshold: true,

      isActive: true,

      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
        },
      },
    },
  });

  return packs.map((pack) => {
    const availableQuantity = pack.stockQuantity - pack.reservedQuantity;

    return {
      id: pack.id,
      productId: pack.productId,

      productName: pack.product.name,
      productSlug: pack.product.slug,

      packName: pack.name,
      weight: pack.weight,

      stockQuantity: pack.stockQuantity,
      reservedQuantity: pack.reservedQuantity,
      availableQuantity,

      lowStockThreshold: pack.lowStockThreshold,

      isLowStock: availableQuantity <= pack.lowStockThreshold,

      isActive: pack.isActive,
      productIsActive: pack.product.isActive,
    };
  });
};
