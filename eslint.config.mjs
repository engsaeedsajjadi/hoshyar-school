import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { rules: { // Full page loads are wanted after sign-in, sign-out and when a class starts afresh; images are private files behind a session.
    "@next/next/no-location-assign-relative-destination": "off", "@next/next/no-img-element": "off",
    "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }] } },
  globalIgnores([".next/**", "drizzle/**", "next-env.d.ts", "storage/**"]),
]);
