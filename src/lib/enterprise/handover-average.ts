/**
 * 离职交接「平均移交」（E-805，Even 12-03）：把一位离职成员名下的客户平均分给多位接手人。纯函数，浏览器（预览）和服务端（真发起）共用一份，两边分得一样。
 * 规则（总控定）：单位是客户（客户连同离职者负责的项目一起走，同「全部交给」）；每人分到的客户数最多差 1；
 * 先按客户级别从高到低排（S > A > B > C > 没填），再按接手人顺序轮流发，让每人拿到的高级别客户也均匀；同级保持传入的顺序（= 列表现在的顺序）
 */
import { 级别星数 } from "./level-stars";

export type 待分客户 = { id: string; 级别?: string | null };

/** 级别的高低权重：S=4 … C=1，没填 / 认不出 = 0 */
export function 级别权重(v: string | null | undefined): number {
  return v && Object.hasOwn(级别星数, v) ? 级别星数[v as keyof typeof 级别星数] : 0;
}

/** 轮流发：返回「接手人 id → 分到的客户 id（按发的顺序）」，接手人顺序照传入的；接手人为空返回空表 */
export function 平均分配(客户们: readonly 待分客户[], 接手们: readonly string[]): Map<string, string[]> {
  const 结果 = new Map<string, string[]>(接手们.map((id) => [id, []]));
  if (!接手们.length) return 结果;
  // Array.prototype.sort 稳定：同级保持传入顺序
  const 排 = [...客户们].sort((a, b) => 级别权重(b.级别) - 级别权重(a.级别));
  排.forEach((c, i) => 结果.get(接手们[i % 接手们.length])!.push(c.id));
  return 结果;
}
