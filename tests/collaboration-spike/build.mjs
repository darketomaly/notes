import { build } from "vite";
import { gzipSync } from "node:zlib";

const result = await build();
const outputs = Array.isArray(result) ? result : [result];
const gzipBytes = outputs
  .flatMap((output) => output.output)
  .filter((chunk) => chunk.type === "chunk")
  .reduce((total, chunk) => total + gzipSync(chunk.code).byteLength, 0);
const budget = 150 * 1024;
console.info(`Fixture JavaScript gzip: ${gzipBytes} / ${budget} bytes`);
if (gzipBytes > budget) {
  throw new Error("Editor/provider fixture exceeded its 150 KiB gzip budget");
}
