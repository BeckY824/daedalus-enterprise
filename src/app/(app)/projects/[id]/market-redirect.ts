import { 单名打过码 } from "@/lib/enterprise/name-mask";

/** 名字带号码、看的人要打码：地址栏里只用号码以外最长的那一段搜（原名的子串，照样搜得到那一行） */
export async function 市场转向地址(me: { id: string }, p: { id: string; name: string }): Promise<string> {
  const 显 = await 单名打过码(p.name, p.id, me.id);
  const q = 显 === p.name ? p.name : 显.split(/[\d\s+\-()（）]*\*{4}[\d\s+\-()（）]*/).map((x) => x.trim()).sort((a, b) => b.length - a.length)[0];
  return `/customers?${q ? `q=${encodeURIComponent(q)}&` : ""}hl=${encodeURIComponent(p.id)}`;
}
