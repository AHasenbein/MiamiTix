import { AppShell } from "@/components/layout/AppShell";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { SurfaceCard } from "@/components/ui/SurfaceCard";

export default function NotFound() {
  return (
    <AppShell>
      <section className="page-shell flex-1 py-10">
        <SurfaceCard className="mx-auto grid max-w-xl justify-items-start gap-4 p-6 sm:p-8">
          <h1 className="brand-heading text-3xl leading-tight">This page doesn&apos;t exist</h1>
          <p className="leading-7 text-[var(--silver)]">The link may be old, or the event may be gone.</p>
          <ButtonLink href="/events">See all events</ButtonLink>
        </SurfaceCard>
      </section>
    </AppShell>
  );
}
