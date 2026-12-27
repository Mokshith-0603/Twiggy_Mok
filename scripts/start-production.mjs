import "dotenv/config";
import { spawn } from "node:child_process";
const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children)
    if (child.exitCode === null) child.kill("SIGTERM");
  const deadline = setTimeout(() => {
    for (const child of children)
      if (child.exitCode === null) child.kill("SIGKILL");
    process.exit(code);
  }, 5000);
  deadline.unref();
  Promise.all(
    children.map((child) =>
      child.exitCode !== null
        ? Promise.resolve()
        : new Promise((resolve) => child.once("exit", resolve)),
    ),
  ).then(() => {
    clearTimeout(deadline);
    process.exit(code);
  });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
function start(file) {
  const child = spawn(process.execPath, ["--import", "tsx", file], {
    stdio: "inherit",
    env: process.env,
  });
  children.push(child);
  child.on("error", (error) => {
    console.error(`Failed to start ${file}: ${error.message}`);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(
        `${file} exited unexpectedly (${code}). Stopping the service.`,
      );
      stop(1);
    }
  });
  return child;
}
try {
  start("server/mcp-entry.ts");
  const deadline = Date.now() + 30000;
  let ready = false;
  while (!stopping && Date.now() < deadline) {
    try {
      ready = (
        await fetch(`http://127.0.0.1:${process.env.MCP_PORT || 3002}/health`, {
          signal: AbortSignal.timeout(1000),
        })
      ).ok;
    } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  if (!ready)
    throw new Error("Independent MCP server failed its startup health check.");
  if (!stopping) start("server/index.ts");
} catch (error) {
  console.error(error.message);
  stop(1);
}
