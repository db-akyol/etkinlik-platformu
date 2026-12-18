/**
 * The parts of proxy-fetch.ts that need no real proxy or network: what it
 * asks a proxy for, and that a refusal never leaks the proxy's password.
 */
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test, { describe } from "node:test";

import { fetchThroughProxy, turkishProxyFetch, TR_PROXY_ENV } from "./proxy-fetch";

/** A proxy that refuses every CONNECT with `status`, recording what it was asked. */
async function refusingProxy(status: number) {
  const asked: { target?: string; auth?: string } = {};
  const server = http.createServer();
  server.on("connect", (req, socket) => {
    asked.target = req.url;
    asked.auth = req.headers["proxy-authorization"];
    socket.end(`HTTP/1.1 ${status} Refused\r\n\r\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { asked, port, close: () => new Promise((resolve) => server.close(resolve)) };
}

describe("fetchThroughProxy", () => {
  test("asks the proxy for a tunnel to the host, with its credentials", async () => {
    const proxy = await refusingProxy(407);
    try {
      const viaProxy = fetchThroughProxy(`http://user:p%40ss@127.0.0.1:${proxy.port}`);
      await assert.rejects(viaProxy("https://example.test/api?x=1"), /refused the connection \(HTTP 407\)/);
      assert.equal(proxy.asked.target, "example.test:443");
      assert.equal(proxy.asked.auth, `Basic ${Buffer.from("user:p@ss").toString("base64")}`);
    } finally {
      await proxy.close();
    }
  });

  test("never puts the proxy's address or password in an error", async () => {
    const proxy = await refusingProxy(403);
    try {
      const viaProxy = fetchThroughProxy(`http://user:secret-word@127.0.0.1:${proxy.port}`);
      const error = await viaProxy("https://example.test/").then(
        () => null,
        (err: Error) => err,
      );
      assert.ok(error);
      assert.doesNotMatch(error.message, /secret-word|user|127\.0\.0\.1/);
    } finally {
      await proxy.close();
    }
    assert.throws(() => fetchThroughProxy("user:secret-word@nowhere"), (err: Error) => !/secret-word/.test(err.message));
  });

  test("refuses anything but https", async () => {
    await assert.rejects(fetchThroughProxy("http://127.0.0.1:9")("http://example.test/"), /only https/);
  });
});

describe("turkishProxyFetch", () => {
  test("is off unless the env var is set", () => {
    assert.equal(turkishProxyFetch({}), undefined);
    assert.equal(turkishProxyFetch({ [TR_PROXY_ENV]: "  " }), undefined);
    assert.equal(typeof turkishProxyFetch({ [TR_PROXY_ENV]: "http://127.0.0.1:9" }), "function");
  });
});
