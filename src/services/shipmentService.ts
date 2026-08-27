import { AppError } from "../utils/AppError.js";

import { env } from "../config/env.js";

import {
  findOrderForPaymentRetry,
} from "../repositories/orderRepository.js";

import {
  createShipment,
  findShipmentByOrderId,
  findShipmentByTrackingId,
  updateShipment,
  updateShipmentWithStatusHistory,
} from "../repositories/shipmentRepository.js";

import {
  getLogisticsProvider,
} from "./logistics/logisticsProviderFactory.js";

import type {
  CourierOption,
} from "./logistics/logisticsTypes.js";

import {
  ShiprocketApiError,
} from "./logistics/shiprocket/shiprocketProductionProvider.js";

// ==========================================
// HELPERS
// ==========================================

const parseWeightToKg = (
  weight: string,
): number | null => {
  const normalized =
    weight.trim().toLowerCase();

  const numericValue =
    Number.parseFloat(normalized);

  if (
    !Number.isFinite(
      numericValue,
    ) ||
    numericValue <= 0
  ) {
    return null;
  }

  if (
    normalized.includes("kg")
  ) {
    return numericValue;
  }

  if (
    normalized.includes("g")
  ) {
    return numericValue / 1000;
  }

  return numericValue;
};

const getOrderWeight = (
  items: Array<{
    productName?: string;
    weight: string;
    quantity: number;
    product?: {
      weight?: unknown;
    } | null;
  }>,
): number => {
  let totalWeightKg = 0;

  for (const item of items) {
    const productWeight = Number(item.product?.weight);
    const itemWeightKg =
      Number.isFinite(productWeight) && productWeight > 0
        ? productWeight
        : parseWeightToKg(item.weight);

    if (itemWeightKg === null) {
      throw new AppError(
        `Shipping information is missing for ${item.productName ?? "an ordered product"}. Please update the product's weight and package dimensions before shipping.`,
        409,
      );
    }

    totalWeightKg += itemWeightKg * item.quantity;
  }

  return totalWeightKg;
};

const getOrderDimensions = (
  items: Array<{
    quantity: number;
    productName?: string;
    product?: {
      length?: unknown;
      breadth?: unknown;
      height?: unknown;
    } | null;
  }>,
) => {
  let maxL = 0;
  let maxB = 0;
  let totalH = 0;

  for (const item of items) {
    const l = Number(item.product?.length);
    const b = Number(item.product?.breadth);
    const h = Number(item.product?.height);

    const validL = Number.isFinite(l) && l > 0 ? l : 0;
    const validB = Number.isFinite(b) && b > 0 ? b : 0;
    const validH = Number.isFinite(h) && h > 0 ? h : 0;

    if (!validL || !validB || !validH) {
      throw new AppError(
        `Shipping information is missing for ${item.productName ?? "an ordered product"}. Please update the product's weight and package dimensions before shipping.`,
        409,
      );
    }

    if (validL > maxL) maxL = validL;
    if (validB > maxB) maxB = validB;
    totalH += validH * item.quantity;
  }

  return {
    lengthCm: maxL,
    breadthCm: maxB,
    heightCm: totalH,
  };
};

const rethrowProviderError = (
  error: unknown,
): never => {
  if (!(error instanceof ShiprocketApiError)) {
    throw error;
  }

  const message =
    error.message.toLowerCase();

  if (
    message.includes("wallet") ||
    message.includes("insufficient balance") ||
    message.includes("recharge") ||
    message.includes("payment required") ||
    message.includes("credit")
  ) {
    throw new AppError(
      error.message,
      402,
    );
  }

  if (
    message.includes("courier unavailable") ||
    message.includes("invalid courier") ||
    message.includes("invalid shipment")
  ) {
    throw new AppError(
      error.message,
      422,
    );
  }

  throw new AppError(
    error.message,
    error.statusCode >= 400 &&
    error.statusCode < 500
      ? error.statusCode
      : 502,
  );
};

const callProvider = async <T>(
  operation: () => Promise<T>,
): Promise<T> => {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ShiprocketApiError) {
      rethrowProviderError(error);
    }

    throw new AppError(
      error instanceof Error
        ? error.message
        : "Logistics provider operation failed.",
      502,
    );
  }

  throw new Error("Provider operation failed unexpectedly.");
};

// ==========================================
// LOGISTICS ENVIRONMENT
// ==========================================

const getShiprocketEnvironment =
  () => {
    if (
      env.shiprocketEnvironment === "PRODUCTION" &&
      !env.allowProductionLogistics
    ) {
      throw new AppError(
        "Production logistics require SHIPROCKET_ENVIRONMENT=PRODUCTION and ALLOW_PRODUCTION_LOGISTICS=true.",
        503,
      );
    }

    return env.shiprocketEnvironment ===
      "PRODUCTION"
      ? "PRODUCTION"
      : "TEST";
  };

const getPickupConfiguration = (
  environment: "TEST" | "PRODUCTION",
) => {
  const pickup = {
    name: env.shiprocketPickupLocation.trim(),
    address: env.shiprocketPickupAddress.trim(),
    city: env.shiprocketPickupCity.trim(),
    state: env.shiprocketPickupState.trim(),
    pincode: env.shiprocketPickupPincode.trim(),
    country: env.shiprocketPickupCountry.trim(),
    mobile: env.shiprocketPickupMobile.trim(),
    email: env.shiprocketPickupEmail.trim() || undefined,
  };

  if (environment === "PRODUCTION") {
    const invalidFields = [
      !pickup.name && "pickup location is missing",
      !pickup.address && "pickup address is missing",
      !pickup.city && "pickup city is missing",
      !pickup.state && "pickup state is missing",
      !pickup.pincode &&
        "pickup pincode is not configured. Add a valid 6-digit seller pickup pincode before creating the shipment",
      pickup.pincode &&
        !/^\d{6}$/.test(pickup.pincode) &&
        "pickup pincode is invalid. Add a valid 6-digit seller pickup pincode before creating the shipment",
      !pickup.mobile && "pickup mobile is missing",
      pickup.mobile &&
        !/^[6-9]\d{9}$/.test(pickup.mobile) &&
        "pickup mobile is invalid",
    ].filter((field): field is string => Boolean(field));

    if (invalidFields.length > 0) {
      throw new AppError(
        `Shiprocket pickup configuration is incomplete: ${invalidFields.join(", ")}.`,
        503,
      );
    }
  }

  return { pickup };
};

const getOperationalEnvironment = (
  shipmentEnvironment?: "TEST" | "PRODUCTION",
) => {
  const runtimeEnvironment = getShiprocketEnvironment();

  if (shipmentEnvironment && shipmentEnvironment !== runtimeEnvironment) {
    throw new AppError(
      runtimeEnvironment === "PRODUCTION"
        ? "This shipment was created in the Shiprocket test environment and cannot be sent to production APIs. Create a new production shipment to continue."
        : "A production shipment cannot be sent to Shiprocket test APIs.",
      409,
    );
  }

  return runtimeEnvironment;
};

const getFailureCode = (error: unknown): string => {
  if (error instanceof ShiprocketApiError && error.statusCode === 504) {
    return "CREATE_ORDER_OUTCOME_UNKNOWN";
  }

  return "CREATE_ORDER_FAILED";
};

// ==========================================
// CREATE SHIPMENT
// ==========================================

export const createShipmentForOrder =
  async (
    orderId: string,
  ) => {
    // ========================================
    // FIND ORDER
    // ========================================

    const order =
      await findOrderForPaymentRetry(
        orderId,
      );

    if (!order) {
      throw new AppError(
        "Order not found.",
        404,
      );
    }

    // ========================================
    // ORDER VALIDATION
    // ========================================

    if (
      order.status ===
      "CANCELLED"
    ) {
      throw new AppError(
        "Cancelled orders cannot be shipped.",
        409,
      );
    }

    // ========================================
    // PAYMENT VALIDATION
    // ========================================

    if (
      order.payment?.method ===
      "COD"
    ) {
      // COD orders can be shipped
      // before payment confirmation.
    } else if (
      order.paymentStatus !==
      "PAID"
    ) {
      throw new AppError(
        "Order payment has not been confirmed.",
        409,
      );
    }

    // ========================================
    // EXISTING SHIPMENT CHECK
    // ========================================

    const existingShipment =
      await findShipmentByOrderId(
        order.id,
      );

    if (
      existingShipment &&
      existingShipment.status !== "FAILED"
    ) {
      return existingShipment;
    }

    if (
      existingShipment?.lastErrorCode ===
      "CREATE_ORDER_OUTCOME_UNKNOWN"
    ) {
      throw new AppError(
        "Shipment creation outcome is unknown. Reconcile the existing provider order before retrying to prevent a duplicate Shiprocket order.",
        409,
      );
    }

    if (existingShipment?.providerOrderId) {
      // A provider identity means a retry must continue from that shipment,
      // never create another provider order.
      return existingShipment;
    }


    // ========================================
    // ADDRESS VALIDATION
    // ========================================

    if (!order.address) {
      throw new AppError(
        "Order delivery address is missing.",
        409,
      );
    }

    // ========================================
    // ITEMS VALIDATION
    // ========================================

    if (
      !order.items ||
      order.items.length === 0
    ) {
      throw new AppError(
        "Order does not contain any items.",
        409,
      );
    }

    // ========================================
    // LOGISTICS ENVIRONMENT & PICKUP CONFIG
    // ========================================

    let localShipment = existingShipment;

    if (!localShipment) {
      localShipment = await createShipment({
        orderId: order.id,
        provider: "SHIPROCKET",
        environment:
          env.shiprocketEnvironment === "PRODUCTION"
            ? "PRODUCTION"
            : "TEST",
        status: "NOT_CREATED",
        providerStatus: "PENDING_CREATE",
      });
    }

    let logisticsEnvironment: "TEST" | "PRODUCTION";
    let pickup: ReturnType<typeof getPickupConfiguration>["pickup"];

    try {
      logisticsEnvironment = getShiprocketEnvironment();
      ({ pickup } = getPickupConfiguration(logisticsEnvironment));
    } catch (error) {
      await updateShipmentWithStatusHistory({
        shipmentId: localShipment.id,
        status: "FAILED",
        providerStatus: "CREATE_ORDER_BLOCKED",
        note: "Shipment creation blocked before provider API call.",
        shipmentData: {
          lastErrorCode: "CREATE_ORDER_BLOCKED",
          lastErrorMessage: error instanceof Error ? error.message : "Shipment creation was blocked.",
        },
      });
      throw error;
    }

    // ========================================
    // WEIGHT
    // ========================================

    const totalWeightKg =
      getOrderWeight(
        order.items,
      );

    if (
      logisticsEnvironment === "PRODUCTION" &&
      (!Number.isFinite(totalWeightKg) || totalWeightKg <= 0)
    ) {
      throw new AppError(
        "Shiprocket parcel configuration is incomplete: product pack weight is missing or invalid.",
        503,
      );
    }

    // ========================================
    // PAYMENT MODE
    // ========================================

    const paymentMode =
      order.payment?.method ===
      "COD"
        ? "COD"
        : "PREPAID";

    const orderAmount =
      Number(
        order.grandTotal,
      );

    if (
      !Number.isFinite(
        orderAmount,
      ) ||
      orderAmount <= 0
    ) {
      throw new AppError(
        "Invalid order amount.",
        409,
      );
    }

    const codAmount =
      paymentMode === "COD"
        ? orderAmount
        : 0;

    // ========================================
    // PRODUCT DESCRIPTION
    // ========================================

    const totalQuantity =
      order.items.reduce(
        (
          total,
          item,
        ) =>
          total +
          item.quantity,
        0,
      );

    if (
      totalQuantity <= 0
    ) {
      throw new AppError(
        "Order quantity must be greater than zero.",
        409,
      );
    }

    const provider = getLogisticsProvider(
      "SHIPROCKET",
      logisticsEnvironment,
    );
    // ========================================
    // CREATE PROVIDER ORDER
    // ========================================

    let providerResult;

    try {
      providerResult =
        await provider.createOrder({
        orderId:
          order.orderNumber,

        sellerId:
          "DIVYASFOOD",

        /*
         * This field is retained for the
         * provider interface.
         *
         * Shiprocket authentication itself
         * uses SHIPROCKET_API_EMAIL.
         */
        sellerEmail:
          env.shiprocketApiEmail,

        // ======================================
        // PICKUP
        // ======================================

        pickup: {
          ...pickup,
        },

        // ======================================
        // CONSIGNEE
        // ======================================

        consignee: {
          name:
            order.address.fullName,

          address: [
            order.address.addressLine1,
            order.address.addressLine2,
            order.address.landmark,
          ]
            .filter(Boolean)
            .join(", "),

          city:
            order.address.city,

          state:
            order.address.state,

          pincode:
            order.address.pinCode,

          country:
            "India",

          mobile:
            order.address.phone,

          email:
            order.address.email,
        },

        // ======================================
        // PARCEL
        // ======================================

        parcel: {
          weightKg:
            totalWeightKg,

          productDescription:
            order.items
              .map(
                (item) =>
                  `${item.productName} - ${item.packName}`,
              )
              .join(", "),

          quantity:
            totalQuantity,

          ...getOrderDimensions(order.items),
        },

        orderItems:
          order.items.map((item) => ({
            name:
              `${item.productName} - ${item.packName}`,

            sku:
              `${item.product.slug}-${item.packId}`,

            units:
              item.quantity,

            sellingPrice:
              Number(item.unitPrice),

            discount:
              Math.max(
                0,
                Number(item.unitPrice) *
                  item.quantity -
                  Number(item.subtotal),
              ),
          })),

        // ======================================
        // PAYMENT
        // ======================================

        payment: {
          mode:
            paymentMode,

          orderAmount:
            orderAmount,

          codAmount:
            codAmount,

          subtotal:
            Number(order.subtotal),

          shippingCharges:
            Number(order.shipping),
        },
        });
    } catch (error) {
      await updateShipmentWithStatusHistory({
        shipmentId: localShipment.id,
        status: "FAILED",
        providerStatus: "CREATE_ORDER_FAILED",
        note: "Shipment creation failed. Retry is available unless the provider outcome is unknown.",
        shipmentData: {
          lastErrorCode: getFailureCode(error),
          lastErrorMessage: error instanceof Error ? error.message : "Unknown logistics error",
        },
      });

      if (error instanceof ShiprocketApiError) {
        const statusCode =
          error.statusCode === 422
            ? 400
            : 502;

        throw new AppError(
          error.message,
          statusCode,
        );
      }

      throw error;
    }

    // ========================================
    // PROVIDER RESULT VALIDATION
    // ========================================

    if (
      !providerResult.success
    ) {
      throw new AppError(
        "Unable to create shipment with the logistics provider.",
        502,
      );
    }

    if (
      !providerResult.providerOrderId
    ) {
      throw new AppError(
        "Shiprocket did not return a provider order ID.",
        502,
      );
    }

    if (
      logisticsEnvironment === "PRODUCTION" &&
      (!providerResult.providerShipmentId || !/^\d+$/.test(providerResult.providerShipmentId))
    ) {
      await updateShipmentWithStatusHistory({
        shipmentId: localShipment.id,
        status: "FAILED",
        providerStatus: "CREATE_ORDER_FAILED",
        note: "Shiprocket returned an invalid shipment ID; courier assignment was not attempted.",
        shipmentData: {
          lastErrorCode: "CREATE_ORDER_FAILED",
          lastErrorMessage: "Shiprocket returned an invalid shipment ID. Courier assignment was not attempted.",
        },
      });
      throw new AppError(
        "Shiprocket returned an invalid shipment ID. Courier assignment was not attempted.",
        502,
      );
    }

    // ========================================
    // PROVIDER STATUS
    // ========================================

    const createdProviderStatus =
      logisticsEnvironment ===
      "TEST"
        ? "TEST_CREATED"
        : "CREATED";

    // ========================================
    // CREATE LOCAL SHIPMENT
    // ========================================

    await updateShipmentWithStatusHistory({
        shipmentId: localShipment.id,
        status: "CREATED",
        providerStatus: createdProviderStatus,
        note: logisticsEnvironment === "TEST"
          ? "Shipment order created successfully in Shiprocket test environment."
          : "Shipment order created successfully in Shiprocket production environment.",
        shipmentData: {
          providerOrderId: providerResult.providerOrderId,
          providerShipmentId: providerResult.providerShipmentId ?? null,
          lastErrorCode: null,
          lastErrorMessage: null,
        },
      });

    // ========================================
    // STATUS HISTORY
    // ========================================

    return findShipmentByOrderId(order.id);
  };

// ==========================================
// GET SHIPMENT BY ORDER
// ==========================================

export const getShipmentByOrderId =
  async (
    orderId: string,
  ) => {
    const shipment =
      await findShipmentByOrderId(
        orderId,
      );

    if (!shipment) {
      throw new AppError(
        "Shipment not found.",
        404,
      );
    }

    return shipment;
  };

// ==========================================
// GET SHIPMENT BY TRACKING ID
// ==========================================

export const getShipmentByTrackingId =
  async (
    trackingId: string,
  ) => {
    const normalizedTrackingId =
      trackingId.trim();

    if (!normalizedTrackingId) {
      throw new AppError(
        "Tracking ID is required.",
        400,
      );
    }

    const shipment =
      await findShipmentByTrackingId(
        normalizedTrackingId,
      );

    if (!shipment) {
      throw new AppError(
        "No shipment found with the provided tracking ID.",
        404,
      );
    }

    return shipment;
  };

// Tracking is refreshed only after a successful AWB assignment or when this
// explicit operation is requested. Webhooks remain the source of truth for
// lifecycle status; this only persists a provider-supplied tracking URL.
export const refreshShipmentTracking = async (
  orderId: string,
) => {
  const shipment = await findShipmentByOrderId(orderId);

  if (!shipment) {
    throw new AppError("Shipment not found.", 404);
  }

  if (!shipment.awbNumber) {
    throw new AppError("AWB number is missing.", 409);
  }

  const logisticsEnvironment = getOperationalEnvironment(
    shipment.environment,
  );

  const provider = getLogisticsProvider(
    shipment.provider,
    logisticsEnvironment,
  );

  const result = await callProvider(() =>
    provider.getTracking({
      awbNumber: shipment.awbNumber ?? undefined,
      providerShipmentId: shipment.providerShipmentId ?? undefined,
      providerOrderId: shipment.providerOrderId ?? undefined,
    }),
  );

  if (!result.success) {
    throw new AppError("Tracking is currently unavailable from the logistics provider.", 502);
  }

  if (!result.trackingUrl) {
    return shipment;
  }

  return updateShipment(shipment.id, {
    trackingUrl: result.trackingUrl,
  });
};

// Customer tracking is deliberately read-only. It resolves the public
// Divya's Food tracking ID to its shipment and then delegates to the selected
// provider; unlike refreshShipmentTracking it never writes shipment fields.
export const getLiveShipmentTrackingForCustomer = async (
  trackingId: string,
) => {
  const shipment = await findShipmentByTrackingId(trackingId.trim());

  if (!shipment || !shipment.awbNumber) {
    return null;
  }

  const logisticsEnvironment = getOperationalEnvironment(shipment.environment);
  const provider = getLogisticsProvider(shipment.provider, logisticsEnvironment);

  return callProvider(() =>
    provider.getTracking({
      awbNumber: shipment.awbNumber ?? undefined,
      providerShipmentId: shipment.providerShipmentId ?? undefined,
      providerOrderId: shipment.providerOrderId ?? undefined,
    }),
  );
};

// ==========================================
// GET COURIER OPTIONS
// ==========================================

export const getShipmentCourierOptions =
  async (
    orderId: string,
  ): Promise<
    CourierOption[]
  > => {
    // ========================================
    // FIND ORDER
    // ========================================

    const order =
      await findOrderForPaymentRetry(
        orderId,
      );

    if (!order) {
      throw new AppError(
        "Order not found.",
        404,
      );
    }

    // ========================================
    // FIND SHIPMENT
    // ========================================

    const shipment =
      await findShipmentByOrderId(
        order.id,
      );

    if (!shipment) {
      throw new AppError(
        "Shipment has not been created for this order.",
        409,
      );
    }

    // ========================================
    // AWB CHECK
    // ========================================

    if (
      shipment.awbNumber ||
      shipment.status ===
        "AWB_GENERATED" ||
      shipment.status ===
        "PICKUP_SCHEDULED" ||
      shipment.status ===
        "PICKED_UP" ||
      shipment.status ===
        "IN_TRANSIT" ||
      shipment.status ===
        "OUT_FOR_DELIVERY" ||
      shipment.status ===
        "DELIVERED"
    ) {
      throw new AppError(
        "Courier options cannot be changed after AWB generation.",
        409,
      );
    }

    // ========================================
    // ADDRESS VALIDATION
    // ========================================

    if (!order.address) {
      throw new AppError(
        "Order delivery address is missing.",
        409,
      );
    }

    // ========================================
    // ITEMS VALIDATION
    // ========================================

    if (
      !order.items ||
      order.items.length === 0
    ) {
      throw new AppError(
        "Order does not contain any items.",
        409,
      );
    }

    // ========================================
    // WEIGHT
    // ========================================

    const totalWeightKg =
      getOrderWeight(
        order.items,
      );

    // ========================================
    // PAYMENT
    // ========================================

    const paymentMode =
      order.payment?.method ===
      "COD"
        ? "COD"
        : "PREPAID";

    const orderAmount =
      Number(
        order.grandTotal,
      );

    const codAmount =
      paymentMode === "COD"
        ? orderAmount
        : 0;

    const logisticsEnvironment = getOperationalEnvironment(
      shipment.environment,
    );

    const { pickup } =
      getPickupConfiguration(logisticsEnvironment);

    // ========================================
    // PROVIDER
    // ========================================

    const provider =
      getLogisticsProvider(
        shipment.provider,
        logisticsEnvironment,
      );

    // ========================================
    // COURIER SERVICEABILITY
    // ========================================

    const courierOptions =
      await provider.getCourierOptions({
        pickupPincode:
          pickup.pincode,

        deliveryPincode:
          order.address.pinCode,

        weightKg:
          totalWeightKg,

        paymentMode,

        orderAmount:
          orderAmount,

        codAmount:

          codAmount,

        ...getOrderDimensions(order.items),
      });

    return courierOptions.filter(
      (courier) =>
        courier.serviceable,
    );
  };

// ==========================================
// ASSIGN COURIER + AWB
// ==========================================

export const assignShipmentCourier =
  async (
    orderId: string,
    courierId: string,
  ) => {
    const normalizedCourierId =
      courierId.trim();

    if (!normalizedCourierId) {
      throw new AppError(
        "Courier ID is required.",
        400,
      );
    }

    // ========================================
    // FIND ORDER
    // ========================================

    const order =
      await findOrderForPaymentRetry(
        orderId,
      );

    if (!order) {
      throw new AppError(
        "Order not found.",
        404,
      );
    }

    // ========================================
    // FIND SHIPMENT
    // ========================================

    const shipment =
      await findShipmentByOrderId(
        order.id,
      );

    if (!shipment) {
      throw new AppError(
        "Shipment has not been created for this order.",
        409,
      );
    }

    // ========================================
    // AWB CHECK
    // ========================================

    if (shipment.awbNumber) {
      throw new AppError(
        "Courier has already been assigned to this shipment.",
        409,
      );
    }

    // ========================================
    // STATUS CHECK
    // ========================================

    if (
      shipment.status !==
      "CREATED"
    ) {
      throw new AppError(
        `Courier cannot be assigned while shipment status is ${shipment.status}.`,
        409,
      );
    }

    // ========================================
    // PROVIDER ORDER ID
    // ========================================

    if (
      !shipment.providerOrderId
    ) {
      throw new AppError(
        "Provider order ID is missing.",
        409,
      );
    }

    // ========================================
    // PROVIDER SHIPMENT ID
    // ========================================

    if (
      !shipment.providerShipmentId
    ) {
      throw new AppError(
        "Provider shipment ID is missing.",
        409,
      );
    }

    const providerOrderId =
      shipment.providerOrderId;

    const providerShipmentId =
      shipment.providerShipmentId;

    // ========================================
    // PROVIDER
    // ========================================

    const logisticsEnvironment = getOperationalEnvironment(
      shipment.environment,
    );

    const provider =
      getLogisticsProvider(
        shipment.provider,
        logisticsEnvironment,
      );

    // ========================================
    // ASSIGN COURIER
    // ========================================

    const result =
      await callProvider(() =>
        provider.assignCourier({
          providerOrderId:
            providerOrderId,

          providerShipmentId:
            providerShipmentId,

          courierId:
            normalizedCourierId,
        }),
      );

    if (!result.success) {
      throw new AppError(
        "Unable to assign courier.",
        502,
      );
    }

    if (!result.awbNumber) {
      throw new AppError(
        "Courier was assigned but AWB was not generated.",
        502,
      );
    }

    // ========================================
    // PROVIDER STATUS
    // ========================================

    const awbProviderStatus =
      logisticsEnvironment ===
      "TEST"
        ? "TEST_AWB_GENERATED"
        : "AWB_GENERATED";

    // ========================================
    // UPDATE SHIPMENT
    // ========================================

    const updatedShipment =
      await updateShipmentWithStatusHistory({
        shipmentId:
          shipment.id,

        status:
          "AWB_GENERATED",

        providerStatus:
          awbProviderStatus,

        note:
          `Courier assigned: ${
            result.courierName ??
            normalizedCourierId
          }. AWB generated successfully.`,

        shipmentData: {
          courierId:
            result.courierId,

          courierName:
            result.courierName,

          awbNumber:
            result.awbNumber,

          providerShipmentId:
            result.providerShipmentId ??
            shipment.providerShipmentId,
        },
      });

    try {
      return await refreshShipmentTracking(order.id);
    } catch (error) {
      // Tracking may not yet be available immediately after AWB assignment.
      // AWB success is retained and webhook processing will continue normally.
      console.warn(
        "Shipment tracking URL was not available after AWB assignment.",
        error instanceof Error ? error.message : "Unknown tracking error",
      );
    }

    return updatedShipment;
  };

// ==========================================
// GENERATE SHIPMENT LABEL
// ==========================================

export const generateShipmentLabel =
  async (
    orderId: string,
  ) => {
    const order =
      await findOrderForPaymentRetry(
        orderId,
      );

    if (!order) {
      throw new AppError(
        "Order not found.",
        404,
      );
    }

    const shipment =
      await findShipmentByOrderId(
        order.id,
      );

    if (!shipment) {
      throw new AppError(
        "Shipment has not been created for this order.",
        409,
      );
    }

    if (
      shipment.status !==
      "AWB_GENERATED"
    ) {
      throw new AppError(
        "Label can only be generated after AWB generation.",
        409,
      );
    }

    if (
      !shipment.providerShipmentId
    ) {
      throw new AppError(
        "Provider shipment ID is missing.",
        409,
      );
    }

    if (!shipment.awbNumber) {
      throw new AppError(
        "AWB number is missing.",
        409,
      );
    }

    const providerShipmentId =
      shipment.providerShipmentId;

    const awbNumber =
      shipment.awbNumber;

    const logisticsEnvironment = getOperationalEnvironment(
      shipment.environment,
    );

    const provider =
      getLogisticsProvider(
        shipment.provider,
        logisticsEnvironment,
      );

    const result =
      await callProvider(() =>
        provider.generateLabel({
          providerShipmentId:
            providerShipmentId,

          awbNumber:
            awbNumber,
        }),
      );

    if (!result.success) {
      throw new AppError(
        "Unable to generate shipment label.",
        502,
      );
    }

    if (!result.labelUrl) {
      throw new AppError(
        "Shipment label was not returned by the logistics provider.",
        502,
      );
    }

    const labelProviderStatus =
      logisticsEnvironment ===
      "TEST"
        ? "TEST_LABEL_GENERATED"
        : "LABEL_GENERATED";

    const updatedShipment =
      await updateShipmentWithStatusHistory({
        shipmentId:
          shipment.id,

        status:
          "AWB_GENERATED",

        providerStatus:
          labelProviderStatus,

        note:
          "Shipment label generated successfully.",

        shipmentData: {
          labelUrl:
            result.labelUrl,
        },
      });

    return updatedShipment;
  };

// ==========================================
// SCHEDULE PICKUP
// ==========================================

export const scheduleShipmentPickup =
  async (
    orderId: string,
    pickupDate?: string,
  ) => {
    const order =
      await findOrderForPaymentRetry(
        orderId,
      );

    if (!order) {
      throw new AppError(
        "Order not found.",
        404,
      );
    }

    const shipment =
      await findShipmentByOrderId(
        order.id,
      );

    if (!shipment) {
      throw new AppError(
        "Shipment has not been created for this order.",
        409,
      );
    }

    if (
      shipment.status !==
      "AWB_GENERATED"
    ) {
      throw new AppError(
        "Pickup can only be scheduled after AWB generation.",
        409,
      );
    }

    if (
      !shipment.providerShipmentId
    ) {
      throw new AppError(
        "Provider shipment ID is missing.",
        409,
      );
    }

    if (!shipment.awbNumber) {
      throw new AppError(
        "AWB number is missing.",
        409,
      );
    }

    const providerShipmentId =
      shipment.providerShipmentId;

    const awbNumber =
      shipment.awbNumber;

    const logisticsEnvironment = getOperationalEnvironment(
      shipment.environment,
    );

    const provider =
      getLogisticsProvider(
        shipment.provider,
        logisticsEnvironment,
      );

    const result =
      await callProvider(() =>
        provider.schedulePickup({
          providerShipmentId:
            providerShipmentId,

          awbNumber:
            awbNumber,

          pickupDate,
        }),
      );

    if (!result.success) {
      throw new AppError(
        "Unable to schedule shipment pickup.",
        502,
      );
    }

    if (
      !result.pickupScheduled
    ) {
      throw new AppError(
        "Pickup was not scheduled by the logistics provider.",
        502,
      );
    }

    const pickupAt =
      result.pickupDate
        ? new Date(
            `${result.pickupDate}T09:00:00`,
          )
        : new Date();

    const pickupProviderStatus =
      logisticsEnvironment ===
      "TEST"
        ? "TEST_PICKUP_SCHEDULED"
        : "PICKUP_SCHEDULED";

    const updatedShipment =
      await updateShipmentWithStatusHistory({
        shipmentId:
          shipment.id,

        status:
          "PICKUP_SCHEDULED",

        providerStatus:
          pickupProviderStatus,

        note:
          result.pickupDate
            ? `Pickup scheduled for ${result.pickupDate}.`
            : "Pickup scheduled successfully.",

        shipmentData: {
          pickupAt,
        },
      });

    return updatedShipment;
  };

// ==========================================
// CANCEL SHIPMENT
// ==========================================

export const cancelShipment = async (
  orderId: string,
  reason?: string,
) => {
  const order = await findOrderForPaymentRetry(orderId);

  if (!order) {
    throw new AppError("Order not found.", 404);
  }

  const shipment = await findShipmentByOrderId(order.id);

  if (!shipment) {
    throw new AppError(
      "Shipment has not been created for this order.",
      409,
    );
  }

  if (["DELIVERED", "CANCELLED", "RTO", "RTO_DELIVERED"].includes(shipment.status)) {
    throw new AppError(
      `Shipment cannot be cancelled while it is ${shipment.status}.`,
      409,
    );
  }

  if (!shipment.awbNumber) {
    throw new AppError(
      "Shipment cannot be cancelled before an AWB is generated.",
      409,
    );
  }

  const logisticsEnvironment = getOperationalEnvironment(
    shipment.environment,
  );

  const provider = getLogisticsProvider(
    shipment.provider,
    logisticsEnvironment,
  );

  const result = await callProvider(() =>
    provider.cancelShipment({
      providerShipmentId:
        shipment.providerShipmentId ?? undefined,
      awbNumber: shipment.awbNumber ?? undefined,
      providerOrderId: shipment.providerOrderId ?? undefined,
      reason,
    }),
  );

  if (!result.success || !result.cancelled) {
    throw new AppError(
      "Shipment cancellation was not confirmed by the logistics provider.",
      502,
    );
  }

  return updateShipmentWithStatusHistory({
    shipmentId: shipment.id,
    status: "CANCELLED",
    providerStatus:
      logisticsEnvironment === "TEST"
        ? "TEST_CANCELLED"
        : "CANCELLED",
    note: reason
      ? `Shipment cancelled: ${reason}`
      : "Shipment cancelled successfully.",
    shipmentData: {
      cancelledAt: new Date(),
    },
  });
};

