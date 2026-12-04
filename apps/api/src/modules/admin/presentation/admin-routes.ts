import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { ZodError, z } from "zod";
import { assertAdmin } from "../../../shared/access-control.js";
import { HttpError } from "../../../shared/http-error.js";
import type { AuthService, UserResponse } from "../../auth/application/auth-service.js";
import type { SellerService } from "../../seller/application/seller-service.js";

const reviewSchema = z.object({
  note: z.string().trim().max(500).optional()
});

const applicationStatusSchema = z.enum(["pending", "approved", "rejected"]).optional();

/**
 * Admin-only API. Every route sits behind the guard below, so a new route can't forget the check.
 */
export function createAdminRoutes(authService: AuthService, sellerService: SellerService): Router {
  const router = Router();

  router.use(async (req, res, next) => {
    try {
      const header = req.headers.authorization;
      if (!header?.startsWith("Bearer ")) {
        throw new HttpError(401, "Missing Bearer token.");
      }
      const user = await authService.getCurrentUser(header.substring("Bearer ".length));
      assertAdmin(user);
      res.locals.admin = user;
      next();
    } catch (error) {
      next(error);
    }
  });

  const adminOf = (res: Response): UserResponse => res.locals.admin as UserResponse;

  router.get("/seller-applications", async (req, res, next) => {
    try {
      const status = applicationStatusSchema.parse(
        typeof req.query.status === "string" && req.query.status ? req.query.status : undefined
      );
      res.status(200).json({ applications: await sellerService.listApplications(status) });
    } catch (error) {
      next(error);
    }
  });

  for (const [action, decision] of [
    ["approve", "approved"],
    ["reject", "rejected"]
  ] as const) {
    router.post(`/seller-applications/:applicationId/${action}`, async (req, res, next) => {
      try {
        const input = reviewSchema.parse(req.body ?? {});
        const application = await sellerService.reviewApplication({
          applicationId: String(req.params.applicationId),
          decision,
          adminId: adminOf(res).id,
          note: input.note || undefined
        });
        res.status(200).json({ application });
      } catch (error) {
        next(error);
      }
    });
  }

  router.get("/sellers", async (_req, res, next) => {
    try {
      res.status(200).json({ sellers: await sellerService.listSellers() });
    } catch (error) {
      next(error);
    }
  });

  for (const [action, paused] of [
    ["pause", true],
    ["reinstate", false]
  ] as const) {
    router.post(`/sellers/:userId/${action}`, async (req, res, next) => {
      try {
        const seller = await sellerService.setPaused({
          userId: String(req.params.userId),
          paused,
          adminId: adminOf(res).id
        });
        res.status(200).json({ seller });
      } catch (error) {
        next(error);
      }
    });
  }

  router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (error instanceof ZodError) {
      res.status(400).json({ message: error.issues[0]?.message ?? "Invalid request.", issues: error.issues });
      return;
    }
    next(error);
  });

  return router;
}
