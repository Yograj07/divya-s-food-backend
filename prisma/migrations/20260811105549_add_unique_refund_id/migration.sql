/*
  Warnings:

  - A unique constraint covering the columns `[razorpayRefundId]` on the table `refunds` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "refunds_razorpayRefundId_key" ON "refunds"("razorpayRefundId");
