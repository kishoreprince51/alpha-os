/**
 * Visual QA of office screenshots via VLM (z-ai-web-dev-sdk createVision).
 * Usage: bun run scripts/vlm_check.ts <image.png> "<question>"
 */
import ZAI from "z-ai-web-dev-sdk";
import { readFileSync } from "fs";

async function main() {
  const [file, ...rest] = process.argv.slice(2);
  if (!file) { console.error("usage: vlm_check.ts <image> [question]"); process.exit(1); }
  const question = rest.join(" ") ||
    "Describe this screenshot of a web app in detail: layout, visual quality, any rendering problems (overlaps, missing elements, broken SVG, unreadable text). Be specific and critical.";
  const zai = await ZAI.create();
  const b64 = readFileSync(file).toString("base64");
  const res = await zai.chat.completions.createVision({
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: question },
          { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } },
        ],
      } as any,
    ],
    thinking: { type: "disabled" },
  });
  console.log(res?.choices?.[0]?.message?.content ?? "NO RESPONSE");
}

main().catch((e) => { console.error("VLM_FAIL:", e.message); process.exit(1); });
