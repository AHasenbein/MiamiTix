import type { Metadata } from "next";
import { Suspense } from "react";
import { EventsBrowse } from "@/components/events/EventsBrowse";
import { ButtonLink } from "@/components/ui/ButtonLink";

export const metadata: Metadata = {
  title: "Events",
  description: "Browse events that currently have tickets listed for sale."
};

export default function EventsPage() {
  return (
    <section className="page-shell flex flex-1 flex-col gap-6 py-6 sm:py-12">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="brand-heading text-3xl font-extrabold text-[var(--foreground)] sm:text-4xl">Events</h1>
          <p className="mt-2 text-sm text-[var(--silver)]">All of these have tickets for sale right now.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <ButtonLink href="/listings/new">Sell tickets</ButtonLink>
          <ButtonLink href="/listings/mine" variant="secondary">
            My listings
          </ButtonLink>
        </div>
      </div>
      {/* EventsBrowse reads ?q= via useSearchParams, which needs a Suspense boundary. */}
      <Suspense fallback={null}>
        <EventsBrowse />
      </Suspense>
    </section>
  );
}
