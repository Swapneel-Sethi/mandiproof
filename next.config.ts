import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
  // Pin the tracing root: a stray lockfile in the user home made Next infer the
  // wrong workspace root, which would ship an incomplete server bundle.
  outputFileTracingRoot: __dirname,
};

export default nextConfig;
