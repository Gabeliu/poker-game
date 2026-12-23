// Plain JavaScript on purpose: a .ts config is compiled again every time the
// server starts, which a small host feels.

/** Files in public/ have no hash in their names, so Next has them checked
 * again on every use: a dozen questions to the server for each page. An hour
 * without asking, then the kept copy while a newer one is looked for. */
const KEPT = "public, max-age=3600, stale-while-revalidate=604800";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // A second local server (e.g. a test run beside a running `npm run dev`)
  // needs its own build folder: Next allows one dev server per folder.
  // Unset everywhere else, including production.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  async headers() {
    // Not while working on them.
    if (process.env.NODE_ENV !== "production") return [];
    return ["/characters/:file*", "/audio/:file*", "/hero/:file*", "/table/:file*", "/felt-grain.svg"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: KEPT }],
    }));
  },
};

export default nextConfig;
