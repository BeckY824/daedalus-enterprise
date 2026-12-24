import { 分组, 组名 } from "@/lib/plans-groups";

/**
 * 「项目下一步」分批下发（T-1071）：首次只给页面要摆的那些行的详情，加一份全部行的紧凑清单（顺序、分组、条数都在它上面算）；
 * 点「再看」缺的行再去取（plan-rows.ts）。页面和服务端都用，不碰库。
 */
export const 项目每批 = 100;

/** 一行的轻信息；时间是日历日（同 项目下一步.时间） */
export type 项目轻行 = { id: string; 时间: string; ownerId: string; 在公海: boolean };
/** 按列存：键 = id 用逗号连起来；人 = 负责人下标；海 = 客户在公海的行号 */
export type 项目轻 = { 键: string; 时: string[]; 人: number[]; 负责人: string[]; 海: number[] };

export function 压项目(行: readonly 项目轻行[]): 项目轻 {
  const 负责人 = [...new Set(行.map((r) => r.ownerId))];
  const 下标 = new Map(负责人.map((id, i) => [id, i]));
  return { 键: 行.map((r) => r.id).join(","), 时: 行.map((r) => r.时间), 人: 行.map((r) => 下标.get(r.ownerId)!), 负责人, 海: 行.flatMap((r, i) => (r.在公海 ? [i] : [])) };
}

/**
 * 页面一上来要摆的 id：两种看法（分组和筛法同 PlansView 的 项目组）各组前 100 行。
 * 显 = 抽屉开回时各组原来摆到第几条（键 = 范围:组名）。只看我的（抽屉）不带「全部成员」那份，除非原来展开过
 */
export function 挑头(行: readonly 项目轻行[], meId: string, { 只我的 = false, 显 = {} as Record<string, number> } = {}): Set<string> {
  const 出 = new Set<string>();
  const 展开过全部 = Object.keys(显).some((k) => k.startsWith("全部成员:"));
  for (const 范围 of ["我的", "全部成员"] as const) {
    if (范围 === "全部成员" && 只我的 && !展开过全部) continue;
    const 组 = 分组(范围 === "我的" ? 行.filter((r) => r.ownerId === meId && !r.在公海) : 行);
    for (const g of 组名) {
      const n = Number(显[`${范围}:${g}`]);
      for (const r of 组[g].slice(0, n > 项目每批 ? n : 项目每批)) 出.add(r.id);
    }
  }
  return 出;
}

/** 页面手里的整份：有详情的用详情，没有的占一行 待取；顺序照清单。没给清单 = 头就是整份 */
export function 合项目<T extends { id: string }>(头: T[], 轻?: 项目轻): (T | { key: string; id: string; 项目名: string; 下一步: null; 时间: string; ownerId: string; ownerName: string; 在公海: boolean; 待取: true })[] {
  if (!轻) return 头;
  const 有 = new Map(头.map((r) => [r.id, r]));
  const 海 = new Set(轻.海);
  return 轻.键.split(",").map((id, i) => 有.get(id) ?? { key: `project:${id}`, id, 项目名: "", 下一步: null, 时间: 轻.时[i], ownerId: 轻.负责人[轻.人[i]], ownerName: "", 在公海: 海.has(i), 待取: true as const });
}
