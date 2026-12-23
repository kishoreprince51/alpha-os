import { NextResponse } from "next/server";
import { checkAction } from "@/lib/governance/constitutional-policy";

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const r = await checkAction(String(body?.agent ?? ""), String(body?.action ?? ""), body?.context ?? {});
  return NextResponse.json(r);
}
