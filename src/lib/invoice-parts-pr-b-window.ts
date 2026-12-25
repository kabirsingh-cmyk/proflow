import { Window } from "happy-dom";

/** Inventory registers its online listener at import time, so the window must exist first. */
const browserWindow = new Window({ url: "http://localhost/schedule" });
const scope = globalThis as typeof globalThis & Record<string, unknown>;
scope.window = browserWindow as unknown as typeof globalThis.window;
scope.document = browserWindow.document as unknown as Document;
scope.localStorage = browserWindow.localStorage;
scope.sessionStorage = browserWindow.sessionStorage;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: browserWindow.navigator,
});

export {};
