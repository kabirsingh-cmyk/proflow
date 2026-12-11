import { getIntuitEnv, type IntuitEnv } from "@/lib/quickbooks/env";
import type { QuickBooksTokenBundle } from "@/lib/quickbooks/types";

const AUTH_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";

export const QB_ACCOUNTING_SCOPE = "com.intuit.quickbooks.accounting";

export function buildAuthorizeUrl(state: string, env = getIntuitEnv()): string {
  if (!env) {
    throw new Error("Intuit OAuth is not configured");
  }
  const params = new URLSearchParams({
    client_id: env.clientId,
    response_type: "code",
    scope: QB_ACCOUNTING_SCOPE,
    redirect_uri: env.redirectUri,
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

function basicAuth(env: IntuitEnv): string {
  return Buffer.from(`${env.clientId}:${env.clientSecret}`).toString("base64");
}

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  x_refresh_token_expires_in?: number;
  token_type?: string;
};

async function postToken(
  env: IntuitEnv,
  body: URLSearchParams,
): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basicAuth(env)}`,
    },
    body,
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse & {
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token || !json.refresh_token) {
    throw new Error(
      json.error_description ||
        json.error ||
        `Intuit token exchange failed (${res.status})`,
    );
  }
  return json;
}

export async function exchangeAuthorizationCode(input: {
  code: string;
  realmId: string;
  companyName?: string | null;
}): Promise<QuickBooksTokenBundle> {
  const env = getIntuitEnv();
  if (!env) throw new Error("Intuit OAuth is not configured");

  const tokens = await postToken(
    env,
    new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: env.redirectUri,
    }),
  );

  const now = Date.now();
  return {
    mode: "live",
    realmId: input.realmId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    accessTokenExpiresAt: now + tokens.expires_in * 1000,
    refreshTokenExpiresAt: tokens.x_refresh_token_expires_in
      ? now + tokens.x_refresh_token_expires_in * 1000
      : null,
    companyName: input.companyName ?? null,
    environment: env.environment,
    connectedAt: new Date().toISOString(),
  };
}

export async function refreshAccessToken(
  bundle: QuickBooksTokenBundle,
): Promise<QuickBooksTokenBundle> {
  const env = getIntuitEnv();
  if (!env) throw new Error("Intuit OAuth is not configured");

  const tokens = await postToken(
    env,
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: bundle.refreshToken,
    }),
  );

  const now = Date.now();
  return {
    ...bundle,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || bundle.refreshToken,
    accessTokenExpiresAt: now + tokens.expires_in * 1000,
    refreshTokenExpiresAt: tokens.x_refresh_token_expires_in
      ? now + tokens.x_refresh_token_expires_in * 1000
      : bundle.refreshTokenExpiresAt,
  };
}

/** Best-effort revoke. Returns true when Intuit accepted it. */
export async function revokeRefreshToken(refreshToken: string): Promise<boolean> {
  const env = getIntuitEnv();
  if (!env) return false;
  try {
    const res = await fetch(REVOKE_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Basic ${basicAuth(env)}`,
      },
      body: JSON.stringify({ token: refreshToken }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function apiBaseUrl(environment: "sandbox" | "production"): string {
  return environment === "production"
    ? "https://quickbooks.api.intuit.com"
    : "https://sandbox-quickbooks.api.intuit.com";
}
