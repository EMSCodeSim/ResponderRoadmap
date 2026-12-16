#!/usr/bin/env bash
# Creates two fictional, independent departments on disposable local infrastructure only.
set -euo pipefail
BASE="${BASE_URL:-http://127.0.0.1:3000}"
case "$BASE" in http://127.0.0.1:3000|http://localhost:3000) ;; *) echo 'Refusing non-local QA target' >&2; exit 1 ;; esac
cookies=$(mktemp -d)
trap 'rm -rf "$cookies"' EXIT
api() { local jar=$1; shift; curl -fsS -b "$cookies/$jar" -c "$cookies/$jar" -H 'Content-Type: application/json' "$@"; }
progress() { api "$1" -X POST "$BASE/api/v1/ai/ask" -d '{"question":"Show my onboarding progress","page":"/getting-started"}'; }
for jar in officer other; do
  api "$jar" -X POST "$BASE/api/v1/auth/register" -d "$(jq -nc --arg email "qa-onboarding-$jar-$(date +%s)-$$@example.test" '{name:"Fictional QA officer",email:$email,password:"LocalQaOnly123!",organizationName:"Isolated onboarding QA"}')" |
    jq -e '.data.session.role == "DEPARTMENT_ADMINISTRATOR"' >/dev/null
done
progress officer | jq -e '(.data.answer | contains("1. Configure department: To do")) and .data.links[0].href == "/department#agency-profile"' >/dev/null
api officer -X PATCH "$BASE/api/v1/department" -d '{"agencyType":"FIRE_EMS","operationalCapabilities":["EMS_BLS"]}' >/dev/null
progress officer | jq -e '.data.answer | contains("1. Configure department: To do")' >/dev/null
status=$(curl -sS -o /dev/null -w '%{http_code}' -b "$cookies/officer" -H 'Content-Type: application/json' -X PATCH "$BASE/api/v1/department" -d '{"agencyType":"FIRE_EMS","operationalCapabilities":[],"confirmAgencyProfile":true}')
[[ "$status" == 400 ]]
for attempt in 1 2; do
  api officer -X PATCH "$BASE/api/v1/department" -d '{"agencyType":"FIRE_EMS","operationalCapabilities":["EMS_BLS"],"confirmAgencyProfile":true}' >/dev/null
done
progress officer | jq -e '(.data.answer | contains("1. Configure department: Complete")) and .data.links[0].href == "/members"' >/dev/null
progress other | jq -e '.data.answer | contains("1. Configure department: To do")' >/dev/null
echo 'Department profile confirmation, persistence, and tenant isolation passed.'

# Exercise the admin roster and credential endpoints using the same isolated fixtures.
member_id() { api "$1" "$BASE/api/v1/auth/me" | jq -er '.data.membershipId'; }
officer_id=$(member_id officer)
other_id=$(member_id other)
api officer -X PATCH "$BASE/api/v1/members/$officer_id" -d '{"displayName":"Fictional QA Captain","rank":"Captain"}' >/dev/null
api officer "$BASE/api/v1/members/$officer_id" | jq -e '.data.name == "Fictional QA Captain" and .data.rank == "Captain"' >/dev/null
api officer "$BASE/api/v1/members?query=Fictional%20QA%20Captain" | jq -e '.data.members | length == 1' >/dev/null
api officer "$BASE/api/v1/auth/me" | jq -e '.data.name == "Fictional QA officer"' >/dev/null
status=$(curl -sS -o /dev/null -w '%{http_code}' -b "$cookies/officer" -H 'Content-Type: application/json' -X PATCH "$BASE/api/v1/members/$other_id" -d '{"displayName":"Wrong department"}')
[[ "$status" == 404 ]]
cert_id=$(api officer -X POST "$BASE/api/v1/credentials" -d "$(jq -nc --arg member "$officer_id" '{membershipId:$member,credentialName:"Fire Officer I",doesNotExpire:true}')" | jq -er '.data.id')
api officer -X POST "$BASE/api/v1/credentials" -d "$(jq -nc --arg member "$officer_id" --arg id "$cert_id" '{id:$id,membershipId:$member,credentialName:"Fire Officer I",issuer:"QA State Board",doesNotExpire:true}')" >/dev/null
api officer "$BASE/api/v1/members/$officer_id" | jq -e --arg cert "$cert_id" 'any(.data.credentialDetails[]; .id == $cert and .issuer == "QA State Board" and .doesNotExpire)' >/dev/null
status=$(curl -sS -o /dev/null -w '%{http_code}' -b "$cookies/other" -H 'Content-Type: application/json' -X POST "$BASE/api/v1/credentials" -d "$(jq -nc --arg member "$other_id" --arg id "$cert_id" '{id:$id,membershipId:$member,credentialName:"Wrong department",doesNotExpire:true}')")
[[ "$status" == 404 ]]
echo 'Admin roster details, credential edits, and tenant isolation passed.'
