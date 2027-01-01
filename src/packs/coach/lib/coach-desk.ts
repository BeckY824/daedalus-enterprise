/**
 * 主管工作台（二阶段 6.3）：谁看得到、「我带的人」是谁。纯函数，不碰库。
 *
 * 谁看得到页面（开关开着的前提下）：系统管理员、条线总管理、销售管理、销售教练（只读）、管理员 admin（只读）；销售、市场管理看不到。
 * 我带的人：
 *   - 系统管理员、没设业务线的教练 / 管理员：公司里全部能当负责人的人（不含自己）
 *   - 条线总管理、设了业务线的管理员：本线范围（条线范围of / 按线范围of 的人们）里的销售、销售管理
 *   - 销售管理（和别的有下属的人）：全部下级（org-core 全部下级，E-1228）= 实线下属逐级往下 + 经虚线到的人（虚线只读；含实线 / 虚线混着走的混合链，同 07 / 12 的看范围）
 * 带的人只算销售、销售管理（市场管理、总管理、项目组员不在内）。
 * 多种身份并存时取并集；来源按「直属 / 下级 / 虚线 / 本线 / 全公司」标一个，直属优先。
 */
import { 条线范围of, 按线范围of } from "@/lib/enterprise/line-viewer";
import { 教练范围人们 } from "@/lib/enterprise/coach-scope";
import { 全部下级, 直属上级of, type 组织 } from "@/lib/project-core/org-core";
import { 教练看全部, 能当负责人, 是销售角色, 是系统管理员, 只读角色, 有业务角色, type 谁 } from "@/lib/enterprise/permissions";

export type 带人来源 = "直属" | "下级" | "虚线" | "本线" | "全公司";

export function 能看教练台(me: 谁, org: 组织 | null): boolean {
  if (!org || !org.成员.has(me.id)) return false;
  return 是系统管理员(me, org) || !!条线范围of(org, me.id) || 有业务角色(me, org, "sales_mgr") || 只读角色(me, org) || 教练看全部(me, org);
}

/** 放宽 = true：不要求「销售类」（矩阵给「我打过、后来去掉销售」的人找范围用，只看他是不是仍在我的下级 / 本线 / 全公司范围里） */
export function 我带的人(me: 谁, org: 组织, 放宽 = false): { id: string; 来源: 带人来源 }[] {
  const 出 = new Map<string, 带人来源>();
  const 放 = (id: string, 来源: 带人来源) => {
    if (id !== me.id && (放宽 || (能当负责人(org, id) && 是销售角色(org, id))) && !出.has(id)) 出.set(id, 来源);
  };
  // 和 07 / 12 的「看」同一处判定（全部下级）：实线逐级往下 + 经虚线（含实线 / 虚线混着走的混合链）；实线优先标直属 / 下级
  const 下级 = 全部下级(org, me.id);
  for (const id of 下级.实线) 放(id, 直属上级of(org, id) === me.id ? "直属" : "下级");
  for (const id of 下级.经虚线) 放(id, "虚线");
  const 线 = 条线范围of(org, me.id) ?? 按线范围of(org, me.id);
  if (线) for (const id of 线.人们) 放(id, "本线");
  else if (是系统管理员(me, org) || 只读角色(me, org) || 教练看全部(me, org)) {
    // 设了「带哪些人」的教练（6.3 教练范围收窄）：能力矩阵 / 我带的人只留名单里的人，不再是全公司；兼销售管理等的，上面下级那几位照留（并集）
    const 带 = 教练范围人们(org, me.id);
    for (const id of 带 ?? org.成员.keys()) 放(id, "全公司");
  }
  return [...出].map(([id, 来源]) => ({ id, 来源 }));
}
