-- Preserve all Razorpay fields and add a payment method discriminator.
CREATE TYPE "PaymentMethod" AS ENUM ('ONLINE', 'COD');

ALTER TABLE "payments"
ADD COLUMN "method" "PaymentMethod" NOT NULL DEFAULT 'ONLINE';

-- Existing payments are Razorpay payments and therefore ONLINE by definition.
