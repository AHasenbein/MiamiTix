import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { ZodError, z } from "zod";
import { HttpError } from "../../../shared/http-error.js";
import { AuthService } from "../../auth/application/auth-service.js";
import { EventService } from "../application/event-service.js";
import type { FeaturedEventRepository } from "../domain/featured-event-repository.js";
import { ListingService } from "../../listings/application/listing-service.js";
import { uploadEventImageData } from "../../../shared/cloudinary-uploader.js";
import { assertAdmin, assertTrustedSeller, isAdmin, isTrustedSeller } from "../../../shared/access-control.js";

const createEventSchema = z.object({
  title: z.string().trim().min(2).max(120),
  artists: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
  venue: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  startAt: z.string().datetime(),
  imageUrl: z.string().max(2_500_000).optional(),
  description: z.string().trim().max(600).optional()
});

const updateEventSchema = z
  .object({
    title: z.string().trim().min(2).max(120).optional(),
    artists: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
    venue: z.string().trim().max(120).optional(),
    city: z.string().trim().min(2).max(80).optional(),
    startAt: z.string().datetime().optional(),
    imageUrl: z.string().max(2_500_000).optional(),
    description: z.string().trim().max(600).optional()
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one event field to update."
  });

const setFeaturedEventSchema = z.object({
  eventId: z.string().min(1).nullable()
});

const uploadEventImageSchema = z.object({
  imageDataUrl: z.string().min(1).max(2_500_000)
});

function extractBearerToken(authorizationHeader?: string): string {
  if (!authorizationHeader?.startsWith("Bearer ")) {
    throw new HttpError(401, "Missing Bearer token.");
  }

  return authorizationHeader.substring("Bearer ".length);
}

export function createEventRoutes(
  eventService: EventService,
  authService: AuthService,
  listingService: ListingService,
  featuredEventRepository: FeaturedEventRepository
): Router {
  const router = Router();

  router.get("/artists", async (req, res, next) => {
    try {
      const query = typeof req.query.q === "string" ? req.query.q : undefined;
      const limit =
        typeof req.query.limit === "string" && Number.isFinite(Number(req.query.limit))
          ? Number(req.query.limit)
          : undefined;
      const artists = await eventService.listArtistSuggestions({ query, limit });
      res.status(200).json({ artists });
    } catch (error) {
      next(error);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      const query = typeof req.query.q === "string" ? req.query.q : undefined;
      const city = typeof req.query.city === "string" ? req.query.city : undefined;
      const limit =
        typeof req.query.limit === "string" && Number.isFinite(Number(req.query.limit))
          ? Number(req.query.limit)
          : undefined;
      const activeListings = await listingService.listListings({});
      const activeEventIds = Array.from(new Set(activeListings.map((listing) => listing.eventId)));
      const events = await eventService.listEvents({
        upcomingOnly: true,
        query,
        city,
        limit,
        ids: activeEventIds
      });
      res.status(200).json({ events });
    } catch (error) {
      next(error);
    }
  });

  // Event of the Month. Public read; only admins can change it.
  // Registered before "/:eventId" so "featured" isn't treated as an id.
  router.get("/featured", async (_req, res, next) => {
    try {
      const selection = await featuredEventRepository.get();
      if (!selection) {
        res.status(200).json({ event: null });
        return;
      }
      const event = await eventService.getEventById(selection.eventId).catch((error: unknown) => {
        if (error instanceof HttpError && error.statusCode === 404) return null;
        throw error;
      });
      // A pick that has been deleted or has already happened stops showing on its own.
      const isUpcoming = event ? new Date(event.startAt).getTime() > Date.now() : false;
      res.status(200).json({ event: isUpcoming ? event : null });
    } catch (error) {
      next(error);
    }
  });

  router.put("/featured", async (req, res, next) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await authService.getCurrentUser(token);
      assertAdmin(user, "Only admins can choose the event of the month.");
      const input = setFeaturedEventSchema.parse(req.body);

      if (input.eventId === null) {
        await featuredEventRepository.clear();
        res.status(200).json({ event: null });
        return;
      }

      const event = await eventService.getEventById(input.eventId);
      await featuredEventRepository.set({
        eventId: event.id,
        selectedBy: user.id,
        selectedAt: new Date()
      });
      res.status(200).json({ event });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:eventId", async (req, res, next) => {
    try {
      const event = await eventService.getEventById(req.params.eventId);
      res.status(200).json({ event });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await authService.getCurrentUser(token);
      assertTrustedSeller(user);
      const input = createEventSchema.parse(req.body);

      const event = await eventService.createEvent({
        organizerId: user.id,
        title: input.title,
        artists: input.artists,
        venue: input.venue,
        city: input.city,
        startAt: input.startAt,
        imageUrl: input.imageUrl,
        description: input.description
      });
      res.status(201).json({ event });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:eventId", async (req, res, next) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await authService.getCurrentUser(token);
      const existingEvent = await eventService.getEventById(req.params.eventId);
      const canEdit = isAdmin(user) || (existingEvent.organizerId === user.id && isTrustedSeller(user));
      if (!canEdit) {
        throw new HttpError(403, "Only the event organizer or an admin can edit events.");
      }

      const input = updateEventSchema.parse(req.body);
      const event = await eventService.updateEvent({
        eventId: req.params.eventId,
        title: input.title,
        artists: input.artists,
        venue: input.venue,
        city: input.city,
        startAt: input.startAt,
        imageUrl: input.imageUrl,
        description: input.description
      });
      res.status(200).json({ event });
    } catch (error) {
      next(error);
    }
  });

  router.post("/upload-image", async (req, res, next) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await authService.getCurrentUser(token);
      assertTrustedSeller(user);
      const input = uploadEventImageSchema.parse(req.body);
      const imageUrl = await uploadEventImageData(input.imageDataUrl);
      res.status(201).json({ imageUrl });
    } catch (error) {
      next(error);
    }
  });

  // Admins only, one event at a time. Events are shared between sellers, so this also removes
  // every listing on it (pending ticket requests on those listings get cancelled).
  router.delete("/:eventId", async (req, res, next) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await authService.getCurrentUser(token);
      assertAdmin(user, "Only admins can delete events.");
      const event = await eventService.getEventById(req.params.eventId);
      const listings = await listingService.listListings({
        eventId: event.id,
        includeSoldOut: true,
        includePausedSellers: true
      });
      for (const listing of listings) {
        await listingService.deleteListing(listing.id);
      }
      await eventService.deleteEvent(event.id);
      const featured = await featuredEventRepository.get();
      if (featured?.eventId === event.id) {
        await featuredEventRepository.clear();
      }
      res.status(200).json({ message: "Event deleted.", deletedListings: listings.length });
    } catch (error) {
      next(error);
    }
  });

  router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (error instanceof ZodError) {
      res.status(400).json({
        message: "Invalid request body.",
        issues: error.issues
      });
      return;
    }

    if (error instanceof HttpError) {
      res.status(error.statusCode).json({ message: error.message });
      return;
    }

    next(error);
  });

  return router;
}
