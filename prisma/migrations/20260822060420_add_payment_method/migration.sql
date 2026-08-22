-- DropIndex
DROP INDEX "orders_addressId_idx";

-- CreateIndex
CREATE INDEX "orders_orderNumber_idx" ON "orders"("orderNumber");

-- CreateIndex
CREATE INDEX "orders_trackingId_idx" ON "orders"("trackingId");

-- CreateIndex
CREATE INDEX "products_slug_idx" ON "products"("slug");
