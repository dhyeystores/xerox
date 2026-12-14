const { shell } = require("electron");

async function printFallback(filePath) {
  const errStr = await shell.openPath(filePath);
  if (errStr) {
    throw new Error(`Could not open file in default app: ${errStr}`);
  }
  return {
    ok: true,
    manual: true,
    method: "fallback_default_app",
  };
}

module.exports = { printFallback };
