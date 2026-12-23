import { NextResponse } from "next/server";
import { authorizeLiveOrder } from "@/lib/governance/authorization-gateway";

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const r = await authorizeLiveOrder(body);
  return NextResponse.json(r);
}
