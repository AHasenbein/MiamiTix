"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Seller, SellerApplication } from "@/lib/api/admin";
import {
  listSellerApplications,
  listSellers,
  reviewSellerApplication,
  setSellerPaused
} from "@/lib/api/admin";
import { getCurrentUser } from "@/lib/api/auth";
import { ApiClientError } from "@/lib/api/client";
import { readAuthToken } from "@/lib/auth/token-storage";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { SurfaceCard } from "../ui/SurfaceCard";

type Tab = "pending" | "sellers" | "history";

interface AdminData {
  applications: SellerApplication[];
  sellers: Seller[];
}

function formatDate(value?: string): string {
  return value
    ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
    : "";
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback;
}

async function loadAdminData(token: string): Promise<AdminData> {
  const [applications, sellers] = await Promise.all([listSellerApplications(token), listSellers(token)]);
  return { applications, sellers };
}

/**
 * Admin review page: approve or reject seller applications, and pause or reinstate sellers.
 * The API enforces admin access on every call; the redirect here is just for the UI.
 */
export function AdminSellersPanel() {
  const router = useRouter();
  const [data, setData] = useState<AdminData | null>(null);
  const [tab, setTab] = useState<Tab>("pending");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    const token = readAuthToken();
    if (!token) {
      router.replace(`/auth/login?returnTo=${encodeURIComponent("/admin/sellers")}`);
      return;
    }
    let cancelled = false;
    getCurrentUser(token)
      .then(async (response) => {
        if (!response.user.isAdmin) {
          router.replace("/");
          return;
        }
        const loaded = await loadAdminData(token);
        if (!cancelled) setData(loaded);
      })
      .catch((error: unknown) => {
        if (!cancelled) setMessage({ tone: "error", text: errorText(error, "Could not load the admin page.") });
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const run = useCallback(
    async (id: string, action: (token: string) => Promise<unknown>, success: string) => {
      const token = readAuthToken();
      if (!token) return;
      setBusyId(id);
      setMessage(null);
      try {
        await action(token);
        setMessage({ tone: "success", text: success });
      } catch (error) {
        setMessage({ tone: "error", text: errorText(error, "That didn't work. Try again.") });
      }
      // Reload either way (another admin may have acted first). If only the reload fails, keep
      // what's on screen instead of reporting a saved decision as failed.
      const fresh = await loadAdminData(token).catch(() => null);
      if (fresh) {
        setData(fresh);
      }
      setBusyId(null);
    },
    []
  );

  const pending = data?.applications.filter((application) => application.status === "pending") ?? [];
  const history = data?.applications.filter((application) => application.status !== "pending") ?? [];
  const sellers = data?.sellers ?? [];

  function review(application: SellerApplication, decision: "approve" | "reject") {
    const who = application.applicant?.displayName ?? application.name;
    if (decision === "reject" && !window.confirm(`Reject ${who}'s application?`)) return;
    const note = notes[application.id]?.trim() || undefined;
    void run(
      application.id,
      (token) => reviewSellerApplication(token, application.id, decision, note),
      decision === "approve" ? `${who} is now a verified seller.` : `${who}'s application was rejected.`
    );
  }

  function togglePause(seller: Seller) {
    const pausing = seller.sellerStatus !== "paused";
    if (
      pausing &&
      !window.confirm(`Pause ${seller.displayName}? All their listings will be hidden until you reinstate them.`)
    ) {
      return;
    }
    void run(
      seller.id,
      (token) => setSellerPaused(token, seller.id, pausing),
      pausing ? `${seller.displayName} is paused and their listings are hidden.` : `${seller.displayName} is reinstated.`
    );
  }

  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: "pending", label: "Pending", count: pending.length },
    { id: "sellers", label: "Sellers", count: sellers.length },
    { id: "history", label: "History" }
  ];

  return (
    <SurfaceCard className="w-full max-w-3xl p-5 sm:p-8">
      <h1 className="brand-heading text-2xl font-semibold">Verified sellers</h1>
      <p className="muted-text mt-2 text-sm">Review applications and manage who can sell on Miami Tix.</p>

      <div role="tablist" aria-label="Seller admin sections" className="mt-6 flex gap-1 border-b border-[var(--border)]">
        {tabs.map((item) => (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm transition-colors ${
              tab === item.id
                ? "border-[var(--foreground)] text-[var(--foreground)]"
                : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {item.label}
            {item.count ? <span className="ml-1.5 text-xs text-[var(--muted)]">{item.count}</span> : null}
          </button>
        ))}
      </div>

      {message ? (
        <Alert tone={message.tone} className="mt-4" announce={message.tone === "error" ? "assertive" : "polite"}>
          {message.text}
        </Alert>
      ) : null}

      {!data ? (
        message ? null : (
          <p className="muted-text mt-6" role="status" aria-live="polite">
            Loading...
          </p>
        )
      ) : tab === "pending" ? (
        <ul className="mt-4 grid gap-3">
          {pending.length === 0 ? <li className="muted-text text-sm">No applications waiting.</li> : null}
          {pending.map((application) => (
            <li key={application.id} className="rounded-[var(--radius-md)] border border-[var(--border)] p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold">{application.name}</p>
                <p className="muted-text text-xs">Applied {formatDate(application.createdAt)}</p>
              </div>
              <p className="muted-text mt-0.5 break-words text-sm">
                {application.applicant
                  ? `${application.applicant.displayName} · ${application.applicant.email}`
                  : "Account no longer exists"}
              </p>
              <p className="mt-3 whitespace-pre-wrap text-sm">{application.description}</p>
              <label className="mt-3 grid gap-1 text-xs">
                <span className="muted-text">Note (optional, only admins see it)</span>
                <input
                  value={notes[application.id] ?? ""}
                  maxLength={500}
                  onChange={(event) => setNotes((current) => ({ ...current, [application.id]: event.target.value }))}
                  className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                />
              </label>
              <div className="mt-3 flex gap-2">
                <Button disabled={busyId !== null} onClick={() => review(application, "approve")}>
                  {busyId === application.id ? "Saving..." : "Approve"}
                </Button>
                <Button variant="secondary" disabled={busyId !== null} onClick={() => review(application, "reject")}>
                  Reject
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : tab === "sellers" ? (
        <ul className="mt-4 grid gap-2">
          {sellers.length === 0 ? <li className="muted-text text-sm">No verified sellers yet.</li> : null}
          {sellers.map((seller) => (
            <li
              key={seller.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border)] p-3"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  {seller.displayName}
                  {seller.sellerStatus === "paused" ? (
                    <span className="ml-2 rounded-full bg-rose-500/15 px-2 py-0.5 text-xs text-rose-200">Paused</span>
                  ) : null}
                </p>
                <p className="muted-text break-words text-xs">
                  {seller.email}
                  {seller.reviewedBy
                    ? ` · ${seller.sellerStatus === "paused" ? "paused" : "approved"} by ${seller.reviewedBy.displayName} ${formatDate(seller.reviewedAt)}`
                    : ""}
                </p>
              </div>
              <Button
                variant={seller.sellerStatus === "paused" ? "secondary" : "danger"}
                disabled={busyId !== null}
                onClick={() => togglePause(seller)}
              >
                {busyId === seller.id ? "Saving..." : seller.sellerStatus === "paused" ? "Reinstate" : "Pause"}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-4 grid gap-2">
          {history.length === 0 ? <li className="muted-text text-sm">No decisions yet.</li> : null}
          {history.map((application) => (
            <li key={application.id} className="rounded-[var(--radius-md)] border border-[var(--border)] p-3 text-sm">
              <p>
                <span className="font-medium">{application.name}</span>{" "}
                <span className={application.status === "approved" ? "text-emerald-300" : "text-rose-300"}>
                  {application.status}
                </span>
                {application.reviewedBy ? ` by ${application.reviewedBy.displayName}` : ""}{" "}
                <span className="muted-text">{formatDate(application.reviewedAt)}</span>
              </p>
              {application.applicant ? <p className="muted-text break-words text-xs">{application.applicant.email}</p> : null}
              {application.reviewNote ? <p className="mt-1 text-xs italic">“{application.reviewNote}”</p> : null}
            </li>
          ))}
        </ul>
      )}
    </SurfaceCard>
  );
}
