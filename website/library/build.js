// Build production libraries for FotoDB with Bun.
// Copies dependencies from node_modules into the layout folder, minified.
//
// Run inside the assets container:
//   docker exec -w /app/fotodb/website/library assets bun run build

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// =========================================================
// HELPERS
// =========================================================

/**
 * Minify a bundle from node_modules and write it to a destination path.
 * Leaves imports as literal paths (external: ["*"]) and keeps the ES module
 * format so the browser's `import` statement works.
 * @param {string} src source file, relative to the library folder
 * @param {string} dest destination file, relative to the library folder
 * @param {"esm"|"cjs"} format output format
 * @returns {Promise<void>}
 */
async function bundleFile(src, dest, format) {
    const result = await Bun.build({
        entrypoints: [src],
        root: "./",
        minify: true,
        sourcemap: "none",
        external: ["*"],
        format
    });
    if (!result.success) {
        console.error(`❌ Build failed for ${src}:`);
        for (const log of result.logs) console.error(log);
        process.exit(1);
    }
    mkdirSync(dirname(dest), { recursive: true });
    await Bun.write(dest, result.outputs[0]);
    console.log(`  ${src} -> ${dest}`);
}

// =========================================================
// COPY ASSETS
// =========================================================
console.log("📂 Copying node_modules...");

const layoutDir = join("..", "dbprivate", "layout");
await bundleFile("node_modules/modern-normalize/modern-normalize.css", join(layoutDir, "modern-normalize.css"), "cjs");
await bundleFile("node_modules/typeahead-standalone/dist/basic.css", join(layoutDir, "Typeahead.css"), "cjs");
await bundleFile("node_modules/typeahead-standalone/dist/typeahead-standalone.es.mjs", join(layoutDir, "Typeahead.js"), "esm");

console.log("✅ Build complete.");
