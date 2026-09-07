import type {
  ShipmentWebhookStatus,
} from "../../types/shipmentWebhook.js";

export const mapShipmentStatus = (
  status: string | undefined,
): ShipmentWebhookStatus => {
  if (!status) {
    return "UNKNOWN";
  }

  const normalized =
    status
      .trim()
      .toLowerCase();

  switch (normalized) {
    case "created":
      return "CREATED";

    case "courier assigned":
    case "courier_assigned":
    case "assigned":
      return "COURIER_ASSIGNED";

    case "awb assigned":
    case "awb_assigned":
    case "awb generated":
    case "awb_generated":
      return "AWB_GENERATED";

    case "pickup scheduled":
    case "pickup_scheduled":
      return "PICKUP_SCHEDULED";

    case "picked up":
    case "picked_up":
    case "pickup done":
      return "PICKED_UP";

    case "in transit":
    case "in_transit":
    case "shipped":
      return "IN_TRANSIT";

    case "out for delivery":
    case "out_for_delivery":
      return "OUT_FOR_DELIVERY";

    case "delivered":
      return "DELIVERED";

    case "ndr":
    case "non delivery report":
    case "non_delivery_report":
      return "NDR";

    case "rto":
    case "return to origin":
    case "return_to_origin":
      return "RTO";

    case "rto delivered":
    case "rto_delivered":
      return "RTO_DELIVERED";

    case "cancelled":
    case "canceled":
      return "CANCELLED";

    case "failed":
      return "FAILED";

    default:
      return "UNKNOWN";
  }
};