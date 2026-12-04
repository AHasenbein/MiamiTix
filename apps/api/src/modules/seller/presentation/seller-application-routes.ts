import { Router } from "express";
import { ZodError, z } from "zod";
import { AttemptLimiter, clientIp } from "../../../shared/attempt-limiter.js";
import { HttpError } from "../../../shared/http-error.js";
import type { AuthService } from "../../auth/application/auth-service.js";
import type { SellerService } from "../application/seller-service.js";

const sellerApplicationSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  description: z
    .string()
    .trim()
    .min(10, "Tell us a little more (at least 10 characters).")
    .max(1000, "Keep it under 1000 characters."),
  // Honeypot: hidden from people, filled in by bots.
  website: z.string().optional()
});

function extractBearerToken(authorizationHeader?: string): string {
  if (!authorizationHeader?.startsWith("Bearer ")) {
    throw new HttpError(401, "Sign in to apply to be a verified seller.");
  }
  return authorizationHeader.substring("Bearer ".length);
}

/** "Apply to be a verified seller". Signed-in users only, so an approval always maps to an account. */
export function createSellerApplicationRoutes(authService: AuthService, sellerService: SellerService): Router {
  const router = Router();
  const applicationsByIp = new AttemptLimiter(5, 60 * 60 * 1000);

  router.post("/", async (req, res, next) => {
    try {
      const user = await authService.getCurrentUser(extractBearerToken(req.headers.authorization));
      const input = sellerApplicationSchema.parse(req.body);
      const ipKey = clientIp(req);
      applicationsByIp.assertAllowed(ipKey, "Too many applications from this network.");
      applicationsByIp.record(ipKey);

      if (input.website) {
        // Looks like a bot. Answer like a success so it doesn't retry.
        res.status(202).json({ ok: true });
        return;
      }

      await sellerService.apply(user.id, { name: input.name, description: input.description });
      res.status(202).json({ ok: true });
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({
          message: error.issues[0]?.message ?? "Invalid request body.",
          issues: error.issues
        });
        return;
      }
      next(error);
    }
  });

  return router;
}
