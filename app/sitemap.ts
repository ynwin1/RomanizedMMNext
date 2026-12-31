import type { MetadataRoute } from "next";
import { songService } from "@/modules/songs";
import { logger } from "@/infrastructure/logging/logger";
import { artistService } from "@/modules/artists";
import { loadPublicSitemap } from "@/app/lib/public-sitemap";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  try {
    return await loadPublicSitemap(
      () => songService.getSitemapSongs(),
      (page, limit) => artistService.getCatalogue(page, limit),
    );
  } catch (error) {
    logger.error("Failed to generate complete public sitemap", error);
    // A transient error is preferable to reporting that most URLs disappeared.
    throw error;
  }
}
