"use client";

import { useRef, useState } from "react";
import { App, Button, Modal, Select } from "antd";
import { SwapOutlined } from "@/components/icons";
import { useRouter } from "next/navigation";
import { 带暂停, 成员选项, type 可选成员 } from "@/lib/utils";
import { 手工退回放灰 } from "@/lib/enterprise/designate-options";
import { 批量转让项目, 取批量接手置灰 } from "./bulk-transfer-actions";
import { useCrossLine } from "../customers/useCrossLine";
import { 跨线预看 } from "../customers/cross-line-preview";

/** 项目列表勾选后的「转让」（T-1760，只转勾的项目）。和单个项目转让一样点确认就生效。勾里一个都转不了就不摆 */
export function useBulkTransfer(users: 可选成员[]) {
  const router = useRouter();
  const { message } = App.useApp();
  const [开着, set开着] = useState<{ ids: string[]; 看到的: Record<string, string | null>; 清空: () => void } | null>(null);
  // 勾选跨页保留，选中行只有本页的：每页见到的负责人都记下，点「转让」时按勾的取
  const [见过] = useState(() => new Map<string, string | null>());
  const [灰, set灰] = useState<Partial<Awaited<ReturnType<typeof 取批量接手置灰>>>>({});
  const 第几次 = useRef(0); // 先发的那次晚回来不盖后一次
  const [给谁, set给谁] = useState<string | null>(null);
  const [错, set错] = useState("");
  const [忙, set忙] = useState(false);
  // T-1752：勾里跨业务线的在同一个框里逐项确认。随转那一格借来放勾的项目 id
  const 跨 = useCrossLine({ 开: !!开着, 预看: (人, 选) => 跨线预看(人, { 项目: 选.随转, 批量: true }), 接手人: 给谁 ?? undefined, 客户: [], 随转: 开着?.ids ?? [], 忙 });
  async function 确认() {
    if (!开着 || !给谁) return;
    set忙(true);
    set错("");
    const r = await 批量转让项目(开着.ids, 给谁, 开着.看到的, ...(跨.确认.length ? [跨.确认] as const : [])).catch(() => ({ ok: false as const, error: "没转成，请重试" }));
    set忙(false);
    if (!r.ok) return set错(r.error);
    const 没 = r.没成.reduce((n, x) => n + x.个数, 0);
    const 原因们 = r.没成.map((x) => `${x.个数} 个：${x.原因}`).join("；");
    // 一个都没动：原因写在框里、框不关
    // 也刷新列表：关掉重开带的是现在的负责人
    if (!r.转了) { router.refresh(); return set错(原因们); }
    开着.清空();
    set开着(null);
    router.refresh();
    void message.info([`已转让 ${r.转了} 个`, 没 ? `跳过 ${没} 个（${原因们}）` : ""].filter(Boolean).join("；"), 6);
  }
  const 框 = (
    <Modal open={!!开着} title={`把 ${开着?.ids.length ?? 0} 个项目转让给同事`} okText="确认转让" cancelText="取消" destroyOnHidden
      okButtonProps={{ disabled: !给谁 || !!跨.缺话, loading: 忙 }} onCancel={() => set开着(null)} onOk={() => void 确认()}>
      <p>只转勾的这几个项目，客户和别的项目不动</p>
      <Select aria-label="转给谁" showSearch optionFilterProp="label" placeholder="选一位接手人" className="pj-bulk-to" value={给谁} onChange={(v: string) => { set给谁(v); set错(""); }} options={成员选项(带暂停(users, 手工退回放灰(灰.暂停话们, 灰.待退回异议人, 开着?.ids ?? [])))} />
      {跨.块}
      {错 ? <p role="alert" className="csq-err">{错}</p> : null}
    </Modal>
  );
  return {
    框,
    钮(ids: string[], 清空: () => void, 选中行: { id: string; ownerId: string | null; 能批量转?: true }[]) {
      for (const r of 选中行) 见过.set(r.id, r.ownerId);
      // 别页勾的看不到能不能转，服务端逐个判
      const 能转数 = ids.length - 选中行.filter((r) => !r.能批量转).length;
      return 能转数 ? <Button size="small" icon={<SwapOutlined />} onClick={() => { set给谁(null); set错(""); set开着({ ids, 看到的: Object.fromEntries(ids.flatMap((id) => (见过.has(id) ? [[id, 见过.get(id) ?? null]] : []))), 清空 }); set灰({}); const 次 = ++第几次.current; void 取批量接手置灰(ids).then((x) => { if (次 === 第几次.current) set灰(x); }, () => {}); }}>转让</Button> : null;
    },
  };
}
