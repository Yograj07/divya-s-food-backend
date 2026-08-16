-- AlterTable
ALTER TABLE "product_packs" ADD COLUMN     "lowStockThreshold" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "stockQuantity" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "product_packs_stockQuantity_idx" ON "product_packs"("stockQuantity");
