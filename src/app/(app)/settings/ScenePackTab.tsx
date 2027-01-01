"use client";
/**
 * 设置 →「场景包」（P2-3.3 阶段一；预览稿 E-806 正式预览，Even 12-04 认「按这版往下做」）：
 *   上：三个场景包（轻量 / 协同 / 强管控），点一个先出预览（将开 / 将关 / 要注意），确认后才写；
 *   下：开关全览——开关总览那 23 项 + 功能模块，只读，每行带当前值和来源（默认 / 场景包 / 手动改过 / 授权未含）。
 * 只摆给系统管理员（SettingsBody 判 新功能开着("scene-pack") + 能进设置；动作里服务端再判一次）。
 * 逐项改仍在「开关总览」，这里不改单项。空值写「—」，每行一行省略号。
 */
import { 记一次使用 } from "@/lib/use-count-client";
import { useExposeCount } from "@/components/UseCount";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Input, Modal, Tooltip } from "antd";
import { 包名们, type 包名, type 场景包预览 } from "@/lib/enterprise/scene-packs";
import type { 全览行 } from "@/lib/enterprise/switch-overview";
import { 能力表 } from "@/lib/capability-data";
import { 开关话 } from "@/lib/enterprise/switch-table";
import { 预览场景包, 应用场景包, 预览撤回场景包, 撤回场景包, 开回功能模块, type 撤回预览 } from "./scene-pack-actions";
import { 读开关全览 } from "./switch-overview-actions";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { goItem } from "./seg/SwitchDesc";
import { 开关项id } from "@/lib/enterprise/settings-registry";
import "./scene-pack.css";

const 一句话: Record<包名, string> = {
  轻量: "只留基础。项目由负责人自己推。",
  协同: "按组织看，线索不设每月限额。项目由负责人自己推。",
  强管控: "按每人每月限额分，上级才能推，超时和客户都回收。",
};
const 不属于三档 = "飞书推送、飞书通讯录同步、录音点评（语音转文字）、沟通录音、待认领提醒不在三档里，不动。";

const 话 = (v: boolean | string) => (typeof v === "boolean" ? (v ? "开" : "关") : v);
const 调 = (来源: 全览行["来源"]) => (来源 === "场景包" ? "pack" : 来源 === "手动" || 来源 === "开通或手动" ? "hand" : 来源 === "默认" || 来源 === "恒开" ? "ok" : "none");

export default function ScenePackTab({ 去卡 }: { 去卡?: (tab: string, 找: string) => void } = {}) {
  const 盯 = useExposeCount("scene-pack-view"); // 露出约 1 秒才计（15b-4）
  const [就地, 提示条] = useSettingsNote();
  const [行们, set行们] = useState<全览行[] | null>(null);
  const [当前, set当前] = useState<包名 | null>(null);
  const [上一档, set上一档] = useState<包名 | null>(null);
  const [偏离, set偏离] = useState<number | null>(null);
  const [轻量, set轻量] = useState<{ 可用: boolean; 原因?: string }>({ 可用: true });
  const [错, set错] = useState<string | null>(null);
  const [搜, set搜] = useState("");
  const [预, set预] = useState<{ 包: 包名; 预览: 场景包预览 } | null>(null);
  const [确认包名, set确认包名] = useState("");
  const [忙, set忙] = useState(false);
  const [框错, set框错] = useState<string | null>(null);
  const [撤, set撤] = useState<撤回预览 | null>(null);
  const [撤框, set撤框] = useState<撤回预览 | null>(null);
  const [撤确认, set撤确认] = useState("");

  const 装 = useCallback((r: Extract<Awaited<ReturnType<typeof 读开关全览>>, { ok: true }>) => {
    set错(null);
    set行们(r.行们);
    set当前(r.当前包);
    set上一档(r.上一档);
    set偏离(r.偏离);
    set轻量(r.轻量);
  }, []);
  const 取撤 = useCallback(async () => {
    const r = await 预览撤回场景包().catch(() => null);
    set撤(r && r.ok && r.有 ? r.预览 : null);
  }, []);
  const 取 = useCallback(async () => {
    const r = await 读开关全览().catch(() => null);
    if (!r || !r.ok) return void set错((r && !r.ok && r.error) || "读不到开关，请刷新再试");
    装(r);
    void 取撤();
  }, [装, 取撤]);
  useEffect(() => {
    let 还在 = true;
    读开关全览().then((r) => {
      if (!还在) return;
      if (!r.ok) return void set错(r.error);
      装(r);
      void 取撤();
    }).catch(() => 还在 && set错("读不到开关，请刷新再试"));
    return () => { 还在 = false; };
  }, [装, 取撤]);

  const 点包 = async (包: 包名) => {
    if (忙) return;
    set忙(true);
    const r = await 预览场景包(包).catch(() => null);
    set忙(false);
    if (!r || !r.ok) return 就地.error((r && !r.ok && r.error) || "读不到预览，请稍后再试");
    set确认包名("");
    set框错(null);
    记一次使用("scene-pack-preview");
    set预({ 包, 预览: r.预览 });
  };
  const 确认 = async () => {
    if (!预 || 忙) return;
    set忙(true);
    set框错(null);
    const r = await 应用场景包(预.包, 预.预览.指纹, 确认包名 || undefined).catch(() => null);
    set忙(false);
    if (!r) return void set框错("没成功，请稍后再试");
    if (!r.ok) {
      // 写了一部分、或别人先改过（指纹已作废）：不带旧指纹留在框里，关框、报原因、刷新全览，让人重新点包看新预览
      if (r.成功.length || r.error === "设置已被别人改过，请重新预览") {
        set预(null);
        就地.error(`${r.error ?? "没成功"}${r.成功.length ? "，已写成的不回滚，当前包没变，重点完再看；请重新点一次这个包看最新预览" : "，请重新点一次这个包"}`);
        void 取();
        return;
      }
      set框错(r.error ?? "没成功");
      return;
    }
    set预(null);
    就地.success(r.提示 ?? `已换成「${预.包}」，改了 ${r.成功.length} 项。可以到「功能开关」逐项再改。`);
    void 取();
  };

  const 开回 = async (键: string, 名: string) => {
    if (忙) return;
    set忙(true);
    const r = await 开回功能模块(键.replace(/^cap:/, "")).catch(() => null);
    set忙(false);
    if (!r || !r.ok) return 就地.error((r && !r.ok && r.error) || "没开成，请稍后再试");
    就地.success(`已把「${名}」开回来`);
    void 取();
  };
  const 点撤回 = () => {
    if (!撤 || 忙) return;
    set撤确认("");
    set框错(null);
    set撤框(撤);
  };
  const 确认撤回 = async () => {
    if (!撤框 || 忙) return;
    set忙(true);
    set框错(null);
    const r = await 撤回场景包(撤框.指纹, 撤确认 || undefined).catch(() => null);
    set忙(false);
    if (!r) return void set框错("没成功，请稍后再试");
    if (!r.ok && !r.成功.length && r.error !== undefined && !r.失败.length) return void set框错(r.error);
    set撤框(null);
    if (r.ok) 就地.success(`已撤回「${撤框.包}」，还原了 ${r.成功.length} 项。`);
    else 就地.error(`${r.error ?? "没成功"}，请重新打开看最新的撤回预览`);
    void 取();
  };

  const 关着的模块 = useMemo(() => (行们 ?? []).filter((x) => x.种 === "功能模块" && x.值 === false && x.来源 !== "授权未含" && x.来源 !== "恒开"), [行们]);

  const 组们 = useMemo(() => {
    const q = 搜.trim();
    const 可见 = (行们 ?? []).filter((x) => !q || x.名.includes(q));
    const 序: string[] = [];
    for (const x of 可见) if (!序.includes(x.组)) 序.push(x.组);
    return 序.map((g) => ({ g, 行们: 可见.filter((x) => x.组 === g) }));
  }, [行们, 搜]);

  // 没开通每人每月限额：预览、撤回框里的名和说明也不写「配额」（T-0920）
  const 说 = (s: string) => 开关话(s, !!行们?.some((x) => x.键 === `cap:${能力表.每人限额}` && x.值 === false));
  const 要二次 = !!预?.预览.需二次确认;
  const 条们 = (标: string, 列: { 名: string; 从: boolean | string; 到: boolean | string; 话: string }[]) =>
    列.length ? (
      <div className="scp-dlg-sec">
        <h4>{标} {列.length}</h4>
        {列.map((x, i) => <p key={`${标}${i}`}>{说(x.名)}：{话(x.从)} → {话(x.到)}。{说(x.话)}</p>)}
      </div>
    ) : null;

  return (
    <div ref={盯} className="scp" data-set-find="场景包">
      <div className="scp-h">
        <Tooltip title={当前 ? `当前是「${当前}」` : "还没套用过场景包"}><span className="scp-now">
          现在：{当前 ? `「${当前}」${偏离 ? `，已偏离 ${偏离} 项` : ""}` : "—"}
          {上一档 && (() => {
            const 不可用 = 上一档 === "轻量" && !轻量.可用;
            return <>　<button type="button" className="scp-link" disabled={忙 || !行们 || 不可用} onClick={() => void 点包(上一档)}>回到上一档「{上一档}」</button>{不可用 && <>（{轻量.原因}）</>}</>;
          })()}
          </span></Tooltip>
      </div>
      <p className="scp-lead">拨完仍可在「功能开关」逐项改。</p>
      {错 && <p className="scp-lead" role="alert">{错}</p>}
      <div className="scp-cards">
        {包名们.map((n) => (
          <button key={n} type="button" className="scp-card" disabled={忙 || !行们 || (n === "轻量" && !轻量.可用)} onClick={() => void 点包(n)}>
            <b className="scp-ell">{n}{当前 === n ? `（当前${偏离 ? `，已偏离 ${偏离} 项` : ""}）` : ""}</b>
            <p className="scp-ell">{一句话[n]}</p>
            {n === "轻量" && !轻量.可用 && <p className="scp-why">{轻量.原因}</p>}
          </button>
        ))}
      </div>

      {撤 && (
        <p className="scp-lead" data-testid="scp-undo">
          上次应用「{撤.包}」可以整体撤回（只能撤最近一次应用），会还原 {撤.还原.length} 项到应用前的值。{" "}
          <button type="button" className="scp-link" disabled={忙 || !撤.还原.length} onClick={点撤回}>撤回上次应用</button>
          {!撤.还原.length && "（这些项应用后都被改过或已是原值，没有可还原的）"}
        </p>
      )}
      {关着的模块.length > 0 && (
        <section className="scp-sec" data-testid="scp-closed-mods">
          <h3>已关掉的功能模块 · {关着的模块.length}</h3>
          {关着的模块.map((x) => (
            <div key={x.键} className="scp-row">
              <span className="scp-ell">{x.名}</span>
              <span className="scp-val scp-ell">{x.来源话}</span>
              <button type="button" className="scp-link" disabled={忙} onClick={() => void 开回(x.键, x.名)}>开回</button>
            </div>
          ))}
        </section>
      )}

      <Input className="scp-search" allowClear placeholder="搜开关" aria-label="搜开关" value={搜} onChange={(e) => set搜(e.target.value)} />
      {!行们 && !错 && <p className="scp-lead">读取中…</p>}
      {行们 && !组们.length && <p className="scp-lead">没有对得上的开关</p>}
      {组们.map((g) => (
        <section key={g.g} className="scp-sec">
          <h3>{g.g} · {g.行们.filter((x) => x.值 === true).length}/{g.行们.filter((x) => typeof x.值 === "boolean").length} 开</h3>
          {g.行们.map((x) => (
            <div key={x.键} className="scp-row">
              <span className="scp-ell">{x.名}</span>
              <span className={`scp-val scp-ell${x.值话 ? "" : " is-empty"}`}>{x.值话 || "—"}</span>
              <Tooltip title={x.来源话}><span className="scp-pill scp-ell" data-tone={调(x.来源)}>{x.来源 === "场景包" ? "来自场景包" : x.来源}</span></Tooltip>
            </div>
          ))}
        </section>
      ))}
      <p className="scp-lead">{不属于三档}</p>
      {提示条}

      <Modal
        open={!!撤框}
        title={撤框 ? `撤回「${撤框.包}」？` : ""}
        okText="确认撤回"
        cancelText="取消"
        confirmLoading={忙}
        okButtonProps={{ disabled: !!撤框?.需二次确认 && 撤确认 !== "撤回" }}
        onOk={() => void 确认撤回()}
        onCancel={() => !忙 && set撤框(null)}
        destroyOnHidden
      >
        {撤框 && (
          <div>
            <p className="scp-dlg-note">只能撤最近一次应用；撤回后更早的应用不会再出现。</p>
            <div className="scp-dlg-sec">
              <h4>将还原 {撤框.还原.length}</h4>
              {撤框.还原.map((x) => <p key={x.键}>{说(x.名)}：{话(x.现)} → {话(x.回到)}</p>)}
            </div>
            {撤框.不动.length > 0 && (
              <div className="scp-dlg-sec">
                <h4>不动 {撤框.不动.length}</h4>
                {撤框.不动.map((x, i) => <p key={i}>{说(x.名)}：{x.原因}</p>)}
              </div>
            )}
            {撤框.需二次确认 && (
              <div className="scp-dlg-sec">
                <h4>这次撤回会改动影响较大的项，请输入「撤回」再确认</h4>
                <Input value={撤确认} onChange={(e) => set撤确认(e.target.value)} placeholder="撤回" aria-label="输入撤回确认" />
              </div>
            )}
            {框错 && <p className="scp-dlg-note" role="alert">{框错}</p>}
          </div>
        )}
      </Modal>

      <Modal
        open={!!预}
        title={预 ? `换成「${预.包}」？` : ""}
        okText={预 ? `确认换成「${预.包}」` : "确认"}
        cancelText="取消"
        confirmLoading={忙}
        okButtonProps={{ disabled: 要二次 && 确认包名 !== 预?.包 }}
        onOk={() => void 确认()}
        onCancel={() => !忙 && set预(null)}
        destroyOnHidden
      >
        {预 && (
          <div>
            {预.预览.要注意.length > 0 && (
              <div className="scp-dlg-sec">
                <h4>要注意 {预.预览.要注意.length}</h4>
                {(预.预览.提示们 ?? 预.预览.要注意.map((话) => ({ 话 }))).map((t, i) => (
                  <p key={i} className="scp-dlg-note">
                    {说(t.话)}
                    {t.去 && 去卡 && <> <button type="button" className="scp-link" onClick={() => { const 去 = t.去!; set预(null); const id = 去.键 && 开关项id(去.键); if (id) goItem(id); else 去卡(去.tab, 去.找); }}>{t.去.名}</button></>}
                  </p>
                ))}
              </div>
            )}
            {条们("将开", 预.预览.打开)}
            {条们("将关", 预.预览.关掉)}
            {!预.预览.打开.length && !预.预览.关掉.length && <p className="scp-lead">开关已经和这一档一样。</p>}
            <p className="scp-lead">另外 {预.预览.不动.已一致} 项已经一样，不动。{不属于三档}</p>
            {要二次 && (
              <div className="scp-dlg-sec">
                <h4>这个包会改动影响较大的项，请输入包名「{预.包}」再确认</h4>
                <Input value={确认包名} onChange={(e) => set确认包名(e.target.value)} placeholder={预.包} aria-label="输入包名确认" />
              </div>
            )}
            {框错 && <p className="scp-dlg-note" role="alert">{框错}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}
