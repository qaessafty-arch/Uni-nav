import type { NextConfig } from "next";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
// Real-world base map (vector tiles). Default: OpenFreeMap (free, no key, OpenStreetMap data).
const mapStyleUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/positron";
const mapOrigin = new URL(mapStyleUrl).origin;
// Live temperature for the heat warning (free, no key, no personal data sent — only the campus coordinates).
const weatherOrigin = "https://api.open-meteo.com";
const connectSrc = ["'self'", supabaseUrl, supabaseUrl.replace(/^http/, "ws"), mapOrigin, weatherOrigin].filter(Boolean).join(" ");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // Next.js inline bootstrap scripts require 'unsafe-inline' without a nonce setup.
      `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: blob: ${mapOrigin} ${supabaseUrl}`.trim(),
      "font-src 'self' data:",
      `connect-src ${connectSrc}`,
      "media-src 'self' blob:",
      "worker-src 'self' blob:", // the map library runs its tile workers from blob: URLs
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // Camera only for this origin (QR scanning); everything else off.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self), payment=(), usb=()" },
];

const config: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@campusnav/core", "@campusnav/data", "@campusnav/i18n", "@campusnav/map-web", "@campusnav/tokens"],
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
};

export default config;
