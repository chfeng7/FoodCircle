import type { NextRequest } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { mapsEnv } from "@/lib/env";
import { amapSecurityCode } from "@/lib/maps-server";

// Only the JS API services used by the map, place search and location picker.
const services = new Map<string, string>([
  ["v3/log/init", "restapi.amap.com"],
  ["v3/assistant/inputtips", "restapi.amap.com"],
  ["v3/geocode/geo", "restapi.amap.com"],
  ["v3/geocode/regeo", "restapi.amap.com"],
  ["v3/place/text", "restapi.amap.com"],
  ["v3/place/around", "restapi.amap.com"],
  ["v5/place/text", "restapi.amap.com"],
  ["v5/place/around", "restapi.amap.com"],
  ["v4/map/styles", "webapi.amap.com"],
  ["v3/vectormap", "fmap01.amap.com"],
]);

export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join("/");
  const host = services.get(path);
  if (!host) return new Response(null, { status: 404 });
  const source = request.headers.get("sec-fetch-site");
  if (source && source !== "same-origin") return new Response(null, { status: 403 });
  const securityCode = amapSecurityCode();
  if (!securityCode || !mapsEnv.amapKey) return new Response(null, { status: 503 });
  if (!(await getCurrentProfile())) return new Response(null, { status: 403 });

  const upstream = new URL(`https://${host}/${path}`);
  upstream.search = request.nextUrl.search;
  const callback = upstream.searchParams.get("callback");
  if (callback !== null && !/^jsonp_[A-Za-z0-9_]{1,100}$/.test(callback)) {
    return new Response(null, { status: 400 });
  }
  upstream.searchParams.delete("callback");
  upstream.searchParams.set("key", mapsEnv.amapKey);
  upstream.searchParams.set("jscode", securityCode);
  if (host === "restapi.amap.com") upstream.searchParams.set("output", "json");

  try {
    const response = await fetch(upstream, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: { Referer: request.nextUrl.origin + "/" },
    });
    if (!response.ok) return new Response(null, { status: 502 });
    const headers = new Headers({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    // Tile/style payloads may be binary. REST responses are data; recreate the
    // SDK's JSONP envelope locally so upstream markup is never served as script.
    if (!callback && host !== "restapi.amap.com") {
      headers.set("Content-Type", "application/octet-stream");
      return new Response(response.body, { headers });
    }
    const json = JSON.stringify(await response.json()).replaceAll("<", "\\u003c");
    headers.set("Content-Type", callback ? "application/javascript; charset=utf-8" : "application/json");
    return new Response(callback ? `${callback}(${json});` : json, { headers });
  } catch {
    return new Response(null, { status: 502 });
  }
}
