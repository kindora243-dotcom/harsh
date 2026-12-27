// Entry file for hosts that start a .js file, such as Hostinger.
// It has no top-level await because some hosts load it with require().
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV ||= "production";
const root = fileURLToPath(new URL(".", import.meta.url));

async function start() {
  // Some hosts install packages but never run the build step.
  if (!existsSync(`${root}dist/index.html`)) {
    console.log("Building the SchoolHub screens...");
    const { build } = await import("vite");
    await build({ root, logLevel: "warn" });
  }
  await import("./server/index.ts");
}

start().catch((error) => {
  console.error("SchoolHub could not start:", error);
  process.exit(1);
});
