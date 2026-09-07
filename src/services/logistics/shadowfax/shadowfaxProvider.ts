import { env } from "../../../config/env.js";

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
  LogisticsAddress,
  LogisticsEnvironment,
  LogisticsOrderItem,
  LogisticsOrderResult,
  LogisticsProvider,
  SchedulePickupInput,
  SchedulePickupResult,
  TrackingEvent,
  TrackingResult,
} from "../logisticsTypes.js";

export class ShadowfaxApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly response?: unknown,
  ) {
    super(message);
    this.name = "ShadowfaxApiError";
  }
}

type ShadowfaxOrderResponse = {
  message?: string;
  errors?: unknown;
  data?: {
    id?: number | string;
    client_order_id?: string;
    awb_number?: string;
    customer_track_url?: string | null;
  };
};

const statusMap: Record<string, string> = {
  new: "CREATED",
  picked: "PICKED_UP",
  assigned_for_pickup: "CREATED",
  assigned_for_seller_pickup: "CREATED",
  ofp: "PICKED_UP",
  recd_at_rev_hub: "IN_TRANSIT",
  item_manifested: "IN_TRANSIT",
  recd_at_fwd_hub: "IN_TRANSIT",
  recd_at_fwd_dc: "IN_TRANSIT",
  recd_at_dc_rts: "RTO",
  bag_in_transit: "IN_TRANSIT",
  bag_received: "IN_TRANSIT",
  bag_received_at_via: "IN_TRANSIT",
  in_transit_return: "RTO",
  pincode_updated: "IN_TRANSIT",
  assigned_for_delivery: "OUT_FOR_DELIVERY",
  ofd: "OUT_FOR_DELIVERY",
  delivered: "DELIVERED",
  cancelled_by_seller: "CANCELLED",
  cancelled_by_customer: "CANCELLED",
  rts: "RTO",
  rts_in_process: "RTO",
  rts_ofd: "RTO",
  rts_d: "RTO_DELIVERED",
  rts_nd: "RTO",
  rto: "RTO",
  rto_in_process: "RTO",
  rto_ofd: "RTO",
  rto_d: "RTO_DELIVERED",
  rto_nd: "RTO",
  lost: "NDR",
  on_hold: "NDR",
  pickup_on_hold: "NDR",
  nc: "NDR",
  na: "NDR",
  pickup_not_attempted: "NDR",
  seller_initiated_delay: "NDR",
  seller_not_contactable: "NDR",
};

const requireConfigured = (
  value: string | undefined,
  name: string,
) => {
  const trimmed = value?.trim() ?? "";

  if (!trimmed) {
    throw new ShadowfaxApiError(
      503,
      `Shadowfax ${name} is not configured.`,
    );
  }

  return trimmed;
};

const formatProviderErrors = (errors: unknown): string => {
  if (!errors) return "Shadowfax rejected the order request.";
  if (typeof errors === "string") return errors;
  if (Array.isArray(errors)) return errors.map(formatProviderErrors).join(", ");
  if (typeof errors === "object") return JSON.stringify(errors);
  return String(errors);
};

const toAddressPayload = (
  address: LogisticsAddress,
  uniqueCode?: string,
) => ({
  name: address.name,
  contact: address.mobile,
  address_line_1: address.address,
  address_line_2: address.addressLine2 ?? "",
  city: address.city,
  state: address.state,
  pincode: Number(address.pincode.trim()),
  latitude: address.latitude ?? "",
  longitude: address.longitude ?? "",
  ...(uniqueCode ? { unique_code: uniqueCode } : {}),
});

const toProductPayload = (
  item: LogisticsOrderItem,
  pickup: LogisticsAddress,
) => ({
  hsn_code: "",
  invoice_no: "",
  sku_name: item.name,
  sku_id: item.sku,
  category: "",
  price: item.sellingPrice,
  seller_details: {
    seller_name: pickup.name,
    seller_address: [pickup.address, pickup.addressLine2]
      .filter(Boolean)
      .join(", "),
    seller_state: pickup.state,
    gstin_number: env.shadowfaxSellerGstin.trim(),
  },
  taxes: {
    cgst: 0,
    sgst: 0,
    igst: 0,
    total_tax: item.tax ?? 0,
  },
  additional_details: {
    requires_extra_care: "False",
    type_extra_care: "",
    quantity: item.units,
  },
});

export class ShadowfaxProvider implements LogisticsProvider {
  readonly name = "SHADOWFAX" as const;

  readonly environment: LogisticsEnvironment;

  private readonly baseUrl: string;

  constructor(environment: LogisticsEnvironment = "TEST") {
    this.environment = environment;
    this.baseUrl = (
      environment === "PRODUCTION"
        ? env.shadowfaxProductionBaseUrl
        : env.shadowfaxStagingBaseUrl
    ).replace(/\/$/, "");
  }

  private async request(
    path: string,
    init: RequestInit = {},
  ): Promise<unknown> {
    const token = requireConfigured(env.shadowfaxApiToken, "API token");

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Token ${token}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });

    const text = await response.text();
    let body: unknown = null;

    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }

    if (!response.ok) {
      const providerBody = body as {
        message?: string;
        detail?: string;
        responseMsg?: string;
      };

      throw new ShadowfaxApiError(
        response.status,
        providerBody?.message ??
          providerBody?.detail ??
          providerBody?.responseMsg ??
          `Shadowfax API request failed (${response.status}).`,
        body,
      );
    }

    return body;
  }

  async createOrder(
    input: CreateLogisticsOrderInput,
  ): Promise<LogisticsOrderResult> {
    const pickupUniqueCode = requireConfigured(
      input.pickup.uniqueCode,
      "pickup unique code",
    );

    const rtsUniqueCode = requireConfigured(
      env.shadowfaxRtsUniqueCode,
      "RTS unique code",
    );

    const totalAmount = input.payment.orderAmount;
    const orderItems =
      input.orderItems && input.orderItems.length > 0
        ? input.orderItems
        : [
            {
              name: input.parcel.productDescription,
              sku: input.orderId,
              units: input.parcel.quantity,
              sellingPrice: totalAmount,
            },
          ];

    const requestBody = {
      order_type: "marketplace",
      order_details: {
        client_order_id: input.orderId,
        actual_weight: Math.round(input.parcel.weightKg * 1000),
        volumetric_weight: Math.round(
          (input.parcel.lengthCm *
            input.parcel.breadthCm *
            input.parcel.heightCm) /
            5000,
        ),
        product_value: input.payment.subtotal ?? totalAmount,
        payment_mode: input.payment.mode === "COD" ? "COD" : "Prepaid",
        cod_amount: input.payment.mode === "COD" ? totalAmount : 0,
        promised_delivery_date: null,
        total_amount: totalAmount,
        eway_bill: "",
        gstin_number: env.shadowfaxSellerGstin.trim(),
        order_service: "regular",
      },
      customer_details: {
        ...toAddressPayload(input.consignee),
        alternate_contact: "",
      },
      pickup_details: toAddressPayload(input.pickup, pickupUniqueCode),
      rts_details: {
        ...toAddressPayload(input.pickup, rtsUniqueCode),
        email: input.pickup.email ?? "",
      },
      product_details: orderItems.map((item) =>
        toProductPayload(item, input.pickup),
      ),
    };

    const response = (await this.request("/v3/clients/orders/", {
      method: "POST",
      body: JSON.stringify(requestBody),
    })) as ShadowfaxOrderResponse;

    if (response.message?.toLowerCase() === "failure") {
      throw new ShadowfaxApiError(
        400,
        formatProviderErrors(response.errors),
        response,
      );
    }

    if (response.message !== "Success") {
      throw new ShadowfaxApiError(
        502,
        `Unexpected Shadowfax order response: ${response.message ?? "missing message"}.`,
        response,
      );
    }

    const data = response.data;

    if (!data?.id || !data.client_order_id || !data.awb_number) {
      throw new ShadowfaxApiError(
        502,
        "Shadowfax order response did not contain data.id, data.client_order_id, and data.awb_number.",
        response,
      );
    }

    const awb = data.awb_number;
    const trackingUrl =
      (data as { customer_track_url?: string | null })?.customer_track_url ||
      (awb ? `https://tracker.shadowfax.in/#/track?awb=${encodeURIComponent(awb)}` : undefined);

    return {
      success: true,
      providerOrderId: String(data.client_order_id),
      providerShipmentId: String(data.id),
      awbNumber: awb,
      trackingUrl,
      rawResponse: response,
    };
  }

  async getCourierOptions(
    input: GetCourierOptionsInput,
  ): Promise<CourierOption[]> {
    const response = await this.request(
      `/v1/clients/serviceability/?service=customer_delivery&page=1&count=10&pincodes=${encodeURIComponent(
        input.deliveryPincode,
      )}`,
    );

    if (!Array.isArray(response)) return [];

    return response.flatMap((entry: { services?: string[] }) =>
      (entry.services ?? []).map((service) => ({
        courierId: service,
        courierName: service,
        serviceable: true,
      })),
    );
  }

  async assignCourier(
    _input: AssignCourierInput,
  ): Promise<AssignCourierResult> {
    throw new ShadowfaxApiError(
      400,
      "Shadowfax assigns AWB during marketplace order creation; courier assignment is not a separate API operation.",
    );
  }

  async generateLabel(
    _input: GenerateLabelInput,
  ): Promise<GenerateLabelResult> {
    throw new ShadowfaxApiError(
      400,
      "Shadowfax labels must be downloaded from the Shadowfax portal for this account.",
    );
  }

  async schedulePickup(
    _input: SchedulePickupInput,
  ): Promise<SchedulePickupResult> {
    throw new ShadowfaxApiError(
      400,
      "Shadowfax pickup scheduling is not documented; pickup is created with the marketplace order.",
    );
  }

  async getTracking(input: GetTrackingInput): Promise<TrackingResult> {
    const awb = input.awbNumber;

    if (!awb) {
      throw new ShadowfaxApiError(
        400,
        "AWB number is required for Shadowfax tracking.",
      );
    }

    const response = (await this.request(
      `/v4/clients/orders/${encodeURIComponent(awb)}/track/`,
    )) as {
      order_details?: {
        awb_number?: string;
        status?: string;
        promised_delivery_date?: string | null;
        customer_track_url?: string | null;
        rider_name?: string | null;
      };
      tracking_details?: Array<{
        created?: string;
        location?: string;
        status_id?: string;
        status?: string;
        remarks?: string;
      }>;
    };

    const details = response.order_details ?? {};
    const trackingAwb = details.awb_number ?? awb;
    const trackingUrl =
      details.customer_track_url ||
      (trackingAwb ? `https://tracker.shadowfax.in/#/track?awb=${encodeURIComponent(trackingAwb)}` : undefined);

    const events: TrackingEvent[] = (response.tracking_details ?? []).map(
      (event) => ({
        status: statusMap[event.status_id ?? ""] ?? "NDR",
        providerStatus: event.status_id,
        description: event.remarks ?? event.status,
        location: event.location,
        timestamp: event.created,
      }),
    );
    const latest = events.at(-1);

    return {
      success: true,
      currentStatus:
        statusMap[details.status ?? ""] ?? latest?.status ?? "NDR",
      providerStatus: details.status,
      awbNumber: trackingAwb,
      expectedDelivery: details.promised_delivery_date ?? undefined,
      trackingUrl,
      events,
      rawResponse: response,
      courierName: details.rider_name ?? undefined,
    };
  }

  async cancelShipment(
    input: CancelShipmentInput,
  ): Promise<CancelShipmentResult> {
    const primaryId = input.awbNumber?.trim() || input.providerOrderId?.trim();
    const fallbackId =
      input.providerOrderId?.trim() && input.providerOrderId?.trim() !== primaryId
        ? input.providerOrderId?.trim()
        : undefined;

    if (!primaryId) {
      throw new ShadowfaxApiError(
        400,
        "AWB number or client order ID is required for Shadowfax cancellation.",
      );
    }

    const cancelRemarks =
      input.reason?.trim() || "Cancelled as per client's request";

    const attemptCancel = async (id: string) => {
      return (await this.request("/v3/clients/orders/cancel/", {
        method: "POST",
        body: JSON.stringify({
          request_id: id,
          cancel_remarks: cancelRemarks,
        }),
      })) as {
        responseCode?: number;
        response_code?: number;
        responseMsg?: string;
        response_msg?: string;
        message?: string;
        status?: string;
      };
    };

    let response: {
      responseCode?: number;
      response_code?: number;
      responseMsg?: string;
      response_msg?: string;
      message?: string;
      status?: string;
    };

    try {
      response = await attemptCancel(primaryId);
    } catch (primaryError) {
      if (fallbackId) {
        try {
          response = await attemptCancel(fallbackId);
        } catch {
          if (input.awbNumber) {
            try {
              const trackResult = await this.getTracking({ awbNumber: input.awbNumber });
              if (
                trackResult.currentStatus === "CANCELLED" ||
                trackResult.providerStatus === "cancelled_by_seller" ||
                trackResult.providerStatus === "cancelled_by_customer"
              ) {
                return {
                  success: true,
                  cancelled: true,
                  rawResponse: trackResult.rawResponse,
                };
              }
            } catch {
              // Ignore tracking check error
            }
          }
          throw primaryError;
        }
      } else {
        if (input.awbNumber) {
          try {
            const trackResult = await this.getTracking({ awbNumber: input.awbNumber });
            if (
              trackResult.currentStatus === "CANCELLED" ||
              trackResult.providerStatus === "cancelled_by_seller" ||
              trackResult.providerStatus === "cancelled_by_customer"
            ) {
              return {
                success: true,
                cancelled: true,
                rawResponse: trackResult.rawResponse,
              };
            }
          } catch {
            // Ignore tracking check error
          }
        }
        throw primaryError;
      }
    }

    const code = response.responseCode ?? response.response_code;
    const msg = (
      response.responseMsg ??
      response.response_msg ??
      response.message ??
      ""
    ).toLowerCase();

    const isSuccess =
      code === 200 ||
      code === 304 ||
      msg.includes("cancelled") ||
      msg.includes("queued") ||
      msg.includes("cancellation phase");

    return {
      success: isSuccess,
      cancelled: isSuccess,
      rawResponse: response,
    };
  }

}

export const shadowfaxTestProvider = new ShadowfaxProvider("TEST");
export const shadowfaxProductionProvider = new ShadowfaxProvider("PRODUCTION");
