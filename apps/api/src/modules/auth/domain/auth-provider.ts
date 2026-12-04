export type AuthProviderType = "password" | "google" | "apple";

export interface AuthProvider {
  provider: AuthProviderType;
  providerUserId: string;
}

/**
 * Where an account stands as a seller. Admins (ADMIN_EMAILS) can always sell, whatever this says.
 * "paused" hides everything the seller has listed until an admin reinstates them.
 */
export type SellerStatus = "none" | "pending" | "approved" | "rejected" | "paused";

export interface SellerReview {
  status: SellerStatus;
  reviewedBy?: string;
  reviewedAt?: Date;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  passwordHash?: string;
  emailVerified: boolean;
  emailVerificationTokenHash?: string;
  emailVerificationExpiresAt?: Date;
  providers: AuthProvider[];
  createdAt: Date;
  /** Read-only here: change it with UserRepository.setSellerStatus, never through update(). */
  seller?: SellerReview;
}
