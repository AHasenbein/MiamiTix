import crypto from "node:crypto";
import { env } from "../../../config/env.js";
import { getAdminEmails, isAdmin } from "../../../shared/access-control.js";
import { HttpError } from "../../../shared/http-error.js";
import { KeyedLock } from "../../../shared/keyed-lock.js";
import type { SellerStatus, User } from "../../auth/domain/auth-provider.js";
import type { EmailSender } from "../../auth/domain/email-sender.js";
import type { UserRepository } from "../../auth/domain/user-repository.js";
import type { SellerApplication, SellerApplicationStatus } from "../domain/seller-application.js";
import type { SellerApplicationRepository } from "../domain/seller-application-repository.js";

export interface SellerApplicationView {
  id: string;
  status: SellerApplicationStatus;
  name: string;
  description: string;
  createdAt: string;
  reviewedAt?: string;
  reviewNote?: string;
  reviewedBy?: { id: string; displayName: string };
  applicant: { id: string; email: string; displayName: string; sellerStatus: SellerStatus } | null;
}

export interface SellerView {
  id: string;
  email: string;
  displayName: string;
  sellerStatus: SellerStatus;
  reviewedAt?: string;
  reviewedBy?: { id: string; displayName: string };
}

/** Verified-seller applications and the admin decisions on them. */
export class SellerService {
  private readonly applyLock = new KeyedLock();

  constructor(
    private readonly userRepository: UserRepository,
    private readonly applicationRepository: SellerApplicationRepository,
    private readonly emailSender: EmailSender
  ) {}

  async apply(userId: string, input: { name: string; description: string }): Promise<void> {
    return this.applyLock.run(userId, () => this.applyLocked(userId, input));
  }

  private async applyLocked(userId: string, input: { name: string; description: string }): Promise<void> {
    const user = await this.requireUser(userId);
    const status = user.seller?.status ?? "none";
    if (isAdmin(user) || status === "approved") {
      throw new HttpError(409, "You're already a verified seller.");
    }
    if (status === "paused") {
      throw new HttpError(403, "Your seller account is paused. Contact us if you think this is a mistake.");
    }
    if (status === "pending" || (await this.applicationRepository.findPendingByUserId(user.id))) {
      throw new HttpError(409, "Your application is already in review. We'll email you once it's decided.");
    }

    await this.applicationRepository.create({
      id: crypto.randomUUID(),
      userId: user.id,
      name: input.name,
      description: input.description,
      status: "pending",
      createdAt: new Date()
    });
    await this.userRepository.setSellerStatus(user.id, { status: "pending" });

    const admins = getAdminEmails();
    if (admins.length === 0) {
      console.warn("[seller-applications] ADMIN_EMAILS is empty; nobody was notified.");
      return;
    }
    try {
      await this.emailSender.sendSellerApplicationEmail({
        to: admins,
        name: input.name,
        email: user.email,
        description: input.description,
        reviewUrl: `${env.APP_WEB_URL.replace(/\/+$/, "")}/admin/sellers`
      });
    } catch (error) {
      // The application is saved and shows in the admin queue, so a failed email isn't fatal.
      console.error("[seller-applications] notification failed:", error);
    }
  }

  async listApplications(status?: SellerApplicationStatus): Promise<SellerApplicationView[]> {
    const applications = await this.applicationRepository.list(status);
    const users = await this.loadUsers(
      applications.flatMap((application) => [application.userId, application.reviewedBy ?? ""])
    );
    return applications.map((application) => this.toApplicationView(application, users));
  }

  async reviewApplication(input: {
    applicationId: string;
    decision: "approved" | "rejected";
    adminId: string;
    note?: string;
  }): Promise<SellerApplicationView> {
    const application = await this.applicationRepository.findById(input.applicationId);
    if (!application) {
      throw new HttpError(404, "Application not found.");
    }
    const reviewedAt = new Date();
    const updated = await this.applicationRepository.markReviewed(application.id, {
      status: input.decision,
      reviewedBy: input.adminId,
      reviewedAt,
      reviewNote: input.note
    });
    if (!updated) {
      throw new HttpError(409, "This application was already reviewed.");
    }

    const applicant = await this.userRepository.findById(application.userId);
    // Don't let a leftover application override a later pause, or demote an approved seller.
    const current = applicant?.seller?.status;
    if (applicant && current !== "paused" && current !== "approved") {
      try {
        await this.userRepository.setSellerStatus(applicant.id, {
          status: input.decision,
          reviewedBy: input.adminId,
          reviewedAt
        });
      } catch (error) {
        // Without this the applicant would be stuck: still "pending", but not in the queue.
        await this.applicationRepository.reopen(application.id);
        throw error;
      }
      await this.notifyApplicant(applicant, application.name, input.decision);
    }

    const [view] = (await this.listApplicationsByIds([application.id]));
    return view;
  }

  async listSellers(): Promise<SellerView[]> {
    const sellers = await this.userRepository.listBySellerStatus(["approved", "paused"]);
    const reviewers = await this.loadUsers(sellers.map((seller) => seller.seller?.reviewedBy ?? ""));
    return sellers.map((seller) => ({
      id: seller.id,
      email: seller.email,
      displayName: seller.displayName,
      sellerStatus: seller.seller?.status ?? "none",
      reviewedAt: seller.seller?.reviewedAt?.toISOString(),
      reviewedBy: this.toPersonRef(seller.seller?.reviewedBy, reviewers)
    }));
  }

  /** Pausing hides every listing the seller has and stops them selling, until reinstated. */
  async setPaused(input: { userId: string; paused: boolean; adminId: string }): Promise<SellerView> {
    const user = await this.requireUser(input.userId);
    const current = user.seller?.status ?? "none";
    if (isAdmin(user)) {
      throw new HttpError(400, "Admins can't be paused. Remove them from ADMIN_EMAILS instead.");
    }
    if (input.paused ? current !== "approved" : current !== "paused") {
      throw new HttpError(
        409,
        input.paused ? "Only approved sellers can be paused." : "This seller isn't paused."
      );
    }
    const review = {
      status: (input.paused ? "paused" : "approved") as SellerStatus,
      reviewedBy: input.adminId,
      reviewedAt: new Date()
    };
    await this.userRepository.setSellerStatus(user.id, review);
    const reviewers = await this.loadUsers([input.adminId]);
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      sellerStatus: review.status,
      reviewedAt: review.reviewedAt.toISOString(),
      reviewedBy: this.toPersonRef(input.adminId, reviewers)
    };
  }

  private async notifyApplicant(
    applicant: User,
    name: string,
    decision: "approved" | "rejected"
  ): Promise<void> {
    const webUrl = env.APP_WEB_URL.replace(/\/+$/, "");
    try {
      await this.emailSender.sendSellerDecisionEmail({
        to: applicant.email,
        name,
        decision,
        nextUrl: decision === "approved" ? `${webUrl}/listings/new` : `${webUrl}/#apply-to-sell`
      });
    } catch (error) {
      // The decision is saved; a failed email shouldn't undo it or fail the admin's request.
      console.error("[seller-applications] decision email failed:", error);
    }
  }

  private async listApplicationsByIds(ids: string[]): Promise<SellerApplicationView[]> {
    const applications = (
      await Promise.all(ids.map((id) => this.applicationRepository.findById(id)))
    ).filter((application): application is SellerApplication => application !== null);
    const users = await this.loadUsers(
      applications.flatMap((application) => [application.userId, application.reviewedBy ?? ""])
    );
    return applications.map((application) => this.toApplicationView(application, users));
  }

  private toApplicationView(
    application: SellerApplication,
    users: Map<string, User>
  ): SellerApplicationView {
    const applicant = users.get(application.userId);
    return {
      id: application.id,
      status: application.status,
      name: application.name,
      description: application.description,
      createdAt: application.createdAt.toISOString(),
      reviewedAt: application.reviewedAt?.toISOString(),
      reviewNote: application.reviewNote,
      reviewedBy: this.toPersonRef(application.reviewedBy, users),
      applicant: applicant
        ? {
            id: applicant.id,
            email: applicant.email,
            displayName: applicant.displayName,
            sellerStatus: applicant.seller?.status ?? "none"
          }
        : null
    };
  }

  private toPersonRef(
    userId: string | undefined,
    users: Map<string, User>
  ): { id: string; displayName: string } | undefined {
    if (!userId) return undefined;
    return { id: userId, displayName: users.get(userId)?.displayName ?? "Unknown" };
  }

  private async loadUsers(ids: string[]): Promise<Map<string, User>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const users = await Promise.all(unique.map((id) => this.userRepository.findById(id)));
    return new Map(users.filter((user): user is User => user !== null).map((user) => [user.id, user]));
  }

  private async requireUser(userId: string): Promise<User> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new HttpError(404, "User not found.");
    }
    return user;
  }
}
