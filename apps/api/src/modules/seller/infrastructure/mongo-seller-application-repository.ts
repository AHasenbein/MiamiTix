import type { Collection } from "mongodb";
import { getMongoDb } from "../../../database/mongo.js";
import type { SellerApplication, SellerApplicationStatus } from "../domain/seller-application.js";
import type { SellerApplicationRepository } from "../domain/seller-application-repository.js";

interface SellerApplicationDocument {
  _id: string;
  userId: string;
  name: string;
  description: string;
  status: SellerApplicationStatus;
  reviewedBy?: string;
  reviewedAt?: Date;
  reviewNote?: string;
  createdAt: Date;
}

export class MongoSellerApplicationRepository implements SellerApplicationRepository {
  private async getCollection(): Promise<Collection<SellerApplicationDocument>> {
    const db = await getMongoDb();
    return db.collection<SellerApplicationDocument>("seller_applications");
  }

  async create(application: SellerApplication): Promise<SellerApplication> {
    const collection = await this.getCollection();
    await collection.insertOne({
      _id: application.id,
      userId: application.userId,
      name: application.name,
      description: application.description,
      status: application.status,
      createdAt: application.createdAt
    });
    return application;
  }

  async findById(id: string): Promise<SellerApplication | null> {
    const collection = await this.getCollection();
    const doc = await collection.findOne({ _id: id });
    return doc ? this.fromDocument(doc) : null;
  }

  async findPendingByUserId(userId: string): Promise<SellerApplication | null> {
    const collection = await this.getCollection();
    const doc = await collection.findOne({ userId, status: "pending" });
    return doc ? this.fromDocument(doc) : null;
  }

  async list(status?: SellerApplicationStatus): Promise<SellerApplication[]> {
    const collection = await this.getCollection();
    const docs = await collection
      .find(status ? { status } : {})
      .sort({ createdAt: -1 })
      .limit(500)
      .toArray();
    return docs.map((doc) => this.fromDocument(doc));
  }

  async markReviewed(
    id: string,
    review: { status: "approved" | "rejected"; reviewedBy: string; reviewedAt: Date; reviewNote?: string }
  ): Promise<boolean> {
    const collection = await this.getCollection();
    const result = await collection.updateOne(
      { _id: id, status: "pending" },
      {
        $set: {
          status: review.status,
          reviewedBy: review.reviewedBy,
          reviewedAt: review.reviewedAt,
          ...(review.reviewNote ? { reviewNote: review.reviewNote } : {})
        }
      }
    );
    return result.modifiedCount === 1;
  }

  async reopen(id: string): Promise<void> {
    const collection = await this.getCollection();
    await collection.updateOne(
      { _id: id },
      { $set: { status: "pending" }, $unset: { reviewedBy: "", reviewedAt: "", reviewNote: "" } }
    );
  }

  private fromDocument(doc: SellerApplicationDocument): SellerApplication {
    return {
      id: doc._id,
      userId: doc.userId,
      name: doc.name,
      description: doc.description,
      status: doc.status,
      reviewedBy: doc.reviewedBy ?? undefined,
      reviewedAt: doc.reviewedAt ? new Date(doc.reviewedAt) : undefined,
      reviewNote: doc.reviewNote ?? undefined,
      createdAt: new Date(doc.createdAt)
    };
  }
}
