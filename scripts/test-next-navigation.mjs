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
    replace() {},
    push() {},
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
