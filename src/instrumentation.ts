/**
 * Next.js instrumentation hook — edge-safe entry shim.
 *
 * Next.js compiles this file for BOTH the Node.js and the Edge runtime
 * (the Edge compilation happens because src/proxy.ts is an Edge entry).
 * The Edge compiler cannot resolve Node built-ins, so NOTHING Node-only may
 * be reachable from this module — not even behind an early `return`.
 *
 * That is why all Node-specific startup lives in `./instrumentation-node`,
 * imported ONLY inside `if (process.env.NEXT_RUNTIME === "nodejs")`.
 * Next.js statically replaces `process.env.NEXT_RUNTIME` per compilation
 * (webpack DefinePlugin, see next/dist/build/define-env.js), so webpack
 * constant-folds this branch to `false` in the Edge compilation and never
 * bundles ./instrumentation-node (or its child_process chain) there.
 * This is the pattern documented at
 * https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
