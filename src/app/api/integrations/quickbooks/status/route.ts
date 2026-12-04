import { NextResponse } from "next/server";
import {
  metaFromBundle,
  readTokenBundle,
} from "@/lib/quickbooks/connection";
import { isIntuitConfigured, missingIntuitEnvKeys } from "@/lib/quickbooks/env";

export async function GET() {
  const bundle = await readTokenBundle();
  const meta = metaFromBundle(bundle);
  return NextResponse.json({
    ok: true,
    ...meta,
    configured: isIntuitConfigured(),
    missingEnv: missingIntuitEnvKeys(),
  });
}
