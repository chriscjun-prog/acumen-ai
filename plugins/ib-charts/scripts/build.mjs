import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(root, "dist");
fs.rmSync(output, { recursive: true, force: true });
// Platform "neutral" fails the build on any Node or browser API, so the engine runs on either side.
await build({
	absWorkingDir: root, bundle: true, target: "es2022", minify: true,
	entryPoints: ["src/index.ts"], outfile: path.join(output, "engine.cjs"), format: "cjs", platform: "neutral",
});
fs.mkdirSync(path.join(output, "licenses"));
fs.copyFileSync(path.join(root, "node_modules/zod/LICENSE"), path.join(output, "licenses/zod-LICENSE"));
console.log(`Built the Accounting Event engine: ${path.join(output, "engine.cjs")}`);
