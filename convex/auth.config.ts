import type { AuthConfig } from "convex/server";

// Convex verifies every Clerk JWT against this issuer (signature, issuer and
// audience "convex"). Fail the deploy loudly if it isn't configured, rather
// than silently running with no working auth.
const domain = process.env.CLERK_JWT_ISSUER_DOMAIN;
if (!domain) {
  throw new Error(
    "CLERK_JWT_ISSUER_DOMAIN is not set. Run: npx convex env set CLERK_JWT_ISSUER_DOMAIN <Clerk Frontend API URL>",
  );
}

export default {
  providers: [{ domain, applicationID: "convex" }],
} satisfies AuthConfig;