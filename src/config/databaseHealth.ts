import { prisma } from "./database.js";

export const checkDatabaseConnection = async (): Promise<void> => {
    await prisma.$queryRaw`SELECT 1`;
};