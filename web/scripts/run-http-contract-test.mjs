import { build } from "vite";
import { rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const workspaceDirectory = dirname(scriptDirectory);
const outputDirectory = join(workspaceDirectory, ".http-contract-build");
const outputFile = join(outputDirectory, "http-client-contract.js");

try {
  await build({
    configFile: false,
    root: workspaceDirectory,
    logLevel: "error",
    build: {
      emptyOutDir: true,
      outDir: outputDirectory,
      target: "esnext",
      lib: {
        entry: join(workspaceDirectory, "tests/httpClient.contract.test.ts"),
        formats: ["es"],
        fileName: "http-client-contract",
      },
      rollupOptions: {
        external: (id) => id.startsWith("node:"),
      },
    },
  });
  await import(pathToFileURL(outputFile).href);
} finally {
  await rm(outputDirectory, { recursive: true, force: true });
}
