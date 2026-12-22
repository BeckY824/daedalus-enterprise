"use client";

import { useState } from "react";
import { 只有谁能改话 } from "@/lib/project/commission-rate-words";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Card, Input, InputNumber, Select, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { 改按人提成比例 } from "@/app/(app)/projects/commission-actions";
import { 按人提成比例问题, type 三套提成比例, type 提成范围, type 按人提成比例, type 按人提成提交, type 结算口径 } from "@/lib/project/commission";
import { 存法 } from "./project-shared";
import { 结算底价名 } from "@/lib/project/settle-names";

/**
 * 提成比例 · 按人设置（10-28 用户「以销售个人为单位」）：给某个销售单独定底价、溢价比例，比业务线那一套优先；
 * 留空的那项跟他业务线的那一套。只交改了的人（别人同时在改别的人不会被冲掉）；每改一个人进操作记录。
 * 人多了有个按名字找的框；名字太长省略、悬停看全
 */
type 草稿单设 = Record<string, { 底价比例: number | null; 溢价比例: number | null; 口径: 结算口径; 结算金额比例: number | null }>;
const 搜索门槛 = 8;

export default function PerUserRatesCard({
  三套, 人们, 比例, 开关, 能改, 忙, 存,
}: {
  三套?: 三套提成比例; 人们: { id: string; name: string; 范围: 提成范围 }[]; 比例: 按人提成比例; 开关?: { 每人选: boolean; 隐底价: boolean };
  能改: boolean; 忙: boolean; 存: 存法;
}) {
  const 选口径 = !!开关?.每人选; // 每人选结算口径没开：卡片和从前一样，不摆口径
  const 隐底价 = !!开关?.隐底价; // 销售底价「关」：全员按结算金额，口径置灰，不摆底价 / 溢价
  const 原 = (id: string) => ({ 底价比例: 比例[id]?.底价比例 ?? null, 溢价比例: 比例[id]?.溢价比例 ?? null, 口径: (比例[id]?.口径 ?? "底价") as 结算口径, 结算金额比例: 比例[id]?.结算金额比例 ?? null });
  const [草稿, set草稿] = useState<草稿单设>(() => Object.fromEntries(人们.map((u) => [u.id, 原(u.id)])));
  const [找, set找] = useState("");
  const 值 = (id: string) => 草稿[id] ?? 原(id);
  const 改了的: 按人提成提交 = Object.fromEntries(
    人们.filter((u) => 值(u.id).底价比例 !== 原(u.id).底价比例 || 值(u.id).溢价比例 !== 原(u.id).溢价比例 || 值(u.id).口径 !== 原(u.id).口径 || 值(u.id).结算金额比例 !== 原(u.id).结算金额比例).map((u) => [u.id, 值(u.id)]),
  );
  const 名 = new Map(人们.map((u) => [u.id, u.name]));
  // 每人选没开：只交底价、溢价（和从前一样），库里存的口径、结算金额比例不被带 null 冲掉
  const 提交 = (x: 按人提成提交): 按人提成提交 => Object.fromEntries(Object.entries(x).map(([id, v]) => [id, 选口径 ? v : { 底价比例: v.底价比例, 溢价比例: v.溢价比例 }]));
  const 问题 = 按人提成比例问题(改了的, (id) => 名.get(id) ?? "有一个人");
  const 有改动 = Object.keys(改了的).length > 0;
  useDirtyMark("seg-per-user-rates", 有改动 ? 1 : 0);
  const 改 = (id: string, 哪个: "底价比例" | "溢价比例" | "结算金额比例", v: number | null) => set草稿((d) => ({ ...d, [id]: { ...值(id), [哪个]: v } }));
  const 改口径 = (id: string, v: 结算口径) => set草稿((d) => ({ ...d, [id]: { ...值(id), 口径: v } }));
  const 词 = 找.trim().toLowerCase();
  const 显示 = 词 ? 人们.filter((u) => u.name.toLowerCase().includes(词)) : 人们;
  const 单设数 = 人们.filter((u) => 比例[u.id]).length;
  const 按金额 = (id: string) => 隐底价 || 值(id).口径 === "结算金额";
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
                      value={隐底价 ? "结算金额" : v.口径} onChange={(x) => 改口径(u.id, x)} options={[{ value: "底价", label: `按${结算底价名}` }, { value: "结算金额", label: "按结算金额" }]} />
                  </span>
                )}
                {!按金额(u.id) && <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                  底价比例
                  <InputNumber<number> data-set-id="project.commission.person_floor"
                    aria-label={`${u.name} 底价提成比例`} min={0} max={100} precision={2} suffix="%" style={{ width: 120 }} disabled={!能改}
                    placeholder={线 ? String(线.底价比例) : "跟业务线"} value={v.底价比例} onChange={(x) => 改(u.id, "底价比例", x ?? null)}
                  />
                </span>}
                {!按金额(u.id) && <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                  溢价比例
                  <InputNumber<number> data-set-id="project.commission.person_premium"
                    aria-label={`${u.name} 溢价提成比例`} min={0} max={100} precision={2} suffix="%" style={{ width: 120 }} disabled={!能改}
                    placeholder={线 ? String(线.溢价比例) : "跟业务线"} value={v.溢价比例} onChange={(x) => 改(u.id, "溢价比例", x ?? null)}
                  />
                </span>}
                {选口径 && 按金额(u.id) && (
                  <span className="pu-inline">
                    结算金额比例
                    <InputNumber<number> data-set-id="project.commission.person_amount"
                      aria-label={`${u.name} 结算金额提成比例`} min={0} max={100} precision={2} suffix="%" className="pu-w120" disabled={!能改}
                      placeholder="待配比例" value={v.结算金额比例} onChange={(x) => 改(u.id, "结算金额比例", x ?? null)}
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
          <SaveButton disabled={忙 || !有改动 || !!问题} 做={() => 存(() => 改按人提成比例(提交(改了的)))}>保存</SaveButton>
          {有改动 && <Button data-set-id="project.act.projectsettingstab14" disabled={忙} onClick={() => set草稿(Object.fromEntries(人们.map((u) => [u.id, 原(u.id)])))}>撤销改动</Button>}
        </Space>
      )}
    </Card>
  );
}
