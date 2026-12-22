import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every client gets the page's <title>, description, canonical and robots
  // tags in <head>, before anything else is sent. Next's default streams
  // them into <body> for clients it takes to run JavaScript, Googlebot
  // among them, and they stay there after the page's scripts have run.
  // Google ignores a canonical link outside <head>: Search Console reported
  // "user-declared canonical: none" for pages that had one, and filed 163
  // filtered listing URLs as duplicates without a chosen canonical.
  htmlLimitedBots: /.*/,
  async headers() {
    return [
      {
        // Baseline hardening for every response. Nothing embeds the site in
        // a frame, so framing is refused outright.
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/sw.js",
        headers: [{ key: "Service-Worker-Allowed", value: "/" }],
      },
    ];
  },
};

export default nextConfig;
