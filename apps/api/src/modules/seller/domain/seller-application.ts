export type SellerApplicationStatus = "pending" | "approved" | "rejected";

/** A logged-in user's request to become a verified seller, kept for the admin review queue. */
export interface SellerApplication {
  id: string;
  userId: string;
  name: string;
  description: string;
  status: SellerApplicationStatus;
  reviewedBy?: string;
  reviewedAt?: Date;
  reviewNote?: string;
  createdAt: Date;
}
