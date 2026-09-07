/**
 * Calculates the automatic pickup date based on seller business rules:
 * - Customer orders placed at or before 1:00:00 PM IST -> SAME DAY pickup.
 * - Customer orders placed after 1:00:00 PM IST -> NEXT DAY pickup.
 * Timezone used: Asia/Kolkata (IST).
 */
export const calculateAutomaticPickupDate = (orderTime: Date): string => {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(orderTime);
  const partMap: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") {
      partMap[p.type] = p.value;
    }
  }

  const year = parseInt(partMap.year, 10);
  const month = parseInt(partMap.month, 10) - 1; // 0-indexed month
  const day = parseInt(partMap.day, 10);
  const hour = parseInt(partMap.hour, 10);
  const minute = parseInt(partMap.minute, 10);
  const second = parseInt(partMap.second, 10);

  // Cutoff is 13:00:00 IST (1:00:00 PM IST)
  // orderTime <= 13:00:00 -> Same Day
  // orderTime > 13:00:00 -> Next Day
  const isAfterCutoff = hour > 13 || (hour === 13 && (minute > 0 || second > 0));

  // Construct UTC Date at midnight for the IST calendar date
  const baseDate = new Date(Date.UTC(year, month, day));

  if (isAfterCutoff) {
    baseDate.setUTCDate(baseDate.getUTCDate() + 1);
  }

  const targetYear = baseDate.getUTCFullYear();
  const targetMonth = String(baseDate.getUTCMonth() + 1).padStart(2, "0");
  const targetDay = String(baseDate.getUTCDate()).padStart(2, "0");

  return `${targetYear}-${targetMonth}-${targetDay}`;
};
