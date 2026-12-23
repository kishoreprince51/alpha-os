import { NextResponse } from "next/server";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  return NextResponse.json({ message: "Hello, world!" });
}