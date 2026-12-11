/**
 * 离职交接页顶上的「搜索 / 成员」筛选和按人分页（UI-12 2-二-4a）。纯函数，不碰库。
 * 搜索词（不分大小写、去首尾空格）对：离职成员名、他名下客户名、项目名、项目所属客户名，命中任一就留下这张卡（卡里的行不裁，整张卡照旧）。
 * 成员 = 只看某一位离职成员。每页最多 每页张数 张卡。
 */
import type { 离职待交接 } from "@/lib/enterprise/offboard-handover";

export const 每页张数 = 20;

export function 筛人们(人们: 离职待交接[], 词: string, 成员id: string | undefined): 离职待交接[] {
  const q = 词.trim().toLowerCase();
  return 人们.filter((p) => {
    if (成员id && p.id !== 成员id) return false;
    if (!q) return true;
    if (p.name.toLowerCase().includes(q)) return true;
    return p.客户.some((c) => c.name.toLowerCase().includes(q)) || p.项目.some((x) => x.name.toLowerCase().includes(q) || x.客户.toLowerCase().includes(q));
  });
}

/** 第几页（从 1 起；越界夹到有的页）：回这一页的卡和总页数 */
export function 分页(人们: 离职待交接[], 页: number): { 本页: 离职待交接[]; 页: number; 共: number } {
  const 共 = Math.max(1, Math.ceil(人们.length / 每页张数));
  const p = Math.min(Math.max(1, Math.floor(页) || 1), 共);
  return { 本页: 人们.slice((p - 1) * 每页张数, p * 每页张数), 页: p, 共 };
}
