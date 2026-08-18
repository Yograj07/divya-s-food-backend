import { findAdminInventory } from "../repositories/adminInventoryRepository.js";

// ==========================================
// GET ADMIN INVENTORY
// ==========================================

export const getAdminInventory = async () => {
  return findAdminInventory();
};
