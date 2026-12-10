import type { NextConfig } from "next";

const apiUrl = process.env.API_URL ?? "http://localhost:7860";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }];
  },
};

export default nextConfig;
