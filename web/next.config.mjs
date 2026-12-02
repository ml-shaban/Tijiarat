import { tijiaratNextConfig } from "@tijiarat/shared/next-config";

// Where the API serves processed photos from (the backend's S3_PUBLIC_BASE_URL).
const media = new URL(process.env.NEXT_PUBLIC_MEDIA_URL ?? "http://localhost:9100/tijiarat");
const local = ["localhost", "127.0.0.1"].includes(media.hostname);

const config = {
  ...tijiaratNextConfig(),
  images: {
    remotePatterns: [{ protocol: media.protocol.slice(0, -1), hostname: media.hostname, port: media.port, pathname: `${media.pathname.replace(/\/$/, "")}/**` }],
    // The optimizer runs on the server and cannot reach a developer's localhost storage from Docker.
    unoptimized: local,
  },
};

export default config;
