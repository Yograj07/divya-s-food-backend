import { prisma } from "../src/config/database.js";

const TEST_RAZORPAY_REFUND_ID = "rfnd_test_webhook_001";

const main = async () => {
  const refund = await prisma.refund.findUnique({
    where: {
      razorpayRefundId: TEST_RAZORPAY_REFUND_ID,
    },
  });

  if (!refund) {
    console.log("Test refund not found.");
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: {
        id: refund.paymentId,
      },

      data: {
        status: "PAID",
      },
    });

    await tx.refund.delete({
      where: {
        id: refund.id,
      },
    });
  });

  console.log("Test refund deleted.");
  console.log("Test payment restored to PAID.");
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
