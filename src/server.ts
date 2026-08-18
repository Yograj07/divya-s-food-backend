import app from "./app.js";
import { prisma } from "./config/database.js";
import { env } from "./config/env.js";
import {
  startInventoryReservationExpiryJob,
  stopInventoryReservationExpiryJob,
} from "./jobs/expireInventoryReservations.js";

const server = app.listen(env.port, () => {
  console.log(`API server running at http://localhost:${env.port}`);

  startInventoryReservationExpiryJob();
});

const shutdown = async (signal: string) => {
  console.log(`${signal} received. Shutting down server...`);

  stopInventoryReservationExpiryJob();

  server.close(async () => {
    console.log("HTTP server closed.");

    await prisma.$disconnect();

    console.log("Database connection closed.");

    process.exit(0);
  });
};

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
