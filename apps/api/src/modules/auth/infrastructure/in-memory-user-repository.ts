import type { SellerReview, SellerStatus, User } from "../domain/auth-provider.js";
import type { UserRepository } from "../domain/user-repository.js";

export class InMemoryUserRepository implements UserRepository {
  private readonly usersById = new Map<string, User>();
  private readonly userIdsByEmail = new Map<string, string>();

  async create(user: User): Promise<User> {
    this.usersById.set(user.id, user);
    this.userIdsByEmail.set(user.email, user.id);
    return user;
  }

  async findById(id: string): Promise<User | null> {
    return this.usersById.get(id) ?? null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const userId = this.userIdsByEmail.get(email);
    if (!userId) {
      return null;
    }

    return this.usersById.get(userId) ?? null;
  }

  async findByEmailVerificationTokenHash(tokenHash: string): Promise<User | null> {
    for (const user of this.usersById.values()) {
      if (user.emailVerificationTokenHash === tokenHash) {
        return user;
      }
    }

    return null;
  }

  async update(user: User): Promise<User> {
    // Match Mongo: update() never changes seller status.
    user = { ...user, seller: this.usersById.get(user.id)?.seller };
    this.usersById.set(user.id, user);
    this.userIdsByEmail.set(user.email, user.id);
    return user;
  }

  async setSellerStatus(userId: string, review: SellerReview): Promise<void> {
    const user = this.usersById.get(userId);
    if (user) {
      this.usersById.set(userId, { ...user, seller: review });
    }
  }

  async listBySellerStatus(statuses: SellerStatus[]): Promise<User[]> {
    return [...this.usersById.values()].filter((user) =>
      statuses.includes(user.seller?.status ?? "none")
    );
  }
}
