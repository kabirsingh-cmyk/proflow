function nav() {
  return globalThis.__jobsflowTestNav ?? { pathname: "/", search: "" };
}

export function usePathname() {
  return nav().pathname;
}

export function useSearchParams() {
  return new URLSearchParams(nav().search);
}

export function useParams() {
  return nav().params ?? {};
}

export function useRouter() {
  return {
    replace(path) {
      const list = globalThis.__jobsflowTestNavReplaces ?? [];
      list.push(String(path ?? ""));
      globalThis.__jobsflowTestNavReplaces = list;
    },
    push(path) {
      const list = globalThis.__jobsflowTestNavPushes ?? [];
      list.push(String(path ?? ""));
      globalThis.__jobsflowTestNavPushes = list;
    },
    refresh() {},
    prefetch() {},
    back() {},
  };
}

export function redirect() {}

export function notFound() {
  throw new Error("notFound");
}

export function useSelectedLayoutSegment() {
  return null;
}
