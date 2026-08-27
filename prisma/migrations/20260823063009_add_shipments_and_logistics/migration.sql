-- CreateEnum
CREATE TYPE "LogisticsProvider" AS ENUM ('SHIPROCKET');

-- CreateEnum
CREATE TYPE "LogisticsEnvironment" AS ENUM ('TEST', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('NOT_CREATED', 'CREATED', 'COURIER_ASSIGNED', 'AWB_GENERATED', 'PICKUP_SCHEDULED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'NDR', 'RTO', 'CANCELLED', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OrderStatus" ADD VALUE 'SHIPPED';
ALTER TYPE "OrderStatus" ADD VALUE 'IN_TRANSIT';
ALTER TYPE "OrderStatus" ADD VALUE 'NDR';
ALTER TYPE "OrderStatus" ADD VALUE 'RTO';

-- AlterTable
ALTER TABLE "product_packs" ADD COLUMN     "shipmentId" TEXT;

-- CreateTable
CREATE TABLE "shipments" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "provider" "LogisticsProvider" NOT NULL,
    "environment" "LogisticsEnvironment" NOT NULL DEFAULT 'TEST',
    "status" "ShipmentStatus" NOT NULL DEFAULT 'NOT_CREATED',
    "providerOrderId" TEXT,
    "providerShipmentId" TEXT,
    "courierId" TEXT,
    "courierName" TEXT,
    "awbNumber" TEXT,
    "trackingUrl" TEXT,
    "labelUrl" TEXT,
    "providerStatus" TEXT,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "bookedAt" TIMESTAMP(3),
    "pickupAt" TIMESTAMP(3),
    "pickedUpAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_status_history" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "status" "ShipmentStatus" NOT NULL,
    "providerStatus" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shipments_orderId_key" ON "shipments"("orderId");

-- CreateIndex
CREATE INDEX "shipments_orderId_idx" ON "shipments"("orderId");

-- CreateIndex
CREATE INDEX "shipments_provider_idx" ON "shipments"("provider");

-- CreateIndex
CREATE INDEX "shipments_status_idx" ON "shipments"("status");

-- CreateIndex
CREATE INDEX "shipments_courierId_idx" ON "shipments"("courierId");

-- CreateIndex
CREATE INDEX "shipments_awbNumber_idx" ON "shipments"("awbNumber");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_provider_providerOrderId_key" ON "shipments"("provider", "providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_provider_providerShipmentId_key" ON "shipments"("provider", "providerShipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_provider_awbNumber_key" ON "shipments"("provider", "awbNumber");

-- CreateIndex
CREATE INDEX "shipment_status_history_shipmentId_idx" ON "shipment_status_history"("shipmentId");

-- CreateIndex
CREATE INDEX "shipment_status_history_status_idx" ON "shipment_status_history"("status");

-- CreateIndex
CREATE INDEX "shipment_status_history_createdAt_idx" ON "shipment_status_history"("createdAt");

-- AddForeignKey
ALTER TABLE "product_packs" ADD CONSTRAINT "product_packs_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "shipments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_status_history" ADD CONSTRAINT "shipment_status_history_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
