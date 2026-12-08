/** @type {import('next').NextConfig} */

// Security headers applied to every response. Tuned to score well on
// securityheaders.com / Mozilla Observatory while not breaking the app, which
// uses inline styles throughout (hence 'unsafe-inline' for styles). Scripts are
// limited to same-origin + inline (Next's hydration bootstrap); no external
// script/style/connect origins are allowed.
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  // 'self' (not 'none') so the app can preview its OWN PDFs in an iframe;
  // external sites still cannot frame us.
  "frame-ancestors 'self'",
  "form-action 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Stop other origins embedding our responses as no-cors resources, and block
  // legacy Adobe cross-domain policy files.
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
];

const nextConfig = {
  reactStrictMode: true,
  output: "standalone", // small self-contained server build for Docker
  poweredByHeader: false, // don't advertise "X-Powered-By: Next.js"
  // The app never uses next/image, so disable the built-in Image Optimization
  // API entirely. That endpoint (/_next/image) has carried the most serious
  // Next.js CVEs (SSRF / DoS / image-decoder RCE); turning it off removes the
  // attack surface with no functional cost.
  images: { unoptimized: true },
  // @react-pdf/renderer must run in the Node.js runtime, not bundled for the browser
  experimental: {
    serverComponentsExternalPackages: ["@react-pdf/renderer", "bcryptjs", "nodemailer", "playwright-core", "playwright"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
