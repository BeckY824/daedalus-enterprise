"use client";

/** 接外部 AI 工具的几条接入命令（Claude Code / Codex / Codex 桌面应用）：团队版那块和企业版本人钥匙那块共用 */
import { Button } from "antd";
import { useCopy } from "@/lib/clipboard";
import { MCP令牌变量, type MCP接入命令 } from "@/lib/mcp/commands";

function McpCmd({ 命令, setId, 多行 = false }: { 命令: string; setId: string; 多行?: boolean }) {
  const 复制 = useCopy();
  return (
    <div className="mcp-cmd">
      <code style={多行 ? { whiteSpace: "pre" } : undefined}>{命令}</code>
      <Button data-set-id={setId}
        size="small"
        onClick={() => void 复制(命令, "命令已复制，去终端里粘贴执行", "复制不了，手动选中拷贝吧")}
      >
        复制
      </Button>
    </div>
  );
}

export default function McpCommands({ 命令, 是Windows, setId }: { 命令: ReturnType<typeof MCP接入命令>; 是Windows: boolean; setId: string }) {
  return (
    <>
      <div className="mcp-cmd-k">Claude Code</div>
      <McpCmd 命令={命令.claude} setId={setId} />
      <p className="mcp-hint">粘到终端里执行一次就接上了。</p>
      <div className="mcp-cmd-k">Codex</div>
      {命令.codex.map((c) => <McpCmd key={c} 命令={c} setId={setId} />)}
      <p className="mcp-hint">
        两行按顺序执行。Codex 每次启动都从 <code>{MCP令牌变量}</code> 这个环境变量读令牌，第一行只管当前这个终端窗口；
        想一直有效，{是Windows
          ? <>改用 <code>setx {MCP令牌变量} &quot;令牌&quot;</code>，之后新开的窗口都有。</>
          : <>把第一行加进 <code>~/.zshrc</code>。</>}
      </p>
      <p className="mcp-hint">
        用 ChatGPT / Codex 桌面应用、不开终端的：把下面这段加到{" "}
        <code>{是Windows ? "%USERPROFILE%\\.codex\\config.toml" : "~/.codex/config.toml"}</code> 末尾，重开应用。令牌直接写在这段里，不用设变量。
      </p>
      <McpCmd 命令={命令.codex配置} setId={setId} 多行 />
    </>
  );
}
