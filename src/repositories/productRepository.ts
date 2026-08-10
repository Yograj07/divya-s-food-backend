import { prisma } from "../config/database.js";

export const findAllActiveProducts = async () => {
  return prisma.product.findMany({
    where: {
      isActive: true,
    },
    include: {
      packs: {
        where: {
          isActive: true,
        },
        orderBy: {
          id: "asc",
        },
      },
    },
    orderBy: {
      id: "asc",
    },
  });
};

export const findActiveProductBySlug = async (slug: string) => {
  return prisma.product.findFirst({
    where: {
      slug,
      isActive: true,
    },
    include: {
      packs: {
        where: {
          isActive: true,
        },
        orderBy: {
          id: "asc",
        },
      },
    },
  });
};
