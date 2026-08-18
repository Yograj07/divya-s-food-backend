import { expireInventoryReservations } from "../repositories/inventoryReservationRepository.js";

const RESERVATION_EXPIRY_INTERVAL = 60 * 1000;

let expiryTimer: NodeJS.Timeout | null = null;

export const startInventoryReservationExpiryJob = () => {
  if (expiryTimer) {
    return;
  }

  const run = async () => {
    try {
      const result = await expireInventoryReservations();

      if (result.expiredCount > 0) {
        console.log(
          `[Inventory] Expired ${result.expiredCount} reservation(s).`,
        );
      }
    } catch (error) {
      console.error("[Inventory] Failed to expire reservations:", error);
    }
  };

  // Run once immediately on startup.
  void run();

  expiryTimer = setInterval(() => {
    void run();
  }, RESERVATION_EXPIRY_INTERVAL);
};

export const stopInventoryReservationExpiryJob = () => {
  if (!expiryTimer) {
    return;
  }

  clearInterval(expiryTimer);
  expiryTimer = null;
};
