// Packs the server (server.ts and everything of ours it uses) into one plain
// JavaScript file beside Next's own build, and the solver's thread into
// another. Run straight from TypeScript, every start compiles all of it
// again, and on a small host that's most of the wait while it wakes up.
import path from "node:path";
import { build } from "esbuild";

const outdir = path.join(process.env.NEXT_DIST_DIR || ".next", "noirante");

await build({
  entryPoints: { server: "server.ts", solver: "src/server/ai/solver/worker.ts" },
  outdir,
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  // Next finds its own files by where it's installed.
  external: ["next"],
  banner: { js: 'process.env.NODE_ENV ??= "production"; const __solver = require("node:path").join(__dirname, "solver.cjs");' },
  define: { "process.env.SOLVER_FILE": "__solver" },
  logLevel: "warning",
});
console.log(`> Server packed into ${outdir}`);
