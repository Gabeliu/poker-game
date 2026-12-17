import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A second local server (e.g. a test run beside a running `npm run dev`)
  // needs its own build folder: Next allows one dev server per folder.
  // Unset everywhere else, including production.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default nextConfig;
