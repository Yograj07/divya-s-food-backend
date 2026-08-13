import { prisma } from "../src/config/database.js";

const resetTestData = async () => {
  console.log("==========================================");
  console.log("RESETTING TEST TRANSACTION DATA");
  console.log("==========================================");

  await prisma.$transaction(async (tx) => {
    // ==========================================
    // 1. WEBHOOK EVENTS
    // ==========================================

    const webhookEvents =
      await tx.webhookEvent.deleteMany({});

    console.log(
      `Deleted webhook events: ${webhookEvents.count}`,
    );

    // ==========================================
    // 2. REFUNDS
    // ==========================================

    const refunds =
      await tx.refund.deleteMany({});

    console.log(
      `Deleted refunds: ${refunds.count}`,
    );

    // ==========================================
    // 3. ORDER STATUS HISTORY
    // ==========================================

    const statusHistory =
      await tx.orderStatusHistory.deleteMany({});

    console.log(
      `Deleted order status history: ${statusHistory.count}`,
    );

    // ==========================================
    // 4. PAYMENTS
    // ==========================================

    const payments =
      await tx.payment.deleteMany({});

    console.log(
      `Deleted payments: ${payments.count}`,
    );

    // ==========================================
    // 5. ORDER ITEMS
    // ==========================================

    const orderItems =
      await tx.orderItem.deleteMany({});

    console.log(
      `Deleted order items: ${orderItems.count}`,
    );

    // ==========================================
    // 6. ORDERS
    // ==========================================

    const orders =
      await tx.order.deleteMany({});

    console.log(
      `Deleted orders: ${orders.count}`,
    );

    // ==========================================
    // 7. ADDRESSES
    // ==========================================

    const addresses =
      await tx.address.deleteMany({});

    console.log(
      `Deleted addresses: ${addresses.count}`,
    );
  });

  console.log("");
  console.log("==========================================");
  console.log("TEST DATA RESET COMPLETE");
  console.log("==========================================");
};

resetTestData()
  .catch((error) => {
    console.error("");
    console.error("TEST DATA RESET FAILED:");
    console.error(error);

    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });