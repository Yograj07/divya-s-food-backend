-- Add the terminal returned-to-seller state without changing existing rows.
ALTER TYPE "ShipmentStatus" ADD VALUE IF NOT EXISTS 'RTO_DELIVERED';
