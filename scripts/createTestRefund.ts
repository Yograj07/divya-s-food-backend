import { prisma } from "../src/config/database.js";

const TEST_ORDER_NUMBER = "DF-1786284248074";
const TEST_RAZORPAY_REFUND_ID = "rfnd_test_webhook_001";

const main = async () => {
  const order = await prisma.order.findUnique({
    where: {
      orderNumber: TEST_ORDER_NUMBER,
    },

    include: {
      payment: true,
    },
  });

  if (!order) {
    throw new Error("Test order not found.");
  }

  if (!order.payment) {
    throw new Error("Test order does not have a payment.");
  }

  if (order.payment.status !== "PAID") {
    throw new Error(
      `Expected payment to be PAID, got ${order.payment.status}.`,
    );
  }

  const existingRefund = await prisma.refund.findUnique({
    where: {
      razorpayRefundId: TEST_RAZORPAY_REFUND_ID,
    },
  });

  if (existingRefund) {
    console.log("Test refund already exists.");
    console.log(existingRefund);

    return;
  }

  const refund = await prisma.refund.create({
    data: {
      orderId: order.id,
      paymentId: order.payment.id,
      provider: "razorpay",
      razorpayRefundId: TEST_RAZORPAY_REFUND_ID,
      amount: order.grandTotal,
      currency: order.currency,
      status: "PENDING",
      reason: "Webhook integration test",
    },
  });

  console.log("Test refund created:");
  console.log({
    refundId: refund.id,
    razorpayRefundId: refund.razorpayRefundId,
    orderId: refund.orderId,
    paymentId: refund.paymentId,
    status: refund.status,
  });
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
