import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg", "@microsoft/agent-governance-sdk"],
};

export default nextConfig;
