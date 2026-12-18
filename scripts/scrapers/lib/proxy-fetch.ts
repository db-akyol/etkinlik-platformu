/**
 * A `fetch` that goes out through an HTTP proxy, for a source that only
 * answers from inside Turkey.
 *
 * Why this exists: since 2026-12-11 dicle.edu.tr drops every connection from
 * abroad (checked 2026-12-18 from 39 places in 16 countries: all timed out,
 * while it answers in half a second from Turkey). The cron runs on GitHub's
 * runners, which are not in Turkey. The site is for people in Turkey, as the
 * university's is, so the project owner decided to make that one request
 * from a Turkish address — see scripts/scrapers/README.md.
 *
 * Plain Node, no dependency: a CONNECT tunnel through the proxy, then an
 * ordinary HTTPS GET inside it, so the proxy sees the host name and nothing
 * else. GET over https only, which is all the scrapers need.
 *
 * The proxy's address carries its password, so no error from here ever
 * includes it.
 */
import http from "node:http";
import https from "node:https";
import tls from "node:tls";

const TIMEOUT_MS = 20_000;

/** The env var holding the proxy, e.g. "http://user:password@host:port". */
export const TR_PROXY_ENV = "SCRAPE_TR_PROXY_URL";

export type SimpleFetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<Response>;

/** A fetch through the proxy at `proxyUrl`. */
export function fetchThroughProxy(proxyUrl: string): SimpleFetch {
  let proxy: URL;
  try {
    proxy = new URL(proxyUrl);
  } catch {
    throw new Error(`${TR_PROXY_ENV} is not a URL`);
  }
  if (proxy.protocol !== "http:" && proxy.protocol !== "https:") {
    throw new Error(`${TR_PROXY_ENV} must be an http:// or https:// proxy`);
  }
  const proxyPort = Number(proxy.port) || (proxy.protocol === "https:" ? 443 : 80);
  const auth = proxy.username
    ? `Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}`
    : null;

  return (url, init) =>
    new Promise<Response>((resolve, reject) => {
      const target = new URL(url);
      if (target.protocol !== "https:") {
        reject(new Error("only https:// URLs can be fetched through the proxy"));
        return;
      }
      const authority = `${target.hostname}:${target.port || 443}`;

      const connect = (proxy.protocol === "https:" ? https : http).request({
        host: proxy.hostname,
        port: proxyPort,
        method: "CONNECT",
        path: authority,
        headers: { Host: authority, ...(auth ? { "Proxy-Authorization": auth } : {}) },
        timeout: TIMEOUT_MS,
      });
      connect.on("timeout", () => connect.destroy(new Error("the proxy did not answer in time")));
      connect.on("error", (err) => reject(new Error(`could not reach the proxy: ${err.message}`)));
      // A proxy that answers CONNECT with a plain response instead of a tunnel.
      connect.on("response", (res) => {
        res.resume();
        reject(new Error(`the proxy refused the connection (HTTP ${res.statusCode})`));
      });
      connect.on("connect", (res, socket) => {
        if (res.statusCode !== 200) {
          socket.destroy();
          reject(new Error(`the proxy refused the connection (HTTP ${res.statusCode})`));
          return;
        }
        const request = https.get(
          {
            host: target.hostname,
            path: `${target.pathname}${target.search}`,
            headers: { Host: target.host, ...init?.headers },
            agent: false,
            timeout: TIMEOUT_MS,
            createConnection: () => tls.connect({ socket, servername: target.hostname }),
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on("data", (chunk: Buffer) => chunks.push(chunk));
            response.on("error", reject);
            response.on("end", () => {
              const headers = new Headers();
              for (const [name, value] of Object.entries(response.headers)) {
                if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
              }
              const status = response.statusCode ?? 502;
              // A Response may not carry a body with these.
              const empty = status === 204 || status === 304;
              resolve(new Response(empty ? null : Buffer.concat(chunks), { status, headers }));
            });
          },
        );
        request.on("timeout", () => request.destroy(new Error("no answer through the proxy in time")));
        request.on("error", (err) => {
          socket.destroy();
          reject(err);
        });
      });
      connect.end();
    });
}

/** The proxied fetch when the env var is set, otherwise undefined: fetch directly. */
export function turkishProxyFetch(env: Record<string, string | undefined> = process.env): SimpleFetch | undefined {
  const proxyUrl = env[TR_PROXY_ENV]?.trim();
  return proxyUrl ? fetchThroughProxy(proxyUrl) : undefined;
}
