import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  return ok({ runs: [], message: "No walk-forward model runs stored yet. Walk-forward training endpoint is not implemented in this build." });
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    await readJson(req);
  } catch { /* ignore */ }
  try {
    await audit("USER", "MODEL_TRAIN_REQUESTED", "MODEL", "models", "Walk-forward training requested but not implemented", {});
  } catch { /* best-effort */ }
  return fail("NOT_IMPLEMENTED", "Walk-forward model training is not implemented in this build. No model run was created.", 501);
}