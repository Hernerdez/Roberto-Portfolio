/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  // Temporary party page; see BIRTHDAY_PAGE.md.
  async rewrites() {
    return [
      { source: "/birthday", destination: "/birthday.html" },
      { source: "/birthday/admin", destination: "/birthday-admin.html" },
    ]
  },
}

export default nextConfig
