"use client";

import { useState } from "react";
import { 只有谁能改话 } from "@/lib/project/commission-rate-words";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Card, Input, Select, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { 改按人提成比例 } from "@/app/(app)/projects/commission-actions";
import { type 三套提成比例, type 提成范围, type 按人提成比例, type 按人提成提交, type 结算口径 } from "@/lib/project/commission";
import { 存法 } from "./project-shared";
import RateInput from "./RateInput";
import { 比例格问题, type 比例格 } from "@/lib/project/rate-input";
import { 结算底价名 } from "@/lib/project/settle-names";

/**
 * 提成比例 · 按人设置（10-28 用户「以销售个人为单位」）：给某个销售单独定底价、溢价比例，比业务线那一套优先；
 * 留空的那项跟他业务线的那一套。只交真改过的那几项（T-0745：别人同时在改别的人、或同一个人的别的项，都不会被冲掉）；每改一个人进操作记录。
 * 人多了有个按名字找的框；名字太长省略、悬停看全
 */
type 一人 = { 底价比例: 比例格; 溢价比例: 比例格; 口径: 结算口径; 结算金额比例: 比例格 };
/** 草稿只放改过的那几项；没改过的一直照库里的新值显示 */
type 草稿单设 = Record<string, Partial<一人>>;
const 叫法 = { 底价比例: "底价提成比例", 溢价比例: "溢价提成比例", 结算金额比例: "结算金额提成比例" } as const;
const 原值 = (比例: 按人提成比例, id: string): 一人 => ({ 底价比例: 比例[id]?.底价比例 ?? null, 溢价比例: 比例[id]?.溢价比例 ?? null, 口径: 比例[id]?.口径 ?? "底价", 结算金额比例: 比例[id]?.结算金额比例 ?? null });
/** 去掉和库里一样的项（存好了的、改回原样的） */
const 只留改过 = (草稿: 草稿单设, 比例: 按人提成比例): 草稿单设 => Object.fromEntries(Object.entries(草稿).flatMap(([id, x]): [string, Partial<一人>][] => {
  const 原 = 原值(比例, id);
  const 剩 = Object.entries(x).filter(([k, v]) => v !== 原[k as keyof 一人]);
  return 剩.length ? [[id, Object.fromEntries(剩) as Partial<一人>]] : [];
}));
/** 这个口径下摆不摆这一格；收起的格不校验、不提交（T-0749），切回来草稿还在 */
const 摆着 = (k: string, 按金额: boolean) => k === "口径" || (k === "结算金额比例") === 按金额;
const 搜索门槛 = 8;

export default function PerUserRatesCard({
  三套, 人们, 比例, 开关, 能改, 忙, 存,
}: {
  三套?: 三套提成比例; 人们: { id: string; name: string; 范围: 提成范围 }[]; 比例: 按人提成比例; 开关?: { 每人选: boolean; 隐底价: boolean };
  能改: boolean; 忙: boolean; 存: 存法;
}) {
  const 选口径 = !!开关?.每人选; // 每人选结算口径没开：卡片和从前一样，不摆口径
  const 隐底价 = !!开关?.隐底价; // 销售底价「关」：全员按结算金额，口径置灰，不摆底价 / 溢价
  const [草稿, set草稿] = useState<草稿单设>({});
  // 存完或别人存过，页面拿到新的比例：已经存进去的项从草稿里去掉，之后跟着库里走，不把旧值当成改动再交一遍
  const [上回, set上回] = useState(比例);
  if (上回 !== 比例) {
    set上回(比例);
    // 口径已经存进去的人，收起那几格的旧草稿一起丢掉，免得以后切回来又冒出来
    const 剩 = Object.entries(只留改过(草稿, 比例)).map(([id, x]): [string, Partial<一人>] => [id, x.口径 !== undefined ? x : Object.fromEntries(Object.entries(x).filter(([k]) => 摆着(k, 隐底价 || (选口径 && 比例[id]?.口径 === "结算金额"))))]);
    set草稿(Object.fromEntries(剩.filter(([, x]) => Object.keys(x).length)));
  }
  const [找, set找] = useState("");
  const 值 = (id: string): 一人 => ({ ...原值(比例, id), ...草稿[id] });
  const 按金额 = (id: string) => 隐底价 || (选口径 && 值(id).口径 === "结算金额"); // 每人选关着就按底价算，存过的口径不作数
  const 名 = new Map(人们.map((u) => [u.id, u.name]));
  // 每人选没开：只交底价、溢价（和从前一样），库里存的口径、结算金额比例不动
  const 改了的 = Object.fromEntries(Object.entries(草稿).filter(([id]) => 名.has(id)).flatMap(([id, x]): [string, Partial<一人>][] => {
    const 交: Partial<一人> = Object.fromEntries(Object.entries(x).filter(([k]) => 摆着(k, 按金额(id)) && (选口径 || k === "底价比例" || k === "溢价比例")));
    return Object.keys(交).length ? [[id, 交]] : [];
  }));
  const 问题 = Object.entries(改了的).flatMap(([id, x]) => (["底价比例", "溢价比例", "结算金额比例"] as const).map((k) => {
    const 错 = 比例格问题(x[k] ?? null, 叫法[k]);
    return 错 && `${名.get(id)}：${错}`;
  })).find(Boolean);
  const 有改动 = Object.keys(改了的).length > 0;
  useDirtyMark("seg-per-user-rates", 有改动 ? 1 : 0);
  const 改 = <K extends keyof 一人>(id: string, 哪个: K, v: 一人[K]) => set草稿((d) => 只留改过({ ...d, [id]: { ...d[id], [哪个]: v } }, 比例));
  const 词 = 找.trim().toLowerCase();
  const 显示 = 词 ? 人们.filter((u) => u.name.toLowerCase().includes(词)) : 人们;
  const 单设数 = 人们.filter((u) => 比例[u.id]).length;
  return (
    <Card
      title="提成比例 · 按人设置"
      extra={!能改 ? <span style={{ color: "var(--text-muted)" }}>{只有谁能改话}</span> : 单设数 > 0 && <span style={{ color: "var(--text-muted)" }}>已单设 {单设数} 人</span>}
    >
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        给某个销售单独定比例，{三套 ? "比上面按业务线的那一套优先；留空的那项跟他业务线的比例走（框里灰字就是现在用的）。" : "优先于业务线的比例；留空的那项跟他业务线的比例走。"}离职的人自动不算。改了以后，他还没赢单的项目按新比例预估；已经赢单的实际提成不变。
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
            return (
              <div key={u.id} style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", minWidth: 0 }}>
                <span
                  title={u.name}
                  style={{ flex: "0 1 160px", minWidth: 0, maxWidth: 160, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {u.name}
                </span>
                {选口径 && (
                  <span className="pu-inline">
                    结算口径
                    <Select<结算口径> data-set-id="project.commission.person_basis" aria-label={`${u.name} 结算口径`} className="pu-w120" disabled={!能改 || 隐底价}
                      value={隐底价 ? "结算金额" : v.口径} onChange={(x) => 改(u.id, "口径", x)} options={[{ value: "底价", label: `按${结算底价名}` }, { value: "结算金额", label: "按结算金额" }]} />
                  </span>
                )}
                {!按金额(u.id) && <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  底价比例
                  <RateInput data-set-id="project.commission.person_floor"
                    aria-label={`${u.name} 底价提成比例`} style={{ width: 120 }} disabled={!能改}
                    placeholder={线 ? String(线.底价比例) : "跟业务线"} value={v.底价比例} 改={(x) => 改(u.id, "底价比例", x)}
                  />
                </span>}
                {!按金额(u.id) && <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  溢价比例
                  <RateInput data-set-id="project.commission.person_premium"
                    aria-label={`${u.name} 溢价提成比例`} style={{ width: 120 }} disabled={!能改}
                    placeholder={线 ? String(线.溢价比例) : "跟业务线"} value={v.溢价比例} 改={(x) => 改(u.id, "溢价比例", x)}
                  />
                </span>}
                {选口径 && 按金额(u.id) && (
                  <span className="pu-inline">
                    结算金额比例
                    <RateInput data-set-id="project.commission.person_amount"
                      aria-label={`${u.name} 结算金额提成比例`} className="pu-w120" disabled={!能改}
                      placeholder="待配比例" value={v.结算金额比例} 改={(x) => 改(u.id, "结算金额比例", x)}
                    />
                  </span>
                )}
                {!按金额(u.id) && <span style={{ color: "var(--text-muted)", fontSize: 12 }}>留空跟{u.范围}</span>}
              </div>
            );
          })}
        </div>
      )}
      {能改 && 有改动 && 问题 && <div style={{ color: "var(--danger-text)", marginBottom: 8 }}>{问题}</div>}
      {能改 && 人们.length > 0 && (
        <Space wrap>
          <SaveButton disabled={忙 || !有改动 || !!问题} 做={() => 存(() => 改按人提成比例(改了的 as 按人提成提交))}>保存</SaveButton>
          {有改动 && <Button data-set-id="project.act.projectsettingstab14" disabled={忙} onClick={() => set草稿({})}>撤销改动</Button>}
        </Space>
      )}
    </Card>
  );
}
