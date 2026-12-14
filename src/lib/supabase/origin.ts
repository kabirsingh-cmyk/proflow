/** Canonical production origin for Jobsflow (matches workers JOBSFLOW_APP_URL). */
export const JOBSFLOW_PRODUCTION_ORIGIN = "https://www.jobsflow.io";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function stripTrailingSlash(origin: string): string {
  return origin.replace(/\/+$/, "");
}

function hostnameOf(originOrUrl: string): string | null {
  try {
    return new URL(originOrUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname);
}

function isJobsflowHost(hostname: string): boolean {
  return hostname === "jobsflow.io" || hostname === "www.jobsflow.io";
}

function isVercelAppHost(hostname: string): boolean {
  return hostname.endsWith(".vercel.app");
}

/** Known production Vercel alias — never use as Auth redirect target. */
function isProductionVercelAlias(hostname: string): boolean {
  return (
    hostname === "proflow-rust.vercel.app" ||
    hostname === "proflow-kabirsingh-cmyks-projects.vercel.app"
  );
}

function configuredSiteOrigin(): string | undefined {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return undefined;
  try {
    return stripTrailingSlash(new URL(raw).origin);
  } catch {
    return undefined;
  }
}

function vercelDeploymentEnv(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_VERCEL_ENV?.trim() ||
    process.env.VERCEL_ENV?.trim() ||
    undefined
  );
}

/**
 * Origin for Auth redirects (OAuth, password reset, post-callback).
 * Production always lands on https://www.jobsflow.io — never *.vercel.app.
 * Preview / localhost keep the current request origin.
 */
export function resolveAuthRedirectOrigin(currentOrigin: string): string {
  const configured = configuredSiteOrigin();
  const current = stripTrailingSlash(currentOrigin);
  const host = hostnameOf(current);

  if (!host) {
    return configured ?? JOBSFLOW_PRODUCTION_ORIGIN;
  }

  if (isLocalHost(host)) {
    return current;
  }

  if (isJobsflowHost(host)) {
    return configured ?? JOBSFLOW_PRODUCTION_ORIGIN;
  }

  const vercelEnv = vercelDeploymentEnv();
  const isVercelPreview = vercelEnv === "preview";
  const isVercelProduction = vercelEnv === "production";

  // Production deploys and known prod aliases must never OAuth/reset onto *.vercel.app.
  if (
    isVercelProduction ||
    (isVercelAppHost(host) && isProductionVercelAlias(host))
  ) {
    return configured ?? JOBSFLOW_PRODUCTION_ORIGIN;
  }

  // Preview deployments keep their vercel.app host so Kabir can smoke OAuth there.
  if (isVercelAppHost(host) || isVercelPreview) {
    return current;
  }

  return configured ?? current;
}

/** Prefer forwarded host on Vercel so auth redirects stay on the public URL. */
export function getRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (!forwardedHost) return url.origin;

  const host = forwardedHost.split(",")[0]?.trim();
  if (!host) return url.origin;

  const protoHeader = request.headers.get("x-forwarded-proto");
  const proto = (protoHeader?.split(",")[0]?.trim() || "https").replace(
    /:$/,
    "",
  );
  return `${proto}://${host}`;
}

/** Request origin, remapped so production Auth never stays on *.vercel.app. */
export function getAuthRedirectOrigin(request: Request): string {
  return resolveAuthRedirectOrigin(getRequestOrigin(request));
}
