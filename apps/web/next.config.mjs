import path from "node:path";
import {fileURLToPath} from "node:url";
const here=path.dirname(fileURLToPath(import.meta.url));
// Release branch only: conventional private routes remain in source but are
// not recognized as Next entrypoints in the public build.
export default {pageExtensions:["alpha.ts","alpha.tsx"],outputFileTracingRoot:path.resolve(here,"../.."),devIndicators:false};
