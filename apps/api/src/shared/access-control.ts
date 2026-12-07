import { env } from "../config/env.js";
import type { SellerStatus } from "../modules/auth/domain/auth-provider.js";
import { HttpError } from "./http-error.js";

/** The parts of an account the access rules look at. Both User and UserResponse fit. */
export interface AccessSubject {
  email: string;
  emailVerified: boolean;
  sellerStatus: SellerStatus;
}

const adminEmails = new Set(
  env.ADMIN_EMAILS.split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
);

export function getAdminEmails(): string[] {
  return [...adminEmails];
}

/**
 * Admins are the ADMIN_EMAILS accounts. Nobody can grant this from the site. With the list
 * empty nobody is an admin, in every environment.
 */
export function isAdmin(subject: Pick<AccessSubject, "email" | "emailVerified">): boolean {
  return subject.emailVerified && adminEmails.has(subject.email.trim().toLowerCase());
}

export function isTrustedSeller(subject: AccessSubject): boolean {
  return isAdmin(subject) || subject.sellerStatus === "approved";
}

export function assertAdmin(subject: AccessSubject, message = "Only admins can do this."): void {
  if (!isAdmin(subject)) {
    throw new HttpError(403, message);
  }
}

export function assertTrustedSeller(subject: AccessSubject): void {
  if (isTrustedSeller(subject)) {
    return;
  }
  throw new HttpError(
    403,
    subject.sellerStatus === "paused"
      ? "Your seller account is paused. Contact us if you think this is a mistake."
      : "Only verified sellers can create events or listings."
  );
}
