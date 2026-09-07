import app from "../src/app.js";
import { prisma } from "../src/config/database.js";
import http from "http";

async function main() {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(5001, resolve));
  console.log("Test server running on port 5001");

  try {
    // 1. GET /api/admin/products
    console.log("Testing GET /api/admin/products...");
    const resProducts = await fetch("http://localhost:5001/api/admin/products");
    console.log("Products HTTP Status:", resProducts.status);
    const dataProducts = await resProducts.json();
    console.log("Products response success:", dataProducts.success, "count:", dataProducts.data?.length);

    // 2. GET /api/admin/inventory
    console.log("Testing GET /api/admin/inventory...");
    const resInventory = await fetch("http://localhost:5001/api/admin/inventory");
    console.log("Inventory HTTP Status:", resInventory.status);
    const dataInventory = await resInventory.json();
    console.log("Inventory response success:", dataInventory.success, "count:", dataInventory.data?.length);

    // 3. GET /api/admin/orders
    console.log("Testing GET /api/admin/orders...");
    const resOrders = await fetch("http://localhost:5001/api/admin/orders");
    console.log("Orders HTTP Status:", resOrders.status);
    const dataOrders = await resOrders.json();
    console.log("Orders response success:", dataOrders.success, "total:", dataOrders.data?.total);

    // 4. GET /api/admin/orders/:id
    const order = await prisma.order.findFirst();
    if (order) {
      console.log("Testing GET /api/admin/orders/" + order.id + "...");
      const resOrderDetail = await fetch("http://localhost:5001/api/admin/orders/" + order.id);
      console.log("Order Detail HTTP Status:", resOrderDetail.status);
      const dataOrderDetail = await resOrderDetail.json();
      console.log("Order Detail response success:", dataOrderDetail.success, "Order #:", dataOrderDetail.data?.orderNumber);
    }
  } catch (error) {
    console.error("Endpoint test error:", error);
  } finally {
    server.close();
    await prisma.$disconnect();
  }
}

main();
