import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
    throw new Error("DATABASE_URL is not defined");
}

const adapter = new PrismaPg({
    connectionString,
});

const prisma = new PrismaClient({
    adapter,
});

const seed = async () => {
    console.log("Starting database seed...");

    const product = await prisma.product.upsert({
        where: {
            slug: "desi-protein-powder-cardamom",
        },
        update: {
            name: "Desi Protein Powder",
            brand: "Divya's Food",
            flavor: "Cardamom",
            description:
                "A wholesome homemade protein blend made from roasted chana, premium nuts, seeds, and natural ingredients for everyday nutrition.",
            rating: 4.8,
            reviewCount: 1000,
            currency: "INR",
            isActive: true,
        },
        create: {
            name: "Desi Protein Powder",
            slug: "desi-protein-powder-cardamom",
            brand: "Divya's Food",
            flavor: "Cardamom",
            description:
                "A wholesome homemade protein blend made from roasted chana, premium nuts, seeds, and natural ingredients for everyday nutrition.",
            rating: 4.8,
            reviewCount: 1000,
            currency: "INR",
            isActive: true,
        },
    });

    await prisma.productPack.upsert({
        where: {
            id: 1,
        },
        update: {
            productId: product.id,
            name: "LITE",
            weight: "500g",
            price: 599,
            originalPrice: 799,
            badge: "Best Seller",
            isActive: true,
        },
        create: {
            productId: product.id,
            name: "LITE",
            weight: "500g",
            price: 599,
            originalPrice: 799,
            badge: "Best Seller",
            isActive: true,
        },
    });

    await prisma.productPack.upsert({
        where: {
            id: 2,
        },
        update: {
            productId: product.id,
            name: "JUMBO",
            weight: "1kg",
            price: 1099,
            originalPrice: 1299,
            badge: "Best Value",
            isActive: true,
        },
        create: {
            productId: product.id,
            name: "JUMBO",
            weight: "1kg",
            price: 1099,
            originalPrice: 1299,
            badge: "Best Value",
            isActive: true,
        },
    });

    console.log("Database seed completed successfully.");
};

seed()
    .catch((error) => {
        console.error("Database seed failed:", error);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });