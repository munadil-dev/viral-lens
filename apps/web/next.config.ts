import type { NextConfig } from "next";

import { apiUrl } from "./lib/api-url";

const nextConfig: NextConfig = {
  poweredByHeader: false,

  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }];
  },
};

export default nextConfig;
