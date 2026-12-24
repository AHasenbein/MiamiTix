import type { SellerApplication, SellerApplicationStatus } from "./seller-application.js";

export interface SellerApplicationRepository {
  create(application: SellerApplication): Promise<SellerApplication>;
  findById(id: string): Promise<SellerApplication | null>;
  findPendingByUserId(userId: string): Promise<SellerApplication | null>;
  /** Newest first. With no status, every application. */
  list(status?: SellerApplicationStatus): Promise<SellerApplication[]>;
  /**
   * Records the decision only if the application is still pending. Returns false if someone
   * else already decided it, so two admins can't both act on the same one.
   */
  markReviewed(
    id: string,
    review: { status: Exclude<SellerApplicationStatus, "pending">; reviewedBy: string; reviewedAt: Date; reviewNote?: string }
  ): Promise<boolean>;
  /** Puts a reviewed application back in the queue. */
  reopen(id: string): Promise<void>;
}
