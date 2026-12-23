import { NextResponse } from "next/server";
import { adieCompare } from "@/lib/adie";

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  return NextResponse.json(await adieCompare(body));
}
