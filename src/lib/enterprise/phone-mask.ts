/**
 * 号码出口的打码：企业版字段权限里电话设成「看不到」（藏）的角色，号码打码；其余原样返回。
 *
 * 页面、导出、AI 助手、MCP 出号码都过这一个出口。返回的是函数而不是布尔值，调用点就不必各写一遍三元表达式，
 * 也不会出现「这一页记得打码、那一页忘了」的漂移。
 *
 * 规则「字段权限」没开时 字段权限of 不读库、全是「改」，这里就原样返回。
 * 不走 cookie 的入口（MCP 令牌）必须传 userId：不传就按 cookie 认人，认不到 = 全能改 = 不打码。
 *
 * （原在 lib/shared-ws/current.ts，连同网页共享试用区那一半打码；企业版没有共享区，那一半随之去掉。）
 */
import { 字段权限of } from "./field-perm";
import { maskPhone } from "@/lib/utils";

/**
 * 记录：这条号码属于谁的记录，交给「教练叠加」的人判（12-03）：负责人在他自己别的角色看得到的范围里（自己、下属、虚线下属）= 照别的角色显示；
 * 其余（只因教练看得到的）照教练规则打码。没传记录（还没接上的出口）、不是叠加的人：不影响，照原来。
 * 注意 `list.map(号)` 会把下标当第二个参数传进来：只认 { 负责人 } 这种对象
 */
export type 号码记录 = { 负责人?: string | null };
export type 号码脱敏函数 = <T extends string | null>(p: T, 记录?: 号码记录) => T;

/** 教练叠加的人「别的角色看得到的负责人」判断；不是叠加的人 = null */
async function 叠加范围(userId?: string): Promise<((负责人: string | null | undefined) => boolean) | null> {
  const { 读组织 } = await import("./org");
  let id: string | null | undefined = userId;
  if (id === undefined) {
    try {
      id = (await (await import("@/lib/auth")).getCurrentUser())?.id ?? null;
    } catch {
      return null;
    }
  }
  if (!id) return null;
  const org = await 读组织();
  const { 是教练叠加 } = await import("./permissions");
  if (!是教练叠加({ id }, org)) return null;
  const { 组织范围of } = await import("./visibility");
  const 范围 = 组织范围of(org, null, id);
  if (!范围) return () => true;
  const 圈 = new Set(范围.读 ?? 范围.写);
  return (o) => !!o && 圈.has(o);
}

export async function 号码脱敏器(userId?: string): Promise<号码脱敏函数> {
  const 藏 = (await 字段权限of(userId))("电话") === "藏";
  const 叠 = 藏 ? null : await 叠加范围(userId);
  return <T extends string | null>(p: T, 记录?: 号码记录): T => {
    if (!p) return p;
    if (藏) return maskPhone(p) as T;
    if (叠 && !(记录 && typeof 记录 === "object" && 叠(记录.负责人))) return maskPhone(p) as T;
    return p;
  };
}
