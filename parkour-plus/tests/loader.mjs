// Module loader for the tests. It does three things:
//  1. "@minecraft/server" and "@minecraft/server-ui" become the fakes in tests/mock.
//  2. "?pp=N" on a file is passed on to everything it imports, so every boot of the add-on gets its own copy of
//     all the scripts (no left-over state between tests). The fakes stay shared and are reset by the tests.
//  3. "../data/levels.js" and "../data/build.js", imported by src/data.js, become tests/fixtures/*.js, unless the
//     query has data=real (then the generated files in parkour-plus/data are used).
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const SERVER = pathToFileURL(join(here, "mock/server.js")).href;
const UI = pathToFileURL(join(here, "mock/server-ui.js")).href;
const SRC = pathToFileURL(join(here, "../src/")).href;
const FIXTURES = pathToFileURL(join(here, "fixtures/")).href;

export async function resolve(specifier, context, next) {
  if (specifier === "@minecraft/server") return { url: SERVER, shortCircuit: true };
  if (specifier === "@minecraft/server-ui") return { url: UI, shortCircuit: true };

  const parent = context.parentURL || "";
  const q = parent.includes("?") ? parent.slice(parent.indexOf("?")) : "";
  const params = new URLSearchParams(q);

  let spec = specifier;
  const dataFile = /^\.\.\/data\/(levels|build)\.js$/.exec(specifier);
  if (dataFile && parent.startsWith(SRC) && params.get("data") !== "real") {
    spec = new URL(`${dataFile[1]}.js`, FIXTURES).href;
  }

  const result = await next(spec, context);
  if (q && result.url.startsWith("file:") && !result.url.includes("?") && !result.url.includes("/tests/mock/") && !result.url.includes("node_modules")) {
    return { ...result, url: result.url + q };
  }
  return result;
}
