import { config } from "@tijiarat/shared/config";
import type { MetadataRoute } from "next";

// Category and listing URLs join this when their pages exist.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: config.urls.web, changeFrequency: "daily", priority: 1 }];
}
