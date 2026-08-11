-- DropIndex
DROP INDEX "refunds_razorpayRefundId_key";

-- AlterTable
ALTER TABLE "refunds" ALTER COLUMN "razorpayRefundId" DROP NOT NULL;
