"use client";

import { useState } from "react";
import { 只有谁能改话, 谁能配比例 } from "@/lib/project-core/commission-rate-words";
import { useDirtyMark } from "@/lib/settings-dirty";
import { useSaved, 存记 } from "@/lib/settings-draft";
import { Button, Card, Input, Modal, Select, Space, Tag } from "antd";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { 改按人提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import { 存提成公式, 读公式试算 } from "@/packs/finance/ui/projects/commission-formula-actions";
import { 档一样, 看到的溢价of, type 三套提成比例, type 提成范围, type 按人提成比例, type 按人提成提交, type 结算口径, type 溢价档, type 看到的溢价 } from "@/packs/finance/lib/commission";
import { 存法 } from "@/app/(app)/settings/seg/project-shared";
import RateInput from "@/app/(app)/settings/seg/RateInput";
import PerUserFormula from "@/packs/finance/ui/settings/seg/PerUserFormula";
import PerUserTiers, { 档草稿问题, type 档草稿 } from "@/packs/finance/ui/settings/seg/PerUserTiers";
import { 比例格问题, type 比例格 } from "@/lib/project-core/rate-input";
import { 公式一样, type 公式 } from "@/packs/finance/lib/commission-formula";
import { 公式转草稿, 空公式, type 公式草稿, type 公式设置 } from "@/packs/finance/lib/commission-formula-words";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { 没改话 } from "@/lib/disabled-why";

/**
 * 提成比例 · 按人设置（10-28 用户「以销售个人为单位」）：给某个销售单独定底价、溢价比例，比业务线那一套优先；
 * 留空的那项跟他业务线的那一套。只交真改过的那几项（T-0745：别人同时在改别的人、或同一个人的别的项，都不会被冲掉）；每改一个人进操作记录。
 * 溢价可以按金额分档（T-0698）：点「按金额分档」展开成表（PerUserTiers），存之前看一眼影响；动手改时看到的那一份一起交，别人先改过就被拦。
 * 口径还能选「按公式」（T-0699）：展开成拼公式的那一块（PerUserFormula），公式和口径同一笔另存，不跟着这张卡的「保存」走。
 * 人多了有个按名字找的框；名字太长省略、悬停看全
 */
type 一人 = { 底价比例: 比例格; 溢价比例: 比例格; 口径: 结算口径; 结算金额比例: 比例格; 溢价分档: 档草稿[] | null };
/** 动手那一刻库里的公式版本和口径：提交带它，不带页面刷新后的（别人刚配的公式，她没看到就不能冲掉） */
type 看到的口径 = { 版本: number | null; 口径: 结算口径 };
/** 看 = 动手改溢价那一刻库里的溢价（分档要整张核对），看口径 = 第一次改口径那一刻的；都不是要存的一格 */
type 一人草稿 = Partial<一人> & { 看?: 看到的溢价; 看口径?: 看到的口径 };
/** 草稿只放改过的那几项；没改过的一直照库里的新值显示 */
type 草稿单设 = Record<string, 一人草稿>;
/** 正在拼的公式；看 = 动手拼那一刻库里的版本和口径，存的时候带回去核对 */
type 公式稿 = Record<string, { 式: 公式草稿; 看: 看到的口径 }>;
const 叫法 = { 底价比例: "底价提成比例", 溢价比例: "溢价提成比例", 结算金额比例: "结算金额提成比例" } as const;
const 原值 = (比例: 按人提成比例, id: string): 一人 => ({ 底价比例: 比例[id]?.底价比例 ?? null, 溢价比例: 比例[id]?.溢价比例 ?? null, 口径: 比例[id]?.口径 ?? "底价", 结算金额比例: 比例[id]?.结算金额比例 ?? null, 溢价分档: 比例[id]?.溢价分档 ?? null });
/** 去掉和库里一样的项（存好了的、改回原样的） */
const 只留改过 = (草稿: 草稿单设, 比例: 按人提成比例): 草稿单设 => Object.fromEntries(Object.entries(草稿).flatMap(([id, { 看, 看口径, ...x }]): [string, 一人草稿][] => {
  const 原 = 原值(比例, id);
  // 库里的档位表认不出时，溢价那两格交什么都算改了（重配）
  const 坏 = !!比例[id]?.溢价分档坏;
  const 剩 = Object.fromEntries(Object.entries(x).filter(([k, v]) => (k === "溢价分档" ? !(v === null ? 原.溢价分档 === null && !坏 : 档一样(v as 溢价档[], 原.溢价分档 as 溢价档[] | null)) : v !== 原[k as keyof 一人] || (坏 && k === "溢价比例")))) as Partial<一人>;
  if (!Object.keys(剩).length) return [];
  return [[id, { ...剩, ...(剩.溢价比例 !== undefined || 剩.溢价分档 !== undefined ? { 看 } : {}), ...(剩.口径 !== undefined ? { 看口径 } : {}) }]];
}));
/** 这个口径下摆不摆这一格；收起的格不校验、不提交（T-0749），切回来草稿还在 */
const 摆着 = (k: string, 口径: 结算口径) => k === "口径" || (口径 !== "公式" && (k === "结算金额比例") === (口径 === "结算金额"));
/** 和服务端一样：一项都不剩的人整条去掉，清掉单设后「已单设 N 人」当场就减，不等整页重取 */
const 去空 = (比例: 按人提成比例): 按人提成比例 => Object.fromEntries(Object.entries(比例).filter(([, x]) => x.底价比例 != null || x.溢价比例 != null || x.结算金额比例 != null || x.溢价分档 || x.溢价分档坏 || ((x.口径 as string | undefined) ?? "底价") !== "底价"));
const 搜索门槛 = 8;

export default function PerUserRatesCard({
  三套, 人们, 比例: 页比例, 开关, 项目数, 公式, 能改, 忙, 存,
}: {
  三套?: 三套提成比例; 人们: { id: string; name: string; 范围: 提成范围; 停用?: true }[]; 比例: 按人提成比例; 开关?: { 每人选: boolean; 隐底价: boolean };
  /** 每人名下没固定 / 已固定的项目数：改分档、保存前给人看一眼影响 */ 项目数?: Record<string, { 没固定: number; 已固定: number }>;
  /** 每人存着的公式、费用项（T-0699）：只给能配的人；没给 = 不摆「按公式」 */ 公式?: 公式设置;
  能改: boolean; 忙: boolean; 存: 存法;
}) {
  const 选口径 = !!开关?.每人选; // 每人选结算口径没开：卡片和从前一样，不摆口径
  const [草稿, set草稿] = useState<草稿单设>({});
  // 存成了当场按交出去的算，不等整页重取
  const [比例, 记存] = useSaved(页比例);
  const [公式稿, set公式稿] = useState<公式稿>({});
  const 库口径 = (id: string): 结算口径 => 比例[id]?.口径 ?? "底价";
  const 此刻 = (id: string): 看到的口径 => ({ 版本: 公式?.按人[id]?.版本 ?? null, 口径: 库口径(id) });
  /** 和库里存着的一样 = 没改 */
  const 同库里 = (id: string, f: 公式草稿) => { const x = 公式?.按人[id]?.公式; return !!x && x !== "坏" && 公式一样(f as 公式, x); };
  // 存完或别人存过，页面拿到新的比例：已经存进去的项从草稿里去掉，之后跟着库里走，不把旧值当成改动再交一遍
  const [上回, set上回] = useState(比例);
  if (上回 !== 比例) {
    set上回(比例);
    // 口径已经存进去的人，收起那几格的旧草稿一起丢掉，免得以后切回来又冒出来
    const 剩 = Object.entries(只留改过(草稿, 比例)).map(([id, x]): [string, 一人草稿] => [id, x.口径 !== undefined ? x : Object.fromEntries(Object.entries(x).filter(([k]) => 摆着(k, 选口径 ? 库口径(id) : "底价")))]);
    const 新草稿 = Object.fromEntries(剩.filter(([, x]) => Object.keys(x).length));
    set草稿(新草稿);
    set公式稿(Object.fromEntries(Object.entries(公式稿).filter(([id, x]) => (新草稿[id]?.口径 ?? 库口径(id)) === "公式" && !同库里(id, x.式))));
  }
  const [找, set找] = useState("");
  const 值 = (id: string): 一人 => ({ ...原值(比例, id), ...草稿[id] });
  const 按金额 = (id: string) => 选口径 && 值(id).口径 === "结算金额"; // 每人选关着就按底价算，存过的口径不作数；隐藏结算底价不强制口径，每人仍可选（T-0696，E-1508 03）
  const 按公式 = (id: string) => 选口径 && 值(id).口径 === "公式";
  const 按底价 = (id: string) => !按金额(id) && !按公式(id);
  const 名 = new Map(人们.map((u) => [u.id, u.name]));
  // 每人选没开：只交底价、溢价（和从前一样），库里存的口径、结算金额比例不动
  const 改了的 = Object.fromEntries(Object.entries(草稿).filter(([id]) => 名.has(id)).flatMap(([id, { 看: _看, 看口径: _口, ...x }]): [string, Partial<一人>][] => {
    if (按公式(id)) return []; // 公式和口径同一笔另存（PerUserFormula 自己的保存键）
    const 交: Partial<一人> = Object.fromEntries(Object.entries(x).filter(([k]) => 摆着(k, 选口径 ? 值(id).口径 : "底价") && (选口径 || k === "底价比例" || k === "溢价比例" || k === "溢价分档")));
    return Object.keys(交).length ? [[id, 交]] : [];
  }));
  const 问题 = Object.entries(改了的).flatMap(([id, x]) => (["底价比例", "溢价比例", "结算金额比例"] as const).map((k) => {
    const 错 = 比例格问题(x[k] ?? null, 叫法[k]);
    return 错 && `${名.get(id)}：${错}`;
  }).concat(x.溢价分档 ? [档草稿问题(x.溢价分档)].map((错) => 错 && `${名.get(id)}：${错}`) : [])).find(Boolean);
  const 有改动 = Object.keys(改了的).length > 0;
  /** 公式没存的人：换成了「按公式」，或者动过公式 */
  const 公式改过 = (id: string) => 按公式(id) && (库口径(id) !== "公式" || !!公式稿[id]);
  useDirtyMark("seg-per-user-rates", 有改动 || 人们.some((u) => 公式改过(u.id)) ? 1 : 0, "单独");
  const 改 = <K extends keyof 一人>(id: string, 哪个: K, v: 一人[K]) => set草稿((d) => 只留改过({ ...d, [id]: { ...d[id], [哪个]: v } }, 比例));
  /** 改口径：头一下记住看到的版本和口径；存成了、改回原样、撤销时跟着草稿一起清 */
  const 改口径 = (id: string, v: 结算口径) => set草稿((d) => 只留改过({ ...d, [id]: { ...d[id], 口径: v, 看口径: d[id]?.看口径 ?? 此刻(id) } }, 比例));
  /** 改溢价（一个比例 ↔ 分档，二选一）：头一下记住看到的那一份 */
  const 改溢价 = (id: string, v: { 溢价比例: 比例格; 溢价分档: 档草稿[] | null }) => set草稿((d) => 只留改过({ ...d, [id]: { ...d[id], ...v, 看: d[id]?.看 ?? 看到的溢价of(比例[id]) } }, 比例));
  const 改档 = (id: string, 档: 档草稿[]) => 改溢价(id, 档.length > 1 ? { 溢价比例: null, 溢价分档: 档 } : { 溢价比例: 档[0].比例, 溢价分档: null });
  const 改公式 = (id: string, 式: 公式草稿) => set公式稿((d) => {
    const { [id]: 旧, ...剩 } = d;
    return 同库里(id, 式) ? 剩 : { ...剩, [id]: { 式, 看: 旧?.看 ?? 草稿[id]?.看口径 ?? 此刻(id) } };
  });
  const 撤公式 = (id: string) => {
    set公式稿(({ [id]: _, ...剩 }) => 剩);
    set草稿(({ [id]: _, ...剩 }) => 剩);
  };
  const 存公式 = (id: string, f: 公式) => 存(() => 存提成公式({ [id]: { 公式: f, 看到的: 公式稿[id]?.看 ?? 草稿[id]?.看口径 ?? 此刻(id) } }));
  const [碰过, set碰过] = useState(false);
  const [看影响, set看影响] = useState<{ 谁: string; 没固定: number; 已固定: number } | null>(null); // 点保存那一刻记下来：存成之后草稿清了，框里的字不跟着变空
  /** 这次改动里改前或改后有分档的人：保存前看一眼影响，溢价带上看到的那一份 */
  const 分档人 = Object.keys(改了的).filter((id) => (改了的[id].溢价比例 !== undefined || 改了的[id].溢价分档 !== undefined) && (改了的[id].溢价分档 || 比例[id]?.溢价分档 || 比例[id]?.溢价分档坏));
  const 要交的 = (): 按人提成提交 => Object.fromEntries(Object.entries(改了的).map(([id, 原]) => {
    const x = 原.口径 !== undefined && 草稿[id].看口径?.口径 === "公式" ? { ...原, 看到的口径: "公式" as const, 看到的公式版本: 草稿[id].看口径!.版本 } : 原; // 动手时看到他用公式、又换走：带上口径和版本，服务端对得上才放
    if (!分档人.includes(id)) return [id, x];
    // 二选一：交档位表就不带溢价比例；改回一个比例，留空也要交（= 跟业务线）
    const { 溢价比例, 溢价分档, ...别的 } = x;
    return [id, { ...别的, ...(溢价分档 ? { 溢价分档 } : { 溢价比例: 溢价比例 ?? null }), 看到的: 草稿[id].看 }];
  })) as 按人提成提交;
  const 影响 = 分档人.reduce((a, id) => ({ 没固定: a.没固定 + (项目数?.[id]?.没固定 ?? 0), 已固定: a.已固定 + (项目数?.[id]?.已固定 ?? 0) }), { 没固定: 0, 已固定: 0 });
  const 存一次 = () => 存记(() => 存(() => 改按人提成比例(要交的())), () => 记存(去空({ ...比例, ...Object.fromEntries(Object.entries(改了的).map(([id, x]) => [id, {
    ...比例[id], ...x, ...((x.溢价比例 !== undefined || x.溢价分档 !== undefined) && { 溢价分档坏: false }),
  }])) } as 按人提成比例)));
  const 词 = 找.trim().toLowerCase();
  const 显示 = 词 ? 人们.filter((u) => u.name.toLowerCase().includes(词)) : 人们;
  const 单设数 = 人们.filter((u) => 比例[u.id]).length;
  return (
    <Card
      title="提成比例 · 按人设置"
      data-own-save="seg-per-user-rates"
      extra={!能改 ? <span style={{ color: "var(--text-muted)" }}>{只有谁能改话}</span> : 单设数 > 0 && <span style={{ color: "var(--text-muted)" }}>已单设 {单设数} 人</span>}
    >
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        给某个销售单独定比例，{三套 ? "比上面按业务线的那一套优先；留空的那项跟他业务线的比例走（框里灰字就是现在用的）。" : "优先于业务线的比例；留空的那项跟他业务线的比例走。"}停用的人单独定的比例仍有效，用在还在 TA 名下、没固定提成的项目上。改了以后，他还没赢单的项目按新比例预估；已经赢单的实际提成不变。
      </div>
      {人们.length > 搜索门槛 && (
        <Input data-set-id="project.commission.find" allowClear placeholder="按名字找" aria-label="按名字找销售" style={{ maxWidth: 240, marginBottom: 12 }} value={找} onChange={(e) => set找(e.target.value)} />
      )}
      {人们.length === 0 ? (
        <div style={{ color: "var(--text-muted)" }}>组织里还没有销售。先在「组织架构」里把人设成销售或销售管理</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 12 }}>
          {显示.length === 0 && <div style={{ color: "var(--text-muted)" }}>没找到叫「{找.trim()}」的人</div>}
          {显示.map((u) => {
            const 线 = 三套?.[u.范围]; // 没给三套（财务栏）：不显示业务线的比例数字
            const v = 值(u.id);
            const 档 = 按底价(u.id) ? v.溢价分档 : null;
            const 坏 = 按底价(u.id) && !!比例[u.id]?.溢价分档坏 && 草稿[u.id]?.溢价比例 === undefined && !档;
            const 底价格 = (
              <RateInput data-set-id="project.commission.person_floor"
                aria-label={`${u.name} 底价提成比例`} className="pu-w120" disabled={!能改}
                placeholder={线 ? String(线.底价比例) : "跟业务线"} value={v.底价比例} 改={(x) => 改(u.id, "底价比例", x)}
              />
            );
            return (
              <div key={u.id}>
              <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", minWidth: 0 }}>
                <span className="rate-who">
                <span
                  title={u.name}
                  style={{ flex: "0 1 160px", minWidth: 0, maxWidth: 160, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {u.name}
                </span>
                {u.停用 && <Tag>已停用</Tag>}
                </span>
                {选口径 && (
                  <span className="pu-inline">
                    结算口径
                    <Select<结算口径> data-set-id="project.commission.person_basis" aria-label={`${u.name} 结算口径`} className="pu-w120" disabled={!能改}
                      value={v.口径} onChange={(x) => 改口径(u.id, x)} options={[{ value: "底价", label: `按${结算底价名}` }, { value: "结算金额", label: "按结算金额" }, ...(公式 || v.口径 === "公式" ? [{ value: "公式" as const, label: "按公式" }] : [])]} />
                  </span>
                )}
                {档 && <Tag color="blue">溢价分 {档.length} 档</Tag>}
                {按底价(u.id) && !档 && <span className="pu-inline">底价比例{底价格}</span>}
                {按底价(u.id) && !档 && <span className="pu-inline">
                  溢价比例
                  <RateInput data-set-id="project.commission.person_premium"
                    aria-label={`${u.name} 溢价提成比例`} className="pu-w120" disabled={!能改}
                    placeholder={坏 ? "要重新配" : 线 ? String(线.溢价比例) : "跟业务线"} value={v.溢价比例} 改={(x) => 改溢价(u.id, { 溢价比例: x, 溢价分档: null })}
                  />
                  {能改 && <Button data-set-id="project.commission.person_tier_on" type="link" size="small" aria-label={`${u.name} 按金额分档`}
                    onClick={() => { set碰过(false); 改溢价(u.id, { 溢价比例: null, 溢价分档: 比例[u.id]?.溢价分档 ?? [{ 起: 0, 比例: v.溢价比例 ?? 线?.溢价比例 ?? null }, { 起: 100000, 比例: null }] }); }}>按金额分档</Button>}
                </span>}
                {坏 && <span className="pu-err">溢价分档认不出来，提成先不算，请重新配</span>}
                {选口径 && 按金额(u.id) && (
                  <span className="pu-inline">
                    结算金额比例
                    <RateInput data-set-id="project.commission.person_amount"
                      aria-label={`${u.name} 结算金额提成比例`} className="pu-w120" disabled={!能改}
                      placeholder="待配比例" value={v.结算金额比例} 改={(x) => 改(u.id, "结算金额比例", x)}
                    />
                  </span>
                )}
                {按底价(u.id) && !档 && <span className="pu-muted">留空跟{u.范围}</span>}
                {按公式(u.id) && !(能改 && 公式) && <span className="pu-muted">公式只有{谁能配比例}看得到</span>}
                {u.停用 && <span className="pu-muted">{按金额(u.id) || 按公式(u.id) ? `口径换成「按${结算底价名}」、比例留空并保存后，按` : "清掉单独设置并保存后，按"}{u.范围}业务线的比例算，之后不能再单独设</span>}
              </div>
              {档 && <PerUserTiers 名={u.name} 档={档} 改={(x) => 改档(u.id, x)} 改回一个={() => 改溢价(u.id, { 溢价比例: 档[0].比例, 溢价分档: null })} 底价格={底价格} 底价说明={`留空跟${u.范围}`} 能改={能改} 碰了={() => set碰过(true)} />}
              {按公式(u.id) && 能改 && 公式 && (() => {
                const 库 = 公式.按人[u.id]?.公式;
                return <PerUserFormula 人={u.id} 名={u.name} 式={公式稿[u.id]?.式 ?? (库 && 库 !== "坏" ? 公式转草稿(库) : 空公式())} 改={(f) => 改公式(u.id, f)} 坏={库 === "坏"} 费用们={公式.费用们} 看不到={公式.看不到[u.id] ?? []}
                  可抄={人们.flatMap((x) => { const f = 公式.按人[x.id]?.公式; return x.id !== u.id && f && f !== "坏" ? [{ id: x.id, name: x.name, 公式: f }] : []; })}
                  模板比例={{ 底价: 比例[u.id]?.底价比例 ?? 线?.底价比例 ?? null, 溢价: 比例[u.id]?.溢价比例 ?? 线?.溢价比例 ?? null }}
                  改过={公式改过(u.id)} 撤销={() => 撤公式(u.id)} 忙={忙} 读={(f) => 读公式试算(u.id, f)} 存={(f) => 存公式(u.id, f)} />;
              })()}
              </div>
            );
          })}
        </div>
      )}
      {能改 && 有改动 && 问题 && <div className={`pu-prob${分档人.length && !碰过 ? "" : " is-err"}`}>{问题}</div>}
      {能改 && 人们.length > 0 && (
        <Space wrap>
          {有改动 && <Button data-set-id="project.act.projectsettingstab14" disabled={忙} onClick={() => set草稿((d) => Object.fromEntries(Object.entries(d).filter(([id]) => 按公式(id))))}>撤销改动</Button>}
          {分档人.length
            ? <WhyOff why={问题}><Button data-set-id="project.act.projectsettingstab14" type="primary" disabled={忙 || !!问题} onClick={() => set看影响({ 谁: 分档人.map((id) => 名.get(id)).join("、"), ...影响 })}>保存</Button></WhyOff>
            : <WhyOff why={!有改动 ? (人们.some((u) => 公式改过(u.id)) ? "公式在各人那块单独保存" : 没改话) : 问题} placement="topLeft"><SaveButton disabled={忙 || !有改动 || !!问题} 做={存一次}>保存</SaveButton></WhyOff>}
        </Space>
      )}
      <Modal
        open={!!看影响} title="保存前看一眼影响" onCancel={() => set看影响(null)}
        footer={<Space><Button data-set-id="project.act.projectsettingstab14" onClick={() => set看影响(null)}>取消</Button><WhyOff why={问题} placement="topRight"><SaveButton disabled={忙 || !!问题} 做={存一次} 成了={() => set看影响(null)}>确认保存</SaveButton></WhyOff></Space>}
      >
        <div className="pu-tier"><Tag color="orange">预估会变</Tag>{看影响?.谁} 名下还没固定的项目{项目数 ? `（${看影响?.没固定 ?? 0} 个）` : ""}</div>
        <div className="pu-tier"><Tag color="green">不变</Tag>已经固定的提成{项目数 ? `（${看影响?.已固定 ?? 0} 个）` : ""}</div>
        <div className="pu-muted">保存后操作记录会写下每个人改前、改后的整张档位表。</div>
      </Modal>
    </Card>
  );
}
