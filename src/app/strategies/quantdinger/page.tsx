import type { Metadata } from "next";
import { requirePageOwner } from "@/lib/auth-page";
import { QuantDingerLibrary } from "@/components/strategy/quantdinger-library";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "QuantDinger Library — Project Alpha" };

export default async function Page() {
  await requirePageOwner();
  return (
    <div className="min-h-screen bg-background">
      <QuantDingerLibrary />
    </div>
  );
}