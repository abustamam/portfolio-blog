#!/bin/sh
# Serves nginx.conf from a throwaway container and checks its redirects by
# requesting them, not by reading the file. Needs docker and curl.
#
#   sh scripts/check-nginx.sh [path/to/nginx.conf]
#
# Exits 0 when every check passes, 1 when any fails.
set -eu

CONF=${1:-nginx.conf}
CONF_ABS="$(cd "$(dirname "$CONF")" && pwd)/$(basename "$CONF")"
NAME="blog-nginx-check-$$"
PORT=${NGINX_CHECK_PORT:-18643}
URL="http://127.0.0.1:$PORT"

# A tiny dist for the Cache-Control checks, at paths the 404 checks below never use.
DIST=$(mktemp -d)
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$DIST"; }
trap cleanup EXIT
mkdir -p "$DIST/about" "$DIST/ai-demo" "$DIST/automation" "$DIST/_astro"
# One page under each moved prefix, with a body marker, so the AI host's rows can tell a page served from a 404.
for p in ai-guides ai-guides/prompt ai-training/reserved ai-quiz ai-cohort/waitlist automation consulting consulting/contact; do
  mkdir -p "$DIST/$p"
  echo "<html>page-$p</html>" > "$DIST/$p/index.html"
done
echo '<html></html>' > "$DIST/about/index.html"
echo '<html></html>' > "$DIST/ai-demo/index.html"
echo 'a{}' > "$DIST/_astro/a.css"
echo '<html>custom-404</html>' > "$DIST/404.html"
echo '{}' > "$DIST/build-info.json"
chmod -R a+rX "$DIST"

docker run -d --name "$NAME" -p "127.0.0.1:$PORT:80" \
  -v "$CONF_ABS:/etc/nginx/conf.d/default.conf:ro" \
  -v "$DIST:/usr/share/nginx/html:ro" nginx:alpine >/dev/null
# Wait until nginx answers. --retry-all-errors matters: the port can accept a
# connection and return nothing before nginx is up.
curl -sS -o /dev/null --retry 20 --retry-all-errors --retry-delay 1 "$URL/"

fail=0

# check <path> <expected status> <expected Location header, or - for none> [Host header]
check() {
  headers=$(curl -sS -o /dev/null -D - --path-as-is ${4:+-H "Host: $4"} "$URL$1" | tr -d '\r')
  status=$(printf '%s\n' "$headers" | sed -n '1s/^HTTP[^ ]* \([0-9][0-9]*\).*/\1/p')
  location=$(printf '%s\n' "$headers" | sed -n 's/^[Ll]ocation: //p')
  [ -n "$location" ] || location=-
  if [ "$status" = "$2" ] && [ "$location" = "$3" ]; then
    echo "ok    $1 -> $status $location"
  else
    echo "FAIL  $1 -> $status $location (expected $2 $3)"
    fail=1
  fi
  # No request may add a header line of its own to the response.
  if printf '%s\n' "$headers" | grep -qi '^x-injected'; then
    echo "FAIL  $1 added a response header: $(printf '%s\n' "$headers" | grep -i '^x-injected')"
    fail=1
  fi
}

check /blog/hello                           301 /writing/hello/
check /blog/url-shortener-phase-2-redis/    301 /writing/url-shortener-phase-2-redis/
check /blog/under_score-and-dash            301 /writing/under_score-and-dash/
check '/blog/abc%0d%0aX-Injected:%20yes/'   404 -
check '/blog/abc%0aX-Injected:%20yes'       404 -
check '/blog/abc%20def'                     404 -
check /blog/a.b                             404 -
check /services                             301 /work/
check /projects/                            301 /work/
check /work/cdk-global                      301 /work/salty/
check /work/embedded-insurance/             301 /work/salty-ai/
check /ai-demo                               301 https://ai-demo.bustamam.tech/
# protects=every moved AI and consulting path on the portfolio host answers a 301 to the same path on the AI host, query kept, and a lookalike name does not;
# fails_when=a row's status or Location differs, a lookalike (/ai-guides-evil, /automationx) redirects, or a response gains an injected header;
# no_claim=does not check that the AI host then serves the page (the serves and onehop rows below do), or any redirect of the old /blog/ and /work/ paths
# The moved AI and consulting paths redirect to the AI host, path and query kept
# (every row of the portfolio-host table in docs/superpowers/specs/2026-12-09-site-split-design.md).
M=bustamam.tech
AI=https://ai.bustamam.tech
check /ai-guides/                           301 $AI/ai-guides/                    $M
check '/ai-guides/prompt/?utm_source=x'     301 "$AI/ai-guides/prompt/?utm_source=x" $M
check /ai-training                          301 $AI/ai-training                   $M
check /ai-training/reserved/                301 $AI/ai-training/reserved/         $M
check /ai-quiz                              301 $AI/ai-quiz                       $M
check /ai-quiz/                             301 $AI/ai-quiz/                      $M
check /ai-cohort/waitlist/                  301 $AI/ai-cohort/waitlist/           $M
check /automation                           301 $AI/automation/                   $M
check /automation/                          301 $AI/automation/                   $M
check '/automation?v=1'                     301 "$AI/automation/?v=1"             $M
check /ai-cohort-1                          301 "$AI/ai-training/#everyday"       $M
check /ai-cohort-2/                         301 "$AI/ai-training/#connect"        $M
check '/ai-cohort-2/?a=1'                   301 "$AI/ai-training/?a=1#connect"    $M
check /consulting/                          301 $AI/consulting/                   $M
check /consulting/contact/                  301 $AI/consulting/contact/           $M
# Not on the list: a longer name that only starts with a prefix stays a portfolio path (404 here, no dist).
check /ai-guides-evil                       404 -                                 $M
check /automationx                          404 -                                 $M
check /api/ai-quiz/demo                     404 -                                 $M
check '/ai-demo/?v=dental'                  301 'https://ai-demo.bustamam.tech/?v=dental'
D=ai-demo.bustamam.tech
check /ai-demo/                             301 /                         $D
check '/ai-demo?v=coffee'                   301 '/?v=coffee'              $D
check /writing/                             404 -                         $D
check /api/demo-intake                      404 -                         $D
# protects=the AI host redirects / to the guides hub, sends portfolio paths to the apex with path and query kept, and answers its shared files and unknown paths with a 404, never a redirect loop;
# fails_when=a row's status or Location differs, or an injected header is echoed;
# no_claim=does not check that the moved pages are served (the serves rows below do) or the shared files' bodies
A=ai.bustamam.tech
check /                                     302 /ai-guides/                               $A
check '/?utm_source=x'                      302 '/ai-guides/?utm_source=x'                $A
# Served on this host: never a redirect (the fixture pages are asserted by serves, below).
check /favicon.ico                          404 -                                         $A
check /_astro/x.css                         404 -                                         $A
check /fonts/x.woff2                        404 -                                         $A
check /og/x.png                             404 -                                         $A
check /downloads/x.zip                      404 -                                         $A
check /robots.txt                           404 -                                         $A
check /sitemap.xml                          404 -                                         $A
check /ai-cohort-1                          301 '/ai-training/#everyday'                  $A
check /ai-cohort-2/                         301 '/ai-training/#connect'                   $A
# Everything else belongs to the portfolio, path and query kept.
check /work/                                301 https://bustamam.tech/work/               $A
check '/writing/foo/?a=1'                   301 'https://bustamam.tech/writing/foo/?a=1'  $A
check /about                                301 https://bustamam.tech/about               $A
check /rss.xml                              301 https://bustamam.tech/rss.xml             $A
check /feed.json                            301 https://bustamam.tech/feed.json           $A
check /contact                              301 https://bustamam.tech/contact             $A
check /series/x/                            301 https://bustamam.tech/series/x/           $A
check /colophon                             301 https://bustamam.tech/colophon            $A
check /ai-guides-evil                       301 https://bustamam.tech/ai-guides-evil      $A
# Uppercase escapes: newer curl uppercases them before sending, older curl sends them as typed, and nginx echoes what it got.
check '/x%0D%0AX-Injected:%20yes'           301 'https://bustamam.tech/x%0D%0AX-Injected:%20yes' $A
check '/ai-guides/%0d%0aX-Injected:%20yes'  404 -                                         $A

# serves <path> <Host header> <marker>: 200 and the fixture page's body marker, not a redirect and not a 404 page.
serves() {
  body=$(curl -sS -w '\n%{http_code}' --path-as-is -H "Host: $2" "$URL$1" | tr -d '\r')
  status=$(printf '%s\n' "$body" | tail -n 1)
  if [ "$status" = 200 ] && printf '%s\n' "$body" | grep -q "$3"; then
    echo "ok    $1 ($2) -> 200 $3"
  else
    echo "FAIL  $1 ($2) -> $status, body without $3 (expected 200 and the marker)"
    fail=1
  fi
}

# onehop <path> <marker>: the portfolio host's redirect is one hop (a 301 to the AI origin) and the Location it names is a 200 page on the AI host.
onehop() {
  location=$(curl -sS -o /dev/null -D - --path-as-is -H "Host: $M" "$URL$1" | tr -d '\r' | sed -n 's/^[Ll]ocation: //p')
  case "$location" in
    "$AI"/*) serves "${location#"$AI"}" "$A" "$2" ;;
    *) echo "FAIL  $1 ($M) -> Location $location (expected one hop to $AI)"; fail=1 ;;
  esac
}

# protects=the AI host serves a page under every moved prefix (a fixture per prefix), and the portfolio host's redirect lands on it in one hop;
# fails_when=the AI server block returns 404 or a redirect for a moved path, serves another page's body, or a portfolio redirect points where the AI host does not serve;
# no_claim=does not render the real pages (Playwright does) or cover paths with no fixture, such as /ai-cohort/ (a nested page stands for the prefix)
for pg in ai-guides/ ai-guides/prompt/ ai-training/reserved/ ai-quiz/ ai-cohort/waitlist/ automation/ consulting/ consulting/contact/; do
  serves "/$pg" "$A" "page-${pg%/}"
  onehop "/$pg" "page-${pg%/}"
done

# notfound <path> [Host header]: 404 and the custom body, never a 200 or a redirect.
notfound() {
  body=$(curl -sS -w '\n%{http_code}' --path-as-is ${2:+-H "Host: $2"} "$URL$1" | tr -d '\r')
  status=$(printf '%s\n' "$body" | tail -n 1)
  if [ "$status" = 404 ] && printf '%s\n' "$body" | grep -q custom-404; then
    echo "ok    $1 (${2:-default}) -> 404 custom-404"
  else
    echo "FAIL  $1 (${2:-default}) -> $status, expected 404 and the custom body"
    fail=1
  fi
}

# protects=both hosts answer a missing path with status 404 and the custom page body, and none of /404, /404/ and /404.html is a 200;
# fails_when=either host's error_page line is missing (stock body or a redirect), or the /404.html rows return 200 because `internal` was dropped (the /404 and /404/ rows cannot catch that: they 404 anyway, nothing by that name is on disk);
# no_claim=does not render the real 404 page (Playwright does) or cover ai-demo.bustamam.tech
notfound /nope-not-here
notfound /ai-guides/nope "$A"
for p in /404 /404/ /404.html; do
  notfound "$p"
  notfound "$p" "$A"
done

# cache <path> <expected Cache-Control, or - for none> [Host header]
cache() {
  cc=$(curl -sS -o /dev/null -D - ${3:+-H "Host: $3"} "$URL$1" | tr -d '\r' | sed -n 's/^[Cc]ache-[Cc]ontrol: //p' | paste -sd, - | sed 's/, */, /g')
  [ -n "$cc" ] || cc=-
  if [ "$cc" = "$2" ]; then
    echo "ok    $1 Cache-Control: $cc"
  else
    echo "FAIL  $1 Cache-Control: $cc (expected $2)"
    fail=1
  fi
}

cache /about/                no-cache
cache /_astro/a.css          'max-age=31536000, public, immutable'
cache /                      no-cache         $D
cache /automation/           no-cache         $A
cache /build-info.json       no-cache         $A
# A 404 page is HTML too: nginx adds headers to 2xx/3xx only unless "always".
cache /nope/                 no-cache
cache /nope/                 no-cache         $D
cache /ai-guides/nope/       no-cache         $A

if [ "$fail" -ne 0 ]; then
  echo "nginx checks FAILED"
  exit 1
fi
echo "nginx checks passed"
