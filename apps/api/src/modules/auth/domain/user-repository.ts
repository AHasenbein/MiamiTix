import type { SellerReview, SellerStatus, User } from "./auth-provider.js";

export interface UserRepository {
  create(user: User): Promise<User>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  findByEmailVerificationTokenHash(tokenHash: string): Promise<User | null>;
  /** Saves profile and login fields. Never touches seller status. */
  update(user: User): Promise<User>;
  setSellerStatus(userId: string, review: SellerReview): Promise<void>;
  listBySellerStatus(statuses: SellerStatus[]): Promise<User[]>;
}
