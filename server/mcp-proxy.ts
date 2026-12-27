import { request } from "node:http";
import type { Request, Response } from "express";
// Render exposes one public HTTP port. Forward the real MCP wire protocol to
// the independent loopback server; do not translate it into REST tool calls.
export function proxyMcp(req: Request, res: Response) {
  const headers = { ...req.headers };
  for (const name of [
    "host",
    "connection",
    "keep-alive",
    "transfer-encoding",
    "upgrade",
    "proxy-authorization",
    "proxy-connection",
  ])
    delete headers[name];
  const upstream = request(
    {
      hostname: "127.0.0.1",
      port: Number(process.env.MCP_PORT || 3002),
      path: "/mcp",
      method: req.method,
      headers,
    },
    (response) => {
      const responseHeaders = { ...response.headers };
      for (const name of ["connection", "keep-alive", "transfer-encoding"])
        delete responseHeaders[name];
      res.writeHead(response.statusCode || 502, responseHeaders);
      response.pipe(res);
    },
  );
  upstream.setTimeout(30000, () =>
    upstream.destroy(new Error("MCP upstream timeout")),
  );
  upstream.on("error", () => {
    if (!res.headersSent)
      res.status(503).json({
        error: "MCP server is starting or unavailable. Please retry shortly.",
      });
    else res.destroy();
  });
  req.on("aborted", () => upstream.destroy());
  res.on("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  req.pipe(upstream);
}
