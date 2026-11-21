import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // PGlite (embedded Postgres fallback) must NOT be bundled: it loads WASM +
  // extension files from its dist/ at runtime via __dirname, which breaks when
  // Turbopack inlines it. Externalize → resolved from node_modules at runtime
  // (shipped via outputFileTracingIncludes below).
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-socket"],
  // Ship the WASM/extension files that file tracing cannot see. Full package
  // dirs (incl. package.json) — tracing often copies only dist/ and ESM
  // resolution then fails with "Cannot find package …/index.js".
  outputFileTracingIncludes: {
    "/**": [
      "./node_modules/@electric-sql/pglite/**",
      "./node_modules/@electric-sql/pglite-socket/**",
    ],
  },
};

export default nextConfig;
