export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/navigation") {
    return {
      url: new URL("./test-next-navigation.mjs", import.meta.url).href,
      shortCircuit: true,
    };
  }
  if (specifier === "next/link") {
    return {
      url: new URL("./test-next-link.mjs", import.meta.url).href,
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}
