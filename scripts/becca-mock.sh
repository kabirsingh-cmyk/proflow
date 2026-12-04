#!/usr/bin/env bash
# Prove Becca agent API board mutations (demo key, no Twilio).
set -euo pipefail

BASE="${1:-http://127.0.0.1:3000}"
KEY="${BECCA_API_KEY:-pf_becca_demo_local}"
DATE="${BOARD_DATE:-2026-12-04}"
AUTH="Authorization: Bearer ${KEY}"

echo "== reset demo =="
curl -sS -X POST -H "$AUTH" "$BASE/api/agent/v1/demo/reset" | tee /tmp/becca-reset.json
echo

echo "== board =="
curl -sS -H "$AUTH" "$BASE/api/agent/v1/dispatch/board?date=$DATE" | tee /tmp/becca-board.json
echo

JOB_ID=$(python3 - <<'PY'
import json
data=json.load(open("/tmp/becca-board.json"))
board=data.get("board") or {}
for lane in board.get("lanes") or []:
    if lane.get("kind")=="unassigned" and lane.get("jobs"):
        print(lane["jobs"][0]["id"])
        raise SystemExit
jobs=board.get("jobs") or []
print(jobs[0]["id"] if jobs else "")
PY
)

if [[ -z "$JOB_ID" ]]; then
  echo "No job found on board" >&2
  exit 1
fi

echo "== assign $JOB_ID → crew-bay =="
curl -sS -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"jobId\":\"$JOB_ID\",\"date\":\"$DATE\",\"mode\":\"crew\",\"crewId\":\"crew-bay\",\"force\":true}" \
  "$BASE/api/agent/v1/dispatch/assign" | tee /tmp/becca-assign.json
echo

echo "== status en_route =="
curl -sS -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"jobId\":\"$JOB_ID\",\"status\":\"en_route\"}" \
  "$BASE/api/agent/v1/dispatch/status" | tee /tmp/becca-status.json
echo

echo "== board after =="
curl -sS -H "$AUTH" "$BASE/api/agent/v1/dispatch/board?date=$DATE" | tee /tmp/becca-board-after.json
echo

python3 - <<'PY'
import json
before=json.load(open("/tmp/becca-board.json"))["board"]
after=json.load(open("/tmp/becca-board-after.json"))["board"]
assign=json.load(open("/tmp/becca-assign.json"))
status=json.load(open("/tmp/becca-status.json"))
job_id=assign["job"]["id"]
before_job=next(j for j in before["jobs"] if j["id"]==job_id)
after_job=next(j for j in after["jobs"] if j["id"]==job_id)
print("before:", before_job["crewId"], before_job["status"])
print("after:", after_job["crewId"], after_job["status"])
assert after_job["crewId"]=="crew-bay", after_job
assert after_job["status"]=="en_route", after_job
assert status["job"]["status"]=="en_route"
print("PROOF_OK")
PY
