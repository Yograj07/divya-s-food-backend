import { prisma } from "../config/database.js";

export const findActivePackById = async (packId: number) => {
  return prisma.productPack.findFirst({
    where: {
      id: packId,
      isActive: true,
    },
    include: {
      product: true,
    },
  });
};

export const createOrder = async (data: {
  orderNumber: string;
  trackingId: string;
  address: {
    fullName: string;
    phone: string;
    email: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pinCode: string;
    landmark?: string;
  };
  subtotal: number;
  shipping: number;
  grandTotal: number;
  currency: string;
  packId: number;
  productId: number;
  productName: string;
  packName: string;
  weight: string;
  quantity: number;
  unitPrice: number;
}) => {
  return prisma.$transaction(async (tx) => {
    const address = await tx.address.create({
      data: data.address,
    });

    const order = await tx.order.create({
      data: {
        orderNumber: data.orderNumber,
        trackingId: data.trackingId,
        addressId: address.id,
        subtotal: data.subtotal,
        shipping: data.shipping,
        grandTotal: data.grandTotal,
        currency: data.currency,

        items: {
          create: {
            productId: data.productId,
            packId: data.packId,
            productName: data.productName,
            packName: data.packName,
            weight: data.weight,
            quantity: data.quantity,
            unitPrice: data.unitPrice,
            subtotal: data.subtotal,
          },
        },

        statusHistory: {
          create: {
            status: "ORDER_RECEIVED",
            note: "Order created successfully.",
          },
        },
      },

      include: {
        address: true,
        items: true,
        statusHistory: true,
      },
    });

    return order;
  });
};

export const findOrderConfirmationById = async (orderId: string) => {
  return prisma.order.findUnique({
    where: {
      id: orderId,
    },
    include: {
      address: true,
      items: true,
    },
  });
};
