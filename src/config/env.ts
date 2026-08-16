import "dotenv/config";

const requiredEnv = (key: string): string => {
  const value = process.env[key];

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return value;
};

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",

  port: Number(process.env.PORT ?? 5000),

  frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:5173",

  databaseUrl: requiredEnv("DATABASE_URL"),

  supabaseUrl: requiredEnv("SUPABASE_URL"),

  supabaseServiceRoleKey: requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),

  supabaseProductImagesBucket:
    process.env.SUPABASE_PRODUCT_IMAGES_BUCKET ?? "product-images",

  razorpayKeyId: process.env.RAZORPAY_KEY_ID ?? "",

  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET ?? "",

  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET ?? "",

  smtpHost: process.env.SMTP_HOST ?? "",

  smtpPort: Number(process.env.SMTP_PORT ?? 587),

  smtpUser: process.env.SMTP_USER ?? "",

  smtpPassword: process.env.SMTP_PASSWORD ?? "",

  adminEmail: process.env.ADMIN_EMAIL ?? "",
};
