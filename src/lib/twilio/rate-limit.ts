/**
 * Per-org outbound SMS cap. 60 texts per rolling hour.
 * The live count lives in Postgres (`consume_org_sms_rate_limit`) so the
 * cap holds across server instances.
 */

export const SMS_RATE_LIMIT = 60;
export const SMS_RATE_WINDOW_MS = 60 * 60 * 1000;
