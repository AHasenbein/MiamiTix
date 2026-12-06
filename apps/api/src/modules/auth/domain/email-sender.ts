export interface VerificationEmailResult {
  previewUrl?: string;
}

export interface PurchaseRequestEmailParams {
  sellerEmail: string;
  sellerName: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  quantity: number;
  pricePerTicketCents: number;
  totalPriceCents: number;
  listingTitle: string;
  seatType: "GA" | "VIP" | "OTHER";
  eventTitle: string;
  eventCity: string;
  eventVenue?: string;
  eventStartAt: string;
  listingUrl?: string;
}

export interface SellerApplicationEmailParams {
  /** The admin inboxes. Server-side only; never sent to the browser. */
  to: string[];
  name: string;
  email: string;
  description: string;
  /** The admin page where the application can be approved or rejected. */
  reviewUrl: string;
}

export interface SellerDecisionEmailParams {
  /** The applicant's address. */
  to: string;
  name: string;
  decision: "approved" | "rejected";
  /** Approved: the Sell tickets page. Rejected: the home page, where they can apply again. */
  nextUrl: string;
}

export interface EmailSender {
  sendVerificationEmail(email: string, verificationUrl: string): Promise<VerificationEmailResult>;
  sendPurchaseRequestEmail(params: PurchaseRequestEmailParams): Promise<void>;
  sendSellerApplicationEmail(params: SellerApplicationEmailParams): Promise<void>;
  sendSellerDecisionEmail(params: SellerDecisionEmailParams): Promise<void>;
}
