import type { Collection } from "mongodb";
import type { SellerReview, SellerStatus, User } from "../domain/auth-provider.js";
import type { UserRepository } from "../domain/user-repository.js";
import { getMongoDb } from "../../../database/mongo.js";

interface UserDocument {
  _id: string;
  email: string;
  displayName: string;
  passwordHash?: string;
  emailVerified: boolean;
  emailVerificationTokenHash?: string;
  emailVerificationExpiresAt?: Date;
  providers: User["providers"];
  createdAt: Date;
  // Only written by setSellerStatus, so a profile update() can never wipe an approval.
  sellerStatus?: SellerStatus;
  sellerReviewedBy?: string;
  sellerReviewedAt?: Date;
}

export class MongoUserRepository implements UserRepository {
  private collectionPromise: Promise<Collection<UserDocument>> | null = null;

  private async getCollection(): Promise<Collection<UserDocument>> {
    if (!this.collectionPromise) {
      this.collectionPromise = getMongoDb().then((db) =>
        db.collection<UserDocument>("users")
      );
    }

    return this.collectionPromise;
  }

  async create(user: User): Promise<User> {
    const collection = await this.getCollection();
    await collection.updateOne(
      { _id: user.id },
      {
        $set: this.toDocument(user)
      },
      { upsert: true }
    );
    return user;
  }

  async findById(id: string): Promise<User | null> {
    const collection = await this.getCollection();
    const user = await collection.findOne({ _id: id });
    return user ? this.fromDocument(user) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const collection = await this.getCollection();
    const user = await collection.findOne({ email });
    return user ? this.fromDocument(user) : null;
  }

  async findByEmailVerificationTokenHash(tokenHash: string): Promise<User | null> {
    const collection = await this.getCollection();
    const user = await collection.findOne({ emailVerificationTokenHash: tokenHash });
    return user ? this.fromDocument(user) : null;
  }

  async update(user: User): Promise<User> {
    const collection = await this.getCollection();
    await collection.updateOne(
      { _id: user.id },
      {
        $set: this.toDocument(user)
      }
    );
    return user;
  }

  async setSellerStatus(userId: string, review: SellerReview): Promise<void> {
    const collection = await this.getCollection();
    await collection.updateOne(
      { _id: userId },
      {
        $set: {
          sellerStatus: review.status,
          sellerReviewedBy: review.reviewedBy,
          sellerReviewedAt: review.reviewedAt
        }
      }
    );
  }

  async listBySellerStatus(statuses: SellerStatus[]): Promise<User[]> {
    const collection = await this.getCollection();
    const documents = await collection
      .find({ sellerStatus: { $in: statuses } })
      .sort({ sellerReviewedAt: -1 })
      .toArray();
    return documents.map((doc) => this.fromDocument(doc));
  }

  private toDocument(user: User): Omit<UserDocument, "sellerStatus" | "sellerReviewedBy" | "sellerReviewedAt"> {
    return {
      _id: user.id,
      email: user.email,
      displayName: user.displayName,
      passwordHash: user.passwordHash,
      emailVerified: user.emailVerified,
      emailVerificationTokenHash: user.emailVerificationTokenHash,
      emailVerificationExpiresAt: user.emailVerificationExpiresAt,
      providers: user.providers,
      createdAt: user.createdAt
    };
  }

  private fromDocument(doc: UserDocument): User {
    return {
      id: doc._id,
      email: doc.email,
      displayName: doc.displayName,
      passwordHash: doc.passwordHash,
      emailVerified: doc.emailVerified,
      emailVerificationTokenHash: doc.emailVerificationTokenHash,
      emailVerificationExpiresAt: doc.emailVerificationExpiresAt,
      providers: doc.providers,
      createdAt: new Date(doc.createdAt),
      seller: doc.sellerStatus
        ? {
            status: doc.sellerStatus,
            reviewedBy: doc.sellerReviewedBy ?? undefined,
            reviewedAt: doc.sellerReviewedAt ? new Date(doc.sellerReviewedAt) : undefined
          }
        : undefined
    };
  }
}
