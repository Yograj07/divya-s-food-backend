import type {
  AssignCourierInput,
  AssignCourierResult,
  CancelShipmentInput,
  CancelShipmentResult,
  CourierOption,
  CreateLogisticsOrderInput,
  GenerateLabelInput,
  GenerateLabelResult,
  GetCourierOptionsInput,
  GetTrackingInput,
  LogisticsEnvironment,
  LogisticsOrderResult,
  LogisticsProvider,
  SchedulePickupInput,
  SchedulePickupResult,
  TrackingResult,
} from "../logisticsTypes.js";

import { env } from "../../../config/env.js";

// ==========================================
// SHIPROCKET PRODUCTION PROVIDER
// ==========================================

const SHIPROCKET_BASE_URL =
  "https://apiv2.shiprocket.in/v1/external";

const SHIPROCKET_REQUEST_TIMEOUT_MS = 15_000;

// ==========================================
// RESPONSE TYPES
// ==========================================

type ShiprocketTokenResponse = {
  token?: string;
  [key: string]: unknown;
};

type ShiprocketApiResponse = {
  [key: string]: unknown;
};

export class ShiprocketApiError extends Error {
  public readonly statusCode: number;

  public readonly responseBody: unknown;

  constructor(
    statusCode: number,
    message: string,
    responseBody: unknown,
  ) {
    super(message);

    this.name = "ShiprocketApiError";
    this.statusCode = statusCode;
    this.responseBody = responseBody;

    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ==========================================
// PROVIDER
// ==========================================

export class ShiprocketProductionProvider
  implements LogisticsProvider
{
  readonly name = "SHIPROCKET" as const;

  readonly environment: LogisticsEnvironment =
    "PRODUCTION";

  private accessToken: string | null = null;

  private tokenExpiresAt = 0;

  private authPromise: Promise<string> | null = null;

  private authBlockedUntil = 0;

  private authBlockErrorMessage: string | null = null;

  // ========================================
  // VALIDATE CREDENTIALS
  // ========================================

  private validateCredentials(): void {
    if (!env.shiprocketApiEmail.trim()) {
      throw new Error(
        "SHIPROCKET_API_EMAIL is not configured.",
      );
    }

    if (!env.shiprocketApiPassword.trim()) {
      throw new Error(
        "SHIPROCKET_API_PASSWORD is not configured.",
      );
    }
  }

  // ========================================
  // AUTHENTICATION
  // ========================================

  private async getAccessToken(): Promise<string> {
    this.validateCredentials();

    const now = Date.now();

    if (
      this.accessToken &&
      now < this.tokenExpiresAt
    ) {
      return this.accessToken;
    }

    if (now < this.authBlockedUntil && this.authBlockErrorMessage) {
      throw new Error(this.authBlockErrorMessage);
    }

    if (this.authPromise) {
      return this.authPromise;
    }

    this.authPromise = (async () => {
      try {
        const response = await this.fetchWithTimeout(
          `${SHIPROCKET_BASE_URL}/auth/login`,
          {
            method: "POST",

            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },

            body: JSON.stringify({
              email:
                env.shiprocketApiEmail.trim(),

              password:
                env.shiprocketApiPassword,
            }),
          },
        );

        const responseText =
          await response.text();

        let data: unknown;

        try {
          data = JSON.parse(
            responseText,
          );
        } catch {
          throw new Error(
            `Shiprocket authentication returned invalid JSON. HTTP ${response.status}.`,
          );
        }

        const responseObject =
          this.getRecord(data);

        const token =
          this.readValueAsString(
            responseObject,
            "token",
          );

        if (
          !response.ok ||
          !token
        ) {
          const message =
            this.extractErrorMessage(
              data,
            );

          const formattedError = message
            ? `Shiprocket authentication failed. HTTP ${response.status}: ${message}`
            : `Shiprocket authentication failed. HTTP ${response.status}.`;

          if (
            response.status === 403 ||
            message?.toLowerCase().includes("blocked") ||
            message?.toLowerCase().includes("too many")
          ) {
            // Apply a 60-second cooldown so we don't bombard Shiprocket while account is temporarily blocked
            this.authBlockedUntil = Date.now() + 60_000;
            this.authBlockErrorMessage = formattedError;
          }

          throw new Error(formattedError);
        }

        this.accessToken = token;
        this.authBlockedUntil = 0;
        this.authBlockErrorMessage = null;

        // Shiprocket documents the token as valid
        // for 10 days. Refresh slightly earlier.
        this.tokenExpiresAt =
          now +
          9 *
            24 *
            60 *
            60 *
            1000;

        return token;
      } finally {
        this.authPromise = null;
      }
    })();

    return this.authPromise;
  }

  // ========================================
  // GENERIC API REQUEST
  // ========================================

  private async request<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
    } = {},
  ): Promise<T> {
    const token =
      await this.getAccessToken();

    const response = await this.fetchWithTimeout(
      `${SHIPROCKET_BASE_URL}${path}`,
      {
        method:
          options.method ?? "GET",

        headers: {
          "Content-Type":
            "application/json",

          Accept:
            "application/json",

          Authorization:
            `Bearer ${token}`,
        },

        body:
          options.body !== undefined
            ? JSON.stringify(
                options.body,
              )
            : undefined,
      },
    );

    const responseText =
      await response.text();

    let data: unknown;

    try {
      data = JSON.parse(
        responseText,
      );
    } catch {
      data = {
        rawResponse:
          responseText,
      };
    }

    if (!response.ok) {
      if (response.status === 401) {
        // Cached token has expired or been revoked on Shiprocket's end
        this.accessToken = null;
        this.tokenExpiresAt = 0;
      }

      const apiMessage =
        this.extractErrorMessage(
          data,
        );

      if (
        path === "/orders/create/adhoc"
      ) {
        console.error(
          "Shiprocket create-order request failed.",
          {
            status: response.status,
            responseBody:
              this.sanitizePayload(data),
            requestPayload:
              this.sanitizePayload(
                options.body,
              ),
          },
        );
      }

      throw new ShiprocketApiError(
        response.status,
        apiMessage
          ? `Shiprocket API request failed. HTTP ${response.status}: ${apiMessage}`
          : `Shiprocket API request failed. HTTP ${response.status}.`,
        data,
      );
    }

    return data as T;
  }

  // ========================================
  // CREATE ORDER
  // ========================================

  async createOrder(
    input: CreateLogisticsOrderInput,
  ): Promise<LogisticsOrderResult> {
    // ======================================
    // VALIDATE INPUT
    // ======================================

    const orderId =
      input.orderId
        .trim();

    if (!orderId) {
      throw new Error(
        "Shiprocket order ID is required.",
      );
    }

    if (orderId.length > 20) {
      throw new Error(
        "Shiprocket order ID cannot exceed 20 characters.",
      );
    }

    const pickupLocation =
      input.pickup.name
        .trim();

    if (!pickupLocation) {
      throw new Error(
        "Shiprocket pickup location is required.",
      );
    }

    const pickupPincode =
      input.pickup.pincode
        .trim();

    if (!pickupPincode) {
      throw new Error(
        "Shiprocket pickup pincode is not configured. Add a valid 6-digit seller pickup pincode before creating the shipment.",
      );
    }

    if (!/^\d{6}$/.test(pickupPincode)) {
      throw new Error(
        "Shiprocket pickup pincode must be a valid 6-digit Indian pincode.",
      );
    }

    if (
      !input.consignee.name.trim() ||
      !input.consignee.address.trim() ||
      !input.consignee.city.trim() ||
      !input.consignee.state.trim()
    ) {
      throw new Error(
        "Customer name, address, city, and state are required.",
      );
    }

    if (!/^\d{6}$/.test(input.consignee.pincode.trim())) {
      throw new Error(
        "Customer delivery pincode must be a valid 6-digit Indian pincode.",
      );
    }

    if (!/^[6-9]\d{9}$/.test(input.consignee.mobile.trim())) {
      throw new Error(
        "Customer mobile number must be a valid 10-digit Indian mobile number.",
      );
    }

    if (
      input.consignee.email &&
      !/^\S+@\S+\.\S+$/.test(input.consignee.email.trim())
    ) {
      throw new Error("Customer email address is invalid.");
    }

    const billingPhone =
      input.consignee.mobile
        .trim();

    const customerNameParts =
      input.consignee.name
        .trim()
        .split(/\s+/);

    const billingCustomerName =
      customerNameParts.length > 1
        ? customerNameParts.slice(0, -1).join(" ")
        : customerNameParts[0];

    const billingLastName =
      customerNameParts.length > 1
        ? customerNameParts[customerNameParts.length - 1]
        : customerNameParts[0];

    if (!billingPhone) {
      throw new Error(
        "Customer mobile number is required.",
      );
    }

    const deliveryPincode =
      Number(
        input.consignee.pincode,
      );

    if (
      !Number.isInteger(
        deliveryPincode,
      ) ||
      deliveryPincode <= 0
    ) {
      throw new Error(
        "Invalid customer delivery pincode.",
      );
    }

    const weight =
      Number(
        input.parcel.weightKg,
      );

    if (
      !Number.isFinite(weight) ||
      weight <= 0
    ) {
      throw new Error(
        "Shipment weight must be greater than zero.",
      );
    }

    const length =
      Number(
        input.parcel.lengthCm,
      );

    const breadth =
      Number(
        input.parcel.breadthCm,
      );

    const height =
      Number(
        input.parcel.heightCm,
      );

    if (
      !Number.isFinite(length) ||
      !Number.isFinite(breadth) ||
      !Number.isFinite(height) ||
      length <= 0 ||
      breadth <= 0 ||
      height <= 0
    ) {
      throw new Error(
        "Shipment dimensions must be greater than zero.",
      );
    }

    const orderAmount =
      Number(
        input.payment.orderAmount,
      );

    if (
      !Number.isFinite(
        orderAmount,
      ) ||
      orderAmount <= 0
    ) {
      throw new Error(
        "Order amount must be greater than zero.",
      );
    }

    const codAmount =
      Number(
        input.payment.codAmount,
      );

    if (
      !Number.isFinite(
        codAmount,
      ) ||
      codAmount < 0
    ) {
      throw new Error(
        "Invalid COD amount.",
      );
    }

    if (
      input.payment.mode !== "COD" &&
      input.payment.mode !== "PREPAID"
    ) {
      throw new Error("Invalid Shiprocket payment method.");
    }

    if (
      (input.payment.mode === "COD" &&
        Math.abs(codAmount - orderAmount) > 0.01) ||
      (input.payment.mode === "PREPAID" &&
        codAmount !== 0)
    ) {
      throw new Error(
        "COD amount must equal the order amount for COD orders and be zero for prepaid orders.",
      );
    }

    const subtotal = Number(
      input.payment.subtotal ?? orderAmount,
    );

    const shippingCharges = Number(
      input.payment.shippingCharges ?? 0,
    );

    if (
      !Number.isFinite(subtotal) ||
      subtotal < 0 ||
      !Number.isFinite(shippingCharges) ||
      shippingCharges < 0 ||
      Math.abs(
        subtotal + shippingCharges - orderAmount,
      ) > 0.01
    ) {
      throw new Error(
        "Shiprocket order subtotal, shipping charges, and order amount are inconsistent.",
      );
    }

    // ======================================
    // BUILD ORDER ITEMS
    // ======================================
    //
    // Current logistics interface provides
    // one combined product description and
    // total quantity.
    //
    // Therefore we create one valid
    // Shiprocket order item.
    //
    // ======================================

    const orderItems = (
      input.orderItems?.length
        ? input.orderItems
        : [{
            name:
              input.parcel.productDescription,
            sku: orderId,
            units: input.parcel.quantity,
            sellingPrice: orderAmount,
          }]
    ).map((item) => {
      const name = item.name.trim().slice(0, 120);
      const sku = item.sku.trim();
      const units = Number(item.units);
      const sellingPrice = Number(item.sellingPrice);
      const discount = Number(item.discount ?? 0);
      const tax = Number(item.tax ?? 0);

      if (
        !name ||
        !sku ||
        !Number.isInteger(units) ||
        units <= 0 ||
        !Number.isFinite(sellingPrice) ||
        sellingPrice < 0 ||
        !Number.isFinite(discount) ||
        discount < 0 ||
        !Number.isFinite(tax) ||
        tax < 0
      ) {
        throw new Error("Each Shiprocket order item must contain valid name, SKU, quantity, price, discount, and tax values.");
      }

      return {
        name,
        sku,
        units,
        selling_price: sellingPrice,
        discount,
        tax,
      };
    });

    if (!orderItems.length) {
      throw new Error("At least one Shiprocket order item is required.");
    }

    const itemTotal = orderItems.reduce(
      (total, item) =>
        total +
        item.selling_price * item.units -
        item.discount +
        item.tax,
      0,
    );

    if (
      Math.abs(itemTotal - subtotal) > 0.01
    ) {
      throw new Error(
        "Shiprocket order item totals do not match the order subtotal.",
      );
    }

    // ======================================
    // CREATE PAYLOAD
    // ======================================

    const payload = {
      order_id:
        orderId,

      order_date:
        new Date()
          .toISOString()
          .slice(0, 19)
          .replace("T", " "),

      pickup_location:
        pickupLocation,

      comment:
        "Order created from Divya's Food backend.",

      // ====================================
      // BILLING
      // ====================================

      billing_customer_name:
        billingCustomerName,

      billing_last_name:
        billingLastName,

      billing_address:
        input.consignee.address,

      billing_city:
        input.consignee.city,

      billing_pincode:
        deliveryPincode,

      billing_state:
        input.consignee.state,

      billing_country:
        input.consignee.country,

      billing_email:
        input.consignee.email,

      billing_phone:
        billingPhone,

      // ====================================
      // SHIPPING
      // ====================================

      shipping_is_billing:
        true,

      shipping_customer_name:
        billingCustomerName,

      shipping_last_name:
        billingLastName,

      shipping_address:
        input.consignee.address,

      shipping_city:
        input.consignee.city,

      shipping_pincode:
        deliveryPincode,

      shipping_country:
        input.consignee.country,

      shipping_state:
        input.consignee.state,

      shipping_email:
        input.consignee.email,

      shipping_phone:
        billingPhone,

      // ====================================
      // PRODUCTS
      // ====================================

      order_items: [
        ...orderItems,
      ],

      // ====================================
      // PAYMENT
      // ====================================

      payment_method:
        input.payment.mode,

      // These values are calculated by the order service from the
      // authoritative server-side order totals. Do not recalculate them here.
      order_amount:
        orderAmount,

      cod_amount:
        codAmount,

      sub_total:
        subtotal,

      shipping_charges:
        shippingCharges,

      // ====================================
      // PACKAGE
      // ====================================

      length,

      breadth,

      height,

      weight,
    };

    // ======================================
    // CREATE SHIPROCKET ORDER
    // ======================================

    const response =
      await this.request<ShiprocketApiResponse>(
        "/orders/create/adhoc",
        {
          method: "POST",

          body: payload,
        },
      );

    // ======================================
    // READ RESPONSE IDS
    // ======================================

    const providerOrderId =
      this.findValueAsString(
        response,
        "order_id",
      );

    const providerShipmentId =
      this.findValueAsString(
        response,
        "shipment_id",
      );

    console.info(
      "Shiprocket create-order response received.",
      {
        providerOrderId:
          providerOrderId ?? "[MISSING]",
        providerShipmentId:
          providerShipmentId ?? "[MISSING]",
        responseBody:
          this.sanitizePayload(response),
      },
    );

    if (!providerOrderId) {
      throw new ShiprocketApiError(
        502,
        `Shiprocket order response did not contain a provider order ID. Response: ${JSON.stringify(
          this.sanitizePayload(response),
        )}`,
        response,
      );
    }

    if (!providerShipmentId) {
      throw new ShiprocketApiError(
        502,
        "Shiprocket order response did not contain a provider shipment ID.",
        response,
      );
    }

    // This ID is returned by Shiprocket and is used unchanged by every
    // subsequent production API. Never persist generated or test identifiers.
    this.toNumericId(providerShipmentId);

    return {
      success: true,

      providerOrderId,

      providerShipmentId:
        providerShipmentId ??
        undefined,

      rawResponse:
        response,
    };
  }

  // ========================================
  // GET COURIER OPTIONS
  // ========================================

  async getCourierOptions(
    input: GetCourierOptionsInput,
  ): Promise<CourierOption[]> {
    const pickupPincode =
      input.pickupPincode.trim();

    const deliveryPincode =
      input.deliveryPincode.trim();

    if (!pickupPincode) {
      throw new Error(
        "Pickup pincode is required.",
      );
    }

    if (!deliveryPincode) {
      throw new Error(
        "Delivery pincode is required.",
      );
    }

    const params =
      new URLSearchParams({
        pickup_postcode:
          pickupPincode,

        delivery_postcode:
          deliveryPincode,

        cod:
          input.paymentMode === "COD"
            ? "1"
            : "0",

        weight:
          String(
            input.weightKg,
          ),

        declared_value:
          String(
            input.orderAmount,
          ),

        length: String(input.lengthCm),

        breadth: String(input.breadthCm),

        height: String(input.heightCm),
      });

    const requestParameters = {
      pickupPostcode:
        pickupPincode,

      deliveryPostcode:
        deliveryPincode,

      cod:
        input.paymentMode === "COD"
          ? 1
          : 0,

      weight:
        input.weightKg,

      declaredValue:
        input.orderAmount,

      length: input.lengthCm,

      breadth: input.breadthCm,

      height: input.heightCm,
    };

    const response =
      await this.request<ShiprocketApiResponse>(
        `/courier/serviceability/?${params.toString()}`,
      );

    const data =
      this.getRecord(
        response.data,
      );

    const couriers =
      Array.isArray(
        data?.available_courier_companies,
      )
        ? data.available_courier_companies
        : [];

    console.info(
      "Shiprocket serviceability response received.",
      {
        requestParameters,
        courierCompaniesFound:
          couriers.length,
        parsedExpectedPath:
          Array.isArray(
            data?.available_courier_companies,
          ),
        responseBody:
          this.sanitizePayload(response),
      },
    );

    return couriers.map(
      (courier) => ({
        courierId:
          this.readValueAsString(
            courier,
            "courier_company_id",
          ) ?? "",

        courierName:
          this.readValueAsString(
            courier,
            "courier_name",
          ) ??
          "Unknown Courier",

        rate:
          this.readNumber(
            courier.rate,
          ),

        estimatedDeliveryDays:
          this.readNumber(
            courier.estimated_delivery_days,
          ),

        serviceType:
          courier.is_surface === true
            ? "SURFACE"
            : courier.is_surface === false
              ? "AIR"
              : undefined,

        rating:
          this.readNumber(courier.rating),

        codAvailable:
          courier.cod === 1 ||
          courier.cod === true ||
          courier.cod === "1",

        etd:
          this.readValueAsString(courier, "etd") ?? undefined,

        serviceable:
          true,
      }),
    );
  }

  // ========================================
  // ASSIGN COURIER / GENERATE AWB
  // ========================================

  async assignCourier(
    input: AssignCourierInput,
  ): Promise<AssignCourierResult> {
    if (
      !input.providerShipmentId
    ) {
      throw new Error(
        "Provider shipment ID is required for AWB generation.",
      );
    }

    const body: Record<
      string,
      unknown
    > = {
      shipment_id:
        this.toNumericId(
          input.providerShipmentId,
        ),
    };

    if (input.courierId) {
      body.courier_id =
        this.toNumericId(
          input.courierId,
        );
    }

    const response =
      await this.request<ShiprocketApiResponse>(
        "/courier/assign/awb",
        {
          method: "POST",

          body,
        },
      );

    const awbData =
      this.getRecord(
        response.response,
      );

    const awbNumber =
      this.findValueAsString(
        response,
        "awb_code",
      ) ??
      this.findValueAsString(
        response,
        "awb",
      ) ??
      this.findValueAsString(
        awbData,
        "data",
      );

    const courierName =
      this.findValueAsString(
        response,
        "courier_name",
      );

    const assignmentError =
      this.findValueAsString(
        response,
        "awb_assign_error",
      ) ??
      this.extractErrorMessage(
        response,
      );

    if (assignmentError) {
      throw new ShiprocketApiError(
        422,
        `Shiprocket AWB assignment failed: ${assignmentError}`,
        response,
      );
    }

    if (!awbNumber) {
      throw new ShiprocketApiError(
        502,
        "Shiprocket assigned the courier but did not return an AWB.",
        response,
      );
    }

    return {
      success: true,

      courierId:
        input.courierId,

      courierName:
        courierName ??
        undefined,

      awbNumber,

      providerShipmentId:
        input.providerShipmentId,

      rawResponse:
        response,
    };
  }

  // ========================================
  // GENERATE LABEL
  // ========================================

  async generateLabel(
    input: GenerateLabelInput,
  ): Promise<GenerateLabelResult> {
    const response =
      await this.request<ShiprocketApiResponse>(
        "/courier/generate/label",
        {
          method: "POST",

          body: {
            shipment_id: [
              this.toNumericId(
                input.providerShipmentId,
              ),
            ],
          },
        },
      );

    const labelUrl =
      this.findValueAsString(
        response,
        "label_url",
      ) ??
      this.findValueAsString(
        response,
        "url",
      );

    if (!labelUrl) {
      throw new ShiprocketApiError(
        502,
        "Shiprocket label request succeeded but no label URL was returned.",
        response,
      );
    }

    return {
      success: true,

      labelUrl,

      rawResponse:
        response,
    };
  }

  // ========================================
  // SCHEDULE PICKUP
  // ========================================

  async schedulePickup(
    input: SchedulePickupInput,
  ): Promise<SchedulePickupResult> {
    const body: Record<
      string,
      unknown
    > = {
      shipment_id: [
        this.toNumericId(
          input.providerShipmentId,
        ),
      ],
    };

    if (input.pickupDate) {
      body.pickup_date = [
        input.pickupDate,
      ];
    }

    try {
      const response =
        await this.request<ShiprocketApiResponse>(
          "/courier/generate/pickup",
          {
            method: "POST",

            body,
          },
        );

      const pickupDate =
        input.pickupDate ??
        new Date()
          .toISOString()
          .slice(0, 10);

      return {
        success: true,

        pickupScheduled:
          true,

        pickupDate,

        rawResponse:
          response,
      };
    } catch (error) {
      if (
        error instanceof ShiprocketApiError &&
        this.isAlreadyInPickupQueueError(error)
      ) {
        const pickupDate =
          input.pickupDate ??
          new Date()
            .toISOString()
            .slice(0, 10);

        return {
          success: true,

          pickupScheduled:
            true,

          pickupDate,

          rawResponse:
            error.responseBody,
        };
      }

      throw error;
    }
  }

  private isAlreadyInPickupQueueError(error: ShiprocketApiError): boolean {
    if (error.statusCode !== 400) {
      return false;
    }

    const message = (error.message ?? "").toLowerCase();
    if (
      message.includes("already in pickup queue") ||
      message.includes("already in queue")
    ) {
      return true;
    }

    const responseBodyStr =
      typeof error.responseBody === "string"
        ? error.responseBody.toLowerCase()
        : JSON.stringify(error.responseBody ?? "").toLowerCase();

    return (
      responseBodyStr.includes("already in pickup queue") ||
      responseBodyStr.includes("already in queue")
    );
  }

  // ========================================
  // TRACKING
  // ========================================

  async getTracking(
    input: GetTrackingInput,
  ): Promise<TrackingResult> {
    if (!input.awbNumber) {
      throw new Error(
        "AWB number is required for Shiprocket tracking.",
      );
    }

    const response =
      await this.request<ShiprocketApiResponse>(
        `/courier/track/awb/${encodeURIComponent(
          input.awbNumber,
        )}`,
      );

    const trackingData =
      this.getRecord(
        response.tracking_data,
      );

    const shipmentTrack =
      trackingData?.shipment_track;

    const track =
      Array.isArray(
        shipmentTrack,
      )
        ? this.getRecord(
            shipmentTrack[0],
          )
        : undefined;

    const currentStatus =
      this.readValueAsString(
        track,
        "current_status",
      ) ??
      "UNKNOWN";

    const providerStatus =
      this.readValueAsString(
        track,
        "status",
      ) ??
      currentStatus;

    const trackingUrl =
      this.readValueAsString(
        trackingData,
        "track_url",
      );

    const courierName =
      this.readValueAsString(track, "courier_name") ??
      this.readValueAsString(trackingData, "courier_name");

    const expectedDelivery =
      this.readValueAsString(track, "etd") ??
      this.readValueAsString(track, "estimated_delivery_date") ??
      this.readValueAsString(trackingData, "etd") ??
      this.readValueAsString(trackingData, "estimated_delivery_date");

    const events =
      this.parseTrackingEvents(
        trackingData,
      );

    return {
      success: true,

      currentStatus,

      providerStatus,

      awbNumber:
        input.awbNumber,

      courierName: courierName ?? undefined,

      expectedDelivery: expectedDelivery ?? undefined,

      trackingUrl:
        trackingUrl ??
        undefined,

      events,

      rawResponse:
        response,
    };
  }

  // ========================================
  // CANCEL SHIPMENT
  // ========================================

  async cancelShipment(
    input: CancelShipmentInput,
  ): Promise<CancelShipmentResult> {
    if (!input.awbNumber) {
      throw new Error(
        "AWB number is required to cancel a Shiprocket shipment.",
      );
    }

    const response =
      await this.request<ShiprocketApiResponse>(
        "/orders/cancel/shipment/awbs",
        {
          method: "POST",

          body: {
            awbs: [
              input.awbNumber,
            ],
          },
        },
      );

    return {
      success: true,

      cancelled: true,

      rawResponse:
        response,
    };
  }

  // ========================================
  // HELPERS
  // ========================================

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      SHIPROCKET_REQUEST_TIMEOUT_MS,
    );

    try {
      return await fetch(url, {
        ...init,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ShiprocketApiError(
          504,
          `Shiprocket request timed out after ${SHIPROCKET_REQUEST_TIMEOUT_MS / 1000} seconds. The operation outcome may be unknown; reconcile before retrying a create or AWB request.`,
          { timeout: true },
        );
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }

  }

  private readValueAsString(
    object:
      | Record<string, unknown>
      | undefined,
    key: string,
  ): string | null {
    if (!object) {
      return null;
    }

    const value =
      object[key];

    if (
      typeof value === "string"
    ) {
      const normalized =
        value.trim();

      return normalized.length > 0
        ? normalized
        : null;
    }

    if (
      typeof value === "number" &&
      Number.isFinite(value)
    ) {
      return String(value);
    }

    return null;
  }

  private sanitizePayload(
    value: unknown,
  ): unknown {
    if (Array.isArray(value)) {
      return value.map((item) =>
        this.sanitizePayload(item),
      );
    }

    const record = this.getRecord(value);

    if (!record) {
      return value;
    }

    const sanitized: Record<string, unknown> = {};

    for (const [key, entry] of Object.entries(record)) {
      if (/password|token|authorization|secret/i.test(key)) {
        sanitized[key] = "[REDACTED]";
      } else if (/email/i.test(key)) {
        sanitized[key] = "[REDACTED_EMAIL]";
      } else if (/phone|mobile/i.test(key)) {
        sanitized[key] = "[REDACTED_PHONE]";
      } else {
        sanitized[key] = this.sanitizePayload(entry);
      }
    }

    return sanitized;
  }

  private readNestedValueAsString(
    object:
      | Record<string, unknown>
      | undefined,
    parentKey: string,
    childKey: string,
  ): string | null {
    if (!object) {
      return null;
    }

    const parent =
      this.getRecord(
        object[parentKey],
      );

    return this.readValueAsString(
      parent,
      childKey,
    );
  }

  private findValueAsString(
    value: unknown,
    key: string,
    depth = 0,
  ): string | null {
    if (Array.isArray(value)) {
      if (depth >= 4) {
        return null;
      }

      for (const child of value) {
        const nestedValue =
          this.findValueAsString(
            child,
            key,
            depth + 1,
          );

        if (nestedValue) {
          return nestedValue;
        }
      }

      return null;
    }

    const record = this.getRecord(value);

    if (!record) {
      return null;
    }

    const directValue =
      this.readValueAsString(record, key);

    if (directValue) {
      return directValue;
    }

    if (depth >= 4) {
      return null;
    }

    for (const child of Object.values(record)) {
      const nestedValue =
        this.findValueAsString(
          child,
          key,
          depth + 1,
        );

      if (nestedValue) {
        return nestedValue;
      }
    }

    return null;
  }

  private getRecord(
    value: unknown,
  ):
    | Record<string, unknown>
    | undefined {
    if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value)
    ) {
      return value as Record<
        string,
        unknown
      >;
    }

    return undefined;
  }

  private toNumericId(
    value: string,
  ): number {
    const numericValue =
      Number(value);

    if (
      !Number.isSafeInteger(numericValue) ||
      numericValue <= 0 ||
      !/^\d+$/.test(value.trim())
    ) {
      throw new Error(
        "Shiprocket returned an invalid shipment ID. Courier assignment was not attempted.",
      );
    }

    return numericValue;
  }

  private readNumber(
    value: unknown,
  ): number | undefined {
    if (
      typeof value === "number" &&
      Number.isFinite(value)
    ) {
      return value;
    }

    if (
      typeof value === "string"
    ) {
      const parsed =
        Number(value);

      if (
        Number.isFinite(parsed)
      ) {
        return parsed;
      }
    }

    return undefined;
  }

  private extractErrorMessage(
    data: unknown,
  ): string | null {
    const object =
      this.getRecord(data);

    if (!object) {
      return null;
    }

    const assignmentError =
      this.findValueAsString(
        object,
        "awb_assign_error",
      );

    if (assignmentError) {
      return assignmentError;
    }

    const errors =
      object.errors;

    if (
      typeof errors === "string"
    ) {
      return errors;
    }

    if (
      Array.isArray(errors)
    ) {
      const messages =
        errors
          .map((item) => {
            if (
              typeof item ===
              "string"
            ) {
              return item;
            }

            const record =
              this.getRecord(item);

            if (!record) {
              return null;
            }

            return (
              this.readValueAsString(
                record,
                "message",
              ) ??
              this.readValueAsString(
                record,
                "error",
              )
            );
          })
          .filter(
            (
              message,
            ): message is string =>
              Boolean(message),
          );

      if (
        messages.length > 0
      ) {
        return messages.join(
          "; ",
        );
      }
    }

    const errorFields =
      this.getRecord(errors);

    if (errorFields) {
      const messages =
        Object.entries(errorFields)
          .map(([field, value]) => {
            const values = Array.isArray(value)
              ? value
              : [value];

            const text = values
              .map((entry) =>
                typeof entry === "string"
                  ? entry
                  : this.readValueAsString(
                      this.getRecord(entry),
                      "message",
                    ) ??
                    this.readValueAsString(
                      this.getRecord(entry),
                      "error",
                    ),
              )
              .filter(
                (entry): entry is string =>
                  Boolean(entry),
              )
              .join(", ");

            return text
              ? `${field}: ${text}`
              : null;
          })
          .filter(
            (message): message is string =>
              Boolean(message),
          );

      if (messages.length > 0) {
        return messages.join("; ");
      }
    }

    const directMessage =
      this.readValueAsString(
        object,
        "message",
      );

    if (directMessage) {
      return directMessage;
    }

    const error =
      this.readValueAsString(
        object,
        "error",
      );

    if (error) {
      return error;
    }

    const response =
      this.getRecord(
        object.response,
      );

    if (response) {
      return (
        this.readValueAsString(
          response,
          "message",
        ) ??
        this.readValueAsString(
          response,
          "error",
        )
      );
    }

    return null;
  }

  private parseTrackingEvents(
    trackingData:
      | Record<string, unknown>
      | undefined,
  ) {
    if (!trackingData) {
      return [];
    }

    const rawEvents =
      trackingData.shipment_track_activities;

    if (
      !Array.isArray(
        rawEvents,
      )
    ) {
      return [];
    }

    return rawEvents
      .map((event) => {
        const record =
          this.getRecord(event);

        if (!record) {
          return null;
        }

        const status =
          this.readValueAsString(
            record,
            "activity",
          ) ??
          this.readValueAsString(
            record,
            "status",
          ) ??
          "UNKNOWN";

        const providerStatus =
          this.readValueAsString(
            record,
            "status",
          );

        const description =
          this.readValueAsString(
            record,
            "activity",
          );

        const location =
          this.readValueAsString(
            record,
            "location",
          );

        const timestamp =
          this.readValueAsString(
            record,
            "date",
          ) ??
          this.readValueAsString(
            record,
            "timestamp",
          );

        return {
          status,

          providerStatus:
            providerStatus ??
            undefined,

          description:
            description ??
            undefined,

          location:
            location ??
            undefined,

          timestamp:
            timestamp ??
            undefined,
        };
      })
      .filter(
        (
          event,
        ): event is NonNullable<
          typeof event
        > =>
          event !== null,
      );
  }
}

// ==========================================
// DEFAULT PRODUCTION PROVIDER
// ==========================================

export const shiprocketProductionProvider =
  new ShiprocketProductionProvider();
