"use client";

import { useState } from "react";
import { Button, Input, Select } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import type { 草稿入 } from "@/packs/coach/lib/playbook-db";

export type 表值 = { 层: 草稿入["层"]; 标题: string; 业务线: 草稿入["业务线"]; 信号: string; 怎么判断: string; 怎么说: string; 不许说: string };
const 长格 = [["信号", "什么情况用"], ["怎么判断", "怎么判断"], ["怎么说", "怎么说"], ["不许说", "不许说"]] as const;
type 格 = "标题" | (typeof 长格)[number][0];
const 格名: Record<格, string> = { 标题: "标题", 信号: "什么情况用", 怎么判断: "怎么判断", 怎么说: "怎么说", 不许说: "不许说" };

/** 打法的写和改。锁 = 生效过的条目，标题、业务线、什么情况用改不了（改了会不经审就上线） */
export default function PlaybookForm({ 草稿键, 起始, 锁, 可选层, 存, on改过 }: {
  草稿键: string;
  起始: 表值;
  锁: boolean;
  可选层: 表值["层"][];
  /** 回错话；null = 存好了 */
  存: (值: 表值) => Promise<string | null>;
  on改过: (改过: boolean) => void;
}) {
  const [值, 设值] = useState(起始);
  const [错, 设错] = useState<Partial<Record<格 | "总", string>>>({});
  const [忙, 设忙] = useState(false);
  const 改 = (v: Partial<表值>) => {
    const 新 = { ...值, ...v };
    设值(新);
    设错({});
    on改过((Object.keys(新) as (keyof 表值)[]).some((k) => 新[k] !== 起始[k]));
  };
  const 稿 = useFormDraft({ 键: 草稿键, 值, 起始, 带回: (v) => { 设值((旧) => ({ ...旧, ...v })); on改过(true); }, on清空: () => on改过(false) });
  const 锁住 = (k: 格) => 锁 && (k === "标题" || k === "信号");
  const 交 = async () => {
    const 缺 = (Object.keys(格名) as 格[]).filter((k) => !锁住(k) && !值[k].trim());
    if (缺.length) return 设错(Object.fromEntries(缺.map((k) => [k, `请填${格名[k]}`])));
    设忙(true);
    try {
      const 话 = await 存(值);
      if (话 === null) return 稿.存好了();
      // 服务端的话里点了哪一格，就写在那一格下面
      const 中 = (Object.keys(格名) as 格[]).find((k) => 话.includes(`「${格名[k]}」`));
      设错({ [中 ?? "总"]: 话 });
    } finally {
      设忙(false);
    }
  };
  const 错话 = (k: 格 | "总") => 错[k] && <div className="pb-err" role="alert" data-testid={`pb-err-${k}`}>{错[k]}</div>;
  return (
    <div data-testid="pb-form">
      {稿.提示}
      {锁 && <p className="pb-meta">已生效的打法不能改标题、业务线和什么情况用；要改请另建一条。</p>}
      {可选层.length > 1 && <div className="pb-field"><b>哪一层</b><Select aria-label="哪一层" value={值.层} onChange={(层) => 改({ 层 })} options={可选层.map((v) => ({ value: v, label: v === "行业" ? "行业打法" : "我的打法" }))} /></div>}
      <label className="pb-field"><b>标题</b><Input aria-label="标题" maxLength={100} disabled={锁} status={错.标题 && "error"} value={值.标题} onChange={(e) => 改({ 标题: e.target.value })} />{错话("标题")}</label>
      <div className="pb-field"><b>业务线</b><Select aria-label="业务线" disabled={锁} value={值.业务线 ?? ""} onChange={(v) => 改({ 业务线: v === "内贸" || v === "外贸" ? v : null })} options={[{ value: "", label: "不分" }, { value: "内贸", label: "内贸" }, { value: "外贸", label: "外贸" }]} /></div>
      {长格.map(([k, 名]) => (
        <label className="pb-field" key={k}><b>{名}</b><Input.TextArea aria-label={名} autoSize={{ minRows: 2, maxRows: 10 }} maxLength={2000} disabled={锁住(k)} status={错[k] && "error"} value={值[k]} onChange={(e) => 改({ [k]: e.target.value })} />{错话(k)}</label>
      ))}
      {错话("总")}
      <div className="pb-acts"><Button type="primary" loading={忙} onClick={() => void 交()}>存草稿</Button></div>
    </div>
  );
}
