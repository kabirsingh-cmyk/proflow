"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformOperator } from "@/lib/god/admin";
import {
  SUPPORT_ORG_COOKIE,
  SUPPORT_SESSION_COOKIE,
} from "@/lib/god/cookies";

async function setSupportCookies(
  orgId: string | null,
  sessionId: string | null,
) {
  const jar = await cookies();
  if (!orgId || !sessionId) {
    jar.delete(SUPPORT_ORG_COOKIE);
    jar.delete(SUPPORT_SESSION_COOKIE);
    return;
  }
  const opts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  };
  jar.set(SUPPORT_ORG_COOKIE, orgId, opts);
  jar.set(SUPPORT_SESSION_COOKIE, sessionId, opts);
}

export async function enterSupportAction(formData: FormData) {
  const gate = await requirePlatformOperator();
  if (!gate.ok) {
    throw new Error("forbidden");
  }

  const orgId = String(formData.get("orgId") || "").trim();
  const note = String(formData.get("note") || "").trim();
  if (!orgId) throw new Error("org_required");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("god_enter_support", {
    p_org_id: orgId,
    p_note: note,
  });
  if (error) throw new Error(error.message);

  await setSupportCookies(orgId, String(data));
  revalidatePath("/god");
  revalidatePath("/");
  redirect(`/?support=${encodeURIComponent(orgId)}`);
}

export async function exitSupportAction() {
  const gate = await requirePlatformOperator();
  if (!gate.ok) {
    throw new Error("forbidden");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("god_exit_support");
  if (error) throw new Error(error.message);

  await setSupportCookies(null, null);
  revalidatePath("/god");
  revalidatePath("/");
  redirect("/god");
}

export async function setFeatureFlagAction(formData: FormData) {
  const gate = await requirePlatformOperator();
  if (!gate.ok) {
    throw new Error("forbidden");
  }

  const key = String(formData.get("key") || "").trim();
  const enabled = String(formData.get("enabled") || "") === "true";
  const orgIdRaw = String(formData.get("orgId") || "").trim();
  const orgId = orgIdRaw || null;

  if (!key) throw new Error("key_required");

  const supabase = await createClient();
  const { error } = await supabase.rpc("god_set_feature_flag", {
    p_key: key,
    p_enabled: enabled,
    p_org_id: orgId,
    p_description: null,
  });
  if (error) throw new Error(error.message);

  revalidatePath("/god/flags");
  if (orgId) revalidatePath(`/god/tenants/${orgId}`);
}
