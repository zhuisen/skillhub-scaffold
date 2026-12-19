import type { NextConfig } from "next";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";

const _dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(_dirname, "package.json"), "utf8")) as { version: string };

/* Local build metadata (+B). Cleared on formal release; incremented on local user-visible changes. */
const BUILD_META = "";

const nextConfig: NextConfig = {
  outputFileTracingRoot: _dirname,
  allowedDevOrigins: ['localhost'],
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version + BUILD_META,
  },
  compress: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  experimental: {
    optimizePackageImports: ['lucide-react', '@/components/icons', '@/components/ui'],
    staleTimes: { dynamic: 30, static: 180 },
  },
};

export default nextConfig;
