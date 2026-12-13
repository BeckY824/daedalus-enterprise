"use client";
/**
 * 「你的接收线索是关着的」提前提示（T-0222 余项，E-1136 第 10 条）：新建客户 / 项目 / 线索的表单里，负责人会是自己、
 * 而本人接收关着时，一打开或一选自己就说清并给去设置的链接。提示不挡按钮：点了仍由服务端说原因；选别人当负责人就不显示。
 * 取数只在 layout 一处（自建会被拦），文案只在这里一处。
 */
import { createContext, useContext } from "react";
import Link from "next/link";

type 值 = { 关着: boolean; 我: string };
const Ctx = createContext<值>({ 关着: false, 我: "" });
export function ReceiveOffProvider({ 关着, 我, children }: { 关着: boolean; 我: string; children: React.ReactNode }) {
  return <Ctx.Provider value={{ 关着, 我 }}>{children}</Ctx.Provider>;
}

export const 提前拦话 = "你的接收线索是关着的，新建负责人是自己的客户 / 项目 / 线索会被拒。";
export const 去设置链接 = "/settings?tab=profile";

/** 该不该提示：本人接收关着、且负责人是自己（负责人空 = 默认记在自己名下的入口，传 自己默认 = true） */
export function 该提前拦(关着: boolean, 我: string, 负责人: string | null | undefined, 空即自己 = false): boolean {
  if (!关着 || !我) return false;
  return 负责人 ? 负责人 === 我 : 空即自己;
}

export default function ReceiveOffNotice({ 负责人, 空即自己 = false, className }: { 负责人: string | null | undefined; 空即自己?: boolean; className?: string }) {
  const { 关着, 我 } = useContext(Ctx);
  if (!该提前拦(关着, 我, 负责人, 空即自己)) return null;
  return (
    <div role="alert" className={className ?? "receive-off-notice"} style={{ margin: "8px 0", padding: "8px 12px", borderRadius: 8, background: "var(--warn-bg, #fff7e6)", color: "var(--warn-fg, #ad6800)", fontSize: 13 }}>
      {提前拦话}
      <Link href={去设置链接} style={{ marginLeft: 6 }}>去打开接收 ›</Link>
    </div>
  );
}
