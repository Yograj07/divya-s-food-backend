import { prisma } from "../config/database.js";

// ==========================================
// SHIPMENT INCLUDE
// ==========================================
//
// Common relation shape used whenever a
// shipment is returned to the service layer.
//

const shipmentInclude = {
  order: {
    include: {
      address: true,
      items: {
        include: {
          product: true,
          pack: true,
        },
      },
      payment: true,
    },
  },
  statusHistory: {
    orderBy: {
      createdAt: "asc" as const,
    },
  },
};

// ==========================================
// FIND SHIPMENT BY ID
// ==========================================

export const findShipmentById = async (shipmentId: string) => {
  return prisma.shipment.findUnique({
    where: {
      id: shipmentId,
    },
    include: shipmentInclude,
  });
};

// ==========================================
// FIND SHIPMENT BY ORDER ID
// ==========================================
//
// The current shipment is the newest non-cancelled shipment. If every
// shipment is cancelled, return the newest cancelled shipment so its state
// remains visible and eligible for a replacement.
//

export const findShipmentByOrderId = async (orderId: string) => {
  const activeShipment = await prisma.shipment.findFirst({
    where: {
      orderId,
      status: { not: "CANCELLED" },
    },
    orderBy: { createdAt: "desc" },
    include: shipmentInclude,
  });

  if (activeShipment) {
    return activeShipment;
  }

  return prisma.shipment.findFirst({
    where: { orderId },
    orderBy: { createdAt: "desc" },
    include: shipmentInclude,
  });
};

// ==========================================
// FIND SHIPMENT BY DIVYASFOOD TRACKING ID
// ==========================================
//
// Customer-facing tracking uses the Order's
// trackingId.
//
// Example:
// DFT-XXXXXXXXXXXX
//

export const findShipmentByTrackingId = async (trackingId: string) => {
  const activeShipment = await prisma.shipment.findFirst({
    where: {
      order: {
        trackingId,
      },
      status: { not: "CANCELLED" },
    },
    orderBy: { createdAt: "desc" },
    include: shipmentInclude,
  });

  if (activeShipment) {
    return activeShipment;
  }

  return prisma.shipment.findFirst({
    where: {
      order: { trackingId },
    },
    orderBy: { createdAt: "desc" },
    include: shipmentInclude,
  });
};

export const getShipmentAttemptCount = async (orderId: string) =>
  prisma.shipment.count({ where: { orderId } });

// ==========================================
// FIND BY PROVIDER ORDER ID
// ==========================================
//
// Used when the logistics provider returns
// its own order identifier.
//

export const findShipmentByProviderOrderId = async (
  provider: "SHIPROCKET" | "SHADOWFAX",
  providerOrderId: string,
) => {
  return prisma.shipment.findUnique({
    where: {
      provider_providerOrderId: {
        provider,
        providerOrderId,
      },
    },
    include: shipmentInclude,
  });
};

// ==========================================
// FIND BY PROVIDER SHIPMENT ID
// ==========================================

export const findShipmentByProviderShipmentId = async (
  provider: "SHIPROCKET" | "SHADOWFAX",
  providerShipmentId: string,
) => {
  return prisma.shipment.findUnique({
    where: {
      provider_providerShipmentId: {
        provider,
        providerShipmentId,
      },
    },
    include: shipmentInclude,
  });
};

// ==========================================
// FIND BY AWB
// ==========================================
//
// AWB is kept internally and is primarily used
// for webhook/provider reconciliation.
//

export const findShipmentByAwb = async (
  provider: "SHIPROCKET" | "SHADOWFAX",
  awbNumber: string,
) => {
  return prisma.shipment.findUnique({
    where: {
      provider_awbNumber: {
        provider,
        awbNumber,
      },
    },
    include: shipmentInclude,
  });
};

// ==========================================
// CREATE SHIPMENT
// ==========================================

export const createShipment = async (data: {
  orderId: string;
  provider: "SHIPROCKET" | "SHADOWFAX";
  environment?: "TEST" | "PRODUCTION";
  status?:
    | "NOT_CREATED"
    | "CREATED"
    | "COURIER_ASSIGNED"
    | "AWB_GENERATED"
    | "PICKUP_SCHEDULED"
    | "PICKED_UP"
    | "IN_TRANSIT"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "NDR"
    | "RTO"
    | "RTO_DELIVERED"
    | "CANCELLED"
    | "FAILED";
  providerOrderId?: string;
  providerShipmentId?: string;
  courierId?: string;
  courierName?: string;
  awbNumber?: string;
  trackingUrl?: string;
  labelUrl?: string;
  providerStatus?: string;
}) => {
  return prisma.shipment.create({
    data: {
      orderId: data.orderId,
      provider: data.provider,
      environment: data.environment ?? "TEST",
      status: data.status ?? "NOT_CREATED",
      providerOrderId: data.providerOrderId,
      providerShipmentId: data.providerShipmentId,
      courierId: data.courierId,
      courierName: data.courierName,
      awbNumber: data.awbNumber,
      trackingUrl: data.trackingUrl,
      labelUrl: data.labelUrl,
      providerStatus: data.providerStatus,
    },
    include: shipmentInclude,
  });
};

// ==========================================
// UPDATE SHIPMENT
// ==========================================

export const updateShipment = async (
  shipmentId: string,
  data: {
    status?:
      | "NOT_CREATED"
      | "CREATED"
      | "COURIER_ASSIGNED"
      | "AWB_GENERATED"
      | "PICKUP_SCHEDULED"
      | "PICKED_UP"
      | "IN_TRANSIT"
      | "OUT_FOR_DELIVERY"
      | "DELIVERED"
      | "NDR"
      | "RTO"
      | "RTO_DELIVERED"
      | "CANCELLED"
      | "FAILED";
    provider?: "SHIPROCKET" | "SHADOWFAX";
    environment?: "TEST" | "PRODUCTION";
    providerOrderId?: string | null;
    providerShipmentId?: string | null;
    courierId?: string | null;
    courierName?: string | null;
    awbNumber?: string | null;
    trackingUrl?: string | null;
    labelUrl?: string | null;
    providerStatus?: string | null;
    lastErrorCode?: string | null;
    lastErrorMessage?: string | null;
    bookedAt?: Date | null;
    pickupAt?: Date | null;
    pickedUpAt?: Date | null;
    deliveredAt?: Date | null;
    cancelledAt?: Date | null;
  },
) => {
  return prisma.shipment.update({
    where: {
      id: shipmentId,
    },
    data,
    include: shipmentInclude,
  });
};

// ==========================================
// CREATE SHIPMENT STATUS HISTORY
// ==========================================

export const createShipmentStatusHistory = async (data: {
  shipmentId: string;
  status:
    | "NOT_CREATED"
    | "CREATED"
    | "COURIER_ASSIGNED"
    | "AWB_GENERATED"
    | "PICKUP_SCHEDULED"
    | "PICKED_UP"
    | "IN_TRANSIT"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "NDR"
    | "RTO"
    | "RTO_DELIVERED"
    | "CANCELLED"
    | "FAILED";
  providerStatus?: string;
  note?: string;
}) => {
  return prisma.shipmentStatusHistory.create({
    data: {
      shipmentId: data.shipmentId,
      status: data.status,
      providerStatus: data.providerStatus,
      note: data.note,
    },
  });
};

// ==========================================
// UPDATE SHIPMENT + STATUS HISTORY
// ==========================================
//
// Used for provider status updates.
//
// Both operations happen in one transaction
// so the shipment and its history cannot drift
// apart.
//

export const updateShipmentWithStatusHistory = async (data: {
  shipmentId: string;
  status:
    | "NOT_CREATED"
    | "CREATED"
    | "COURIER_ASSIGNED"
    | "AWB_GENERATED"
    | "PICKUP_SCHEDULED"
    | "PICKED_UP"
    | "IN_TRANSIT"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "NDR"
    | "RTO"
    | "RTO_DELIVERED"
    | "CANCELLED"
    | "FAILED";
  providerStatus?: string;
  note?: string;
  shipmentData?: {
    provider?: "SHIPROCKET" | "SHADOWFAX";
    environment?: "TEST" | "PRODUCTION";
    providerOrderId?: string | null;
    providerShipmentId?: string | null;
    courierId?: string | null;
    courierName?: string | null;
    awbNumber?: string | null;
    trackingUrl?: string | null;
    labelUrl?: string | null;
    lastErrorCode?: string | null;
    lastErrorMessage?: string | null;
    bookedAt?: Date | null;
    pickupAt?: Date | null;
    pickedUpAt?: Date | null;
    deliveredAt?: Date | null;
    cancelledAt?: Date | null;
  };
}) => {
  return prisma.$transaction(async (tx) => {
    const shipment = await tx.shipment.update({
      where: {
        id: data.shipmentId,
      },
      data: {
        status: data.status,
        providerStatus: data.providerStatus,
        ...data.shipmentData,
      },
      include: shipmentInclude,
    });

    await tx.shipmentStatusHistory.create({
      data: {
        shipmentId: data.shipmentId,
        status: data.status,
        providerStatus: data.providerStatus,
        note: data.note,
      },
    });

    return shipment;
  });
};

// ==========================================
// TRANSACTION-FRIENDLY SHIPMENT UPDATE
// ==========================================
//
// Used when shipment + order + webhook event
// must all be updated inside ONE transaction.
//
// The transaction client is supplied by the
// service layer.
//

export const updateShipmentWithStatusHistoryTx = async (
  tx: Parameters<
    Parameters<typeof prisma.$transaction>[0]
  >[0],
  data: {
    shipmentId: string;
    status:
      | "NOT_CREATED"
      | "CREATED"
      | "COURIER_ASSIGNED"
      | "AWB_GENERATED"
      | "PICKUP_SCHEDULED"
      | "PICKED_UP"
      | "IN_TRANSIT"
      | "OUT_FOR_DELIVERY"
      | "DELIVERED"
      | "NDR"
      | "RTO"
      | "RTO_DELIVERED"
      | "CANCELLED"
      | "FAILED";
    providerStatus?: string;
    note?: string;
    shipmentData?: {
      provider?: "SHIPROCKET" | "SHADOWFAX";
      environment?: "TEST" | "PRODUCTION";
      providerOrderId?: string | null;
      providerShipmentId?: string | null;
      courierId?: string | null;
      courierName?: string | null;
      awbNumber?: string | null;
      trackingUrl?: string | null;
      labelUrl?: string | null;
      lastErrorCode?: string | null;
      lastErrorMessage?: string | null;
      bookedAt?: Date | null;
      pickupAt?: Date | null;
      pickedUpAt?: Date | null;
      deliveredAt?: Date | null;
      cancelledAt?: Date | null;
    };
  },
) => {
  const shipment = await tx.shipment.update({
    where: {
      id: data.shipmentId,
    },
    data: {
      status: data.status,
      providerStatus: data.providerStatus,
      ...data.shipmentData,
    },
    include: shipmentInclude,
  });

  await tx.shipmentStatusHistory.create({
    data: {
      shipmentId: data.shipmentId,
      status: data.status,
      providerStatus: data.providerStatus,
      note: data.note,
    },
  });

  return shipment;
};
