import { z } from "zod";
import { getCurrentPrincipal } from "@/infrastructure/auth/clerk-auth";
import { isAdminPrincipal } from "@/infrastructure/auth";
import { artistService } from "@/modules/artists";
import { logger } from "@/infrastructure/logging/logger";
import { zodFieldErrors } from "@/shared/write/validated-write";

export async function POST(req: Request) {
  // Legacy API remains compatible for authenticated admins; no public writes.
  let principal;
  try { principal = await getCurrentPrincipal(); }
  catch (error) {
    logger.error("Artist create authorization failed", error);
    return Response.json({ error: "Unable to authorize" }, { status: 503 });
  }
  if (!principal) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (!isAdminPrincipal(principal)) return Response.json({ error: "Forbidden" }, { status: 403 });
  let formData: unknown;

  try {
    formData = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  try {
    const artist = await artistService.createArtist(formData, principal.userId);
    return Response.json({
      artist: {
        _id: artist.id,
        ...artist,
        id: undefined,
        __v: 0,
      },
    }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid artist", fields: zodFieldErrors(error) }, { status: 400 });
    }
    logger.error("Failed to create artist", error);
    return Response.json({ error: "Failed to create artist" }, { status: 500 });
  }
}
