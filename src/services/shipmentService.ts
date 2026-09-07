import { AppError } from "../utils/AppError.js";
import { env } from "../config/env.js";
import { findOrderForPaymentRetry } from "../repositories/orderRepository.js";
import { calculateAutomaticPickupDate } from "./logistics/automaticPickupCalculator.js";

import {
  createShipment,
  getShipmentAttemptCount,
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
  LogisticsProviderName,
  TrackingResult,
} from "./logistics/logisticsTypes.js";

import {
  ShiprocketApiError,
} from "./logistics/shiprocket/shiprocketProductionProvider.js";
import { ShadowfaxApiError } from "./logistics/shadowfax/shadowfaxProvider.js";
import { generateShadowfaxCustomLabelPdf } from "./logistics/shadowfax/shadowfaxLabelGenerator.js";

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

    if (error instanceof ShadowfaxApiError) {
      throw new AppError(error.message, error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 502);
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

const getShadowfaxTestPincodeOverride = (
  value: string,
  label: string,
) => {
  const pincode = value.trim();

  if (!pincode) {
    return undefined;
  }

  if (!/^\d{6}$/.test(pincode)) {
    throw new AppError(
      `Shadowfax TEST ${label} pincode must be a valid 6-digit pincode.`,
      503,
    );
  }

  return pincode;
};

const getPickupConfiguration = (
  environment: "TEST" | "PRODUCTION",
  provider: LogisticsProviderName = "SHIPROCKET",
) => {
  const pickup = {
    name: env.shiprocketPickupLocation.trim(),
    address: env.shiprocketPickupAddress.trim(),
    city: env.shiprocketPickupCity.trim(),
    state: env.shiprocketPickupState.trim(),
    pincode:
      provider === "SHADOWFAX" && environment === "TEST"
        ? getShadowfaxTestPincodeOverride(
            env.shadowfaxTestPickupPincode,
            "pickup",
          ) ?? env.shiprocketPickupPincode.trim()
        : env.shiprocketPickupPincode.trim(),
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
  provider: LogisticsProviderName = "SHIPROCKET",
) => {
  const runtimeEnvironment = provider === "SHADOWFAX"
    ? env.shadowfaxEnvironment
    : getShiprocketEnvironment();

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
    selectedProvider: LogisticsProviderName,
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

    const retryingCancelledShipment =
      existingShipment?.status === "CANCELLED";

    // An order cancelled because its previous provider shipment was cancelled
    // may be retried. A separately cancelled order may not be shipped.
    if (
      order.status === "CANCELLED" &&
      !retryingCancelledShipment
    ) {
      throw new AppError(
        "Cancelled orders cannot be shipped.",
        409,
      );
    }

    if (
      existingShipment &&
      existingShipment.status !== "FAILED" &&
      existingShipment.status !== "CANCELLED"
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

    if (
      existingShipment?.providerOrderId &&
      !retryingCancelledShipment
    ) {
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

    let localShipment = retryingCancelledShipment
      ? null
      : existingShipment;

    let providerOrderReference = order.orderNumber;

    if (!localShipment) {
      try {
        localShipment = await createShipment({
          orderId: order.id,
          provider: selectedProvider,
          environment: selectedProvider === "SHADOWFAX"
            ? env.shadowfaxEnvironment
            : env.shiprocketEnvironment === "PRODUCTION" ? "PRODUCTION" : "TEST",
          status: "NOT_CREATED",
          providerStatus: "PENDING_CREATE",
        });
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "P2002"
        ) {
          const currentShipment = await findShipmentByOrderId(order.id);

          if (currentShipment && currentShipment.status !== "CANCELLED") {
            return currentShipment;
          }

          throw new AppError(
            "A replacement shipment could not be started because the shipment database still permits only one shipment per order. Apply the shipment retry migration and try again.",
            409,
          );
        }

        throw error;
      }

      if (retryingCancelledShipment) {
        const attemptNumber = await getShipmentAttemptCount(order.id);
        providerOrderReference = `${order.orderNumber}-R${attemptNumber}`;
      }
    }

    if (providerOrderReference.length > 20) {
      const retryMatch = providerOrderReference.match(/-R\d+$/);
      const retrySuffix = retryMatch ? retryMatch[0] : "";
      const maxBaseLen = 20 - retrySuffix.length;
      const clean = order.orderNumber.replace(/[^A-Za-z0-9]/g, "");
      const uniqueTail = clean.slice(-(maxBaseLen - 3));
      providerOrderReference = `DF-${uniqueTail}${retrySuffix}`;
    }


    let logisticsEnvironment: "TEST" | "PRODUCTION" =
      selectedProvider === "SHADOWFAX"
        ? env.shadowfaxEnvironment
        : env.shiprocketEnvironment === "PRODUCTION"
        ? "PRODUCTION"
        : "TEST";
    let pickup: ReturnType<typeof getPickupConfiguration>["pickup"];

    try {
      logisticsEnvironment =
        selectedProvider === "SHADOWFAX"
          ? env.shadowfaxEnvironment
          : getShiprocketEnvironment();
      ({ pickup } = getPickupConfiguration(
        logisticsEnvironment,
        selectedProvider,
      ));
    } catch (error) {

      await updateShipmentWithStatusHistory({
        shipmentId: localShipment.id,
        status: "FAILED",
        providerStatus: "CREATE_ORDER_BLOCKED",
        note: "Shipment creation blocked before provider API call.",
        shipmentData: {
          provider: selectedProvider,
          environment: logisticsEnvironment,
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

    const deliveryPincode =
      selectedProvider === "SHADOWFAX" && logisticsEnvironment === "TEST"
        ? getShadowfaxTestPincodeOverride(
            env.shadowfaxTestDeliveryPincode,
            "delivery",
          ) ?? order.address.pinCode
        : order.address.pinCode;

    const provider = getLogisticsProvider(
      selectedProvider,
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
          providerOrderReference,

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
          uniqueCode:
            selectedProvider === "SHADOWFAX"
              ? env.shadowfaxPickupUniqueCode
              : undefined,
        },

        // ======================================
        // CONSIGNEE
        // ======================================

        consignee: {
          name:
            order.address.fullName,

          address: [
            order.address.addressLine1,
          ]
            .filter(Boolean)
            .join(", "),

          addressLine2: [
            order.address.addressLine2,
            order.address.landmark,
          ]
            .filter(Boolean)
            .join(", ") ||
            undefined,

          city:
            order.address.city,

          state:
            order.address.state,

          pincode:
            deliveryPincode,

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
          provider: selectedProvider,
          environment: logisticsEnvironment,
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

      if (error instanceof ShadowfaxApiError) {
        // Preserve the provider's actionable validation/authentication message
        // while translating it into the application's operational error type.
        // Raw provider errors otherwise fall through to Express as HTTP 500.
        throw new AppError(
          error.message,
          error.statusCode >= 400 && error.statusCode < 500
            ? error.statusCode
            : 502,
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
      selectedProvider === "SHIPROCKET" && (!providerResult.providerShipmentId || !/^\d+$/.test(providerResult.providerShipmentId))
    ) {
      await updateShipmentWithStatusHistory({
        shipmentId: localShipment.id,
        status: "FAILED",
        providerStatus: "CREATE_ORDER_FAILED",
        note: "Shiprocket returned an invalid shipment ID; courier assignment was not attempted.",
        shipmentData: {
          provider: selectedProvider,
          environment: logisticsEnvironment,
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

    const shadowfaxCreatedProviderStatus =
      logisticsEnvironment === "TEST"
        ? "TEST_AWB_GENERATED"
        : "AWB_GENERATED";

    await updateShipmentWithStatusHistory({
        shipmentId: localShipment.id,
        status: selectedProvider === "SHADOWFAX" ? "AWB_GENERATED" : "CREATED",
        providerStatus: selectedProvider === "SHADOWFAX" ? shadowfaxCreatedProviderStatus : createdProviderStatus,
        note: selectedProvider === "SHADOWFAX"
          ? logisticsEnvironment === "TEST"
            ? "Shipment order and AWB created successfully in Shadowfax staging environment."
            : "Shipment order and AWB created successfully in Shadowfax production environment."
          : logisticsEnvironment === "TEST"
            ? "Shipment order created successfully in Shiprocket test environment."
            : "Shipment order created successfully in Shiprocket production environment.",
        shipmentData: {
          provider: selectedProvider,
          environment: logisticsEnvironment,
          providerOrderId: providerResult.providerOrderId,
          providerShipmentId: providerResult.providerShipmentId ?? null,
          awbNumber: providerResult.awbNumber ?? null,
          trackingUrl: providerResult.trackingUrl ?? null,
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
    shipment.provider,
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

  const logisticsEnvironment = getOperationalEnvironment(shipment.environment, shipment.provider);
  const provider = getLogisticsProvider(shipment.provider, logisticsEnvironment);
  const result = (await callProvider(() =>
    provider.getTracking({
      awbNumber: shipment.awbNumber ?? undefined,
      providerShipmentId: shipment.providerShipmentId ?? undefined,
      providerOrderId: shipment.providerOrderId ?? undefined,
    }),
  )) as TrackingResult;

  if (result && !result.trackingUrl && shipment.provider === "SHADOWFAX" && shipment.awbNumber) {
    result.trackingUrl = `https://tracker.shadowfax.in/#/track?awb=${encodeURIComponent(shipment.awbNumber)}`;
  }

  return result;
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
      shipment.provider,
    );

    const { pickup } =
      getPickupConfiguration(logisticsEnvironment, shipment.provider);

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
          shipment.provider === "SHADOWFAX" && logisticsEnvironment === "TEST"
            ? getShadowfaxTestPincodeOverride(
                env.shadowfaxTestDeliveryPincode,
                "delivery",
              ) ?? order.address.pinCode
            : order.address.pinCode,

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
      shipment.provider,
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

        note: `Courier assigned: ${
          result.courierName ?? normalizedCourierId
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

    let finalShipment = updatedShipment;

    // ========================================
    // AUTOMATIC PICKUP SCHEDULING (SHIPROCKET)
    // ========================================

    if (shipment.provider === "SHIPROCKET" && result.awbNumber) {
      try {
        const targetPickupDate = calculateAutomaticPickupDate(order.createdAt);
        const finalProviderShipmentId =
          result.providerShipmentId ?? shipment.providerShipmentId;

        const pickupResult = await callProvider(() =>
          provider.schedulePickup({
            providerShipmentId: finalProviderShipmentId,
            awbNumber: result.awbNumber!,
            pickupDate: targetPickupDate,
          })
        );

        if (pickupResult.success && pickupResult.pickupScheduled) {
          const actualPickupDateStr = pickupResult.pickupDate || targetPickupDate;
          const pickupAt = new Date(`${actualPickupDateStr}T09:00:00+05:30`);
          const pickupProviderStatus =
            logisticsEnvironment === "TEST"
              ? "TEST_PICKUP_SCHEDULED"
              : "PICKUP_SCHEDULED";

          finalShipment = await updateShipmentWithStatusHistory({
            shipmentId: shipment.id,
            status: "PICKUP_SCHEDULED",
            providerStatus: pickupProviderStatus,
            note: `Pickup automatically scheduled for ${actualPickupDateStr}.`,
            shipmentData: {
              pickupAt,
            },
          });
        }
      } catch (pickupError) {
        console.error(
          "Automatic pickup scheduling failed during courier assignment:",
          pickupError instanceof Error ? pickupError.message : pickupError,
        );
      }
    }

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

    return finalShipment;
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
      !["AWB_GENERATED", "PICKUP_SCHEDULED"].includes(shipment.status)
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
      shipment.provider,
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
          shipment.status,

        providerStatus:
          labelProviderStatus,

        note:
          "Shipment label generated successfully.",

        shipmentData: {
          labelUrl:
            result.labelUrl,
        },
      });

    return {
      shipment: updatedShipment,
      labelUrl: result.labelUrl,
    };
  };

// ==========================================
// SCHEDULE PICKUP
// ==========================================

export const scheduleShipmentPickup =
  async (
    orderId: string,
    _pickupDate?: string,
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

    // Idempotency: if pickup is already scheduled, return current shipment directly
    if (shipment.status === "PICKUP_SCHEDULED") {
      return shipment;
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
      shipment.provider,
    );

    const provider =
      getLogisticsProvider(
        shipment.provider,
        logisticsEnvironment,
      );

    const targetPickupDate = calculateAutomaticPickupDate(order.createdAt);

    const result =
      await callProvider(() =>
        provider.schedulePickup({
          providerShipmentId:
            providerShipmentId,

          awbNumber:
            awbNumber,

          pickupDate: targetPickupDate,
        }),
      );

    if (!result.success) {
      throw new AppError("Unable to schedule shipment pickup.", 502);
    }

    if (!result.pickupScheduled) {
      throw new AppError("Pickup was not scheduled by the logistics provider.", 502);
    }

    const actualPickupDateStr = result.pickupDate || targetPickupDate;
    const pickupAt = new Date(`${actualPickupDateStr}T09:00:00+05:30`);

    const pickupProviderStatus =
      logisticsEnvironment === "TEST"
        ? "TEST_PICKUP_SCHEDULED"
        : "PICKUP_SCHEDULED";

    const updatedShipment = await updateShipmentWithStatusHistory({
      shipmentId: shipment.id,
      status: "PICKUP_SCHEDULED",
      providerStatus: pickupProviderStatus,
      note: `Pickup scheduled for ${actualPickupDateStr}.`,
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
    throw new AppError("Shipment has not been created for this order.", 409);
  }

  if (["DELIVERED", "CANCELLED", "RTO", "RTO_DELIVERED"].includes(shipment.status)) {
    throw new AppError(`Shipment cannot be cancelled while it is ${shipment.status}.`, 409);
  }

  if (!shipment.awbNumber) {
    throw new AppError("Shipment cannot be cancelled before an AWB is generated.", 409);
  }

  const logisticsEnvironment = getOperationalEnvironment(
    shipment.environment,
    shipment.provider,
  );

  const provider = getLogisticsProvider(
    shipment.provider,
    logisticsEnvironment,
  );

  const result = await callProvider(() =>
    provider.cancelShipment({
      providerShipmentId: shipment.providerShipmentId ?? undefined,
      awbNumber: shipment.awbNumber ?? undefined,
      providerOrderId: shipment.providerOrderId ?? undefined,
      reason,
    }),
  );

  if (!result.success || !result.cancelled) {
    throw new AppError("Shipment cancellation was not confirmed by the logistics provider.", 502);
  }

  return updateShipmentWithStatusHistory({
    shipmentId: shipment.id,
    status: "CANCELLED",
    providerStatus: logisticsEnvironment === "TEST" ? "TEST_CANCELLED" : "CANCELLED",
    note: reason ? `Shipment cancelled: ${reason}` : "Shipment cancelled successfully.",
    shipmentData: {
      cancelledAt: new Date(),
    },
  });
};

// ==========================================
// GENERATE SHADOWFAX CUSTOM LABEL (PDF)
// ==========================================

export const generateShadowfaxCustomLabelService = async (
  orderId: string,
): Promise<{ pdfBuffer: Buffer; awbNumber: string }> => {
  const order = await findOrderForPaymentRetry(orderId);

  if (!order) {
    throw new AppError("Order not found.", 404);
  }

  const shipment = await findShipmentByOrderId(order.id);

  if (!shipment) {
    throw new AppError("Shipment has not been created for this order.", 409);
  }

  if (shipment.status === "CANCELLED") {
    throw new AppError("A custom label cannot be generated for a cancelled shipment.", 409);
  }

  if (shipment.provider !== "SHADOWFAX") {
    throw new AppError("Custom PDF label generation is only supported for Shadowfax shipments.", 400);
  }

  if (!shipment.awbNumber) {
    throw new AppError("AWB number is missing for this Shadowfax shipment.", 409);
  }

  if (!order.address) {
    throw new AppError("Order delivery address is missing.", 409);
  }

  const sellerAddress = [
    env.shiprocketPickupAddress.trim(),
    env.shiprocketPickupCity.trim(),
    env.shiprocketPickupState.trim(),
  ]
    .filter(Boolean)
    .join(", ") || "Plotno.39/A SHANTINAGAR SIDDHI HONDA SHOWROOM CHITRA BHAVNAGAR";

  const returnAddress = [
    env.shiprocketPickupAddress.trim(),
    env.shiprocketPickupCity.trim(),
    `${env.shiprocketPickupState.trim()}- ${env.shiprocketPickupPincode.trim() || "364004"}`,
  ]
    .filter(Boolean)
    .join(", ") || "Plotno.39/A SHANTINAGAR SIDDHI HONDA SHOWROOM CHITRA BHAVNAGAR, Bhavnagar- 364004";

  const items = order.items.map((item) => ({
    skuId: item.product.slug ? `${item.product.slug}-${item.packId}` : String(item.packId),
    skuName: `${item.productName} - ${item.packName}`,
    quantity: item.quantity,
  }));

  const labelData = {
    orderNumber: order.orderNumber,
    trackingId: order.trackingId,
    paymentMode: (order.payment?.method === "COD" ? "COD" : "PREPAID") as "COD" | "PREPAID",
    grandTotal: Number(order.grandTotal),
    sellerName: env.shiprocketPickupLocation.trim() || "divya's_food",
    sellerGstin: env.shadowfaxSellerGstin.trim() || "24BTVPJ5701J1ZE",
    sellerAddress,
    customerName: order.address.fullName,
    customerPhone: order.address.phone,
    customerAddressLine1: order.address.addressLine1,
    customerAddressLine2: order.address.addressLine2 ?? undefined,
    customerLandmark: order.address.landmark ?? undefined,
    customerCity: order.address.city,
    customerState: order.address.state,
    customerPinCode: order.address.pinCode,
    awbNumber: shipment.awbNumber,
    providerOrderId: shipment.providerOrderId ?? order.orderNumber,
    trackingUrl: shipment.trackingUrl ?? `${env.frontendUrl}/track-order?trackingId=${order.trackingId}`,
    returnAddress,
    items,
  };

  const pdfBuffer = await generateShadowfaxCustomLabelPdf(labelData);

  return {
    pdfBuffer,
    awbNumber: shipment.awbNumber,
  };
};

