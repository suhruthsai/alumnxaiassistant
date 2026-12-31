import type { NextConfig } from "next";

/** Only this site's own files may load, so injected text cannot bring in a script or send data elsewhere. Next.js needs inline scripts. */
const contentPolicy = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

const config: NextConfig = {
  // PGlite is the local-only database. It loads WASM files from disk, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Development needs eval for hot reload, so only the real build gets the policy.
          ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: contentPolicy }] : []),
        ],
      },
    ];
  },
};

export default config;
