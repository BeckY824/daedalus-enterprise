/**
 * 复盘页「看谁」多选（T-1765）：成员、团队、业务线都换算成「哪些人」，再走原来按负责人筛的那条路。
 * 地址栏只放 id，逗号分开：ownerId= 成员（老链接单个照用）｜team= 团队的上级｜line= 业务线（dom 内贸 / intl 外贸）。
 * 业务线 = 同事自己所在的业务线（EntMember.line），不是项目标签；团队 = 这位上级 + 全部下级（实线加经虚线到得了的）。
 * 没设业务线（两边都做）的人内贸、外贸都算。多样 = 并集。
 */
import { 全部下级, type 组织 } from "@/lib/project-core/org-core";

export const 业务线参数 = { dom: "内贸", intl: "外贸" } as const;
export type 线键 = keyof typeof 业务线参数;
export type 看谁参数 = { ownerId?: string; team?: string; line?: string };
export type 看谁选了 = { 人: string[]; 队: string[]; 线: 线键[] };

const 拆 = (s: unknown) => (typeof s === "string" ? [...new Set(s.split(",").filter(Boolean))] : []);

export function 读看谁(sp: 看谁参数): 看谁选了 {
  return { 人: 拆(sp.ownerId), 队: 拆(sp.team), 线: 拆(sp.line).filter((x): x is 线键 => Object.hasOwn(业务线参数, x)) };
}

/**
 * 纯函数。全看 = 看得到所有人（含停用）；否则只认 可选。线的人 = 各业务线上的账号 id（含停用的）。
 * 返回：选了里面还作数的（看不到的剔掉）、合起来是哪些人（空 = 当「全部」）、团队下拉里能出现的上级。
 */
export function 算看谁(org: 组织, { 全看, 可选 }: { 全看: boolean; 可选: readonly string[] }, 选: 看谁选了, 线的人: Partial<Record<线键, readonly string[]>>) {
  const 圈 = new Set(可选);
  const 可见 = (id: string) => 全看 || 圈.has(id);
  const 下级 = (长: string) => {
    const { 实线, 经虚线 } = 全部下级(org, 长);
    return [...实线, ...经虚线];
  };
  const 队长们 = 可选.filter((id) => org.成员.has(id) && 下级(id).some((x) => 圈.has(x)));
  const 队里 = (长: string) => {
    const 在职: ReadonlySet<string> = new Set([长, ...下级(长)]);
    const 们 = new Set(在职);
    // 停用的人只认直接上级在职且在队里的（同「全部」的算法）；拿定好的在职名单判，结果不随读出先后变
    for (const [离职, 上] of org.离职上级 ?? []) if (在职.has(上)) 们.add(离职);
    return [...们].filter(可见);
  };
  const 人 = 选.人.filter((id) => 圈.has(id));
  const 队 = 选.队.filter((id) => 队长们.includes(id));
  const 线 = 选.线.filter((k) => (线的人[k] ?? []).some(可见));
  const 合 = [...new Set([...人, ...队.flatMap(队里), ...线.flatMap((k) => (线的人[k] ?? []).filter(可见))])];
  return { 选: { 人, 队, 线 }, 合, 队长们 };
}

/** 多选带到复盘页别处的地址串（看的人看得到的那几样）；合起来不到两位 = undefined，链接照旧 */
export function 多位串(选: 看谁选了 | undefined, 只看: string | undefined): string | undefined {
  if (!选 || 只看) return undefined;
  const q = new URLSearchParams();
  if (选.人.length) q.set("ownerId", 选.人.join(","));
  if (选.队.length) q.set("team", 选.队.join(","));
  if (选.线.length) q.set("line", 选.线.join(","));
  return q.toString() || undefined;
}
