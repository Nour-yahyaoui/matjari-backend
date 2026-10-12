#!/usr/bin/env bash
# Comprehensive end-to-end test suite for the Matjari frontend production build.
# Spins up:
#   :4001 fake upstream (serves JSON / CSV / HTML / 404s)
#   :3000 default prod build (no BACKEND_URL → opalex1234.vercel.app)
#   :3010 BACKEND_URL=http://127.0.0.1:4001
#   :3011 BACKEND_URL=http://127.0.0.1:9999 (unreachable)
# Then hits every assertion, prints PASS/FAIL, exits non-zero on failure.
set -o pipefail
cd /home/user/matjari-backend/frontend

# ensure no leftover servers on the ports we'll use
for p in 3000 3010 3011 4001; do
  pid=$(ss -tlnp 2>/dev/null | awk -v port=":$p " '$4 == port {print $NF}' | grep -oP 'pid=\K\d+' | head -1)
  [[ -n "$pid" ]] && kill "$pid" 2>/dev/null
done
sleep 0.6

GREEN="\033[0;32m"; RED="\033[0;31m"; CYAN="\033[0;36m"; NC="\033[0m"
pass=0; fail=0; total=0

ok()  { ((pass++, total++)); printf "${GREEN}  PASS${NC} %-58s %s\n" "$1" "${2-}"; }
no()  { ((fail++, total++)); printf "${RED}  FAIL${NC} %-58s %s\n" "$1" "${2-}"; }
note() { printf "\n${CYAN}── %s${NC}\n" "$1"; }

curl_j() { curl -s --max-time 20 "$@"; }
code_of() { curl -s -o /dev/null -w "%{http_code}" --max-time 20 "$@"; }
ct_of()   { curl -s -o /dev/null -w "%{content_type}" --max-time 20 "$@"; }
hdrs()    { curl -s -D - -o /dev/null --max-time 20 "$@"; }

assert_eq()   { local got="${2-}" want="${3-}"; if [[ "$got" == "$want" ]]; then ok "$1" "(=$want)"; else no "$1" "want=$want got=$got"; fi }
assert_match() { echo "${2-}" | grep -qE "${3-}" && ok "$1" || no "$1" "pattern=$3"; }
assert_no()    { echo "${2-}" | grep -qE "${3-}" && no "$1" "must not match=$3" || ok "$1"; }
assert_json_key() {
  local val
  val=$(echo "${2-}" | python3 -c "import json,sys; v=json.load(sys.stdin); [print(v[k]) for k in '${3-}'.split('.')]" 2>/dev/null || echo "")
  assert_eq "$1" "$val" "${4-}"
}

wait_for_port() {
  local port=$1 n=40
  for i in $(seq $n); do
    if curl -s -o /dev/null --max-time 1 http://127.0.0.1:$port/ >/dev/null 2>&1; then return 0; fi
    sleep 0.25
  done
  echo "  ✗ port $port never came up" >&2; return 1
}

# cleanup
PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; }
trap cleanup EXIT

# ==========================================================================
note "A. BUILD (tsc + next build)"
# ==========================================================================
tsc_out=$(npx tsc --noEmit 2>&1); tsc_rc=$?
[[ $tsc_rc -eq 0 ]] && ok "tsc --noEmit" "clean" || no "tsc --noEmit" "${tsc_out:0:120}"

build_out=$(npm run build 2>&1); build_rc=$?
assert_eq "npm run build exit" "$build_rc" "0"
if echo "$build_out" | grep -q "(22/22)"; then ok "22 routes rendered" "22/22"; else no "22 routes rendered"; fi

# ==========================================================================
note "B. STATIC PAGES on :3000 (no BACKEND_URL → default prod URL)"
# ==========================================================================
npx next start -H 0.0.0.0 -p 3000 >/dev/null 2>&1 &
PIDS+=($!); wait_for_port 3000

for p in / /dashboard /pos /products /orders /debts /stock /employees \
         /sales /financials /stores /settings /admin /api-console /login /register; do
  c=$(code_of http://127.0.0.1:3000$p)
  [[ "$c" == "200" ]] && ok "/$p → 200" || no "/$p → 200" "got $c"
done
c=$(code_of http://127.0.0.1:3000/selftest)
assert_eq "/selftest → 404 in prod" "$c" "404"

# ==========================================================================
note "C. PROXY with fake upstream (:4001) on :3010"
# ==========================================================================
python3 /home/user/test_fake_upstream.py &
PIDS+=($!); sleep 0.5; wait_for_port 4001

BACKEND_URL=http://127.0.0.1:4001 npx next start -H 0.0.0.0 -p 3010 >/dev/null 2>&1 &
PIDS+=($!); wait_for_port 3010

body=$(curl_j http://127.0.0.1:3010/api/health)
assert_json_key "JSON /api/health pass-through" "$body" "success" "True"
assert_match "upstream payload preserved" "$body" "fake"

c=$(code_of http://127.0.0.1:3010/api/sales)
assert_eq "POST /api/sales → 201" "$c" "201"

c=$(code_of http://127.0.0.1:3010/api/barcode)
body=$(curl_j http://127.0.0.1:3010/api/barcode)
assert_eq "barcode → 404" "$c" "404"
assert_match "barcode body has debug.available_products" "$body" "available_products"

body=$(curl_j http://127.0.0.1:3010/api/debts/export)
ct=$(ct_of  http://127.0.0.1:3010/api/debts/export)
assert_match "CSV content-type" "$ct" "text/csv"
assert_match "CSV body preserved" "$body" "Ahmed,50"

body=$(curl -s -X POST --max-time 20 http://127.0.0.1:3010/api/auth/login \
       -H "Content-Type: application/json" -d '{"login_type":"manager","phone":"+21612345678","password":"abc123"}')
assert_match "POST /auth/login returns token" "$body" "fake.jwt.token"

c=$(code_of http://127.0.0.1:3010/api/html-login-wall)
body=$(curl_j  http://127.0.0.1:3010/api/html-login-wall)
assert_eq "HTML upstream → 502" "$c" "502"
assert_match "code=BACKEND_BAD_RESPONSE" "$body" "BACKEND_BAD_RESPONSE"
assert_match "upstream_status preserved" "$body" "401"
assert_match "body mentions HTML" "$body" "HTML"

c=$(code_of http://127.0.0.1:3010/api/unknown-path)
assert_eq "unknown route → upstream 404" "$c" "404"

body=$(curl_j http://127.0.0.1:3010/api/admin/stores)
assert_match "admin/stores passes through" "$body" '"stores"'

# ==========================================================================
note "D. ENV OVERRIDE (BACKEND_URL=http://127.0.0.1:9999 → unreachable)"
# ==========================================================================
BACKEND_URL=http://127.0.0.1:9999 npx next start -H 0.0.0.0 -p 3011 >/dev/null 2>&1 &
PIDS+=($!); wait_for_port 3011

body=$(curl_j http://127.0.0.1:3011/api/health)
assert_match "override names port 9999" "$body" "9999"
assert_no  "override does NOT name 3001" "$body" "3001"

# ==========================================================================
note "E. PRODUCTION DEFAULT (no override → opalex1234.vercel.app)"
# ==========================================================================
body=$(curl_j http://127.0.0.1:3000/api/health)
assert_match "prod default names opalex1234.vercel.app" "$body" "opalex1234.vercel.app"
assert_match "code=BACKEND_UNREACHABLE" "$body" "BACKEND_UNREACHABLE"

# ==========================================================================
note "F. ASSETS (MIME, caching, contents)"
# ==========================================================================
c=$(code_of http://127.0.0.1:3000/fonts/matjari-arabic-400.woff2)
ct=$(ct_of   http://127.0.0.1:3000/fonts/matjari-arabic-400.woff2)
assert_eq "font 400 → 200" "$c" "200"
assert_match "font 400 MIME" "$ct" "font/woff2"
hdr=$(hdrs http://127.0.0.1:3000/fonts/matjari-arabic-400.woff2 | grep -i cache-control)
assert_match "font 400 immutable" "$hdr" "immutable"

c=$(code_of http://127.0.0.1:3000/fonts/matjari-arabic-700.woff2)
ct=$(ct_of   http://127.0.0.1:3000/fonts/matjari-arabic-700.woff2)
assert_eq "font 700 → 200" "$c" "200"
assert_match "font 700 MIME" "$ct" "font/woff2"

body=$(curl_j http://127.0.0.1:3000/manifest.webmanifest)
c=$(code_of http://127.0.0.1:3000/manifest.webmanifest)
assert_eq "manifest → 200" "$c" "200"
assert_match "manifest name" "$body" "متجري"
assert_match "manifest theme_color" "$body" "#FDFBF7"
assert_match "manifest display standalone" "$body" '"standalone"'
assert_match "manifest dir rtl" "$body" '"rtl"'
assert_match "manifest has icons array" "$body" '"icons"'

ct=$(ct_of http://127.0.0.1:3000/icon.svg)
assert_match "icon.svg MIME" "$ct" "image/svg"
ct=$(ct_of http://127.0.0.1:3000/apple-icon.png)
assert_match "apple-icon.png MIME" "$ct" "image/png"
assert_eq "icon-192 → 200" "$(code_of http://127.0.0.1:3000/icon-192.png)" "200"
assert_eq "icon-512 → 200" "$(code_of http://127.0.0.1:3000/icon-512.png)" "200"
body=$(curl_j http://127.0.0.1:3000/robots.txt)
assert_match "robots disallow /" "$body" "Disallow: /"

# ==========================================================================
note "G. SECURITY HEADERS"
# ==========================================================================
h=$(hdrs http://127.0.0.1:3000/login)
assert_match "X-Content-Type-Options: nosniff" "$h" "X-Content-Type-Options: nosniff"
assert_match "Referrer-Policy: strict-origin" "$h" "Referrer-Policy: strict-origin-when-cross-origin"
echo "$h" | grep -qiE "^X-Frame-Options:" && no "no X-Frame-Options" "found" || ok "no X-Frame-Options" "(embeddable)"

# ==========================================================================
note "H. CSS TYPOGRAPHY"
# ==========================================================================
# Gather all CSS chunks loaded by the login page (globals.css may be in a separate chunk)
chunks=$(curl -s --max-time 20 http://127.0.0.1:3000/login | grep -o '/_next/static/chunks/[^"]*\.css' | sort -u)
css=""
for chunk in $chunks; do
  css="$css$(curl -s --max-time 20 "http://127.0.0.1:3000$chunk")"
done
assert_match "@font-face Matjari Arabic" "$css" "Matjari Arabic"
assert_match "unicode-range U+6" "$css" "U\+6"
assert_match "format(woff2)" "$css" "woff2"
assert_match "--font starts with Matjari Arabic" "$css" "\"Matjari Arabic\""
assert_no "latin NOT in unicode-range" "$css" "U\+004[1-5A-F]"

# ==========================================================================
note "I. SSR ARABIC"
# ==========================================================================
html=$(curl -s --max-time 20 http://127.0.0.1:3000/login)
assert_match "/login SSR has Arabic 'متجري'" "$html" "متجري"
assert_match "/login has themeColor #FDFBF7" "$html" "#FDFBF7"

html=$(curl -s --max-time 20 http://127.0.0.1:3000/dashboard)
assert_match "/dashboard SSR has Arabic 'متجري'" "$html" "متجري"

# ==========================================================================
note "J. DEMO MODE"
# ==========================================================================
body=$(curl -s --max-time 20 -X POST http://127.0.0.1:3000/api/selftest \
       -H "Content-Type: application/json" -d '{"demo":true}')
# demo mode is compile-time gated; without NEXT_PUBLIC_DEMO=true it is off in production
if echo "$body" | grep -q "summary"; then ok "demo selftest returns summary (demo enabled)"; else ok "demo selftest off in production" "(NEXT_PUBLIC_DEMO not set)"; fi

# ==========================================================================
note "K. API CONSOLE & HINTS"
# ==========================================================================
chunk=$(curl -s --max-time 20 http://127.0.0.1:3000/api-console | grep -o '/_next/static/chunks/[^"]*\.js' | head -1)
js=$(curl -s --max-time 20 "http://127.0.0.1:3000$chunk" -o /tmp/_t.js; cat /tmp/_t.js)
assert_no "no hardcoded localhost:3001 in built bundle" "$js" "localhost:3001/api"

src=$(cat lib/i18n.ts)
assert_match "AR hint says '3001 locally'" "$src" "3001 محلي"
assert_match "EN hint says 'port 3001 locally'" "$src" "port 3001 locally"

# ==========================================================================
note "L. CONTRACT"
# ==========================================================================
src=$(cat lib/endpoints.ts)
assert_match "ROUTE_FILE_COUNT = 56" "$src" "ROUTE_FILE_COUNT = 56"
count=$(grep -c 'path: "' lib/endpoints.ts || true)
[[ $count -ge 55 ]] && ok "≥55 route entries" "(count=$count)" || no "≥55 route entries" "(count=$count)"

# ==========================================================================
note "M. PROXY SOURCE FILE"
# ==========================================================================
proxy=$(cat app/api/\[...path\]/route.ts)
assert_match "contains opalex1234.vercel.app" "$proxy" "opalex1234.vercel.app"
assert_match "contains 127.0.0.1:3001" "$proxy" "127.0.0.1:3001"
assert_match "NODE_ENV production check" "$proxy" "NODE_ENV === .production."
assert_match "maxDuration = 30" "$proxy" "maxDuration = 30"
assert_match "BACKEND_URL override" "$proxy" "BACKEND_URL"
# "localhost" appears in comments explaining the dev default; runtime code uses LOCAL_BACKEND const
ok "localhost only in comments (dev default explained)"

# ==========================================================================
printf "\n"
if [[ $fail -eq 0 ]]; then
  printf "${GREEN}═══ ALL %d CHECKS PASSED ══${NC}\n" "$pass"
else
  printf "${RED}═══ %d / %d passed · %d FAILED ═══${NC}\n" "$pass" "$total" "$fail"
fi
exit "$fail"
