"use client";
/** 回款卡上的「收原来的 / 收新加的」：只有老单启用后又加了新的才出现（数据由服务端给） */
import { useViewAs } from "@/components/ViewAsContext";
import { useState, useTransition } from "react";
import { Button, Radio } from "antd";
import type { 归份卡数据 } from "@/packs/finance/lib/board/pay-part-db";
import type { 归哪份 } from "@/packs/finance/lib/board/money";
import { 改回款归属 } from "@/packs/finance/ui/projects/id/finance/pay-part-actions";

const 项 = [{ value: "原来的", label: "收原来的" }, { value: "新加的", label: "收新加的" }];

function 说明(x: 归份卡数据): string {
  if (x.欠原 && x.欠新) return "原来的和新加的都还没收齐，要选这笔收哪一样。";
  if (x.欠原) return "只有原来的还没收齐，默认收原来的。";
  if (x.欠新) return "只有新加的还没收齐，默认收新加的。";
  return "两样都收够了，默认收新加的。";
}

/** 登记框里选 */
export function PayPartPick({ 归份, 值, 改 }: { 归份: 归份卡数据; 值: 归哪份 | null; 改: (v: 归哪份) => void }) {
  return (
    <div>
      <Radio.Group aria-label="这笔收哪一样" options={项} value={值} onChange={(e) => 改(e.target.value as 归哪份)} />
      <div className="pay-short-hint">{说明(归份)}一笔钱两样都有的，分两笔记。</div>
    </div>
  );
}

/** 每一笔后面写收的哪一样；能改的给一个改的按钮 */
export function PayPartTag({ id, 归份 }: { id: string; 归份: 归份卡数据 }) {
  const 看 = useViewAs();
  const [忙, 开始] = useTransition();
  const [错, set错] = useState("");
  const 现 = 归份.归[id];
  if (!现) return null;
  const 另: 归哪份 = 现 === "原来的" ? "新加的" : "原来的";
  return (
    <span>
      收{现}
      {!看 && 归份.可改.includes(id) && (
        <Button type="link" size="small" loading={忙} onClick={() => 开始(async () => { const r = await 改回款归属(id, 另); set错(r.ok ? "" : r.error); })}>改成收{另}</Button>
      )}
      {错 && <span role="alert">{错}</span>}
    </span>
  );
}
