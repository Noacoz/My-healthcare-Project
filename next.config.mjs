import sentryNextjs from "@sentry/nextjs";

const { withSentryConfig } = sentryNextjs;

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: "11mb" },
  },
};

export default withSentryConfig(nextConfig, {
  org: "noacoz",
  project: "javascript-nextjs",
  silent: !process.env.CI,
  widenClientFileUpload: true,
  reactComponentAnnotation: { enabled: true },
  tunnelRoute: "/monitoring",
  hideSourceMaps: true,
  disableLogger: true,
  automaticVercelMonitors: true,
});
