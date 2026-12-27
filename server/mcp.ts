import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  authenticate,
  execute,
  schemas,
  ToolName,
  outputSchemas,
} from "./core.js";
import { descriptions } from "./contracts.js";
import { rateLimit } from "express-rate-limit";
export function startMcp() {
  const app = express();
  app.get("/health", (_req, res) =>
    res.json({ ok: true, transport: "streamable-http", tools: 8 }),
  );
  app.use(express.json({ limit: "64kb" }));
  app.use(async (req, res, next) => {
    try {
      res.locals.uid = await authenticate(
        (req.headers.authorization || "").replace(/^Bearer /i, ""),
      );
      next();
    } catch (e: any) {
      res.status(401).json({ error: e.message });
    }
  });
  app.use(
    rateLimit({
      windowMs: 60000,
      limit: 120,
      keyGenerator: (_req, res) => res.locals.uid,
    }),
  );
  app.post("/mcp", async (req, res) => {
    let server: McpServer | undefined;
    try {
      const uid = res.locals.uid;
      server = new McpServer({ name: "twiggy-genie", version: "1.0.0" });
      for (const name of Object.keys(schemas) as ToolName[])
        server.registerTool(
          name,
          {
            description: descriptions[name],
            inputSchema: schemas[name].shape,
            outputSchema: outputSchemas[name].shape,
          },
          async (args: any) => {
            try {
              const result = outputSchemas[name].parse(
                await execute(uid, name, args),
              );
              return {
                structuredContent: result,
                content: [
                  {
                    type: "text" as const,
                    text: JSON.stringify(result),
                  },
                ],
              };
            } catch (e: any) {
              return {
                isError: true,
                content: [{ type: "text" as const, text: e.message }],
              };
            }
          },
        );
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => {
        void transport.close();
        void server?.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e: any) {
      if (!res.headersSent)
        res
          .status(e.status || 500)
          .json({ error: e.status ? e.message : "MCP request failed" });
    }
  });
  app.all("/mcp", (_req, res) =>
    res.status(405).json({ error: "Use POST for stateless Streamable HTTP" }),
  );
  app.use(
    (
      err: any,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res
        .status(err.status || 500)
        .json({ error: err.status ? err.message : "MCP request failed" });
    },
  );
  return app.listen(Number(process.env.MCP_PORT || 3002), "127.0.0.1", () =>
    console.log(
      "MCP Streamable HTTP on http://localhost:" +
        (process.env.MCP_PORT || 3002) +
        "/mcp",
    ),
  );
}
