import type { Metadata } from "next";
import { SmcAnalysis } from "@/components/smc/smc-analysis";
import { requirePageOwner } from "@/lib/auth-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "SMC Analysis — Project Alpha",
  description: "Deterministic Smart Money Concepts detection.",
};

export default async function SmcPage() {
  await requirePageOwner();
  return (
    <div className="min-h-screen bg-background p-3 sm:p-5">
      <SmcAnalysis />
    </div>
  );
}