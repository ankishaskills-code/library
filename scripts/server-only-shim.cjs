// Lets CLI scripts & the worker import server modules guarded by `import "server-only"`
// (that guard exists to stop secrets leaking into client bundles; it is irrelevant outside Next.js).
const Module = require("module");
const orig = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "server-only") return require.resolve("./empty.cjs");
  return orig.call(this, request, ...rest);
};
