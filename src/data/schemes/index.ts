import {
  CENTRAL_EXPANDED_RULES,
  CENTRAL_EXPANDED_SCHEMES,
  type SeedEligibilityRule,
  type SeedScheme,
} from "./centralSchemes.ts";
import {
  SOUTH_WEST_STATE_RULES,
  SOUTH_WEST_STATE_SCHEMES,
} from "./stateSouthWestSchemes.ts";
import {
  NORTH_EAST_UT_RULES,
  NORTH_EAST_UT_SCHEMES,
} from "./stateNorthEastUtSchemes.ts";

export const EXPANDED_VERIFIED_SCHEMES: SeedScheme[] = [
  ...CENTRAL_EXPANDED_SCHEMES,
  ...SOUTH_WEST_STATE_SCHEMES,
  ...NORTH_EAST_UT_SCHEMES,
];

export const EXPANDED_SCHEME_ELIGIBILITY: SeedEligibilityRule[] = [
  ...CENTRAL_EXPANDED_RULES,
  ...SOUTH_WEST_STATE_RULES,
  ...NORTH_EAST_UT_RULES,
];
