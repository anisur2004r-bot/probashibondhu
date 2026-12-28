// Central feature flags for ProbashiBondhu.
// Temporary testing mode: GPS/location verification is disabled so the full
// platform can be tested from Bangladesh without blocking any user.
// Set VITE_ENABLE_LOCATION_VERIFICATION="true" in the future to re-enable it.
export const LOCATION_VERIFICATION_ENABLED =
  import.meta.env.VITE_ENABLE_LOCATION_VERIFICATION === 'true';
