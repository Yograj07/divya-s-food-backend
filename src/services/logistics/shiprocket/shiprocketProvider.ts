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
  LogisticsOrderResult,
  LogisticsProvider,
  LogisticsEnvironment,
  SchedulePickupInput,
  SchedulePickupResult,
  TrackingResult,
} from "../logisticsTypes.js";

// ==========================================
// SHIPROCKET TEST PROVIDER
// ==========================================
//
// IMPORTANT:
//
// This is a TEST adapter.
//
// It does NOT call Shiprocket's real API.
//
// Once the seller account is verified, this
// provider will be replaced/extended with the
// real Shiprocket API implementation.
//
// The rest of the application will continue
// using the LogisticsProvider interface.
// ==========================================

const TEST_PREFIX = "TEST-SR";

const getTestFailure = () =>
  process.env.SHIPROCKET_TEST_FAILURE
    ?.trim()
    .toUpperCase();

const createTestId = (prefix: string) => {
  const timestamp = Date.now();

  const randomPart = Math.random()
    .toString(36)
    .slice(2, 8)
    .toUpperCase();

  return `${TEST_PREFIX}-${prefix}-${timestamp}-${randomPart}`;
};

export class ShiprocketTestProvider
  implements LogisticsProvider
{
  readonly name = "SHIPROCKET" as const;

  readonly environment: LogisticsEnvironment =
    "TEST";

  // ==========================================
  // CREATE ORDER
  // ==========================================

  async createOrder(
    input: CreateLogisticsOrderInput,
  ): Promise<LogisticsOrderResult> {
    const providerOrderId =
      `${TEST_PREFIX}-ORDER-${input.orderId}`;

    const providerShipmentId =
      createTestId("SHIPMENT");

    return {
      success: true,

      providerOrderId,

      providerShipmentId,

      rawResponse: {
        test: true,

        message:
          "Test Shiprocket order created successfully.",

        order_id: input.orderId,

        provider_order_id: providerOrderId,

        provider_shipment_id:
          providerShipmentId,
      },
    };
  }

  // ==========================================
  // GET COURIER OPTIONS
  // ==========================================

  async getCourierOptions(
    input: GetCourierOptionsInput,
  ): Promise<CourierOption[]> {
    // Keep parameters referenced so TypeScript
    // and future implementation remain clear.

    void input;

    if (getTestFailure() === "NO_COURIER") {
      return [];
    }

    return [
      {
        courierId: "TEST-101",

        courierName: "Test Express",

        rate: 75,

        estimatedDeliveryDays: 3,

        serviceType: "SURFACE",

        rating: 4.6,

        codAvailable: true,

        serviceable: true,

      },

      {
        courierId: "TEST-102",

        courierName: "Test Fast Delivery",

        rate: 95,

        estimatedDeliveryDays: 2,

        serviceType: "AIR",

        rating: 4.5,

        codAvailable: true,

        serviceable: true,

      },

      {
        courierId: "TEST-103",

        courierName: "Test Economy",

        rate: 60,

        estimatedDeliveryDays: 5,

        serviceType: "SURFACE",

        rating: 4.2,

        codAvailable: true,

        serviceable: true,

      },
    ];
  }

  // ==========================================
  // ASSIGN COURIER
  // ==========================================

  async assignCourier(
    input: AssignCourierInput,
  ): Promise<AssignCourierResult> {
    if (getTestFailure() === "AWB_FAILURE") {
      throw new Error(
        "Shiprocket AWB assignment failed: simulated courier provider rejection.",
      );
    }

    if (getTestFailure() === "WALLET_FAILURE") {
      throw new Error(
        "Shiprocket wallet balance is insufficient. Minimum required balance is Rs 100.",
      );
    }

    const courierMap: Record<
      string,
      string
    > = {
      "TEST-101": "Test Express",
      "TEST-102": "Test Fast Delivery",
      "TEST-103": "Test Economy",
    };

    const courierName =
      courierMap[input.courierId] ??
      "Test Courier";

    const awbNumber =
      createTestId("AWB");

    return {
      success: true,

      courierId: input.courierId,

      courierName,

      awbNumber,

      providerShipmentId:
        input.providerShipmentId ??
        createTestId("SHIPMENT"),

      rawResponse: {
        test: true,

        message:
          "Test courier assigned successfully.",

        courier_id: input.courierId,

        courier_name: courierName,

        awb: awbNumber,
      },
    };
  }

  // ==========================================
  // GENERATE LABEL
  // ==========================================

  async generateLabel(
    input: GenerateLabelInput,
  ): Promise<GenerateLabelResult> {
    if (getTestFailure() === "LABEL_FAILURE") {
      throw new Error(
        "Shipment label generation failed: simulated provider rejection.",
      );
    }

    const labelId =
      createTestId("LABEL");

    return {
      success: true,

      labelUrl:
        `test://shiprocket/label/${labelId}`,

      rawResponse: {
        test: true,

        shipment_id:
          input.providerShipmentId,

        awb:
          input.awbNumber ?? null,

        label_id:
          labelId,
      },
    };
  }

  // ==========================================
  // SCHEDULE PICKUP
  // ==========================================

  async schedulePickup(
    input: SchedulePickupInput,
  ): Promise<SchedulePickupResult> {
    if (getTestFailure() === "PICKUP_FAILURE") {
      throw new Error(
        "Pickup scheduling failed: simulated provider rejection.",
      );
    }

    const pickupDate =
      input.pickupDate ??
      new Date()
        .toISOString()
        .split("T")[0];

    return {
      success: true,

      pickupScheduled: true,

      pickupDate,

      rawResponse: {
        test: true,

        shipment_id:
          input.providerShipmentId,

        awb:
          input.awbNumber ?? null,

        pickup_date:
          pickupDate,
      },
    };
  }

  // ==========================================
  // TRACKING
  // ==========================================

  async getTracking(
    input: GetTrackingInput,
  ): Promise<TrackingResult> {
    return {
      success: true,

      currentStatus: "CREATED",

      providerStatus: "TEST_CREATED",

      awbNumber:
        input.awbNumber,

      trackingUrl:
        input.awbNumber
          ? `test://shiprocket/tracking/${input.awbNumber}`
          : undefined,

      events: [
        {
          status: "CREATED",

          providerStatus:
            "TEST_CREATED",

          description:
            "Test shipment created.",

          timestamp:
            new Date().toISOString(),
        },
      ],

      rawResponse: {
        test: true,

        shipment_id:
          input.providerShipmentId,

        provider_order_id:
          input.providerOrderId,

        awb:
          input.awbNumber,
      },
    };
  }

  // ==========================================
  // CANCEL SHIPMENT
  // ==========================================

  async cancelShipment(
    input: CancelShipmentInput,
  ): Promise<CancelShipmentResult> {
    if (getTestFailure() === "CANCEL_FAILURE") {
      throw new Error(
        "Shipment cancellation failed: simulated provider rejection.",
      );
    }

    return {
      success: true,

      cancelled: true,

      rawResponse: {
        test: true,

        message:
          "Test shipment cancelled successfully.",

        shipment_id:
          input.providerShipmentId,

        awb:
          input.awbNumber,

        provider_order_id:
          input.providerOrderId,

        reason:
          input.reason ?? null,
      },
    };
  }
}

// ==========================================
// DEFAULT TEST PROVIDER
// ==========================================

export const shiprocketTestProvider =
  new ShiprocketTestProvider();
