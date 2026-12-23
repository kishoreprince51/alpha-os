import type { Metadata } from "next";
import { CapitalManagement } from "@/components/capital/capital-management";

export const metadata: Metadata = {
  title: "Capital Management — Project Alpha",
  description: "Boss-controlled trading capital, virtual fund dashboard, capital allocation history, transaction ledger and backend Capital Enforcement Engine status.",
};

export default function CapitalPage() {
  return (
    <div className="min-h-screen bg-background p-3 sm:p-5">
      <CapitalManagement standalone />
    </div>
  );
}
