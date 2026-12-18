import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { samplePlanSvg } from "./samplePlanSvg";

/** Writes docs/sample-plan.svg. Render it to PNG in any browser (see samplePlanSvg.ts). */
const target = fileURLToPath(new URL("../../../../docs/sample-plan.svg", import.meta.url));
const { svg, widthPx, heightPx } = samplePlanSvg();
await writeFile(target, svg);
console.log(`Wrote ${target} (${widthPx} × ${heightPx} px)`);
