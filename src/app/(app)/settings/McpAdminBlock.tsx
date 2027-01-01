"use client";

/**
 * 设置 → AI 接入（企业版，T-1029）：总管理开关外部 AI 工具接入、按人勾选、看谁有钥匙、撤别人的。
 * 改不了设置的人取到 null，整块不出现。看不到任何钥匙明文。
 */
import { useEffect, useState } from "react";
import { Button, Checkbox, Switch } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { useViewAs } from "@/components/ViewAsContext";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 查接入管理, 设接入总开关, 设可接人, 撤别人的钥匙, type 接入管理 } from "./mcp-actions";

const 时刻 = (s: string) => new Date(s).toLocaleString("zh-CN", { hour12: false });

export default function McpAdminBlock() {
  const [就地, 提示条] = useSettingsNote();
  const 视图中 = useViewAs();
  const [现, set现] = useState<接入管理 | null>(null);
  const [忙, set忙] = useState(false);
  const 读 = () => 查接入管理().then((x) => { if (x && "人" in x) set现(x); }).catch(() => {});

  useEffect(() => {
    void 读();
  }, []);

  if (!现) return null;

  /** 改完重读一遍，界面只认库里的 */
  async function 改(做: () => Promise<{ ok: boolean; error?: string }>) {
    set忙(true);
    try {
      const r = await 做();
      if (!r.ok) 就地.error(r.error ?? "没改成功，请重试");
      await 读();
      return r;
    } catch (e) {
      就地.error(动作出错话(e, "没改成功，请重试"));
      return { ok: false };
    } finally {
      set忙(false);
    }
  }

  return (
    <div className="mcp-block" data-set-find="MCP 令牌">
      {提示条}
      <h4>接外部 AI 工具</h4>
      <p>开通的人可以在「设置 → 个人资料」生成自己的钥匙，在 Claude Code、Codex 里只读查询，看到的和本人一样。关掉总开关所有钥匙暂停，再打开照旧能用。</p>
      <label className="mcp-switch">
        <Switch data-set-id="ai.mcp" checked={现.on} disabled={忙 || 视图中} onChange={(on) => void 改(() => 设接入总开关(on))} />
        允许接入
      </label>
      {现.人.map((人) => (
        <div key={人.id} className="mcp-person">
          <Checkbox data-set-id="ai.mcp.who" checked={人.可接} disabled={忙 || 视图中} onChange={(e) => void 改(() => 设可接人(人.id, e.target.checked))}>{人.name}</Checkbox>
          {人.钥匙 && (
            <>
              <span className="muted mcp-key">有钥匙 · {人.钥匙.lastUsedAt ? `最近使用 ${时刻(人.钥匙.lastUsedAt)}` : "还没用过"}</span>
              <InlineConfirm 问="撤销后 TA 马上不能用" 是="撤销" 做={() => 改(() => 撤别人的钥匙(人.id))}>
                <Button data-set-id="ai.act.mcprevoke" size="small" danger type="text" disabled={忙 || 视图中}>撤销钥匙</Button>
              </InlineConfirm>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
