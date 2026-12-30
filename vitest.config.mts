import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve("src") };
export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" } },
      { plugins: [react()], resolve: { alias }, test: { name: "component", include: ["tests/component/**/*.test.tsx"], environment: "happy-dom", setupFiles: ["tests/component/setup.ts"] } },
      // Needs a running app; started by tests/run-http.ts, one server and database per group.
      { resolve: { alias }, test: { name: "http", include: ["tests/http/**/*.test.ts"], environment: "node", testTimeout: 60_000, hookTimeout: 60_000, fileParallelism: false } },
    ],
  },
});
