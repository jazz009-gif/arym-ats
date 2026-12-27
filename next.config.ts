import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // Dev server only: Next 16 blocks its own dev resources for every host
  // other than the allowed ones, which leaves the page blank when the app is
  // opened from the preview gateway. No effect on production builds.
  allowedDevOrigins: ["*.space-z.ai", "127.0.0.1", "localhost"],
  async rewrites() {
    // /backend-proxy/* is forwarded to the backend. NEXT reads this when the
    // config runs: for `next dev` that is every start (so a shell variable
    // works), for `npm run build` it is the moment of the build — the value is
    // written into the build output and a variable set later is ignored. Pass
    // it to the build when the backend is not on 127.0.0.1:8000 (the
    // Dockerfile takes it as a build argument for exactly this reason).
    const backendInternal =
      process.env.BACKEND_INTERNAL_URL ?? "http://127.0.0.1:8000";
    return [
      {
        source: "/backend-proxy/:path*",
        destination: `${backendInternal}/:path*`,
      },
    ];
  },
};

export default nextConfig;
