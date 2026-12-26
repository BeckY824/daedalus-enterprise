"use client";
/**
 * 「你的接收线索是关着的」提前提示（T-0222 余项，E-1136 第 10 条）：新建客户 / 项目 / 线索的表单里，负责人会是自己、
 * 而本人接收关着时，一打开或一选自己就说清并给去设置的链接。提示不挡按钮：点了仍由服务端说原因；选别人当负责人就不显示。
 * 取数只在 layout 一处（自建会被拦），文案只在这里一处。
 */
import { RightOutlined } from "@/components/icons";
import { createContext, useContext } from "react";
import Link from "next/link";
import { SchemeBar } from "@/components/SchemeC";

type 值 = { 关着: boolean; 我: string; 话?: string | null };
const Ctx = createContext<值>({ 关着: false, 我: "" });
/** 话：被管理员暂停（手动暂停 / 禁止 / 回收满）时的整句（1215A-06），给了就用它、不给去设置的链接；没给 = 「接收新线索」关着（本人或管理员关的，原话 + 链接） */
export function ReceiveOffProvider({ 关着, 我, 话, children }: { 关着: boolean; 我: string; 话?: string | null; children: React.ReactNode }) {
  return <Ctx.Provider value={{ 关着, 我, 话 }}>{children}</Ctx.Provider>;
}

export const 提前拦话 = "你的接收线索是关着的，新建负责人是自己的客户 / 项目 / 线索会被拒。";

/** 该不该提示：本人接收关着、且负责人是自己（负责人空 = 默认记在自己名下的入口，传 自己默认 = true） */
export function 该提前拦(关着: boolean, 我: string, 负责人: string | null | undefined, 空即自己 = false): boolean {
  if (!关着 || !我) return false;
  return 负责人 ? 负责人 === 我 : 空即自己;
}

export default function ReceiveOffNotice({ 负责人, 空即自己 = false }: { 负责人: string | null | undefined; 空即自己?: boolean }) {
  const { 关着, 我, 话 } = useContext(Ctx);
  if (!该提前拦(关着, 我, 负责人, 空即自己)) return null;
  return (
    <div className="sc-bar-multi">
      {话
        ? <SchemeBar kind="warn" label="接收已暂停" role="alert" testid="receive-off-notice">{话}</SchemeBar>
        : <SchemeBar kind="warn" label="接收已关" role="alert" testid="receive-off-notice" actions={<Link className="sc-act" href="/settings?tab=profile">去打开接收 <RightOutlined aria-hidden /></Link>}>{提前拦话}</SchemeBar>}
    </div>
  );
}

/** 建档向导：负责人会是自己的那个人 id（接收关着时提前提示用）；null = 过渡建（自动 / 公海捞取）或看不出，不提示。分配方式 0 指定、3 暂不分配、4 个人自持 */
export function 向导提前拦负责人(a: { 企业: boolean; 带项目: boolean; 要选负责人: boolean; 分配方式?: number; 项目负责人?: string; 只建方式?: number; 客户负责人?: string; 我?: string }): string | null | undefined {
  if (!a.企业) return a.项目负责人 || a.我;
  if (a.带项目) return a.要选负责人 ? a.项目负责人 : a.分配方式 === undefined || a.分配方式 === 3 || a.分配方式 === 4 ? a.我 : null;
  return a.只建方式 === undefined || a.只建方式 === 0 ? a.客户负责人 || a.我 : a.只建方式 === 3 ? a.我 : null;
}
