import { create } from "zustand";
import {
  callMcpTool,
  connectMcpServer,
  disconnectMcpServer,
  listMcpLogs,
  listMcpServers,
  previewMcpTool,
  readMcpResource,
  registerMcpServer,
  removeMcpServer,
  setMcpServerEnabled,
} from "@/lib/mcp/actions";
import { MCP_MOCK_ID } from "@/lib/mcp/types";
import type {
  McpConnectionView,
  McpDesignPatch,
  McpExecutionLog,
  McpResourceRead,
  McpToolPreview,
} from "@/lib/mcp/types";
import { parseCommand } from "@/lib/commands/parse";
import { useEditor } from "@/lib/editor/store";

const LOCAL_KEY = "folio-mcp-servers-v1";

type LocalServer = { id: string; name: string; url: string; enabled: boolean };

function pageOrigin() {
  return typeof window !== "undefined" ? window.location.origin : undefined;
}

function loadLocal(): LocalServer[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]") as LocalServer[];
    return Array.isArray(raw) ? raw.filter((s) => s && typeof s.id === "string" && typeof s.url === "string") : [];
  } catch {
    return [];
  }
}

function saveLocal(list: McpConnectionView[]) {
  if (typeof localStorage === "undefined") return;
  const rows: LocalServer[] = list
    .filter((s) => !s.builtin)
    .map((s) => ({ id: s.id, name: s.name, url: s.url, enabled: s.enabled }));
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(rows));
  } catch {
    /* ignore */
  }
}

function merge(server: McpConnectionView, list: McpConnectionView[]) {
  const i = list.findIndex((s) => s.id === server.id);
  if (i < 0) return [...list, server];
  const next = list.slice();
  next[i] = server;
  return next;
}

type McpState = {
  servers: McpConnectionView[];
  logs: McpExecutionLog[];
  selectedId: string | null;
  pending: McpToolPreview | null;
  lastResource: McpResourceRead | null;
  lastPatch: McpDesignPatch | null;
  busy: boolean;
  error: string | null;
  hydrated: boolean;
  callGeneration: number;
  hydrate: () => Promise<void>;
  select: (id: string | null) => void;
  addServer: (name: string, url: string, token?: string) => Promise<boolean>;
  connect: (id: string) => Promise<boolean>;
  disconnect: (id: string) => Promise<void>;
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  prepareCall: (id: string, name: string, args?: Record<string, string | number | boolean | null>) => Promise<boolean>;
  cancelCall: () => void;
  confirmCall: () => Promise<boolean>;
  readResource: (id: string, uri: string) => Promise<boolean>;
  applyPatch: (patch: McpDesignPatch) => boolean;
  stopSession: () => void;
  clearTranscript: () => void;
};

export const useMcp = create<McpState>((set, get) => ({
  servers: [],
  logs: [],
  selectedId: MCP_MOCK_ID,
  pending: null,
  lastResource: null,
  lastPatch: null,
  busy: false,
  error: null,
  hydrated: false,
  callGeneration: 0,

  hydrate: async () => {
    if (get().busy) return;
    set({ busy: true, error: null });
    try {
      const origin = pageOrigin();
      let servers = await listMcpServers({ data: { pageOrigin: origin } });
      const local = loadLocal();
      for (const row of local) {
        if (servers.some((s) => s.id === row.id)) continue;
        const registered = await registerMcpServer({
          data: { id: row.id, name: row.name, url: row.url, pageOrigin: origin },
        });
        if (registered.ok) servers = merge(registered.connection, servers);
      }
      const logs = await listMcpLogs({ data: {} });
      set({ servers, logs, hydrated: true, busy: false, selectedId: get().selectedId ?? servers[0]?.id ?? null });
      saveLocal(servers);
    } catch (e) {
      set({ busy: false, hydrated: true, error: e instanceof Error ? e.message : "無法載入 MCP" });
    }
  },

  select: (id) => set({ selectedId: id, pending: null, error: null }),

  addServer: async (name, url, token) => {
    set({ busy: true, error: null });
    try {
      const res = await registerMcpServer({
        data: { name, url, token: token || undefined, pageOrigin: pageOrigin() },
      });
      if (!res.ok) {
        set({ busy: false, error: res.error });
        return false;
      }
      set((s) => {
        const servers = merge(res.connection, s.servers);
        saveLocal(servers);
        return { servers, selectedId: res.connection.id, busy: false };
      });
      return true;
    } catch (e) {
      set({ busy: false, error: e instanceof Error ? e.message : "無法新增" });
      return false;
    }
  },

  connect: async (id) => {
    set({ busy: true, error: null });
    try {
      const res = await connectMcpServer({ data: { id, pageOrigin: pageOrigin() } });
      if (!res.ok) {
        const servers = await listMcpServers({ data: { pageOrigin: pageOrigin() } });
        const logs = await listMcpLogs({ data: {} });
        set({ busy: false, error: res.error, servers, logs });
        return false;
      }
      const logs = await listMcpLogs({ data: {} });
      set((s) => ({ busy: false, servers: merge(res.connection, s.servers), logs, selectedId: id }));
      return true;
    } catch (e) {
      set({ busy: false, error: e instanceof Error ? e.message : "連線失敗" });
      return false;
    }
  },

  disconnect: async (id) => {
    const res = await disconnectMcpServer({ data: { id } });
    if (res.ok) {
      const logs = await listMcpLogs({ data: {} });
      set((s) => ({ servers: merge(res.connection, s.servers), logs, pending: null }));
    }
  },

  setEnabled: async (id, enabled) => {
    const res = await setMcpServerEnabled({ data: { id, enabled } });
    if (res.ok) {
      set((s) => {
        const servers = merge(res.connection, s.servers);
        saveLocal(servers);
        return { servers };
      });
    } else set({ error: res.error });
  },

  remove: async (id) => {
    const res = await removeMcpServer({ data: { id } });
    if (!res.ok) {
      set({ error: res.error });
      return;
    }
    set((s) => {
      const servers = s.servers.filter((x) => x.id !== id);
      saveLocal(servers);
      return { servers, selectedId: servers[0]?.id ?? null };
    });
  },

  prepareCall: async (id, name, args) => {
    const gen = get().callGeneration;
    set({ busy: true, error: null });
    try {
      const res = await previewMcpTool({ data: { id, name, args, pageOrigin: pageOrigin() } });
      if (get().callGeneration !== gen) return false;
      if (!res.ok) {
        set({ busy: false, error: res.error });
        return false;
      }
      set({ busy: false, pending: res.preview });
      return true;
    } catch (e) {
      if (get().callGeneration !== gen) return false;
      set({ busy: false, error: e instanceof Error ? e.message : "無法預覽工具" });
      return false;
    }
  },

  cancelCall: () => set({ pending: null, busy: false }),

  confirmCall: async () => {
    const pending = get().pending;
    if (!pending) return false;
    const gen = get().callGeneration;
    set({ busy: true, error: null });
    try {
      const res = await callMcpTool({
        data: {
          id: pending.serverId,
          name: pending.tool.name,
          args: pending.args,
          confirm: true,
          pageOrigin: pageOrigin(),
        },
      });
      if (get().callGeneration !== gen) return false;
      const logs = await listMcpLogs({ data: {} });
      if (get().callGeneration !== gen) return false;
      if (!res.ok) {
        set({ busy: false, error: res.error, logs, pending: null });
        return false;
      }
      set((s) => ({
        busy: false,
        pending: null,
        lastPatch: res.patch,
        servers: merge(res.connection, s.servers),
        logs,
      }));
      if (get().callGeneration !== gen) {
        useEditor.getState().rejectProposal();
        return false;
      }
      if (res.patch.verified && res.patch.commands.length) {
        get().applyPatch(res.patch);
      }
      return true;
    } catch (e) {
      if (get().callGeneration !== gen) return false;
      set({ busy: false, pending: null, error: e instanceof Error ? e.message : "執行失敗" });
      return false;
    }
  },

  readResource: async (id, uri) => {
    const gen = get().callGeneration;
    set({ busy: true, error: null });
    try {
      const res = await readMcpResource({ data: { id, uri, pageOrigin: pageOrigin() } });
      if (get().callGeneration !== gen) return false;
      const logs = await listMcpLogs({ data: {} });
      if (get().callGeneration !== gen) return false;
      if (!res.ok) {
        set({ busy: false, error: res.error, logs });
        return false;
      }
      set((s) => ({ busy: false, lastResource: res.resource, logs, servers: merge(res.connection, s.servers) }));
      return true;
    } catch (e) {
      if (get().callGeneration !== gen) return false;
      set({ busy: false, error: e instanceof Error ? e.message : "讀取失敗" });
      return false;
    }
  },

  applyPatch: (patch) => {
    const gen = get().callGeneration;
    if (!patch.verified) return false;
    if (!patch.commands.length) return false;
    if (get().lastPatch !== patch) return false;
    for (const cmd of patch.commands) {
      const parsed = parseCommand(cmd);
      if (!parsed.ok) {
        set({ error: `未驗證：${parsed.error.message}` });
        return false;
      }
    }
    if (get().callGeneration !== gen) return false;
    const result = useEditor.getState().dispatch(
      {
        op: "proposeChanges",
        title: patch.title,
        summary: patch.summary,
        commands: patch.commands,
      },
      "mcp",
    );
    if (get().callGeneration !== gen) {
      useEditor.getState().rejectProposal();
      return false;
    }
    if (!result.ok) {
      set({ error: result.error?.message ?? "無法建立預覽" });
      return false;
    }
    return true;
  },
  stopSession: () => {
    set((s) => ({
      callGeneration: s.callGeneration + 1,
      pending: null,
      lastPatch: null,
      lastResource: null,
      busy: false,
      error: null,
    }));
    useEditor.getState().abortPending();
  },
  clearTranscript: () => {
    get().stopSession();
    set({ logs: [], lastPatch: null, lastResource: null, error: null });
  },
}));

export function mcpStatusLabel(status: McpConnectionView["status"]) {
  switch (status) {
    case "connected":
      return "已連線";
    case "connecting":
      return "連線中";
    case "disconnected":
      return "已斷線";
    case "timeout":
      return "逾時";
    case "disabled":
      return "已停用";
    case "error":
      return "錯誤";
    default:
      return "未連線";
  }
}
