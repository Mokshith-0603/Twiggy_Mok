import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { outputSchemas, ToolName } from "./contracts.js";
export async function commerceClient(token: string) {
  const client = new Client({
    name: "twiggy-genie-web-agent",
    version: "2.0.0",
  });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(
        new URL(
          process.env.MCP_URL ||
            `http://127.0.0.1:${process.env.MCP_PORT || 3002}/mcp`,
        ),
        { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
      ),
    );
  } catch {
    await client.close().catch(() => {});
    throw Object.assign(
      new Error(
        "The MCP commerce server is unavailable. Start it with npm run start:mcp.",
      ),
      { status: 503 },
    );
  }
  return {
    list: () => client.listTools(),
    close: () => client.close(),
    call: async (name: ToolName, args: any = {}) => {
      const result: any = await client.callTool({ name, arguments: args });
      if (result.isError)
        throw new Error(
          result.content?.find((c: any) => c.type === "text")?.text ||
            "Commerce action failed",
        );
      return outputSchemas[name].parse(
        result.structuredContent ||
          JSON.parse(result.content.find((c: any) => c.type === "text").text),
      ) as any;
    },
  };
}
