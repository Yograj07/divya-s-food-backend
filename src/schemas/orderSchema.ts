import { z } from "zod";

// ==========================================
// ORDER ITEM
// ==========================================

const createOrderItemSchema = z.object({
  packId: z
    .number()
    .int("Pack ID must be an integer.")
    .positive("Pack ID must be positive."),

  quantity: z
    .number()
    .int("Quantity must be an integer.")
    .min(1, "Quantity must be at least 1.")
    .max(15, "Quantity cannot exceed 15."),
});

// ==========================================
// ADDRESS
// ==========================================

const addressSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name is required.")
    .max(100, "Full name is too long."),

  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number."),

  email: z.string().trim().email("Enter a valid email address."),

  addressLine1: z
    .string()
    .trim()
    .min(5, "Address is required.")
    .max(200, "Address is too long."),

  addressLine2: z
    .string()
    .trim()
    .max(200, "Address is too long.")
    .optional()
    .or(z.literal("")),

  city: z
    .string()
    .trim()
    .min(2, "City is required.")
    .max(100, "City is too long."),

  state: z
    .string()
    .trim()
    .min(2, "State is required.")
    .max(100, "State is too long."),

  pinCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter a valid 6-digit PIN code."),

  landmark: z
    .string()
    .trim()
    .max(150, "Landmark is too long.")
    .optional()
    .or(z.literal("")),
});

// ==========================================
// CREATE ORDER
// ==========================================

export const createOrderSchema = z
  .object({
    // Optional existing order ID.
    //
    // Sent when the customer retries payment
    // for an existing unpaid order.
    orderId: z.string().uuid("Invalid order ID.").optional(),

    // ------------------------------------------
    // CART ITEMS
    // ------------------------------------------

    items: z
      .array(createOrderItemSchema)
      .min(1, "At least one item is required.")
      .max(50, "An order cannot contain more than 50 items."),

    // ------------------------------------------
    // DELIVERY ADDRESS
    // ------------------------------------------

    address: addressSchema,
  })
  .superRefine((value, ctx) => {
    const packIds = value.items.map((item) => item.packId);

    const uniquePackIds = new Set(packIds);

    if (uniquePackIds.size !== packIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "Each product pack can only appear once in an order.",
      });
    }
  });

// ==========================================
// TRACK ORDER
// ==========================================

export const trackOrderSchema = z
  .object({
    trackingId: z.string().trim().min(1, "Tracking ID is required.").optional(),

    phone: z
      .string()
      .trim()
      .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number.")
      .optional(),

    email: z.string().trim().email("Enter a valid email address.").optional(),
  })
  .superRefine((value, ctx) => {
    const providedFields = [value.trackingId, value.phone, value.email].filter(
      Boolean,
    );

    if (providedFields.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [],
        message: "Provide exactly one tracking method.",
      });
    }
  });

export type TrackOrderInput = z.infer<typeof trackOrderSchema>;

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
