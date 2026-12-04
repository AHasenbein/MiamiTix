import type { SellerStatus } from "./auth";
import { apiRequest } from "./client";

export type SellerApplicationStatus = "pending" | "approved" | "rejected";

interface PersonRef {
  id: string;
  displayName: string;
}

export interface SellerApplication {
  id: string;
  status: SellerApplicationStatus;
  name: string;
  description: string;
  createdAt: string;
  reviewedAt?: string;
  reviewNote?: string;
  reviewedBy?: PersonRef;
  applicant: { id: string; email: string; displayName: string; sellerStatus: SellerStatus } | null;
}

export interface Seller {
  id: string;
  email: string;
  displayName: string;
  sellerStatus: SellerStatus;
  reviewedAt?: string;
  reviewedBy?: PersonRef;
}

export async function listSellerApplications(
  token: string,
  status?: SellerApplicationStatus
): Promise<SellerApplication[]> {
  const query = status ? `?status=${status}` : "";
  const response = await apiRequest<{ applications: SellerApplication[] }>(
    `/api/v1/admin/seller-applications${query}`,
    { token }
  );
  return response.applications;
}

export async function reviewSellerApplication(
  token: string,
  applicationId: string,
  decision: "approve" | "reject",
  note?: string
): Promise<SellerApplication> {
  const response = await apiRequest<{ application: SellerApplication }>(
    `/api/v1/admin/seller-applications/${encodeURIComponent(applicationId)}/${decision}`,
    { method: "POST", token, body: JSON.stringify({ note }) }
  );
  return response.application;
}

export async function listSellers(token: string): Promise<Seller[]> {
  const response = await apiRequest<{ sellers: Seller[] }>("/api/v1/admin/sellers", { token });
  return response.sellers;
}

export async function setSellerPaused(token: string, userId: string, paused: boolean): Promise<Seller> {
  const response = await apiRequest<{ seller: Seller }>(
    `/api/v1/admin/sellers/${encodeURIComponent(userId)}/${paused ? "pause" : "reinstate"}`,
    { method: "POST", token }
  );
  return response.seller;
}
