// ==========================================
// LOGISTICS PROVIDER TYPES
// ==========================================
//
// This file defines the common contract used
// by all logistics providers.
//
// Current provider:
// - Shiprocket
//
// Future provider:
// - Logiance
//
// The rest of the application should depend
// on these types instead of provider-specific
// request/response shapes.
// ==========================================

export type LogisticsProviderName =
  | "SHIPROCKET"
  | "SHADOWFAX";

export type LogisticsEnvironment =
  | "TEST"
  | "PRODUCTION";

// ==========================================
// ORDER / SHIPMENT INPUT
// ==========================================

export interface LogisticsAddress {
  name: string;

  address: string;

  addressLine2?: string;

  city: string;

  state: string;

  pincode: string;

  country: string;

  mobile: string;

  email?: string;

  latitude?: string;

  longitude?: string;

  uniqueCode?: string;
}

export interface LogisticsParcel {
  weightKg: number;

  lengthCm: number;

  breadthCm: number;

  heightCm: number;

  productDescription: string;

  quantity: number;
}

export interface LogisticsOrderItem {
  name: string;

  sku: string;

  units: number;

  sellingPrice: number;

  discount?: number;

  tax?: number;
}

export interface LogisticsPayment {
  mode: "PREPAID" | "COD";

  orderAmount: number;

  codAmount: number;

  subtotal?: number;

  shippingCharges?: number;
}

export interface CreateLogisticsOrderInput {
  orderId: string;

  sellerId: string;

  sellerEmail: string;

  pickup: LogisticsAddress;

  consignee: LogisticsAddress;

  parcel: LogisticsParcel;

  orderItems?: LogisticsOrderItem[];

  payment: LogisticsPayment;
}

// ==========================================
// PROVIDER ORDER RESPONSE
// ==========================================

export interface LogisticsOrderResult {
  success: boolean;

  providerOrderId: string;

  providerShipmentId?: string;

  awbNumber?: string;

  trackingUrl?: string;

  rawResponse?: unknown;
}

// ==========================================
// COURIER
// ==========================================

export interface CourierOption {
  courierId: string;

  courierName: string;

  rate?: number;

  estimatedDeliveryDays?: number;

  serviceType?: "SURFACE" | "AIR";

  rating?: number;

  codAvailable?: boolean;

  etd?: string;

  serviceable: boolean;

}

export interface GetCourierOptionsInput {
  pickupPincode: string;

  deliveryPincode: string;

  weightKg: number;

  paymentMode: "PREPAID" | "COD";

  orderAmount: number;

  codAmount: number;

  lengthCm?: number;

  breadthCm?: number;

  heightCm?: number;
}

// ==========================================
// COURIER SELECTION
// ==========================================

export interface AssignCourierInput {
  providerOrderId: string;

  providerShipmentId?: string;

  courierId: string;
}

export interface AssignCourierResult {
  success: boolean;

  courierId: string;

  courierName?: string;

  awbNumber?: string;

  providerShipmentId?: string;

  rawResponse?: unknown;
}

// ==========================================
// LABEL
// ==========================================

export interface GenerateLabelInput {
  providerShipmentId: string;

  awbNumber?: string;
}

export interface GenerateLabelResult {
  success: boolean;

  labelUrl?: string;

  rawResponse?: unknown;
}

// ==========================================
// PICKUP
// ==========================================

export interface SchedulePickupInput {
  providerShipmentId: string;

  awbNumber?: string;

  pickupDate?: string;
}

export interface SchedulePickupResult {
  success: boolean;

  pickupScheduled: boolean;

  pickupDate?: string;

  rawResponse?: unknown;
}

// ==========================================
// TRACKING
// ==========================================

export interface GetTrackingInput {
  awbNumber?: string;

  providerShipmentId?: string;

  providerOrderId?: string;
}

export interface TrackingEvent {
  status: string;

  providerStatus?: string;

  description?: string;

  location?: string;

  timestamp?: string;
}

export interface TrackingResult {
  success: boolean;

  currentStatus: string;

  providerStatus?: string;

  awbNumber?: string;

  courierName?: string;

  expectedDelivery?: string;

  trackingUrl?: string;

  events: TrackingEvent[];

  rawResponse?: unknown;
}

// ==========================================
// CANCEL SHIPMENT
// ==========================================

export interface CancelShipmentInput {
  providerShipmentId?: string;

  awbNumber?: string;

  providerOrderId?: string;

  reason?: string;
}

export interface CancelShipmentResult {
  success: boolean;

  cancelled: boolean;

  rawResponse?: unknown;
}

// ==========================================
// LOGISTICS PROVIDER CONTRACT
// ==========================================

export interface LogisticsProvider {
  readonly name: LogisticsProviderName;

  readonly environment: LogisticsEnvironment;

  createOrder(
    input: CreateLogisticsOrderInput,
  ): Promise<LogisticsOrderResult>;

  getCourierOptions(
    input: GetCourierOptionsInput,
  ): Promise<CourierOption[]>;

  assignCourier(
    input: AssignCourierInput,
  ): Promise<AssignCourierResult>;

  generateLabel(
    input: GenerateLabelInput,
  ): Promise<GenerateLabelResult>;

  schedulePickup(
    input: SchedulePickupInput,
  ): Promise<SchedulePickupResult>;

  getTracking(
    input: GetTrackingInput,
  ): Promise<TrackingResult>;

  cancelShipment(
    input: CancelShipmentInput,
  ): Promise<CancelShipmentResult>;
}
