import type { Metadata } from "next";
import { CapitalManagement } from "@/components/capital/capital-management";
import { requirePageOwner } from "@/lib/auth-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Capital Management — Project Alpha",
  description: "Boss-controlled trading capital, virtual fund dashboard, capital allocation history, transaction ledger and backend Capital Enforcement Engine status.",
};

export default async function CapitalPage() {
  await requirePageOwner();
  return (
    <div className="min-h-screen bg-background p-3 sm:p-5">
      <CapitalManagement standalone />
    </div>
  );
}
