"""
bubilet_fetch.py — fetches Diyarbakır events from bubilet.com.tr's JSON API.

This exists as a separate Python script (invoked as a subprocess by
bubilet.ts) rather than a TypeScript parser like every other source in this
directory, for one reason: bubilet.com.tr sits behind a Cloudflare
bot-challenge that blocks plain HTTP requests. `curl_cffi` (with Chrome
TLS/HTTP2 impersonation) is what successfully gets past it here. This is a
deliberate exception to this project's usual approach of NOT building around
a source's bot protection — see docs/session-handoff.md and
scripts/scrapers/README.md for the reasoning and the explicit decision to do
it anyway for this source.

This script's only job is "get the raw event JSON out of bubilet, with the
correct category attached". Everything else — normalizing text, resolving
venue/category ids, deduping against other sources, upserting — happens on
the TypeScript side (bubilet.ts) via the same shared pipeline every other
parser uses. Keeping this split means only the Cloudflare-bypass part is
Python; the part that actually has to stay correct and testable (field
mapping) is TypeScript like the rest of the codebase.

Usage: python bubilet_fetch.py <output-json-path>

The output is {"events": [...], "refused": [...]}: the events that were
read, and the categories the source would not hand over, each with the HTTP
status it answered with. A refusal is reported, not hidden: bubilet.ts
decides from it whether the source was read at all, and a category that was
turned away must not look like one that lists nothing.
"""
import json
import re
import sys
import time

from curl_cffi import requests as curl_requests

# Diyarbakır, per bubilet's own city id (confirmed via their site)
CITY_ID = 21

# bubilet's `tag/{id}` endpoint is how their own site's category pages
# (bubilet.com.tr/diyarbakir/etiket/konser, etc.) are implemented — confirmed
# by reading the tag id/slug/name list embedded in that page's own RSC
# payload. `tag/6` ("Trendler" — a curated "trending" list, not a category)
# is deliberately NOT used here even though it's the endpoint most obviously
# discoverable from the site's homepage API calls: relying on it would both
# miss most of the real catalog and give us the wrong category for
# everything, since an item returned by tag/6 doesn't carry its real
# category (e.g. "Konser") in its own `tags` field.
#
# Every category bubilet's Diyarbakır page offers is asked for (its own list
# and tag numbers, read from the page on 2026-12-30). Only Konser, Tiyatro,
# Workshop and Spor were until then, and an event filed under Stand Up or
# Çocuk Aktiviteleri alone came back from none of them: 12 of the 58 events
# the pages listed that day.
#
# Each maps to one of this project's categories. Stand-up and children's
# shows go under "Tiyatro", where the other sellers' listings of the same
# shows already are; "Workshop" is bubilet's own name for what we call
# "Atölye". "Festival" and "Eğlence" have no counterpart, so they become
# categories of their own the first time one is listed (resolve-refs.ts
# creates the row). There's no bubilet tag that cleanly matches "Fuar", so
# that category is left to other sources.
#
# The order matters: an event under several tags takes the first one here,
# so the two categories people filter by most come first.
TAG_TO_CATEGORY = {
    2: "Konser",
    1: "Tiyatro",
    40: "Tiyatro",  # Stand Up
    16: "Tiyatro",  # Çocuk Aktiviteleri
    36: "Konser",  # Elektronik Müzik
    3: "Festival",
    338: "Eğlence",
    50: "Atölye",  # Workshop
    37: "Spor",
}

HEADERS = {
    "accept": "application/json, text/plain, */*",
    "accept-language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
    "origin": "https://www.bubilet.com.tr",
    "referer": "https://www.bubilet.com.tr/",
    "sec-ch-ua": '"Not)A;Brand";v="8", "Chromium";v="128", "Google Chrome";v="128"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "sec-fetch-dest": "empty",
    "sec-fetch-mode": "cors",
    "sec-fetch-site": "same-site",
    "user-agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
    ),
}


def pick_image_url(files):
    """Prefers the vertical poster ("dikeyResim") bubilet provides, to match
    the portrait (4:5) card and detail-page frames, then the horizontal one
    ("yatayResim"), then whatever image comes first.

    Relative paths are resolved against cdn.bubilet.com.tr, NOT
    www.bubilet.com.tr: the www host answers /files/... with a redirect to
    the CDN, and that redirect carries a same-origin
    Cross-Origin-Resource-Policy, so browsers refuse to show the image on
    any other site (ERR_BLOCKED_BY_RESPONSE.NotSameOrigin). The CDN serves
    the same file without that header."""
    if not files:
        return None
    by_area = {f.get("displayArea"): f for f in files}
    chosen = by_area.get("dikeyResim") or by_area.get("yatayResim") or files[0]
    rel_url = chosen.get("url", "")
    if not rel_url:
        return None
    if rel_url.startswith("/"):
        return f"https://cdn.bubilet.com.tr{rel_url}"
    return rel_url.replace("://www.bubilet.com.tr/files/", "://cdn.bubilet.com.tr/files/", 1)


def is_actually_diyarbakir(item):
    """bubilet's `city/{id}/tag/{id}` filter is not reliable on its own — a
    nationally-touring event (confirmed live example: "Bosphorus Open Air
    Metal Fest", venue in Istanbul) came back from `city/21/...` anyway,
    presumably because bubilet cross-lists some events into every city's
    feed for promotion. Each *venue* entry carries its own real `cityId`
    though (session-level data, not the city/tag URL parameter), which is
    what venues.html actually uses to place the event on a map — trust that
    instead. An item with no venue city info at all is let through rather
    than dropped, since we'd rather show an uncertain event than silently
    lose a real Diyarbakır one to a missing field."""
    venues = item.get("venues") or []
    city_ids = [v.get("cityId") for v in venues if v.get("cityId") is not None]
    if not city_ids:
        return True
    return CITY_ID in city_ids


def parse_item(item, category_name):
    venues = item.get("venues") or []
    venue_name = venues[0].get("name") if venues else None

    performers = [p.get("name")
                  for p in item.get("performers", []) if p.get("name")]
    dates = item.get("dates") or []

    return {
        "id": item.get("id"),
        "title": item.get("name"),
        "url": f"https://www.bubilet.com.tr/diyarbakir/etkinlik/{item.get('slug')}",
        "category_name": category_name,
        "date_iso": dates[0] if dates else None,
        # Every date the item lists, and the city of each of its venues:
        # bubilet.ts decides from these which dates are sessions here.
        "dates": dates,
        "venue": venue_name,
        "venue_city_ids": [v.get("cityId") for v in venues],
        "performers": performers,
        "price": item.get("price"),
        "discounted_price": item.get("discountedPrice"),
        "is_free": bool(item.get("isFreeTicket")),
        "currency": item.get("currency", "TRY"),
        "image_url": pick_image_url(item.get("files")),
    }


def describe_refusal(headers, text):
    """What a refusal says about itself: who answered, and with which page.

    The status code alone does not tell a Cloudflare challenge from a
    Cloudflare firewall block, nor either of them from an answer by bubilet's
    own API, and what can be done about it differs for each. Only what the
    answer itself carries is reported; nothing is retried here."""
    page = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", text or "")
    title = re.search(r"(?is)<title[^>]*>(.*?)</title>", page)
    code = re.search(
        r"(?i)cf-error-code[^>]*>\s*(\d+)|error code:?\s*(\d+)", page)
    words = " ".join(re.sub(r"<[^>]+>", " ", page).split())
    return (
        f"server={headers.get('server')} "
        f"cf-mitigated={headers.get('cf-mitigated')} "
        f"cf-ray={headers.get('cf-ray')} "
        f"content-type={headers.get('content-type')} "
        f"title={title.group(1).strip() if title else None!r} "
        f"error-code={(code.group(1) or code.group(2)) if code else None} "
        f"body={words[:300]!r}"
    )


def fetch_tag(scraper, tag_id, category_name):
    """The events of one category, and the HTTP status the source answered
    with when it would not hand them over (None when it did)."""
    url = f"https://platform.api.bubilet.com.tr/v3/event/city/{CITY_ID}/tag/{tag_id}"
    try:
        response = scraper.get(url, headers=HEADERS, timeout=20)
    except Exception as e:
        print(
            f"[bubilet_fetch] tag {tag_id} ({category_name}): exception {e}",
            file=sys.stderr,
        )
        return [], 0

    if response.status_code != 200:
        print(
            f"[bubilet_fetch] tag {tag_id} ({category_name}): HTTP {response.status_code}, skipping",
            file=sys.stderr,
        )
        print(
            f"[bubilet_fetch]   refusal: {describe_refusal(response.headers, response.text)}",
            file=sys.stderr,
        )
        return [], response.status_code
    return response.json(), None


def main():
    if len(sys.argv) < 2:
        print("Usage: python bubilet_fetch.py <output-json-path>", file=sys.stderr)
        sys.exit(2)
    output_path = sys.argv[1]

    scraper = curl_requests.Session(impersonate="chrome")

    # Dedup across tags by bubilet's own event id (an event can legitimately
    # appear under more than one category tag) — first tag wins, in the
    # dict's key order above.
    events_by_id = {}
    other_city_dropped = 0
    refused = []
    tag_items = list(TAG_TO_CATEGORY.items())
    for index, (tag_id, category_name) in enumerate(tag_items):
        raw_items, refused_status = fetch_tag(scraper, tag_id, category_name)
        if refused_status is not None:
            refused.append(
                {"tag": tag_id, "category": category_name, "status": refused_status})
        print(
            f"[bubilet_fetch] tag {tag_id} ({category_name}): {len(raw_items)} event(s)", file=sys.stderr)
        for raw in raw_items:
            event_id = raw.get("id")
            if event_id is None or event_id in events_by_id:
                continue
            if not is_actually_diyarbakir(raw):
                other_city_dropped += 1
                continue
            events_by_id[event_id] = parse_item(raw, category_name)

        # Polite pacing between requests to the same source, same rationale
        # as every other parser in this project (see run-all.ts).
        if index < len(tag_items) - 1:
            time.sleep(1)

    events = list(events_by_id.values())
    print(
        f"[bubilet_fetch] {len(events)} unique event(s) across all tags "
        f"({other_city_dropped} dropped as actually-another-city, e.g. a nationally-touring event)",
        file=sys.stderr,
    )

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump({"events": events, "refused": refused},
                  f, ensure_ascii=False)


if __name__ == "__main__":
    main()
