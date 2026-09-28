import type { NextConfig } from "next";
import { dirname } from "path";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import { join } from "path";

const _dirname = dirname(fileURLToPath(import.meta.url));

/* SSOT: app version comes from package.json. Inject as build-time env so
   client components can render it. */
const pkg = JSON.parse(readFileSync(join(_dirname, "package.json"), "utf8")) as { version: string };
/* 本地构建号 B（CLAUDE.md：本地 build = X.Y.Z+B）。package.json 留在上次 release 的 X.Y.Z，
   B 只活在 About/版本显示里，每次本地 build +1；正式 release（VPS 部署）时清空并 bump package.json。 */
const BUILD_META = "";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: _dirname,
  /* Next 16 默认阻拦 cross-origin dev resources（含 HMR WebSocket）。
     本地用 127.0.0.1 或 LAN IP 访问时必须显式放行，否则 HMR 失败页面看似正常但不热刷新。 */
  allowedDevOrigins: ['127.0.0.1', 'localhost', '192.168.31.183'],
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version + BUILD_META,
  },
  /* Cloudflare tunnel performance — three knobs for slow customer networks
     (Mac uplink + residential ISP):

     1. compress: true  — Next.js gzips responses >1KB. Brings chunks 30KB → 8KB,
        cuts upload bytes ~70%. CF edge re-brotlies for the client.

     2. poweredByHeader: false  — drops one header per response (saves ~30 bytes
        × hundreds of requests = real numbers).

     3. productionBrowserSourceMaps: false  — default, but explicit. Source maps
        would double bytes shipped to clients.
  */
  compress: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  /* Pre-bundle commonly-imported package barrels into single chunks instead of
     emitting one tiny file per icon / helper. Cuts chunk count visibly. */
  experimental: {
    optimizePackageImports: ['lucide-react', '@/components/icons', '@/components/ui'],
    /* 2026-08-06 五方评审 5/5 首选（perf-concurrency-plan v2 第一批①）：客户端内存
       router cache——30s 内已访问路由回切不再等 cf-tunnel 往返拉 RSC（此前 dynamic 默认 0，
       每次切换都是一次隧道 RTT，「界面切换不流畅」的第一网络成因）。与 middleware 的
       HTML/RSC no-store 不冲突：no-store 管 HTTP 缓存层，staleTimes 管客户端内存层；
       数据新鲜度由 SWR 挂载后 revalidate 保证，陈旧窗口只影响 RSC 外壳。 */
    staleTimes: { dynamic: 30, static: 180 },
    /* Next.js 16 default is 10MB, which kills /api/upload when middleware.ts
       exists (framework buffers full body so middleware can read it). Aligns
       with route handler's MAX_FILE_BYTES (50MB) × MAX_TOTAL_FILES (20) plus
       multipart overhead。曾出过的 bug：多个大 zip 一起上传
       silently 500'd with "Failed to parse body as FormData". */
    middlewareClientMaxBodySize: '200mb',
  },
};

export default nextConfig;
