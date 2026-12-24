"use client";

import { usePathname } from "next/navigation";
import type { PropsWithChildren } from "react";
import { useState } from "react";
import { AppHeader } from "./AppHeader";
import { MobileBottomNav } from "./MobileBottomNav";

/** How dark the photo behind the page is. Pages made for looking around show more of it. */
function backdropShade(pathname: string): string | null {
  if (pathname === "/" || pathname.startsWith("/events/")) return null;
  return pathname === "/events" ? "bg-[var(--background)]/55" : "bg-[var(--background)]/90";
}

export function AppShell({ children }: PropsWithChildren) {
  const shade = backdropShade(usePathname());
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  return (
    <div className="flex min-h-screen min-h-dvh flex-col">
      {shade ? <div aria-hidden="true" className={`fixed inset-0 -z-[1] ${shade}`} /> : null}
      <AppHeader onAuthChange={setIsAuthenticated} />
      <main className="flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        {children}
      </main>
      <MobileBottomNav isAuthenticated={isAuthenticated} onAuthChange={setIsAuthenticated} />
    </div>
  );
}
