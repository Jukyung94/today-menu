import { build } from "vite";
import { rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const workspaceDirectory = dirname(scriptDirectory);
const outputDirectory = join(workspaceDirectory, ".http-contract-build");
const outputFile = join(outputDirectory, "http-client-contract.js");

try {
  for (const test of ["httpClient.contract.test", "auth.contract.test"]) {
  await build({
    configFile: false,
    root: workspaceDirectory,
    define: { "import.meta.env.VITE_API_MODE": JSON.stringify("http"), "import.meta.env.VITE_API_BASE_URL": JSON.stringify("/api/v1"), "import.meta.env.VITE_SUPABASE_URL": "undefined", "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": "undefined" },
    logLevel: "error",
    build: {
      emptyOutDir: true,
      outDir: outputDirectory,
      target: "esnext",
      lib: {
        entry: join(workspaceDirectory, `tests/${test}.ts`),
        formats: ["es"],
        fileName: "http-client-contract",
      },
      rollupOptions: {
        external: (id) => id.startsWith("node:"),
      },
    },
  });
  await import(`${pathToFileURL(outputFile).href}?test=${test}`);
  }
} finally {
  await rm(outputDirectory, { recursive: true, force: true });
}
