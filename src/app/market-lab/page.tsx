import type { Metadata } from "next";
import { MarketLab } from "@/components/market-lab/market-lab";

export const metadata: Metadata = {
  title: "Market Lab — Project Alpha",
  description: "Market Lab dashboard integrated into Alpha OS: NSE/BSE market overview, Smart Money tiles, Sector Map, stock charts, indicators, strategies, paper trading, risk, F&O and agents.",
};

export default function MarketLabPage() {
  return (
    <div className="min-h-screen bg-background p-3 sm:p-5">
      <MarketLab standalone />
    </div>
  );
}
