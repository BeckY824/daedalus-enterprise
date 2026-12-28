"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Typography } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import { beijingDay } from "@/lib/business-clock";
import { 月日话 } from "@/lib/enterprise/tenure";
import { 改入职日期Action, 就用恢复那天Action } from "../tenure-actions";
import type { Row } from "../MembersTab";
import type { 账号环境 } from "./MemberAccount";

/** 恢复成员确认框里的「入职日期」（T-1477）：默认今天，不早于上次离职日、不晚于今天（服务端再判一遍） */
export function RestoreDay({ 今天, 最早, 改 }: { 今天: string; 最早?: string; 改: (日: string) => void }) {
  const [日, set日] = useState(今天);
  return (
    <label className="tenure-restore">
      <span>入职日期</span>
      <Input data-set-id="org.member.hire_date" type="date" aria-label="入职日期" value={日} min={最早} max={今天} onChange={(e) => { set日(e.target.value); 改(e.target.value); }} />
    </label>
  );
}

/** 成员资料「入职日期」（T-1477）：系统管理员能改，别人只读。没下发（非企业版、停用的人）不摆 */
export default function MemberTenure({ editing, isAdmin, 就地 }: { editing: Row | null; isAdmin: boolean; 就地: 账号环境["就地"] }) {
  const router = useRouter();
  const 视图中 = useViewAs();
  const 原 = editing?.入职日期 ?? "";
  const 键 = `${editing?.id}|${原}`;
  const [填, set填] = useState({ 键, 日: 原 });
  const [忙, set忙] = useState(false);
  if (!editing || editing.入职日期 === undefined) return null;
  // 换了人、存好刷新后回到库里的值
  const 日 = 填.键 === 键 ? 填.日 : 原;
  const 能改 = isAdmin && !视图中;
  const 办 = async (做: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    set忙(true);
    try {
      const r = await 做();
      if (!r.ok) { 就地.error(r.error); return; }
      就地.success("入职日期已存");
      router.refresh();
    } catch {
      就地.error("没存上，请稍后重试");
    } finally {
      set忙(false);
    }
  };
  return (
    <div className="member-tenure" data-testid="member-tenure">
      <div className="member-tenure-row">
        <span>入职日期</span>
        {能改 && <Input data-set-id="org.member.hire_date" type="date" aria-label="入职日期" value={日} max={beijingDay(new Date())} onChange={(e) => set填({ 键, 日: e.target.value })} />}
        {!能改 && 原}
        {!日 && <Typography.Text type="secondary">没填（全部都算）</Typography.Text>}
        {能改 && 日 !== 原 && <Button data-set-id="org.member.hire_date" size="small" type="primary" loading={忙} onClick={() => void 办(() => 改入职日期Action(editing.id, 日 || null))}>存入职日期</Button>}
      </div>
      <Typography.Text type="secondary" className="member-tenure-note">这天以前建的线索，以后不再算到 TA 个人名下；没有离职过的人一般不用填</Typography.Text>
      {能改 && editing.恢复过日 && (
        <div className="member-tenure-back">
          {月日话(editing.恢复过日)}恢复过账号，要从那天算起吗
          <Button data-set-id="org.member.hire_date_restored" size="small" type="link" disabled={忙} onClick={() => void 办(() => 就用恢复那天Action(editing.id))}>就用这天</Button>
        </div>
      )}
    </div>
  );
}
