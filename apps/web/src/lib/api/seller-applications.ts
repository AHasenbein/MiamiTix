import { apiRequest } from "./client";

export interface SellerApplicationInput {
  name: string;
  description: string;
  /** Honeypot. Always empty for real people. */
  website?: string;
}

/** Signed-in users only: the application is tied to the account that sends it. */
export async function submitSellerApplication(token: string, input: SellerApplicationInput): Promise<void> {
  await apiRequest<{ ok: true }>("/api/v1/seller-applications", {
    method: "POST",
    token,
    body: JSON.stringify(input)
  });
}
