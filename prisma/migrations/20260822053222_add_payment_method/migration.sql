-- DropIndex
DROP INDEX "orders_orderNumber_idx";

-- DropIndex
DROP INDEX "orders_trackingId_idx";

-- DropIndex
DROP INDEX "products_slug_idx";

-- CreateIndex
CREATE INDEX "orders_addressId_idx" ON "orders"("addressId");

-- CreateIndex
CREATE INDEX "payments_method_idx" ON "payments"("method");
