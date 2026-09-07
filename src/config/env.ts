import "dotenv/config";

// ==========================================
//              REQUIRED ENVIRONMENT VARIABLE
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

const cleanEnvValue = (value?: string): string => {
  if (!value) return "";
  let trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
};

const optionalEnv = (
  key: string,
  fallback: string,
): string => {
  const val = process.env[key];
  return val !== undefined ? cleanEnvValue(val) : fallback;
};

const optionalEnvWithFallback = (
  keys: string[],
  fallback: string,
): string => {
  for (const key of keys) {
    const val = process.env[key];
    if (val !== undefined && val.trim() !== "") {
      return cleanEnvValue(val);
    }
  }
  return fallback;
};

const parseShadowfaxEnvironment = (): "TEST" | "PRODUCTION" => {
  const value = optionalEnv("SHADOWFAX_ENVIRONMENT", "TEST").trim();

  if (value === "TEST" || value === "PRODUCTION") {
    return value;
  }

  throw new Error(
    "Invalid SHADOWFAX_ENVIRONMENT. Expected TEST or PRODUCTION.",
  );
};

const parseAllowedOrigins = (): string[] => {
  const isProd =
    (process.env.NODE_ENV ?? "development").toLowerCase() === "production";
  const rawFrontendUrl = process.env.FRONTEND_URL ?? "";
  const rawAllowedOrigins = process.env.ALLOWED_ORIGINS ?? "";

  const baseOrigins = [
    "https://divyasfood.com",
    "https://www.divyasfood.com",
  ];

  const customOrigins = [
    ...rawFrontendUrl.split(",").map((s) => cleanEnvValue(s)),
    ...rawAllowedOrigins.split(",").map((s) => cleanEnvValue(s)),
  ];

  const devOrigins = !isProd
    ? [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://localhost:5000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:5000",
      ]
    : [];

  const combined = [...baseOrigins, ...customOrigins, ...devOrigins];

  const parsed = Array.from(
    new Set(combined.map((url) => url.replace(/\/+$/, ""))),
  ).filter(Boolean);

  if (isProd) {
    // In production, strictly strip any localhost/127.0.0.1 development origins
    return parsed.filter(
      (origin) =>
        !origin.includes("localhost") && !origin.includes("127.0.0.1"),
    );
  }

  return parsed;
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

  allowedOrigins: parseAllowedOrigins(),

  frontendUrl:
    cleanEnvValue(process.env.FRONTEND_URL?.split(",")[0]) ||
    ((process.env.NODE_ENV ?? "development").toLowerCase() === "production"
      ? "https://divyasfood.com"
      : "http://localhost:5173"),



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
    optionalEnvWithFallback(
      ["SHIPROCKET_API_EMAIL", "SHIPROCKET_EMAIL"],
      "",
    ),

  shiprocketApiPassword:
    optionalEnvWithFallback(
      ["SHIPROCKET_API_PASSWORD", "SHIPROCKET_PASSWORD"],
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

  shadowfaxEnvironment: parseShadowfaxEnvironment(),
  shadowfaxApiToken: optionalEnv("SHADOWFAX_API_TOKEN", ""),
  shadowfaxStagingBaseUrl: optionalEnv("SHADOWFAX_STAGING_BASE_URL", "https://dale.staging.shadowfax.in/api"),
  shadowfaxProductionBaseUrl: optionalEnv("SHADOWFAX_PRODUCTION_BASE_URL", "https://dale.shadowfax.in/api"),
  shadowfaxPickupUniqueCode: optionalEnv("SHADOWFAX_PICKUP_UNIQUE_CODE", ""),
  shadowfaxRtsUniqueCode: optionalEnv("SHADOWFAX_RTS_UNIQUE_CODE", ""),
  shadowfaxSellerGstin: optionalEnv("SHADOWFAX_SELLER_GSTIN", ""),
  shadowfaxTestPickupPincode: optionalEnv("SHADOWFAX_TEST_PICKUP_PINCODE", ""),
  shadowfaxTestDeliveryPincode: optionalEnv("SHADOWFAX_TEST_DELIVERY_PINCODE", ""),
  shadowfaxTrackingPollIntervalMinutes: Math.max(
    1,
    Number(optionalEnv("SHADOWFAX_TRACKING_POLL_INTERVAL_MINUTES", "30")),
  ),
};

// A production process must never silently select the simulated provider.
// if (
//   env.nodeEnv === "production" &&
//   (env.shiprocketEnvironment !== "PRODUCTION" || !env.allowProductionLogistics)
// ) {
//   throw new Error(
//     "Production logistics configuration is invalid. Set SHIPROCKET_ENVIRONMENT=PRODUCTION and ALLOW_PRODUCTION_LOGISTICS=true.",
//   );
// }
