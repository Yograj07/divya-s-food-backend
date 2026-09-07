-- Preserve historical shipments while allowing one replacement shipment after cancellation.
DROP INDEX "shipments_orderId_key";

CREATE UNIQUE INDEX "shipments_active_orderId_key"
ON "shipments"("orderId")
WHERE "status" <> 'CANCELLED';
