/** App keys that can hold shop or portal data in this browser. */
export const APP_LOCAL_STORAGE_PREFIXES = ["proflow.", "jobsflow."] as const;

export function isAppLocalStorageKey(key: string): boolean {
  return APP_LOCAL_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function appLocalStorageKeys(keys: Iterable<string>): string[] {
  return [...keys].filter((key) => isAppLocalStorageKey(key));
}

/** Clear Jobsflow/Proflow localStorage. Safe to call during sign-out. */
export function clearAppLocalStorage(
  storage: Pick<Storage, "length" | "key" | "removeItem"> | null | undefined =
    typeof window === "undefined" ? null : window.localStorage,
): string[] {
  if (!storage) return [];
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key) keys.push(key);
  }
  const removed = appLocalStorageKeys(keys);
  for (const key of removed) storage.removeItem(key);
  return removed;
}

/** Inline script for the sign-out route. Prefixes only — no stored values. */
export function clearAppLocalStorageScript(): string {
  const prefixes = JSON.stringify([...APP_LOCAL_STORAGE_PREFIXES]);
  return `(function(){try{var prefixes=${prefixes};var keys=[];for(var i=0;i<localStorage.length;i++){var key=localStorage.key(i);if(key)keys.push(key);}for(var j=0;j<keys.length;j++){var item=keys[j];for(var p=0;p<prefixes.length;p++){if(item.indexOf(prefixes[p])===0){localStorage.removeItem(item);break;}}}}catch(e){}})();`;
}
