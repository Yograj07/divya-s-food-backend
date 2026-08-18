/*
  Warnings:

  - A unique constraint covering the columns `[orderId]` on the table `refunds` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "refunds_orderId_idx";

-- CreateIndex
CREATE UNIQUE INDEX "refunds_orderId_key" ON "refunds"("orderId");
