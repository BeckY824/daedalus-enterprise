import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 成员选项 } from "@/lib/utils";
import { 读组织, type 组织 } from "@/lib/biz-core/org";
import { 组织范围of } from "@/lib/biz-core/visibility";
import { 兼看全部, 是系统管理员 } from "@/lib/biz-core/permissions";
import { 线对得上 } from "@/lib/biz-core/invalid-makeup";
import { 读看谁, 算看谁, 业务线参数, type 看谁参数, type 看谁选了, type 线键 } from "@/lib/biz-core/board-pick";

/**
 * 企业版复盘页（任务 / 卡点 / 沟通 / 数据四个页签）、首页指标卡按人看（P15，10-29 定稿；11-01 改成和项目列表同一条范围）。
 *
 * 数谁负责的项目 = 项目列表按负责人能看到的那一圈（lib/enterprise/visibility.ts 组织范围of，同一个函数，只认业务角色）：
 *   - 总管理、管理员、教练（含兼教练，E-821）：看全部人，默认「全部」
 *   - 别人：自己 + 实线下属整条链 + 虚线下属（按业务线筛过）；没有下属的最下级只有自己
 *   - 没设业务角色：谁都不数（不兜底）
 * 项目列表里另外两种「看得到」不算进复盘：公海里的项目（为了能领）、组员 / 市场只读看到的同事项目。
 * 复盘只按负责人数，取数那层按 ownerId in 谁 筛（公海里的各页签另外排除）。
 * 可多选（T-1765，board-pick.ts）：成员、团队、业务线合成一串负责人；看不到的剔掉，剔光就看他能看的全部。
 */

const 无人 = "__无";

/** 按这些负责人筛的 ownerId 条件：看板取数和阶段卡点进去的名单同一句 */
export const 负责人是 = (只看: string | readonly string[]) => (typeof 只看 === "string" ? 只看 : { in: [...只看] });

/**
 * 纯函数（测试直接用）：复盘按哪些负责人数。null = 全部人（总管理、管理员）；[] = 谁都不数（没设业务角色）。
 * 和项目列表用同一个 组织范围of（读 ?? 写），不另写一套
 */
export function 复盘负责人of(org: 组织, 我: string): string[] | null {
  const 范围 = 组织范围of(org, null, 我);
  if (!范围) return null;
  // 兼教练（E-821）：教练给的「看全部」也落在统计——和纯教练一样不限负责人（含停用账号名下的），写范围不变（组织范围of 的 写）
  if (兼看全部({ id: 我 }, org)) return null;
  return [...new Set(范围.读 ?? 范围.写)].filter((id) => id !== 无人);
}

/** 纯函数（测试直接用）：能不能选人、能不能看全部、能选看谁（id，含自己）。账号角色不看（11-01 只认业务角色） */
export function 看板范围of(org: 组织, _账号角色: string | null, 我: string): { 管理层: boolean; 全看: boolean; 可选: string[] } {
  const 人们 = 复盘负责人of(org, 我);
  if (!人们) return { 管理层: true, 全看: true, 可选: [...new Set([我, ...org.成员.keys()])] };
  return { 管理层: 人们.length > 1, 全看: false, 可选: 人们 };
}

export type 看板的人 = {
  /** 选了看哪一个人；undefined = 看「全部」（全部 = 谁） */
  只看?: string;
  /** 这次数哪些负责人的：选了人 = [只看]；全部 = 能选的这些人；[] = 谁都不数（没设业务角色）；undefined = 不限（总管理、管理员看全部） */
  谁?: readonly string[];
  /** 下拉里的人（同名带邮箱）；null = 不给选（业务员、能选的只有自己、不是企业版） */
  选项: { value: string; label: string }[] | null;
  /** 多选（T-1765）：作数的那几样；没选（= 全部）或不给选的人没有这一项 */
  选?: 看谁选了;
  /** 下拉里的团队（value = 上级 id）和业务线（value = 地址栏 line= 的词）；和 选项 一起给 */
  团队?: { value: string; label: string }[];
  业务线?: { value: 线键; label: string }[];
  /** 看得到所有人的（总管理、管理员，看板范围of 的 全看）：数据页的「导入批次」下拉只给他们（11-19） */
  全看?: boolean;
};

/** 复盘页、首页卡这一次按谁算。管理层默认看全部（10-29 定稿） */
export async function 看板的人(user: { id: string; role: string }, 要看?: string | 看谁参数 | null): Promise<看板的人> {
  const org = await 读组织();
  const { 管理层, 全看, 可选 } = 看板范围of(org, user.role, user.id);
  if (!可选.length) return { 谁: [], 选项: null };
  if (!管理层) return { 只看: user.id, 谁: [user.id], 选项: null };
  // 业务线按账号现查：停用同事也有线，组织表里只有在职的
  const 线行 = await prisma.entMember.findMany({ select: { userId: true, line: true } });
  const 线的人 = Object.fromEntries(Object.entries(业务线参数).map(([k, 名]) => [k, 线行.filter((m) => 线对得上(m.line, 名)).map((m) => m.userId)])) as Record<线键, string[]>;
  const 参 = 读看谁((typeof 要看 === "string" ? { ownerId: 要看 } : 要看) ?? {});
  // 可选圈只有在职成员：总管理按负责人表点停用同事进来，按账号查实有这人就认（T-1767）；教练、只读管理员照旧剔掉，查无此人的也剔掉
  const 圈外 = 是系统管理员(user, org) ? 参.人.filter((id) => !可选.includes(id)) : [];
  const 查实 = await 分段查(圈外, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true } }));
  const { 选, 合, 队长们 } = 算看谁(org, { 全看, 可选: [...可选, ...查实.map((u) => u.id)] }, 参, 线的人);
  const 只看 = 合.length === 1 ? 合[0] : undefined;
  const 谁 = 合.length ? 合 : 全看 ? undefined : 可选;
  const 带选 = 合.length ? { 选 } : {};
  if (可选.length <= 1) return { 只看, 谁, 选项: null, 全看, ...带选 };
  // 停用的人（留在停用前上级的链里，算在「全部」里数）不进下拉（审核 11-18 统计 P2-6）
  const users = await 分段查(可选, (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }));
  // 自己排第一个，管理层最常看的是自己和全部
  users.sort((a, b) => Number(b.id === user.id) - Number(a.id === user.id));
  const 选项 = 成员选项(users);
  const 团队 = 选项.filter((o) => 队长们.includes(o.value)).map((o) => ({ value: o.value, label: `${o.label}的团队` }));
  // 选中了停用同事（从按负责人表点进来）：把名字带上，框里写得出、能去掉；没选时仍不进下拉
  const 停用选中 = (选.人 ?? []).filter((id) => !users.some((u) => u.id === id));
  if (停用选中.length) {
    const 停 = await 分段查(停用选中, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, active: true }, orderBy: { name: "asc" } }));
    选项.push(...停.map((u) => ({ value: u.id, label: u.active ? u.name : `${u.name}（已停用）` })));
  }
  const 在圈 = new Set(可选);
  const 业务线 = (Object.keys(业务线参数) as 线键[]).filter((k) => 线的人[k].some((id) => 全看 || 在圈.has(id))).map((k) => ({ value: k, label: 业务线参数[k] }));
  return { 只看, 谁, 选项, 全看, 团队, 业务线, ...带选 };
}
