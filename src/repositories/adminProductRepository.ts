import { prisma } from "../config/database.js";

// ==========================================
// PRODUCT LIST
// ==========================================

export const findAllProductsForAdmin = async () => {
  return prisma.product.findMany({
    include: {
      packs: {
        orderBy: {
          id: "asc",
        },
      },

      images: {
        orderBy: {
          sortOrder: "asc",
        },
      },
    },

    orderBy: {
      id: "asc",
    },
  });
};

// ==========================================
// SINGLE PRODUCT
// ==========================================

export const findProductByIdForAdmin = async (productId: number) => {
  return prisma.product.findUnique({
    where: {
      id: productId,
    },

    include: {
      packs: {
        orderBy: {
          id: "asc",
        },
      },

      images: {
        orderBy: {
          sortOrder: "asc",
        },
      },
    },
  });
};

// ==========================================
// PRODUCT UPDATE
// ==========================================

export const updateProduct = async (
  productId: number,
  data: {
    name?: string;
    slug?: string;
    description?: string | null;
    brand?: string | null;
    flavor?: string | null;
    codCharge?: number;
    weight?: number | null;
    length?: number | null;
    breadth?: number | null;
    height?: number | null;
    rating?: number | null;
    reviewCount?: number;
    isActive?: boolean;
  },
) => {
  return prisma.product.update({
    where: {
      id: productId,
    },

    data,

    include: {
      packs: {
        orderBy: {
          id: "asc",
        },
      },

      images: {
        orderBy: {
          sortOrder: "asc",
        },
      },
    },
  });
};
// ==========================================
// CREATE PACK
// ==========================================

export const createProductPack = async (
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
  return prisma.productPack.create({
    data: {
      productId,

      name: data.name,
      weight: data.weight,
      price: data.price,
      originalPrice: data.originalPrice,
      badge: data.badge ?? null,

      stockQuantity: data.stockQuantity ?? 0,
      lowStockThreshold: data.lowStockThreshold ?? 5,

      isActive: data.isActive ?? true,
    },
  });
};

// ==========================================
// FIND PACK
// ==========================================

export const findProductPack = async (productId: number, packId: number) => {
  return prisma.productPack.findFirst({
    where: {
      id: packId,
      productId,
    },
  });
};

// ==========================================
// UPDATE PACK
// ==========================================

export const updateProductPack = async (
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
  return prisma.productPack.update({
    where: {
      id: packId,
    },

    data,
  });
};
// ==========================================
// DELETE PACK
// ==========================================

export const deleteProductPack = async (packId: number) => {
  return prisma.productPack.delete({
    where: {
      id: packId,
    },
  });
};

// ==========================================
// CREATE PRODUCT
// ==========================================

export const createProduct = async (data: {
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
  return prisma.product.create({
    data: {
      name: data.name,
      slug: data.slug,
      description: data.description ?? null,
      brand: data.brand ?? null,
      flavor: data.flavor ?? null,
      codCharge: data.codCharge ?? 0,
      weight: data.weight ?? null,
      length: data.length ?? null,
      breadth: data.breadth ?? null,
      height: data.height ?? null,
      isActive: data.isActive ?? true,
    },

    include: {
      packs: {
        orderBy: {
          id: "asc",
        },
      },

      images: {
        orderBy: {
          sortOrder: "asc",
        },
      },
    },
  });
};
