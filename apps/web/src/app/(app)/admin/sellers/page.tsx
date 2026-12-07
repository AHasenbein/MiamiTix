import type { Metadata } from "next";
import { AdminSellersPanel } from "@/components/admin/AdminSellersPanel";

export const metadata: Metadata = {
  title: "Sellers · Admin",
  robots: { index: false, follow: false }
};

export default function AdminSellersPage() {
  return (
    <section className="page-shell flex flex-1 items-start justify-center py-6 sm:py-14">
      <AdminSellersPanel />
    </section>
  );
}
