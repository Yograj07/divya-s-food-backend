import type {
  LogisticsEnvironment,
  LogisticsProvider,
  LogisticsProviderName,
} from "./logisticsTypes.js";

import {
  shiprocketTestProvider,
} from "./shiprocket/shiprocketProvider.js";

import {
  shiprocketProductionProvider,
} from "./shiprocket/shiprocketProductionProvider.js";
import {
  shadowfaxProductionProvider,
  shadowfaxTestProvider,
} from "./shadowfax/shadowfaxProvider.js";

// ==========================================
// LOGISTICS PROVIDER FACTORY
// ==========================================
//
// Central place for selecting:
// - Provider
// - Environment
//
// TEST:
//   ShiprocketTestProvider
//
// PRODUCTION:
//   ShiprocketProductionProvider
//
// The rest of the application should depend
// only on LogisticsProvider.
// ==========================================

export const getLogisticsProvider = (
  provider: LogisticsProviderName,
  environment: LogisticsEnvironment = "TEST",
): LogisticsProvider => {
  // ==========================================
  // SHIPROCKET
  // ==========================================

  if (provider === "SHIPROCKET") {
    // ------------------------------------------
    // TEST
    // ------------------------------------------

    if (environment === "TEST") {
      return shiprocketTestProvider;
    }

    // ------------------------------------------
    // PRODUCTION
    // ------------------------------------------

    if (environment === "PRODUCTION") {
      return shiprocketProductionProvider;
    }
  }

  if (provider === "SHADOWFAX") {
    if (environment === "TEST") {
      return shadowfaxTestProvider;
    }

    if (environment === "PRODUCTION") {
      return shadowfaxProductionProvider;
    }
  }

  // ==========================================
  // UNKNOWN PROVIDER
  // ==========================================

  throw new Error(
    `Unsupported logistics provider/environment: ${provider}/${environment}`,
  );
};
