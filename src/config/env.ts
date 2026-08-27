import "dotenv/config";

// ==========================================
// REQUIRED ENVIRONMENT VARIABLE
// ========================================== 

const requiredEnv = (key: string): string => {
  const value = process.env[key];

  if (!value) {
    throw new Error(
      `Missing required environment variable: ${key}`,
    );
  }

  return value;
};

// ==========================================
// OPTIONAL ENVIRONMENT VARIABLE
// ==========================================

const optionalEnv = (
  key: string,
  fallback: string,
): string => {
  return process.env[key] ?? fallback;
};

// ==========================================
// ENVIRONMENT CONFIGURATION
// ==========================================

export const env = {
  // ==========================================
  // APPLICATION
  // ==========================================

  nodeEnv:
    process.env.NODE_ENV ??
    "development",

  port:
    Number(
      process.env.PORT ?? 5000,
    ),

  frontendUrl:
    process.env.FRONTEND_URL ??
    "http://localhost:5173",

  // ==========================================
  // DATABASE
  // ==========================================

  databaseUrl:
    requiredEnv("DATABASE_URL"),

  // ==========================================
  // SUPABASE
  // ==========================================

  supabaseUrl:
    requiredEnv("SUPABASE_URL"),

  supabaseServiceRoleKey:
    requiredEnv(
      "SUPABASE_SERVICE_ROLE_KEY",
    ),

  supabaseProductImagesBucket:
    optionalEnv(
      "SUPABASE_PRODUCT_IMAGES_BUCKET",
      "product-images",
    ),

  // ==========================================
  // RAZORPAY
  // ==========================================

  razorpayKeyId:
    optionalEnv(
      "RAZORPAY_KEY_ID",
      "",
    ),

  razorpayKeySecret:
    optionalEnv(
      "RAZORPAY_KEY_SECRET",
      "",
    ),

  razorpayWebhookSecret:
    optionalEnv(
      "RAZORPAY_WEBHOOK_SECRET",
      "",
    ),

  // ==========================================
  // SHIPROCKET
  // ==========================================

  shiprocketEnvironment:
    optionalEnv(
      "SHIPROCKET_ENVIRONMENT",
      "TEST",
    ) === "PRODUCTION"
      ? "PRODUCTION"
      : "TEST",

  allowProductionLogistics:
    optionalEnv(
      "ALLOW_PRODUCTION_LOGISTICS",
      "false",
    ).toLowerCase() === "true",

  shiprocketApiEmail:
    optionalEnv(
      "SHIPROCKET_API_EMAIL",
      "",
    ),

  shiprocketApiPassword:
    optionalEnv(
      "SHIPROCKET_API_PASSWORD",
      "",
    ),

  shiprocketWebhookSecret:
    optionalEnv(
      "SHIPROCKET_WEBHOOK_SECRET",
      "",
    ),

  // ==========================================
  // SHIPROCKET PICKUP LOCATION
  // ==========================================
  //
  // Must exactly match the pickup location
  // registered in the seller's Shiprocket
  // account.
  //

  shiprocketPickupLocation:
    optionalEnv(
      "SHIPROCKET_PICKUP_LOCATION",
      "",
    ),

  shiprocketPickupAddress: optionalEnv("SHIPROCKET_PICKUP_ADDRESS", ""),
  shiprocketPickupCity: optionalEnv("SHIPROCKET_PICKUP_CITY", ""),
  shiprocketPickupState: optionalEnv("SHIPROCKET_PICKUP_STATE", ""),
  shiprocketPickupPincode: optionalEnv("SHIPROCKET_PICKUP_PINCODE", ""),
  shiprocketPickupCountry: optionalEnv("SHIPROCKET_PICKUP_COUNTRY", "India"),
  shiprocketPickupMobile: optionalEnv("SHIPROCKET_PICKUP_MOBILE", ""),
  shiprocketPickupEmail: optionalEnv("SHIPROCKET_PICKUP_EMAIL", ""),
  shiprocketParcelLengthCm: Number(optionalEnv("SHIPROCKET_PARCEL_LENGTH_CM", "")),
  shiprocketParcelBreadthCm: Number(optionalEnv("SHIPROCKET_PARCEL_BREADTH_CM", "")),
  shiprocketParcelHeightCm: Number(optionalEnv("SHIPROCKET_PARCEL_HEIGHT_CM", "")),
};

// A production process must never silently select the simulated provider.
if (
  env.nodeEnv === "production" &&
  (env.shiprocketEnvironment !== "PRODUCTION" || !env.allowProductionLogistics)
) {
  throw new Error(
    "Production logistics configuration is invalid. Set SHIPROCKET_ENVIRONMENT=PRODUCTION and ALLOW_PRODUCTION_LOGISTICS=true.",
  );
}
