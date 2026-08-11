import { z } from "zod";

export const adminOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),

  limit: z.coerce.number().int().min(1).max(50).default(10),

  search: z.string().trim().max(100).optional(),

  status: z
    .enum([
      "ORDER_RECEIVED",
      "PAYMENT_CONFIRMED",
      "PACKED",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ])
    .optional(),

  paymentStatus: z
    .enum(["PENDING", "CREATED", "PAID", "FAILED", "REFUNDED"])
    .optional(),
});

export const adminOrderStatusSchema = z.object({
  status: z.enum([
    "PAYMENT_CONFIRMED",
    "PACKED",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ]),
});

export const updateAdminOrderStatusSchema = z.object({
  status: z.enum([
    "PAYMENT_CONFIRMED",
    "PACKED",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ]),
});
