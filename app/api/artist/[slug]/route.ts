import { artistService } from "@/modules/artists";
import { NotFoundError } from "@/shared/errors/not-found.error";
import { logger } from "@/infrastructure/logging/logger";

type Props = {
  params: Promise<{ slug: string }>;
};

export async function GET(
  request: Request,
  props: Props,
) {
  try {
    const { slug } = await props.params;
    const { id, ...artist } = await artistService.getCanonicalProfile(slug);
    if (artist.slug !== slug) return Response.redirect(new URL("/api/artist/" + encodeURIComponent(artist.slug), request.url), 308);
    return Response.json(artist, { status: 200 });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return Response.json({ error: "Artist not found" }, { status: 404 });
    }

    logger.error("Failed to fetch artist", error);
    return Response.json({ error: "Failed to fetch artist" }, { status: 500 });
  }
}
