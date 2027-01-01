"use client";

/**
 * 个人资料 →「接外部 AI 工具」（企业版，T-1029）：本人生成、撤销自己的钥匙。
 * 没开通的人（含非企业版）取到 null，整块不出现。明文只在生成那一刻显示，收起或刷新就没了。
 */
import { useEffect, useState } from "react";
import { Button, Space } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { useViewAs } from "@/components/ViewAsContext";
import { 动作出错话 } from "@/lib/stale-deploy";
import { MCP接入命令 } from "@/lib/mcp/commands";
import { useSettingsNote } from "@/components/settings/InlineNote";
import McpCommands from "./McpCommands";
import { 查我的外部接入, 生成我的钥匙, 撤销我的钥匙 } from "./mcp-actions";

type 现状 = NonNullable<Awaited<ReturnType<typeof 查我的外部接入>>>;
const 时刻 = (s: string) => new Date(s).toLocaleString("zh-CN", { hour12: false });

export default function McpKeyBlock() {
  const [就地, 提示条] = useSettingsNote();
  const 视图中 = useViewAs();
  const [现, set现] = useState<现状 | null>(null);
  const [明文, set明文] = useState<string | null>(null);
  const [忙, set忙] = useState(false);

  useEffect(() => {
    查我的外部接入().then((x) => { if (x && "钥匙" in x) set现(x); }).catch(() => {});
  }, []);

  if (!现) return null;
  const 有 = 现.钥匙 && 现.钥匙 !== "被撤" ? 现.钥匙 : null;
  const 是Windows = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

  async function 生成() {
    set忙(true);
    try {
      const r = await 生成我的钥匙();
      if (!r.ok) {
        就地.error(r.error);
        return r;
      }
      set明文(r.令牌);
      set现({ 钥匙: { createdAt: new Date().toISOString(), lastUsedAt: null } });
      return { ok: true };
    } catch (e) {
      就地.error(动作出错话(e, "没生成成功，请重试"));
      return { ok: false };
    } finally {
      set忙(false);
    }
  }
  async function 撤() {
    try {
      const r = await 撤销我的钥匙();
      if (!r.ok) {
        就地.error(r.error);
        return r;
      }
      set明文(null);
      set现({ 钥匙: null });
      return { ok: true };
    } catch (e) {
      就地.error(动作出错话(e, "没撤成，请重试"));
      return { ok: false };
    }
  }

  return (
    <div className="mcp-block" data-set-id="profile.mcp">
      {提示条}
      <h4>接外部 AI 工具</h4>
      <p>在 Claude Code、Codex 这类工具里直接问你的客户。只能查、不能改，看到的和你在这里能看到的一样。改密码不影响钥匙，泄露了请撤销。</p>
      {现.钥匙 === "被撤" && <p className="mcp-hint">你的钥匙已被撤销，可以重新生成。</p>}
      {有 && <p className="mcp-hint">已有钥匙，{时刻(有.createdAt)} 生成；{有.lastUsedAt ? `最近使用 ${时刻(有.lastUsedAt)}` : "还没用过"}。{!明文 && "钥匙内容看不到了，忘了就重新生成。"}</p>}
      {明文 && (
        <>
          <p className="mcp-hint"><b>只显示这一次</b>，收起或刷新后就看不到了。下面的命令里带着你的钥匙，别发给别人。</p>
          <McpCommands 命令={MCP接入命令(`${window.location.origin}/api/mcp`, 明文, 是Windows)} 是Windows={是Windows} setId="profile.mcp" />
        </>
      )}
      <Space wrap>
        {有 ? (
          <>
            <InlineConfirm 问="旧的马上不能用" 是="重新生成" 中性 做={生成}>
              <Button data-set-id="profile.act.mcpremake" size="small" loading={忙} disabled={视图中}>重新生成</Button>
            </InlineConfirm>
            <InlineConfirm 问="撤销后马上不能用" 是="撤销" 做={撤}>
              <Button data-set-id="profile.act.mcprevoke" size="small" danger type="text" disabled={视图中}>撤销钥匙</Button>
            </InlineConfirm>
          </>
        ) : (
          <Button data-set-id="profile.act.mcpmake" onClick={() => void 生成()} loading={忙} disabled={视图中}>生成钥匙</Button>
        )}
        {明文 && <Button data-set-id="profile.act.mcphide" size="small" onClick={() => set明文(null)}>记好了，收起</Button>}
      </Space>
    </div>
  );
}
