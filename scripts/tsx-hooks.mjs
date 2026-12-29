import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/** Transpile TSX, and TS that uses parameter properties, for node --test. */
export async function load(url, context, nextLoad) {
  if (url.startsWith("file:") && (url.endsWith(".tsx") || url.endsWith(".ts"))) {
    const source = await readFile(fileURLToPath(url), "utf8");
    if (url.endsWith(".ts") && !source.includes("readonly ") && !/constructor\s*\([^)]*\b(public|private|protected|readonly)\b/.test(source)) {
      return nextLoad(url, context);
    }
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
      fileName: fileURLToPath(url),
    });
    return { format: "module", source: outputText, shortCircuit: true };
  }
  return nextLoad(url, context);
}
