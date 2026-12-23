import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Dev HMR/assets when opening via 127.0.0.1 instead of localhost
  allowedDevOrigins: ["127.0.0.1"],
  // Document AI / google-auth use gRPC-ish deps — keep them external on the server.
  serverExternalPackages: [
    "@google-cloud/documentai",
    "google-auth-library",
    "@vercel/oidc",
  ],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [...SECURITY_HEADERS],
      },
    ];
  },
};

export default nextConfig;
