import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

/** Let node --test resolve extensionless relative imports and the `@/` alias. */
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const target = path.join(srcRoot, specifier.slice(2));
    try {
      return await nextResolve(pathToFileURL(`${target}.ts`).href, context);
    } catch {
      try {
        return await nextResolve(pathToFileURL(`${target}.tsx`).href, context);
      } catch {
        try {
          return await nextResolve(pathToFileURL(`${target}/index.ts`).href, context);
        } catch {
          return nextResolve(pathToFileURL(target).href, context);
        }
      }
    }
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !/\.[cm]?[jt]sx?$/.test(specifier)
  ) {
    try {
      return await nextResolve(`${specifier}.ts`, context);
    } catch {
      try {
        return await nextResolve(`${specifier}.tsx`, context);
      } catch {
        return nextResolve(specifier, context);
      }
    }
  }
  if (specifier.startsWith("next/") && !specifier.endsWith(".js")) {
    try {
      return await nextResolve(specifier, context);
    } catch {
      return nextResolve(`${specifier}.js`, context);
    }
  }
  return nextResolve(specifier, context);
}
