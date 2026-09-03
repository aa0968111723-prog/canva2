import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type {
  McpActionResult,
  McpConnectionView,
  McpDesignPatch,
  McpExecutionLog,
  McpResourceRead,
  McpScope,
  McpToolPreview,
} from "@/lib/mcp/types";

const Origin = z.object({ pageOrigin: z.string().max(256).optional() });
const Id = Origin.extend({ id: z.string().min(1).max(80) });

export const listMcpServers = createServerFn({ method: "POST" })
  .validator(Origin)
  .handler(async ({ data }): Promise<McpConnectionView[]> => {
    const { listConnections } = await import("@/lib/mcp/manager.server");
    return listConnections(data.pageOrigin);
  });

export const listMcpLogs = createServerFn({ method: "POST" })
  .validator(z.object({ serverId: z.string().max(80).optional() }))
  .handler(async ({ data }): Promise<McpExecutionLog[]> => {
    const { listLogs } = await import("@/lib/mcp/manager.server");
    return listLogs(data.serverId);
  });

export const registerMcpServer = createServerFn({ method: "POST" })
  .validator(
    Origin.extend({
      name: z.string().min(1).max(80),
      url: z.string().min(1).max(2048),
      token: z.string().max(512).optional(),
      scopes: z.array(z.enum(["read", "write"])).max(4).optional(),
      id: z.string().max(80).optional(),
    }),
  )
  .handler(async ({ data }): Promise<McpActionResult<{ connection: McpConnectionView }>> => {
    const { registerConnection } = await import("@/lib/mcp/manager.server");
    return registerConnection({
      name: data.name,
      url: data.url,
      token: data.token,
      scopes: data.scopes as McpScope[] | undefined,
      pageOrigin: data.pageOrigin,
      id: data.id,
    });
  });

export const connectMcpServer = createServerFn({ method: "POST" })
  .validator(Id)
  .handler(async ({ data }) => {
    const { connect } = await import("@/lib/mcp/manager.server");
    return connect(data.id);
  });

export const disconnectMcpServer = createServerFn({ method: "POST" })
  .validator(Id)
  .handler(async ({ data }) => {
    const { disconnect } = await import("@/lib/mcp/manager.server");
    return disconnect(data.id);
  });

export const setMcpServerEnabled = createServerFn({ method: "POST" })
  .validator(Id.extend({ enabled: z.boolean() }))
  .handler(async ({ data }) => {
    const { setEnabled } = await import("@/lib/mcp/manager.server");
    return setEnabled(data.id, data.enabled);
  });

export const removeMcpServer = createServerFn({ method: "POST" })
  .validator(Id)
  .handler(async ({ data }) => {
    const { removeConnection } = await import("@/lib/mcp/manager.server");
    return removeConnection(data.id);
  });

export const previewMcpTool = createServerFn({ method: "POST" })
  .validator(
    Id.extend({
      name: z.string().min(1).max(80),
      args: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
    }),
  )
  .handler(async ({ data }): Promise<McpActionResult<{ preview: McpToolPreview }>> => {
    const { previewTool } = await import("@/lib/mcp/manager.server");
    return previewTool(data.id, data.name, data.args ?? {});
  });

export const callMcpTool = createServerFn({ method: "POST" })
  .validator(
    Id.extend({
      name: z.string().min(1).max(80),
      args: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
      confirm: z.boolean(),
    }),
  )
  .handler(
    async ({ data }): Promise<McpActionResult<{ connection: McpConnectionView; log: McpExecutionLog; patch: McpDesignPatch }>> => {
      const { callTool } = await import("@/lib/mcp/manager.server");
      return callTool(data.id, data.name, data.args ?? {}, data.confirm);
    },
  );

export const readMcpResource = createServerFn({ method: "POST" })
  .validator(Id.extend({ uri: z.string().min(1).max(512) }))
  .handler(async ({ data }): Promise<McpActionResult<{ resource: McpResourceRead; log: McpExecutionLog; connection: McpConnectionView }>> => {
    const { readResource } = await import("@/lib/mcp/manager.server");
    return readResource(data.id, data.uri);
  });
