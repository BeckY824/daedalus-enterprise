/**
 * 列设置里一列叫什么（纯函数，不 import 业务代码）。
 * 急修：渠道页「列」菜单里大半列显示成「[object Object]」——title 是 <Tooltip>…</Tooltip> 这类 JSX 的列，
 * 菜单原来直接 String(c.title)。现在：优先用显式的 列名；title 是字符串就用它；是 JSX 就从 children 里取出文字
 * （不取 Tooltip 的 title 属性，那是说明不是列名）；都取不到退回列的 key；key 也不是文字就退到「未命名列」。
 * 任何情况下都不会返回「[object Object]」或空串。
 */
import { Children, isValidElement, type ReactNode } from "react";

export function 取文字(n: ReactNode): string {
  if (n == null || typeof n === "boolean") return "";
  if (typeof n === "string") return n;
  if (typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(取文字).join("");
  if (isValidElement(n)) {
    const kids = (n.props as { children?: ReactNode }).children;
    return kids == null ? "" : Children.toArray(kids).map(取文字).join("");
  }
  return "";
}

export function 列显示名(c: { 列名?: string; title?: unknown; key?: unknown; dataIndex?: unknown }): string {
  const 候选 = [c.列名, typeof c.title === "string" ? c.title : 取文字(c.title as ReactNode), typeof c.key === "string" ? c.key : "", typeof c.dataIndex === "string" ? c.dataIndex : ""];
  for (const s of 候选) {
    const t = (s ?? "").replace(/\s+/g, " ").trim();
    if (t && !t.includes("[object Object]")) return t;
  }
  return "未命名列";
}
