"use client";

/** 换公司带联系人（T-1335）的界面：按钮、带人状态、带上后的那一行。带人只在内存里，不进草稿；号码一改自动取消 */
import { useEffect, useRef, useState } from "react";
import { Button } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 查能换公司 } from "../change-company-actions";

export type 带的人 = { 原客户id: string; 原客户名: string; 姓名: string; 职位: string };
type 人格 = { name: string; position: string };

export function Change换公司按钮({ 原客户id, 原客户名, 号, 带 }: { 原客户id: string; 原客户名: string; 号: { 类型: string; 值: string }; 带: (人: 带的人) => void }) {
  const 视图中 = useViewAs();
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const 在 = useRef(false); // 等回话这阵卡收起了（换了号码）就不算
  useEffect(() => { 在.current = true; return () => { 在.current = false; }; }, []);
  if (视图中) return null;
  const 点 = async () => {
    set忙(true);
    set错("");
    try {
      const r = await 查能换公司(原客户id, 号);
      if (!在.current) return;
      if (!r.ok) return set错(r.error);
      带({ 原客户id, 原客户名, 姓名: r.联系人.name, 职位: r.联系人.position ?? "" });
    } catch (出错) {
      set错(动作出错话(出错, "没查成，请稍后再试"));
    } finally {
      set忙(false);
    }
  };
  return (
    <>
      <Button size="small" data-testid="change-company" loading={忙} onClick={() => void 点()}>TA 换公司了</Button>
      {错 && <span role="alert" className="cd-task-err">{错}</span>}
    </>
  );
}

/** 键 = 当前号码（类型 + 号）；写人 = 改稿里的联系人那一段 */
export function useMove换公司(键: string, 写人: (变: <T extends 人格>(人: T) => T) => void) {
  const [存, set存] = useState<(带的人 & { 键: string }) | null>(null);
  const 带人 = 存?.键 === 键 ? 存 : null;
  const [待清, set待清] = useState<带的人 | null>(null);
  // 号码换了：渲染时就撤掉带人，稿里带进来的那两格交给下面的 effect 清
  if (存 && !带人) { set存(null); set待清(存); }
  // 点按钮之前本人填的两格；只还原带进来、人没改过的
  const 原填 = useRef<人格>({ name: "", position: "" });
  const 清 = (带的: 带的人) => 写人((人) => ({ ...人, name: 人.name === 带的.姓名 ? 原填.current.name : 人.name, position: 人.position === 带的.职位 ? 原填.current.position : 人.position }));
  const 清口 = useRef(清);
  useEffect(() => { 清口.current = 清; });
  useEffect(() => { if (待清) 清口.current(待清); }, [待清]);
  const 撤 = () => {
    if (!存) return;
    set存(null);
    清(存);
  };
  return {
    带人,
    撤,
    带: (人: 带的人) => {
      set存({ ...人, 键 });
      写人((o) => {
        if (!存) 原填.current = { name: o.name, position: o.position };
        return { ...o, name: 人.姓名, position: 人.职位 };
      });
    },
    /** 提交时带的那一格；提交的号和带人时不是同一个就不带 */
    交: (交的键: string) => (存?.键 === 交的键 ? { 换公司: { 原客户id: 存.原客户id } } : {}),
  };
}

export function 带人条({ 人, 不带 }: { 人: 带的人; 不带: () => void }) {
  return (
    <div data-testid="change-company-bar" style={{ overflowWrap: "anywhere" }}>
      <span className="cr-hint">{人.姓名}{人.职位 ? `（${人.职位}）` : ""}跟着过来，原来那家「{人.原客户名}」留一条关联</span>
      <Button size="small" type="link" onClick={不带}>不带了</Button>
    </div>
  );
}
