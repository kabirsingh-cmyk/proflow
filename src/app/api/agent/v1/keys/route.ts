import { DEMO_API_KEY, mintBeccaApiKey } from "@/lib/agent/crypto";
import { demoListKeys, demoRegisterKey } from "@/lib/agent/demo-store";
import { jsonError, jsonOk } from "@/lib/agent/http";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/**
 * GET — list agent keys for the signed-in org (prefixes only) + demo key hint.
 * POST — mint a Becca key (live org when signed in; otherwise registers a demo key).
 */
export async function GET() {
  const demo = {
    demoKey: DEMO_API_KEY,
    demoKeys: demoListKeys(),
  };

  if (!isSupabaseConfigured()) {
    return jsonOk({ ok: true, mode: "demo", keys: [], ...demo });
  }

  try {
    const sb = await createClient();
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) {
      return jsonOk({ ok: true, mode: "demo", keys: [], ...demo });
    }

    const { data: membership } = await sb
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle();

    if (!membership?.organization_id) {
      return jsonOk({ ok: true, mode: "demo", keys: [], ...demo });
    }

    const { data, error } = await sb
      .from("agent_api_keys")
      .select("id,provider,name,key_prefix,scopes,last_used_at,revoked_at,created_at")
      .eq("organization_id", membership.organization_id)
      .is("revoked_at", null)
      .order("created_at", { ascending: false });

    if (error) {
      // Table/migration may not be applied yet.
      return jsonOk({
        ok: true,
        mode: "demo",
        keys: [],
        liveError: error.message,
        ...demo,
      });
    }

    return jsonOk({
      ok: true,
      mode: "live",
      orgId: membership.organization_id,
      keys: data ?? [],
      ...demo,
    });
  } catch (error) {
    return jsonOk({
      ok: true,
      mode: "demo",
      keys: [],
      liveError: error instanceof Error ? error.message : "keys_failed",
      ...demo,
    });
  }
}

export async function POST(request: Request) {
  let body: { name?: string; provider?: string; preferDemo?: boolean } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const minted = mintBeccaApiKey();
  const name = body.name?.trim() || "GetBecca";

  if (body.preferDemo || !isSupabaseConfigured()) {
    demoRegisterKey(minted.key, { prefix: minted.prefix, name });
    return jsonOk({
      ok: true,
      mode: "demo",
      key: minted.key,
      prefix: minted.prefix,
      name,
      warning: "Demo key — mutations hit the in-memory board until a live org key is minted.",
    });
  }

  try {
    const sb = await createClient();
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) {
      demoRegisterKey(minted.key, { prefix: minted.prefix, name });
      return jsonOk({
        ok: true,
        mode: "demo",
        key: minted.key,
        prefix: minted.prefix,
        name,
        warning: "Not signed in — issued a demo key against the in-memory board.",
      });
    }

    const { data: membership } = await sb
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle();

    if (!membership?.organization_id) {
      demoRegisterKey(minted.key, { prefix: minted.prefix, name });
      return jsonOk({
        ok: true,
        mode: "demo",
        key: minted.key,
        prefix: minted.prefix,
        name,
        warning: "No org membership — demo key issued.",
      });
    }

    const { data, error } = await sb
      .from("agent_api_keys")
      .insert({
        organization_id: membership.organization_id,
        provider: body.provider === "generic" ? "generic" : "becca",
        name,
        key_prefix: minted.prefix,
        key_hash: minted.hash,
        created_by: user.id,
      })
      .select("id,provider,name,key_prefix,created_at")
      .single();

    if (error) {
      demoRegisterKey(minted.key, { prefix: minted.prefix, name });
      return jsonOk({
        ok: true,
        mode: "demo",
        key: minted.key,
        prefix: minted.prefix,
        name,
        warning: `Live insert failed (${error.message}) — demo key issued instead.`,
      });
    }

    return jsonOk({
      ok: true,
      mode: "live",
      key: minted.key,
      prefix: minted.prefix,
      record: data,
      warning: "Copy this key now — Proflow will not show the full secret again.",
    });
  } catch (error) {
    demoRegisterKey(minted.key, { prefix: minted.prefix, name });
    return jsonOk({
      ok: true,
      mode: "demo",
      key: minted.key,
      prefix: minted.prefix,
      name,
      warning:
        error instanceof Error
          ? `Fell back to demo key: ${error.message}`
          : "Fell back to demo key",
    });
  }
}

export async function DELETE(request: Request) {
  if (!isSupabaseConfigured()) {
    return jsonError("Live key revoke requires Supabase", 400);
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) return jsonError("id query param required", 400);

  try {
    const sb = await createClient();
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) return jsonError("Sign in required", 401);

    const { error } = await sb
      .from("agent_api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id);

    if (error) return jsonError(error.message, 400);
    return jsonOk({ ok: true, revoked: id });
  } catch (error) {
    return jsonError(
      error instanceof Error ? error.message : "revoke_failed",
      500,
    );
  }
}
