"use client";
/** 手填原因后面那一小条类别（T-1041）：看得到类别，能改的人多一个下拉；「重复线索」待确认时多一个确认键。数据由服务端 读类别现状 给 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Select } from "antd";
import { 改原因类别, 确认重复线索 } from "@/app/(app)/reason-class-actions";
import type { 类别现状 } from "@/lib/enterprise/reason-class-edit";

const 状态话: Record<string, string> = { 待归纳: "归类中", 归不出: "没归出来", 待确认: "可能是重复线索，待上级确认" };

export default function ReasonClass({ 现状, 锚 }: { 现状: 类别现状; /** 给了 = 页内锚点：地址带 #锚 进来滚到这一条 */ 锚?: string }) {
  const 条 = useRef<HTMLDivElement>(null);
  useEffect(() => { if (锚 && window.location.hash === `#${锚}`) 条.current?.scrollIntoView({ block: "center" }); }, [锚]);
  const router = useRouter();
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const { 来源, sourceId, hash, 状态, 类别, 能改, 名单 } = 现状;
  const 入 = { 来源, sourceId, hash };
  async function 做(fn: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    set忙(true);
    set错("");
    try {
      const r = await fn();
      if (r.ok) router.refresh();
      else set错(r.error);
    } catch {
      set错("没改成，请再试一次");
    } finally {
      set忙(false);
    }
  }
  return (
    <div className="reason-class" id={锚} ref={条}>
      <span>类别：{类别 ?? 状态话[状态] ?? 状态}</span>
      {能改 && 状态 === "待确认" && <Button size="small" disabled={忙} onClick={() => 做(() => 确认重复线索(入))}>确认是重复线索</Button>}
      {能改 && (
        <Select
          size="small"
          aria-label="改类别"
          placeholder="改类别"
          className="reason-class-pick"
          disabled={忙}
          value={null}
          options={名单.filter((x) => x !== 类别).map((x) => ({ value: x, label: x }))}
          onChange={(v: string | null) => { if (v) void 做(() => 改原因类别(入, v)); }}
        />
      )}
      {错 && <span role="alert" className="reason-class-err">{错}</span>}
    </div>
  );
}
