"use client";
/**
 * 贴聊天时的「建议回复」（T-0660）：没买、只读、切换视图时整块不画；买了默认关，本人打开才拟。
 * 贴进来自动拟一次；改过原文的点「按改过的重拟」。只给草稿，发不发在本人；不挡旁边的切记录。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Input, Switch } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import { 复制文字 } from "@/lib/clipboard";
import { 取回复建议状态, 设回复建议, 记复制回复 } from "@/lib/agent/reply-actions";

type 果 = { 稿: string; 出处?: string; 要核?: string[] } | { 等客户: true } | { 错: string };

/** 挨着给价话的数最要紧，排最前 */
function 给价的在前(稿: string, 要核: string[]) {
  const 话 = "(?:给您|(?<![预打])算|到手|报您|优惠)", 隔 = "[^，。,.！!？?；;\\n]{0,3}";
  const 挨 = (项: string) => {
    const x = 项.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return Number(new RegExp(`${话}${隔}${x}|${x}${隔}${话}`).test(稿));
  };
  return [...要核].sort((a, b) => 挨(b) - 挨(a));
}

export default function ReplyDraftBox({ 聊天 }: { 聊天: string }) {
  const [态, set态] = useState<{ 可用: boolean; 开着: boolean } | null>(null);
  const [忙, set忙] = useState(false);
  const [出, set出] = useState<果 | null>(null);
  const [拟过, set拟过] = useState<string | null>(null);
  const [要求, set要求] = useState("");
  const [复制了, set复制了] = useState<"成" | "败" | null>(null);
  const 停 = useRef<AbortController | null>(null);
  const 看别人 = useViewAs();
  const 文 = 聊天.trim();

  useEffect(() => {
    let 在 = true;
    取回复建议状态().then((s) => { if (在) set态(s); }).catch(() => null);
    return () => { 在 = false; 停.current?.abort(); };
  }, []);

  const 拟 = useCallback(async (段: string, 说?: string) => {
    停.current?.abort();
    const c = (停.current = new AbortController());
    set忙(true); set拟过(段); set复制了(null);
    try {
      const r = await fetch("/api/reply-draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ 聊天: 段, 要求: 说 }), signal: c.signal });
      const j = await r.json();
      if (停.current !== c) return;
      set出(j.ok ? j : { 错: j.error ?? "没拟出来，请稍后再试" });
      if (j.ok) set要求("");
    } catch {
      if (停.current === c && !c.signal.aborted) set出({ 错: "没拟出来，请检查网络后重试" });
    } finally {
      if (停.current === c) set忙(false);
    }
  }, []);

  // 贴进来自动拟一次：停手 0.8 秒才发，免得边打字边扣次数
  useEffect(() => {
    if (看别人 || !态?.可用 || !态.开着 || !文 || 拟过 !== null) return;
    const t = setTimeout(() => void 拟(文), 800);
    return () => clearTimeout(t);
  }, [看别人, 态, 文, 拟过, 拟]);

  if (看别人 || !态?.可用) return null;
  const 换开关 = async (开: boolean) => {
    set态({ 可用: true, 开着: 开 });
    if (!开) { 停.current?.abort(); set忙(false); set出(null); set拟过(null); }
    const r = await 设回复建议(开).catch(() => ({ ok: false as const, error: "没存上，请再点一次" }));
    if (!r.ok) { set态({ 可用: true, 开着: !开 }); set出({ 错: r.error }); }
  };
  const 改过 = 拟过 !== null && 文 !== "" && 文 !== 拟过;
  return (
    <section className="reply-draft" data-testid="reply-draft" aria-busy={忙}>
      <label className="reply-draft-h">
        <b>建议回复</b>
        <Switch size="small" checked={态.开着} onChange={(v) => void 换开关(v)} aria-label="建议回复" />
      </label>
      {态.开着 ? (
        <div role="status">
          {忙 ? (
            <p className="muted">正在拟… <Button size="small" onClick={() => { 停.current?.abort(); set忙(false); set出(null); }}>停</Button></p>
          ) : !出 ? (
            <p className="muted">{文 ? (拟过 === null ? "马上拟一条草稿" : "停了，没有拟") : "贴一段聊天，这里会拟一条回复草稿"}</p>
          ) : "等客户" in 出 ? (
            <p>最后一句是你说的，在等客户回。</p>
          ) : "错" in 出 ? (
            <p>{出.错}</p>
          ) : (
            <>
              <p className="muted">草稿，发之前看一眼；不会替你发出去</p>
              <p className="reply-draft-t" data-testid="reply-draft-text">{出.稿}</p>
              {!!出.要核?.length && (
                <p className="muted">这几处资料里没有，发之前核一下：{给价的在前(出.稿, 出.要核).join("、")}</p>
              )}
              {出.出处 && <p className="muted">{出.出处.trim()}</p>}
              <div className="reply-draft-a">
                <Button
                  onClick={async () => {
                    const 成 = await 复制文字(出.稿);
                    set复制了(成 ? "成" : "败");
                    if (成) void 记复制回复().catch(() => null);
                  }}
                >
                  {复制了 === "成" ? "已复制" : 复制了 === "败" ? "没复制上，请手动选中" : "复制"}
                </Button>
                <Input value={要求} maxLength={100} onChange={(e) => set要求(e.target.value)} onPressEnter={() => void 拟(文 || 拟过!, 要求)} placeholder="想怎么改，可以不写" aria-label="想怎么改" />
                <Button onClick={() => void 拟(文 || 拟过!, 要求 || "换个说法")}>换个说法</Button>
              </div>
            </>
          )}
          {!忙 && 拟过 !== null && (改过 || !出 || "错" in 出) && 文 && <Button size="small" onClick={() => void 拟(文)}>{改过 ? "按改过的重拟" : "再拟一次"}</Button>}
        </div>
      ) : (
        <p className="muted">打开后，贴聊天时顺手拟一条回复草稿，只给你自己看</p>
      )}
    </section>
  );
}
