import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function resolvePath(bare) {
  const target = join(root, "src", bare);
  if (existsSync(target)) return target;
  for (const ext of [".ts", ".tsx", ".js", ".mjs", ".json"]) {
    if (existsSync(target + ext)) return target + ext;
  }
  if (existsSync(join(target, "index.ts"))) return join(target, "index.ts");
  return target;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const file = resolvePath(specifier.slice(2));
    return nextResolve(pathToFileURL(file).href, context);
  }
  return nextResolve(specifier, context);
}
