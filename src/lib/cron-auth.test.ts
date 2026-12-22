import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cronBearerAuthorized } from "./cron-auth.ts";

describe("cron bearer auth", () => {
  const originalCron = process.env.JOBSFLOW_CRON_SECRET;
  const originalService = process.env.SUPABASE_SERVICE_ROLE_KEY;

  afterEach(() => {
    if (originalCron === undefined) delete process.env.JOBSFLOW_CRON_SECRET;
    else process.env.JOBSFLOW_CRON_SECRET = originalCron;
    if (originalService === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalService;
  });

  it("accepts the dedicated cron secret", () => {
    process.env.JOBSFLOW_CRON_SECRET = "cron-secret-value";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-value";
    assert.equal(cronBearerAuthorized("Bearer cron-secret-value"), true);
  });

  it("rejects the service role key", () => {
    process.env.JOBSFLOW_CRON_SECRET = "cron-secret-value";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-value";
    assert.equal(cronBearerAuthorized("Bearer service-role-value"), false);
  });

  it("rejects a missing cron secret and a wrong bearer", () => {
    delete process.env.JOBSFLOW_CRON_SECRET;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-value";
    assert.equal(cronBearerAuthorized("Bearer service-role-value"), false);

    process.env.JOBSFLOW_CRON_SECRET = "cron-secret-value";
    assert.equal(cronBearerAuthorized("Bearer other"), false);
    assert.equal(cronBearerAuthorized(null), false);
  });

  it("rejects a cron secret that is the service role key", () => {
    process.env.JOBSFLOW_CRON_SECRET = "same-secret";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "same-secret";
    assert.equal(cronBearerAuthorized("Bearer same-secret"), false);
  });
});
