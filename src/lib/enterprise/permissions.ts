/**
 * 企业版权限：只认业务角色（2026-11-01 用户定），规则按《CRM权限方案终版 V3.5.1》+《权限表反馈》（11-03）。
 *
 *   「账号只保持姓名，角色才是他们的实际权限。」「兜底不留，没设业务角色就没权限。」
 *
 * 不看账号角色（User.role），只看 EntMember.bizRole（可多选，org-core.ts 角色们）。页面、接口都调这里，别各自再写一遍角色判断。
 *
 * 四权（看 / 编 / 转 / 删）：
 *   - 系统管理员（director，没设业务线或带「系统管理员」标记，P-判定-06）：全部；软删、真删、回收站；切换视角、后台设置、导入导出、成员管理只给他。
 *     带标记又设了业务线的两个身份并存：全局权限照系统管理员，同时也是那条线的条线总管理（不被线收窄）
 *   - 条线总管理（director 又设了业务线）：看本线人员名下全部；条线内别人负责的只看，本人负责的能编（X-07）；条线内能转让；不能删（line-viewer.ts 条线范围of），
 *     兼了销管 / 销售 / 渠运的按那一角色删自己负责的（11-18 第 11 题）
 *   - 销管（sales_mgr）：看实线下属整条链 + 自己 + 公海；只编辑自己负责的；转让直属一级（同业务线）；自己负责的能软删
 *   - 销售（sales）：自己 + 公海；编辑、转让、软删自己负责的
 *   - 市管（marketing_mgr）：看本人 + 直属下级创建的项目（线索，不管什么状态，11-05 客户定）+ 直属市场成员相关的 + 公海；不编辑；转让直属一级；不删。
 *     能当负责人、交接接收人（11-05 客户：「市场管理是可以当负责人的」），名下的能转出
 *   - 项目组员（project_ops）：看加入的项目；被指定为负责人才能编辑；不转、不删
 *   - 渠运（channel_ops）：本人负责的能看、编、软删，成熟后转出给销售；自己创建的客户一直看得到（market.ts）；不领公海（经号码查重可领，自动分给销售）
 *   - 设了「只看某人」的（org.只看某人，V3.5.1 市管特例）：业务数据只看 那个人 = 创建人或负责人 的，公海照常；不当负责人、不编、不转、不删
 *   - 管理员只读（admin、不兼 director）：看全部（设了业务线只看这条线，line-viewer.ts）；什么都不能改，服务端统一拦在 team-scope
 *     兼销售 / 销售管理的（兼管理员，P-角色-02，E-789 三）：看全部不变，写、当负责人、领公海按所兼角色（自己负责的能编）；仍进不了后台设置、不导入导出；不兼总管理
 *   - 销售教练（coach、不兼 director，11-17）：同管理员只读那套（看全部、写全拦、不当负责人、不领不建）；
 *     设了业务线也照样看全部、不按线只看本线（总表《权限落地规划-V3.5.1》第 38 行「一、角色」销售教练：「第一版不按业务线、只看全部」；
 *     第 285 行 P-教练-01：「第一版不按业务线，设了业务线也看全部」，取代方案页 Q10 早期「能按线设」的建议，用户 11-17 定）——
 *     按线只看这条线只认管理员（line-viewer.ts 按线的线 只认 admin，visibility.ts 只读那一支）；
 *     另能发起教练主题（单独的表，判定在 coach-topic.ts），电话对他藏（field-perm.ts 教练固定字段）
 *   - 没设角色 / 停用：只看公海
 * 转让白名单（四选一）：负责人本人、实线直属上级（只一级）、条线总管理（条线内）、系统管理员。领公海：销售、销管、条线总管理、系统管理员（市管、渠运仅经号码查重可领，自动分给销售）。回收站：系统管理员 + 回收站副手（org.回收站副手）。
 *
 * 不是企业版（这个仓库已不部署）按老规矩（账号角色）走，见 老；企业版里 org 传 null 一律拒。org 用 org.ts 的 权限组织() 读。
 */
import { 创建人算市场成员 } from "./creator-market";
import { 教练范围人们, 教练名单内项目 } from "./coach-scope";
import { 销售角色们, 是只读角色们, 是兼教练们, 是兼管理员们, type 业务角色, type 业务线 } from "@/lib/sync/dept-policy";
import { 项目业务线 } from "./assign-line";
import { 本线放开看得到 } from "./await-assign-open";
import { 按线的线, 按线范围of, 条线范围of, 本线的项目 } from "./line-viewer";
import { 实线下属, 虚线下属, 全部下级, 是系统管理员of, 能新建的业务角色, type 组织 } from "./org-core";
import { 企业版 } from "./switch";
import { 停用下属的项目原上级可看, 是停用直属上级, 离职交接走了 } from "./offboard-scope"; // 停用下属名下的：原上级只读可见，与数据层同一写集合
import { 新功能开着 } from "@/lib/new-feature-gate";
import { 查动作放行, 策略表开关, type 动作能力名 } from "./policy-table";
import { 找条线总管理 } from "./tri-state-people";

export type 谁 = { id: string; role?: string | null };
/** 判权限用到的项目字段。已加入 = 点了同意（inviteStatus = JOINED）的组员 userId */
export type 权限项目 = { /** 教练范围按「结束时的负责人」认已结项目要它（coach-scope.ts 教练名单内项目）；没带 = 按现在的负责人 */ id?: string; ownerId: string; creatorId?: string | null; pooledAt?: Date | null; bizLine?: string | null; 已加入?: readonly string[];
  /** 待分配本线放开（P-转-42）要的几格；没带 = 不按这条放开 */
  phase?: string | null; result?: string | null; awaitAssignAt?: Date | null; scheduledAssignAt?: Date | null; deletedAt?: Date | null;
  /** 离职交接从谁名下转走过这个项目（转让痕 fromOwnerId）：停用下级建的项目交接走了就不放行（T-0565 ②）。只有「我是停用创建人的直属上级」才需要，详情页 / 费用判定用 market-view-db 读离职交接自 懒取（不进 权限项目选：每个取项目的句子多一次转让痕查询，客户详情条数上限挡着）；没带 = 判看不到（漏带只会多挡、不会多放；见 能看项目原路径 停用直属上级那一行），列表 / 按编号读另有数据层的挡（offboard-creator.ts 条件，交接走的不在条件里） */
  离职交接自?: readonly string[] };

/**
 * 判 能看项目（等四权）要从库里取的全部项目列（组员另带）。凡是查出项目再交给 能看项目 的地方都用这份（或 权限项目选），
 * 别各写一份：P-转-42 加了待分配本线放开的几格后，有几处 select 没带，判断恒为假（首页、列表有，点进去找不到）。
 * 只是 Prisma select 用的纯数据（这个文件客户端组件也 import）
 */
export const 权限项目列 = {
  ownerId: true, creatorId: true, pooledAt: true, bizLine: true,
  phase: true, result: true, awaitAssignAt: true, scheduledAssignAt: true, deletedAt: true,
} as const;
/** 权限项目列 + 点了同意的组员（交给 能看项目 前用 带已加入 转成 已加入） */
export const 权限项目选 = { ...权限项目列, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } as const;
/** 按 权限项目选 查回来的行 → 交给 能看项目 的 权限项目（members → 已加入） */
export const 带已加入 = <T extends { members: readonly { userId: string }[] }>(r: T): T & { 已加入: string[] } => ({ ...r, 已加入: r.members.map((m) => m.userId) });

/** 负责人规则能编辑的角色：销售、销管、渠运，项目组员被指定为负责人时也能（V3.5.1） */
const 可编辑角色: readonly 业务角色[] = ["sales", "sales_mgr", "channel_ops", "project_ops"];
/** 能转出、软删自己名下的：销售、销管、渠运（项目组员不能） */
// 只供 permissions-delete.ts 用，别处别引
export const 负责人角色: readonly 业务角色[] = ["sales", "sales_mgr", "channel_ops"];
/** 「市场」：自己创建的项目只能看 */
const 市场角色: readonly 业务角色[] = ["marketing_mgr", "channel_ops"];
/** 能分配线索（A7） */
const 分线索角色: readonly 业务角色[] = ["director", "sales_mgr", "marketing_mgr"];
/** 领公海（V3.5.1）：销售、销管、条线总管理、系统管理员 */
const 领公海角色: readonly 业务角色[] = ["sales", "sales_mgr", "director"];

const 角色们 = (org: 组织, id: string): readonly 业务角色[] => org.成员.get(id)?.角色们 ?? [];
// 只供 permissions-delete.ts 用，别处别引
export const 有 = (org: 组织, id: string, 们: readonly 业务角色[]) => 角色们(org, id).some((r) => 们.includes(r));
/** 销售：销售、销售管理（市场分给销售算转客户时认这两个，只看业务角色） */
const 销售角色: readonly 业务角色[] = 销售角色们;
export const 是市场角色 = (org: 组织, id: string): boolean => 有(org, id, 市场角色);
export const 是销售角色 = (org: 组织, id: string): boolean => 有(org, id, 销售角色);

/** 设了「只看某人」（V3.5.1 市管特例）：回那个人的 id；没设 null。企业版里才有 */
export function 只看的人(org: 组织 | null, id: string): string | null {
  return (!老() && org?.只看某人?.get(id)) || null;
}
/** 设了「只看某人」的人写的时候那一句；换话（T-0834）：原话说「只有负责人能改」，他自己就是负责人时说不通，换成这句 */
export const 只看某人话 = "你设了「只看某人」，只能看，不能改", 只看某人要改话 = `${只看某人话}，要改请找管理员`, 只看换话 = (org: 组织 | null, id: string, 原: string): string => (只看的人(org, id) ? 只看某人要改话 : 原);

/**
 * 不是企业版时的老规矩（团队版 / 老测试）：账号 ADMIN / MANAGER 放行，org 传不传都不看。
 * 企业版里不走这里：org 一定要传，传了 null 就拒。这是整个仓库里判权限唯一还看账号角色的地方
 */
// 只供 permissions-delete.ts 用，别处别引
export const 老 = () => !企业版();
/** 公海类、删除类判定查 policy-table.ts（公海类开关 策略表开关 开着才走，3.2）。只供 permissions-delete.ts 用，别处别引 */
export const 查表 = (动作: 动作能力名, me: 谁, org: 组织): boolean => 查动作放行(动作, 角色们(org, me.id), { 只读: 只读角色(me, org), 只看: !!只看的人(org, me.id), 系统管理员: 是系统管理员(me, org), 不管设置: !!org.成员.get(me.id)?.不管设置 });
const 老管 = (me: 谁) => me.role === "ADMIN" || me.role === "MANAGER";
// 只供 permissions-delete.ts 用，别处别引
export const 老板 = (me: 谁) => me.role === "ADMIN";

/** 没设业务角色（不在职、没有 EntMember 行、角色串空） */
export function 没设业务角色(org: 组织 | null, userId: string): boolean {
  return !org || 角色们(org, userId).length === 0;
}

/**
 * 系统管理员（V3.5.1 P-判定-03、P-判定-06）：业务角色总管理（director），没设业务线，或带「系统管理员」标记（org.系统管理员标记）。
 * 设了业务线、没带标记的总管理是条线总管理，不算（line-viewer.ts 条线的线）；带标记的设了线也算，同时还是那条线的条线总管理。
 * 企业版问「能不能管全公司」（真删、回收站、设置、切换视角、导入导出、成员管理）都调这个。只问「看不看得到全部」用 能看全部
 */
export function 是系统管理员(me: 谁, org: 组织 | null): boolean {
  if (老()) return 老板(me);
  return !!org && 是系统管理员of(org, me.id);
}

/** 老名字：等于 是系统管理员（V3.5.1 起条线总管理不在内） */
export const 是总管理 = 是系统管理员;

/** 能看全部：系统管理员、没设业务线的管理员（admin 只读）。条线总管理只看本线（条线范围of）。老规矩 = 账号 ADMIN / MANAGER */
export function 能看全部(me: 谁, org: 组织 | null): boolean {
  if (老()) return 老管(me);
  return !!org && (是系统管理员(me, org) || (只读角色(me, org) && !按线的线(org, me.id) && !教练范围人们(org, me.id)));
}

/** 管理员设了业务线（11-02）：只看这条线，回这条线；别的情况 null。写一律拒，同 只读角色 */
export function 只读按线(me: 谁, org: 组织 | null): 业务线 | null {
  return !老() && org ? 按线的线(org, me.id) : null;
}

/**
 * 只读角色：业务角色里有管理员（admin）或销售教练（coach，11-17）、又不是总管理（director）。「可以看所有。但不能做任何编辑」（11-01）。
 * 写全拒：服务端在 lib/team-scope.ts 加上限定统一拦（visibility.ts 算出来的范围带 只读），界面写入按钮按这个藏 / 灰。
 * 名单在 dept-policy.ts 只读业务角色。不是企业版没有这个角色
 */
export function 只读角色(me: 谁, org: 组织 | null): boolean {
  return !老() && !!org && 是只读角色们(角色们(org, me.id));
}
/** 只读角色写的时候那一句（管理员）；按人说用 只读话of */
export const 只读角色话 = "管理员只能看，不能改任何数据";
/** 销售教练写的时候那一句 */
export const 教练只读话 = "销售教练只能看，不能改任何数据";
/** 是不是销售教练（只读那一类，不兼总管理）：只读那句话、不能当负责人那句话按这个说 */
export function 是教练(me: 谁, org: 组织 | null): boolean {
  return 只读角色(me, org) && 有(org!, me.id, ["coach"]) && !有(org!, me.id, ["admin"]);
}
/**
 * 兼教练（E-821，P-教练-09 废）：有销售教练、又兼了别的角色（不含总管理、管理员）。权限取并集：
 * 写、当负责人、领公海、提成、AI 写入……按别的角色算（只读角色() 对他是 false）；教练另给的「看全部」落在 教练看全部。
 */
export function 是兼教练(me: 谁, org: 组织 | null): boolean {
  return !老() && !!org && 是兼教练们(角色们(org, me.id));
}
/** 教练给的「看全部客户和项目」：纯教练、兼教练都有（总管理、管理员各按各的）。只管看，写和提成不看这个 */
export function 教练看全部(me: 谁, org: 组织 | null): boolean {
  return !老() && !!org && 有(org, me.id, ["coach"]) && !有(org, me.id, ["director", "admin"]);
}
/**
 * 兼管理员（P-角色-02，E-789 三）：有管理员、没有总管理，又兼了销售 / 销售管理。权限取并集（P-判定-01）：
 * 写、当负责人、领公海按所兼角色算（只读角色() 对他是 false）；进后台设置、导入导出本来只认总管理，他进不了；管理员给的「看全部」落在 管理员看全部。
 * 兼总管理不允许（角色组合问题 在存的时候拦；数据里真有 director 的，director 压过一切 = 系统管理员 / 条线总管理，不走这里）
 */
export function 是兼管理员(me: 谁, org: 组织 | null): boolean {
  return !老() && !!org && 是兼管理员们(角色们(org, me.id));
}
/**
 * 兼管理员、没设业务线、没设「只看某人」：管理员给的「看全部」（只管看；写按所兼角色，不在这里）。设了业务线的按线只看（按线范围of）；
 * 设了「只看某人」的不给看全部（限制不因并集失效，同 能看项目原路径 / visibility.ts 对只看某人提前返回）
 */
export function 管理员看全部(me: 谁, org: 组织 | null): boolean {
  return 是兼管理员(me, org) && !按线的线(org!, me.id) && !只看的人(org, me.id);
}
/** 看全部但写不全放：兼教练的教练看全部、兼管理员的管理员看全部。总管理 / 纯只读各走 能看全部 */
export function 兼看全部(me: 谁, org: 组织 | null): boolean {
  return 教练看全部(me, org) || 管理员看全部(me, org);
}
/**
 * 兼看全部里「读客户、项目」的那一半（6.3 教练范围收窄，coach-scope.ts）：教练设了名单就不再看全部，只看名单里的人；管理员那一半不动。
 * 统计（board-member.ts 复盘负责人of）不收，仍用 兼看全部
 */
export function 兼读全部(me: 谁, org: 组织 | null): boolean {
  return 管理员看全部(me, org) || (教练看全部(me, org) && !教练范围人们(org, me.id));
}
/** 有销售教练这个身份（含兼教练），不兼总管理 / 管理员：教练主题的发起身份认这个 */
export const 有教练身份 = 教练看全部;
/** 只读角色写的时候那一句，按人说：销售教练说教练那句，别的（管理员、兼了管理员的）照旧 */
export function 只读话of(me: 谁, org: 组织 | null): string {
  return 是教练(me, org) ? 教练只读话 : 只读角色话;
}
/**
 * 能当负责人（11-03 完成度 D3-9 / C3-1）：企业版 = 有业务角色、不是只读管理员（含按线的）；不看账号角色——
 * 账号 ADMIN 的真销售能选，没设角色的人、只读管理员选不到（原来只排除账号 ADMIN，管理员照样进下拉、能被转给、能接交接）。
 * 下拉（owners.ts 负责人口径）和服务端各入口都按这一处。不是企业版一律能（老规矩在 负责人口径 里）
 */
export function 能当负责人(org: 组织 | null, userId: string): boolean {
  return 不能当负责人话(org, userId) === null;
}
/**
 * 不能当负责人时那一句；能当 = null。市场管理也能当（11-05 客户：「市场管理是可以当负责人的」）
 */
export function 不能当负责人话(org: 组织 | null, userId: string): string | null {
  if (老()) return null;
  if (没设业务角色(org, userId)) return "该成员还没设业务角色，不能当负责人，请找总管理设置";
  if (只读角色({ id: userId }, org)) return 是教练({ id: userId }, org) ? "销售教练只读，不能当负责人" : "管理员只读，不能当负责人";
  if (只看的人(org, userId)) return "设了「只看某人」的成员只能看，不能当负责人";
  return null;
}
/** 没设业务角色的领公海（11-03 用户定：无法领）。账号的 ADMIN / MANAGER 不算；别人分给他不在此列 */
export const 没业务角色不能领话 = "还没设业务角色，不能领公海里的客户和项目，请找总管理设置";
/** 有业务角色、但这个角色不领公海（市管、渠运、项目组员、只看某人的，V3.5.1）时那一句 */
export const 不能领公海话 = "你的角色不能领公海里的客户和项目，请找销售或销售管理";
/** 没设业务角色的新建项目：五种分配方式一样都用不了（assign-use 能用分配方式），向导入口和服务端都说这句（11-03 D3-6） */
export const 没业务角色不能新建话 = "还没设业务角色，不能新建项目，请找总管理设置";

/* 切换视图（M-权限-08）只有总管理、管理员：见 view-as.ts 能切换视图（菜单、action、认票同一处） */

/** 有没有某个业务角色（兼几个的算任一个）。org = null（不是企业版）一律没有 */
export function 有业务角色(me: 谁, org: 组织 | null, ...们: 业务角色[]): boolean {
  return !老() && !!org && 有(org, me.id, 们);
}

/**
 * 项目的业务线（判管理类成员看不看得到）。
 * 暂时按负责人的 EntMember.line 判；PR-C 合并后改用 项目业务线()（项目上新加的业务线字段）。
 * null = 说不清（负责人没设业务线），不按业务线拦
 */
export function 项目可见业务线(org: 组织, p: { ownerId: string }): 业务线 | null {
  return org.成员.get(p.ownerId)?.line ?? null;
}

/** 管理类成员按自己的业务线过滤别人的项目：自己没设业务线、系统管理员（设了线也一样，P-判定-06）不限；项目说不清业务线也不拦 */
export function 业务线放行(org: 组织, 我: string, p: { ownerId: string }): boolean {
  const 我线 = org.成员.get(我)?.line ?? null;
  if (!我线 || 是系统管理员of(org, 我)) return true;
  const 线 = 项目可见业务线(org, p);
  return !线 || 线 === 我线;
}

/** 只看：实线下属（业务线对得上）+ 经虚线到的人（虚线下属及混合链，只能看，D-39 / E-1228；虚线是专门跨线配的，不按业务线滤） */
export function 看得到下属的(org: 组织, 我: string, ownerId: string): boolean {
  const 下级 = 全部下级(org, 我);
  // 经虚线 含混合链（实线下属的虚线下属等，E-1228）；只管「看」，改 / 转让不用它
  return (下级.实线.has(ownerId) && 业务线放行(org, 我, { ownerId })) || 下级.经虚线.has(ownerId);
}

/**
 * 「看」那一侧的全部下级（E-1228 / E-1226 第二步）：实线下属（业务线对得上）+ 经虚线到的人（不按业务线滤），不含自己。
 * 和 看得到下属的 是同一个判断（那个只问一个人，这个给整份名单）；市场管理那一圈、渠道看板的创建人都用它，不另算一份。只管看，改 / 转让 / 审批不用它
 */
export function 看得到的全部下级(org: 组织, 我: string): Set<string> {
  const 下级 = 全部下级(org, 我);
  const 出 = new Set<string>(下级.经虚线);
  for (const x of 下级.实线) if (业务线放行(org, 我, { ownerId: x })) 出.add(x);
  出.delete(我);
  return 出;
}

/**
 * 市场管理看的下级（E-1226 第二步，市场管理那一圈并入「逐级、含虚线」）：看得到的全部下级 ∪ 直属一级。
 * 并入直属一级是为不收窄原来的「直属下级建的项目都看得到、不分业务线」（11-05 客户定）；虚线下属及混合链不按业务线滤
 */
export function 市场管理看的下级(org: 组织, 我: string): ReadonlySet<string> {
  // 能看项目 每判一个项目就问一次：同一份组织、同一个人只算一遍（组织对象一次请求内不变；返回只读集合，调用方不改）
  let 按人 = 市场下级缓存.get(org);
  if (!按人) { 按人 = new Map(); 市场下级缓存.set(org, 按人); }
  const 有的 = 按人.get(我);
  if (有的) return 有的;
  const 出 = new Set(看得到的全部下级(org, 我));
  for (const x of 实线下属(org, 我, 1)) 出.add(x);
  出.delete(我);
  按人.set(我, 出);
  return 出;
}
const 市场下级缓存 = new WeakMap<组织, Map<string, ReadonlySet<string>>>();

/** 看：项目详情、列表里露不露 */
export function 能看项目(me: 谁, p: 权限项目, org: 组织 | null): boolean {
  if (老()) return 老管(me) || me.id === p.ownerId || !!p.pooledAt;
  // 创建人读自己建的项目，只读（E-846 12-04；E-857 起只给市场成员，创建人算市场成员 集中判）：转出后、进了公海（含本人放回）都能看；
  // 非市场成员创建人（销售自建等）转出后一律看不到。能不能编、看什么字段由详情那边再收
  if (p.creatorId && p.creatorId === me.id && 创建人算市场成员(org, me.id)) return true;
  return 能看项目原路径(me, p, org);
}

/** 能看项目里除「只因是创建人」这一条以外的全部路径（市场角色自己建的那条也不算，创建人一律走只读视图）。创建人只读看 靠它认 */
export function 能看项目原路径(me: 谁, p: 权限项目, org: 组织 | null, 仅直属 = false): boolean {
  // 没设角色：只看公海（V3.5.1）
  if (!org || 没设业务角色(org, me.id)) return !老() && !!org && !!p.pooledAt;
  // 只看某人：那个人（和自己）是负责人、那个人是创建人的，加上公海；自己进了组的也看得到（P-看-19，照 P-看-08；被盯的人进组、自己没进的不算）
  const 目标 = 只看的人(org, me.id);
  // E-861（Even 12-04 定）：「本人是创建人」这一半撤掉，自建转出后本人也看不到（同非市场成员创建人）；本人负责的、那个人负责 / 建的、进组的、公海的照旧
  if (目标) return !!p.pooledAt || p.ownerId === me.id || p.ownerId === 目标 || (!!p.creatorId && p.creatorId === 目标) || !!p.已加入?.includes(me.id);
  if (能看全部(me, org)) return true;
  // 教练给的看全部（兼了别的角色的也有，E-821）：写不写、提成看不看各按别的角色，不在这里
  if (兼读全部(me, org)) return true;
  // 教练范围收窄（6.3）：设了名单的教练只看名单里的人现在负责的项目（公海、自己进组的在下面照判）
  if (教练范围人们(org, me.id) && 教练名单内项目(org, me.id, p)) return true;
  // 项目公海：谁都看得到才能领（历史负责人不能领、不能看另由公海那条规则管）
  if (p.pooledAt) return true;
  if (p.ownerId === me.id) return true;
  if (p.已加入?.includes(me.id)) return true;
  // 条线总管理：负责人或创建人在本线（P-看-18：列表数据层按同一个 本线的项目 / 本线建的项目条件 认，line-viewer.ts）
  const 条线 = 条线范围of(org, me.id);
  if (条线 && 本线的项目(条线, p)) return true;
  const 按线 = 按线范围of(org, me.id);
  if (按线) {
    const 命中 = 按线.人们.includes(p.ownerId) || (!!p.creatorId && 按线.人们.includes(p.creatorId)) || 项目业务线(p, org.成员) === 按线.线;
    if (命中) return true;
    // 设线的兼管理员（P-角色-02）：本线之外不截住，往下判待分配放开、下属的（同销售管理）；单身份管理员照旧只看本线
    if (!是兼管理员(me, org)) return false;
  }
  // 市场管理：下级（逐级、含虚线，E-1226 第二步；原来只直属一级）建的项目（线索）不管什么状态都看得到（11-05 客户定；列表同 team-scope 的 市场全看）
  if (p.creatorId && 有(org, me.id, ["marketing_mgr"]) && (仅直属 ? 实线下属(org, me.id, 1) : 市场管理看的下级(org, me.id)).has(p.creatorId)) return true; // 仅直属 = 隔级判定（cross-level-view.ts）用
  // 停用下级建的项目：停用前直属上级（市场管理）只读可见，交接走了就不看（T-0565 ①②，F-086；数据层同 visibility.ts 并进 市场并入项目）
  // 没带交接痕（离职交接自 === undefined）= 判看不到（审后必改 b：漏带只会多挡、不会多放；放行必须由调用方带痕 [] 或带痕未命中）。
  // 不分「仅直属」：直属一级本来就是这条的范围，停用直属下级建的不算隔级（审后必改 ①），隔级判定两遍同值
  if (是停用直属上级(org, me.id, p.creatorId) && p.离职交接自 !== undefined && !离职交接走了(p.creatorId, p.离职交接自)) return true;
  // 还在待分配的新线索对本线销售管理、条线总管理放开看（P-转-42，用户 11-21 定）：只看和分配，改、推进、删、转让照旧按负责人判（能编辑项目 等不放）。
  // 「线索分配」开关关着不放（org.线索分配开着，和 visibility.ts 数据层同一个 Setting、同一个认法）：「按组织看客户」关着时数据层不限定，详情只靠这里挡
  if (本线放开看得到(org, me.id, p)) return true;
  return 停用下属的项目原上级可看(org, me.id, p.ownerId) || 看得到下属的(org, me.id, p.ownerId); // 只放看：编辑 / 转让照旧按在职成员判
}

/**
 * 只靠「自己是创建人」才进得来的项目详情（E-846，只对市场成员，E-857）：去掉创建人这一条路径后别的路径都不放行 = 创建人只读视图。
 * 详情里不给底价、金额、提成、客户名下别的项目、客户负责人和级别（load.ts 按这个收）
 */
export function 创建人只读看(me: 谁, p: 权限项目, org: 组织 | null, 回避下靠豁免 = false): boolean {
  if (老() || !p.creatorId || p.creatorId !== me.id || !创建人算市场成员(org, me.id)) return false;
  // 公海里的项目谁都看得到，本来不算「只靠创建人」；唯一例外（E-857「市场成员创建的、本人放回公海的，只读可见」）：
  // 他是这个项目的最近一位放回人、原负责人回避开着（按公海可见范围他本来看不到），只靠创建人豁免才看得到 = 走只读视图（调用方算好传 回避下靠豁免）
  if (p.pooledAt) return 回避下靠豁免;
  return !能看项目原路径(me, { ...p, creatorId: null }, org);
}

/** 待分配期间占着负责人一格的人（按 ownerId 判，离职交接接来的也算；进了公海的不算）。同 await-assign.ts 的 待分配占位，这里放纯函数给权限判断用 */
export function 占着待分配(me: { id: string }, p: { ownerId: string; awaitAssignAt?: Date | null; pooledAt?: Date | null }): boolean {
  return 企业版() && !!p.awaitAssignAt && !p.pooledAt && p.ownerId === me.id;
}

/**
 * 编辑项目内容（字段、节点推进、沟通、交付勾选、组员）：系统管理员；或负责人本人，且是销售 / 销管 / 渠运 / 项目组员 / 条线总管理（V3.5.1、X-07）。
 * 别人负责的：条线总管理、上级、市场、管理员只读都只能看。公海里的项目没有负责人：谁都改不了，先领
 */
export function 能编辑项目(me: 谁, p: 权限项目, org: 组织 | null): boolean {
  if (老()) return 老管(me) || (!p.pooledAt && me.id === p.ownerId);
  if (!org || p.pooledAt || 只读角色(me, org) || 只看的人(org, me.id)) return false;
  if (是系统管理员(me, org)) return true;
  return p.ownerId === me.id && 能按负责人编辑(org, me.id);
}

/** 负责人本人能不能改自己名下的：销售、销管、渠运、项目组员、条线总管理（X-07，11-05 用户定「按建议，能改」：
 *  条线总管理本人负责的能编，条线内别人负责的只看——别人的在调用处 ownerId === me.id 就拦了）。多角色取并集（P-判定-01） */
function 能按负责人编辑(org: 组织, id: string): boolean {
  return 有(org, id, 可编辑角色) || !!条线范围of(org, id);
}

/**
 * 转让、重新分配负责人（含公海里的项目指给人）。白名单四选一（V3.5.1）：
 *   负责人本人（销售、销管）、实线直属上级（只一级，业务线对得上）、条线总管理（条线内）、系统管理员。
 * 公海里的项目原负责人已清掉，按「能管公海 + 业务线」放行
 */
export function 能转让项目(me: 谁, p: 权限项目, org: 组织 | null): boolean {
  if (老()) return 老管(me) || (!p.pooledAt && me.id === p.ownerId);
  // 待分配期间占着负责人一格的建的人只能看和改字段，不能转让 / 改负责人（P-转-21、29M）；分配是别的入口，能分配的人照常分
  if (占着待分配(me, p)) return false;
  if (!org || 只读角色(me, org) || 没设业务角色(org, me.id) || 只看的人(org, me.id)) return false;
  if (是系统管理员(me, org)) return true;
  if (p.pooledAt) return 能管公海(me, org) && 业务线放行(org, me.id, p);
  return 能转让名下(me, p.ownerId, org);
}

/** 负责人是 ownerId 的东西（项目、客户）我能不能转给别人：负责人本人、直属一级上级、条线总管理。系统管理员、只读调用前已判 */
function 能转让名下(me: 谁, ownerId: string, org: 组织): boolean {
  if (ownerId === me.id) return 能转出自己的(me, org);
  if (实线下属(org, me.id, 1).has(ownerId) && 业务线放行(org, me.id, { ownerId })) return true;
  // 条线总管理：实线下属、本线成员、本人；别线的虚线下属名下只读（E-1226「虚线上级只读」，1213A），用 转让人们 不用 写人们
  return !!条线范围of(org, me.id)?.转让人们.includes(ownerId);
}

export const 虚线上级只读转让话 = "你是负责人的虚线上级，虚线上级对下属名下的客户和项目只能看、不能转让；要转请找负责人本人、他的直属上级或所在条线的总管理";
export const 非上级不能转让话 = "只有负责人本人、他的直属上级、所在条线的总管理和系统管理员能转让，你对这位负责人只能看";

/**
 * 转让按钮灰着时悬停写的那句（按钮不给点就说清为什么，不等点了才报错）：只在 能转让客户 / 能转让项目 为 false 时用，调用方先判「转让入口对他摆着」（能管公海）。
 * 负责人在你的虚线下属里 = 虚线上级只读（E-1226）；别的 = 你不是负责人本人 / 直属上级 / 条线总管理。能转的、本人、系统管理员、只读、没业务角色、只看某人返回 null
 */
export function 转让为什么不给(me: 谁, ownerId: string | null | undefined, org: 组织 | null): string | null {
  if (老() || !org || !ownerId || ownerId === me.id || 是系统管理员(me, org) || 只读角色(me, org) || 没设业务角色(org, me.id) || 只看的人(org, me.id)) return null;
  if (能转让名下(me, ownerId, org)) return null;
  return 全部下级(org, me.id).经虚线.has(ownerId) ? 虚线上级只读转让话 : 非上级不能转让话;
}

/**
 * 新线索「分配 / 改派 / 自动分配」换负责人这道门的虚线上级只读判定（E-1226 二）：负责人在你的虚线下属里、且你不能转让他名下的 = 虚线上级只读，
 * 分配、改派、自动分配都不给（同 转让为什么不给 说的那一句）。市场角色（市场管理改派，P-转-40）、系统管理员、本人、只读、只看某人不在此列（转让为什么不给 本来就返回 null）
 */
export function 虚线上级只读改派(me: 谁, ownerId: string | null | undefined, org: 组织 | null): boolean {
  if (!org || !ownerId || 是市场角色(org, me.id)) return false;
  // 实线下属（含隔级）和「经虚线」那一圈会重叠（B 或 C 的虚线上级挂在别的实线下属 D 上）：实线管得到的不是虚线上级只读，不拦
  if (实线下属(org, me.id).has(ownerId)) return false;
  return 转让为什么不给(me, ownerId, org) === 虚线上级只读转让话;
}

/** 负责人转出自己的（同 能转让项目 的负责人本人）：销售、销管、渠运、市管（11-03 反馈 7；11-05 客户：市场管理可以当负责人）、
 *  总管理（P-转-01 ①「负责人本人」只排除只有项目组员角色的：纯 director 是负责人时也能转，客户走申请移交，见 转自己客户要申请）；
 *  项目组员不能转。市管、总管理不进 负责人角色：那份名单还管软删，他们不删。转的是不是他自己的、在不在公海，调用处查 */
export function 能转出自己的(me: 谁, org: 组织 | null): boolean {
  if (老()) return true;
  if (org && 新功能开着(策略表开关)) return 查表("转出自己的", me, org);
  return !!org && !只读角色(me, org) && !只看的人(org, me.id) && 有(org, me.id, [...负责人角色, "marketing_mgr", "director"]);
}

/**
 * 客户三态「我还在跟 / 写理由继续持有」本人那一条（M-公海-19）：客户负责人本人，且能转出自己的（只读管理员、只看某人、只有项目组员角色的不行）。
 * 状态、本轮点没点过、额度够不够在 lib/enterprise/tri-state-hold.ts 判。不是企业版没有三态
 */
export function 能继续持有三态(me: 谁, c: { salesOwnerId: string }, org: 组织 | null): boolean {
  if (老() || !org) return false;
  return c.salesOwnerId === me.id && 能转出自己的(me, org);
}

/**
 * 客户三态上级代选（M-公海-23）：客户负责人的实线直属上级（只一级、同业务线放行，同 能转让名下 的上级那条）；虚线上级、隔级、只读、只看某人的不行。
 * 「第 42 天（或本轮首次待回收提醒当天）」这个天数条件调用方按算出来的三态判
 */
export function 能代选三态(me: 谁, c: { salesOwnerId: string }, org: 组织 | null): boolean {
  if (老() || !org || 只读角色(me, org) || 只看的人(org, me.id) || c.salesOwnerId === me.id) return false;
  return 实线下属(org, me.id, 1).has(c.salesOwnerId) && 业务线放行(org, me.id, { ownerId: c.salesOwnerId });
}

/**
 * 客户三态到期被挡的裁决（M-公海-27，暂缓回收 / 让同事结束项目）：收得到这条提醒的人——按 tri-state-people.ts 找条线总管理
 * （客户业务线 → 负责人的线 → 系统管理员）找出来的那几位，外加系统管理员。销售管理、只读管理员、别线的条线总管理不行。移交走现有转让（能转让客户）
 */
export function 能裁决三态(me: 谁, c: { salesOwnerId: string; bizLine?: string | null }, org: 组织 | null): boolean {
  if (老() || !org || 只读角色(me, org) || 只看的人(org, me.id)) return false;
  if (是系统管理员(me, org)) return true;
  return 找条线总管理(org, c.bizLine ?? null, c.salesOwnerId).includes(me.id);
}

/**
 * 待回收时「写理由继续持有」除本人、直属上级外还有谁能点（M-公海-17「进入待回收推给条线总管理、抄送本人和直属上级（写理由继续持有 / 移交 / 放公海）」）：
 * 同 能裁决三态 那几位（收到待回收提醒的条线总管理）和系统管理员。只在待回收时，调用方判
 */
export const 能总管理继续持有三态 = 能裁决三态;

/** 转让客户（客户详情「转给」、批量转让）：同项目的白名单；公海里的客户走公海分配（能管公海） */
export function 能转让客户(me: 谁, c: { salesOwnerId: string | null; 在公海: boolean }, org: 组织 | null): boolean {
  if (老()) return true;
  if (!org || 只读角色(me, org) || 没设业务角色(org, me.id) || 只看的人(org, me.id)) return false;
  if (是系统管理员(me, org)) return true;
  if (c.在公海 || !c.salesOwnerId) return 能管公海(me, org);
  return 能转让名下(me, c.salesOwnerId, org);
}

/**
 * 负责人本人转自己的客户要不要走「申请移交」（P-转-01 ①、X-20，客户 11-09 回执 X4：「负责人转客户走申请移交，接手人确认后生效；不确认不生效」）。
 * 本人转自己的都算 ①、走申请，条线总管理也一样（和销售本人一样，11-10 总控定）：③ 管的是条线里别人的客户。
 * 只有 ④ 系统管理员直接转。实线上级（②）转的是下属的客户，不是「本人」，调用处按客户负责人判。不是企业版：没有这一说
 */
export function 转自己客户要申请(me: 谁, org: 组织 | null): boolean {
  if (老() || !org) return false;
  return !是系统管理员(me, org);
}

/**
 * 改客户详情（字段、行内改一格、编辑客户）：同项目——系统管理员；或负责人本人且是销售 / 销管 / 渠运 / 项目组员 / 条线总管理。
 * 公海里的客户谁都改不了，先领；还没负责人的（不在公海）给能管公海的（系统管理员、销管）
 */
export function 能改客户(me: 谁, c: { salesOwnerId: string | null; 在公海: boolean }, org: 组织 | null): boolean {
  if (老()) return true;
  if (!org || c.在公海 || 只读角色(me, org) || 只看的人(org, me.id)) return false;
  if (是系统管理员(me, org)) return true;
  if (!c.salesOwnerId) return 能管公海(me, org);
  return c.salesOwnerId === me.id && 能按负责人编辑(org, me.id);
}

/**
 * 客户放回公海（P-公海-02：能放回 = 能转让，白名单见 P-转-01）：负责人本人（只有项目组员角色的不算）、实线直属上级（只一级、同业务线）、
 * 条线总管理（负责人在他这条线）、系统管理员；虚线上级、只读管理员不能。已在公海的没得放。
 * 服务端（pool-actions 放进公海）和按钮（客户详情、客户列表批量，P-公海-05）都调这一处。
 * 不在公海又没负责人的照 能转让客户 给能管公海的（X-41，11-09 用户：目前没有这种情况，不改）。不是企业版照旧：负责人本人或管理账号
 */
export function 能放回客户公海(me: 谁, c: { salesOwnerId: string | null; 在公海: boolean }, org: 组织 | null): boolean {
  if (c.在公海) return false;
  if (老()) return 老管(me) || (!!c.salesOwnerId && c.salesOwnerId === me.id);
  return 能转让客户(me, c, org);
}

/** 放回公海：能转让的才能放回（负责人本人、直属一级上级、条线总管理、系统管理员） */
export function 能放回公海(me: 谁, p: 权限项目, org: 组织 | null): boolean {
  // 待分配占位人不能转让 / 改负责人（29M），但放回公海口径没挡、放回即清待分配标记（P-转-21、#218），保持 29M 前：按没占位判
  return !p.pooledAt && 能转让项目(me, { ...p, awaitAssignAt: null }, org);
}

/** 分配线索（A7）：市场管理、销售管理、总管理；设了「只看某人」的不行（11-03） */
export function 能分配线索(me: 谁, org: 组织 | null): boolean {
  if (老()) return 老管(me);
  if (org && 新功能开着(策略表开关)) return 查表("分配", me, org);
  return !!org && !只读角色(me, org) && !只看的人(org, me.id) && 有(org, me.id, 分线索角色);
}

/**
 * 把销售在「允许 / 暂停」参与自动分配之间拨（客户 11-21 选 A）：系统管理员，加市场管理（marketing_mgr）。
 * 「禁止」仍只给系统管理员，那一道在 lead-assign 参与改动挡；只读管理员、设了「只看某人」的不行。只认业务角色，别的后台设置不跟着放开
 */
export function 能拨参与暂停(me: 谁, org: 组织 | null): boolean {
  if (org && !老() && 新功能开着(策略表开关)) return 查表("拨参与暂停", me, org);
  if (是系统管理员(me, org)) return true;
  return !老() && !!org && !只读角色(me, org) && !只看的人(org, me.id) && 有(org, me.id, ["marketing_mgr"]);
}

/**
 * 公海「导入后未沟通即放回」小标和筛选（E-604 三）：销售管理、总管理（含条线总管理）、系统管理员能看；销售、只读管理员、没设业务角色的不能。
 * 页面和服务端（读公海页）用同一个判定，不借 能管公海
 */
export function 能看公海小标(me: 谁, org: 组织 | null): boolean {
  if (老()) return false;
  if (!org || 只读角色(me, org)) return false;
  if (新功能开着(策略表开关)) return 查表("看公海小标", me, org);
  return 是系统管理员(me, org) || 有(org, me.id, ["director", "sales_mgr"]);
}

/**
 * 公海：分给同事、撤销分配、把别人的客户放回公海、标无效客户（原 constants.ts 管全队客户 = 账号 ADMIN / MANAGER）：
 * 总管理（系统管理员、条线总管理）、销售管理。恢复无效客户另走 能恢复
 */
export function 能管公海(me: 谁, org: 组织 | null): boolean {
  if (老()) return 老管(me);
  // 设了「只看某人」的什么都不能改（P-看-09），兼销管也不管公海（审核 11-18 权限 P2-2）
  if (org && 新功能开着(策略表开关)) return 查表("管公海", me, org);
  return !!org && !只读角色(me, org) && !只看的人(org, me.id) && 有(org, me.id, ["director", "sales_mgr"]);
}

/**
 * 财务的人（客户 E-373「开这个权限的人只限系统管理员和财务，别摊到销售」；E-375 定认法）：按成员资料认，占一样就算——
 * 账号的职位（User.title，去首尾空格）含「财务」（如「财务」「财务主管」），或所在部门 / 往上任一级部门名含「财务」。
 * 职位空着的以部门为准；部门不在财务部但职位写「财务」的也算
 */
export function 财务的(org: 组织 | null, id: string): boolean {
  if (!org) return false;
  if (org.成员.get(id)?.职位?.includes("财务")) return true;
  const 走过 = new Set<string>();
  for (let d = org.成员.get(id)?.deptId ?? null; d && !走过.has(d); d = org.部门.get(d)?.parentId ?? null) {
    走过.add(d);
    if (org.部门.get(d)?.name.includes("财务")) return true;
  }
  return false;
}

/** 开票列表能进的财务（客户 E-618 定：按人写死，加人须客户点头后改这里） */
export const 开票列表财务 = new Set(["cd4eh1t1dxiqop5iqcxxrhn83", "cac5a486e2a309fe20889da44"]);
/**
 * 在不在财务名单（T-1056）：设置里存过就只认存的（finance-board 开着才认，人都走了也不回到写死的两位），没存过 = 上面写死的两位。
 * 存过的每次用时再判一遍财务身份（转成销售的不再算），写死的两位照旧。判财务一律用这个，别直接查 开票列表财务
 */
const 财务板块开 = (): boolean => 新功能开着("finance-mgmt") && 新功能开着("finance-board"); // 开关同 finance-board/switch.ts，现判
export const 在财务名单 = (id: string, org: 组织 | null): boolean => {
  const 存的 = 财务板块开() ? org?.指定人?.财务 : undefined;
  return 存的 ? 存的.has(id) && (开票列表财务.has(id) || 财务的(org, id)) : 开票列表财务.has(id);
};
/** 可标已开票的人（T-1056）：财务板块开着 = 财务名单里在职的，两份合一；关着 = 设置「可标已开票」存的那份。读名单一律用这个，别直接读 org.可标已开票 */
export const 可标已开票的人 = (org: 组织 | null): string[] => (!org ? [] : 财务板块开() ? [...org.成员.keys()].filter((id) => 在财务名单(id, org)) : [...(org.可标已开票 ?? [])]);

/**
 * 开票这一项对只读角色的唯一放开（客户 E-373 原话只限「系统管理员和财务」，E-593 点名两位财务实操，她们的业务角色是只读管理员）：
 * 财务的人即使业务角色是只读管理员也算；销售教练（有 coach 角色的）、设了「只看某人」的不算。其他写操作的只读拦照旧
 */
export function 只读的财务(id: string, org: 组织 | null): boolean {
  return !老() && !!org && org.成员.has(id) && 只读角色({ id }, org) && !有(org, id, ["coach"]) && !只看的人(org, id) && 在财务名单(id, org);
}

/**
 * 能不能进开票列表 / 「可标已开票」名单（E-373 ②，E-618 改按人写死）：在职、系统管理员或 开票列表财务 里的人（含业务角色是只读管理员的）；销售教练、设了「只看某人」的人不能进；
 * 非财务的只读管理员不能进。设置页下拉候选、服务端 设可标已开票 都按这个；勾的时候 能标已开票 按当下再判一遍（进了名单后不再是财务的勾不了）
 */
export function 能进开票名单(id: string, org: 组织 | null): boolean {
  if (老() || !org || !org.成员.has(id)) return false;
  if (只读角色({ id }, org)) return 只读的财务(id, org);
  if (只看的人(org, id)) return false;
  return 是系统管理员({ id }, org) || 在财务名单(id, org);
}

/**
 * 勾项目「已开票」（12-15 第三批，客户 E-337 / E-373）：系统管理员 + 设置「组织架构 → 可标已开票」名单里、当下还是财务的人（org.可标已开票，不新增角色）。
 * 销售教练、设了「只看某人」的人、非财务的只读管理员一律不给（名单里有也不给）；财务的只读管理员可以（只读的财务，开票是只读管理员唯一放开的写）；
 * 切换视图期间写库在 lib/team-scope.ts 统一拦。不是企业版没有这一项。
 * 看得到的项目都能勾（E-373 ①，lib/project/invoiced.ts 先按读范围核、再越过写范围写）
 */
export function 能标已开票(me: 谁, org: 组织 | null): boolean {
  if (老() || !org || (只读角色(me, org) && !只读的财务(me.id, org)) || 只看的人(org, me.id)) return false;
  return 是系统管理员(me, org) || (可标已开票的人(org).includes(me.id) && 能进开票名单(me.id, org));
}

/**
 * 取消「已开票」（客户 E-363 四②，E-599 三改）：勾后 30 天内财务（能标已开票的人）和系统管理员都能取消；超过 30 天只有系统管理员能取消。
 * 能取消 = null，不能 = 那一句。天数在 lib/project/invoiced.ts（已开票撤回天数）；这里只认身份和时刻，调用方传「勾的那一刻」和现在
 */
export function 取消已开票不给(me: 谁, org: 组织 | null, 勾的时刻: Date | null, 现在: Date, 天数: number): string | null {
  if (老() || !org || (只读角色(me, org) && !只读的财务(me.id, org)) || 只看的人(org, me.id)) return "你只能看，不能取消已开票";
  if (是系统管理员(me, org)) return null;
  if (!能标已开票(me, org)) return "只有系统管理员或财务能取消已开票";
  // 没记勾的时刻（手改库的老数据）按过期算：财务不放开，找系统管理员
  if (!勾的时刻 || 现在.getTime() - 勾的时刻.getTime() > 天数 * 86_400_000) return `超过 ${天数} 天，请找系统管理员`;
  return null;
}

/**
 * 填结算金额 / 币种 / 已开票金额 / 底价、确认结算（金额第一刀，1212A-67C，E-1242 / E-1250）：只有财务和系统管理员——和 能标已开票 同一批人
 * （系统管理员 + 可标已开票名单里、当下仍是两位财务之一的人；销售教练、只看某人的人、非财务的只读管理员不给）。
 * 「财务管理」开关、订单阶段这些在 lib/project/settle-write.ts 判；这里只认身份。别的角色（销售、销售管理、条线总管理、只读）看，不写
 */
export function 能填结算(me: 谁, org: 组织 | null): boolean {
  return 能标已开票(me, org);
}

/**
 * 撤销结算确认（E-1254 方案 A，Even 还没回时先按 A 做）：只有系统管理员（财务不能撤销自己的确认）。原因必填、提成怎么退在 settle-write.ts。
 * 以后 Even 回 B（确认后财务可直接改）只改这一处和 settle-write.ts 里集中的「确认后谁能改」
 */
export function 能撤销结算确认(me: 谁, org: 组织 | null): boolean {
  return !老() && !!org && !只读角色(me, org) && !只看的人(org, me.id) && 是系统管理员(me, org);
}

/** 领公海（V3.5.1）：销售、销管、条线总管理、系统管理员；管理员只读、市管、项目组员、没设角色的不能领 */
export function 能领公海(me: 谁, org: 组织 | null): boolean {
  if (老()) return true;
  if (org && 新功能开着(策略表开关)) return 查表("公海领取", me, org);
  return !!org && !只读角色(me, org) && !只看的人(org, me.id) && 有(org, me.id, 领公海角色);
}

/**
 * 摆不摆「领取」（公海领取、同行内「领取」钮；11-03 D3-7 ④ 原来「领取」「新建客户」「新线索」共用这一把）：没设业务角色、只读管理员看不到；设了「只看某人」的不能（T-0929，新建按钮灰着写原因）；服务端各入口另拦。不是企业版一律摆。
 * 1212A-71 起「新建」另有 能新建（受「新建客户限角色」开关管），这一把只管领取和「给自己名下已有的客户建项目」，开关不影响
 */
export function 能新建和领取(me: 谁, org: 组织 | null): boolean {
  if (老()) return true;
  if (org && 新功能开着(策略表开关)) return 查表("新建和领取", me, org);
  return !!org && !没设业务角色(org, me.id) && !只读角色(me, org) && !只看的人(org, me.id);
}

/** 「新建客户限角色」开着、这个人的角色不在 销售 / 渠道运营 / 项目运营 里（多角色取并集）。开关关着、不是企业版 = 否 */
export function 被新建限角色拦(me: 谁, org: 组织 | null): boolean {
  if (老() || !org?.新建限角色开着) return false;
  return !有(org, me.id, 能新建的业务角色);
}

/**
 * 摆不摆「新建客户」「新建项目 / 新线索」入口，服务端新建客户、建档向导同一把（1212A-71，E-1251）：
 * 先是 能新建和领取（有业务角色、不是只读）；「新建客户限角色」开着时再要角色含 销售 / 渠道运营 / 项目运营 任一。关着 = 同 能新建和领取。
 * 不管：公海领取、查重「领取并自动分配」、给自己名下已有客户再建项目（走 能新建和领取 / 能给客户建项目）、Excel 导入（只系统管理员能导，另有一套）
 */
export function 能新建(me: 谁, org: 组织 | null): boolean {
  return 能新建和领取(me, org) && !被新建限角色拦(me, org);
}

/** 新建限角色开着、角色不够时那一句（E-1251，用户 12-12 定的原话） */
export const 角色不能新建话 = "你的角色不能新建客户。需要的话请系统管理员在设置里加上「销售」或「运营」角色";

/**
 * 打开开关前核名单：现在能新建、打开后就不能新建的在用成员（org 里只有在职的）。按组织成员顺序。
 * 和服务端、各入口按钮同一个函数（能新建）：只是把开关分别设成关 / 开各问一遍，设置页的人数和名单、服务端拒绝的人是同一批（1212A-71b）
 */
export function 打开后不能新建的人们(org: 组织 | null): string[] {
  if (!org) return [];
  const 关着: 组织 = { ...org, 新建限角色开着: false };
  const 开着: 组织 = { ...org, 新建限角色开着: true };
  return [...org.成员.keys()].filter((id) => 能新建({ id }, 关着) && !能新建({ id }, 开着));
}

/**
 * 客户页上「新建项目」入口（头部菜单、开项目钮、记沟通弹框 / 首页 AI 卡的「去建项目」）摆不摆，和服务端 给客户建项目 同一把尺：
 * 有业务角色、不是只读管理员（能新建和领取），且这位客户不是同事 / 虚线下属 / 市场相关的只读客户。
 * 公海客户照摆：点了提示先领取（P-公海-08，服务端同一句），不算「点了报无权」
 */
export function 能给客户建项目(me: 谁, org: 组织 | null, 客户只读: boolean): boolean {
  return 能新建和领取(me, org) && !客户只读;
}

/** 新建项目（建档向导）挡在哪：能 = null；只读管理员说只能看，没设业务角色说去设（11-03 D3-7 ④）；设了「只看某人」说只能看（T-0929） */
export function 不能新建项目话(me: 谁, org: 组织 | null): string | null {
  if (能新建(me, org)) return null;
  if (能新建和领取(me, org)) return 角色不能新建话; // 开关挡的：有业务角色、不是只读，只是角色不在 销售 / 渠道运营 / 项目运营
  return org && 只读角色(me, org) ? 只读话of(me, org) : org && !没设业务角色(org, me.id) && 只看的人(org, me.id) ? 只看某人话 : 没业务角色不能新建话;
}

/**
 * 公海「分配给…」、离职交接能不能交给这个人：只看能不能当负责人（在职、有业务角色、不是只读，P-转-01）。
 * 接手人不限业务线（P-转-08，用户 11-04「不需要必须在一条业务线，可以跨业务线」，覆盖 11-03 B2-7 的同线限制）。
 * 操作人能动哪条线的客户、项目是另一回事，归 P-公海-07（pool-line-guard.ts），不在这里。能分 = null
 */
export function 公海分不给话(_me: 谁, org: 组织 | null, 目标: string): string | null {
  return 不能当负责人话(org, 目标);
}

/** 进设置页：只有系统管理员（V3.5.1 后台设置只给系统管理员），勾了「不管设置」的不行（C1） */
export function 能进设置(me: 谁, org: 组织 | null): boolean {
  if (老()) return 老板(me);
  if (org && 新功能开着(策略表开关)) return 查表("进设置", me, org);
  return 是系统管理员(me, org) && !org?.成员.get(me.id)?.不管设置;
}

/** 改后台设置（含组织架构、业务角色分配）：同 能进设置 */
export function 能改后台设置(me: 谁, org: 组织 | null): boolean {
  return 能进设置(me, org);
}

/**
 * 「经理」：老规矩 = 账号 ADMIN / MANAGER；企业版 = 总管理（director）、销售管理。
 * 缺必填硬推这类「经理才行」的口子用，前提是先过了 能编辑项目（总管理过不了，等于只剩自己当负责人的销售管理）
 */
export function 是经理(me: 谁, org: 组织 | null): boolean {
  if (老()) return 老管(me);
  if (org && 新功能开着(策略表开关)) return 查表("销售管理或总管理", me, org);
  return !!org && 有(org, me.id, ["director", "sales_mgr"]);
}

/**
 * 客户页「范围」筛选里有没有「我可见的」、默认是不是它（客户 11-18 第 12 题，lib/enterprise/customer-scope.ts）：
 * 能看到的比「我负责的 + 我参与的」多的人——管理层（含手下有人的）、能看全部 / 只读管理员和教练、市场角色（能看自己建的）、设了只看某人的。
 * 只是销售的没有这一项，默认「我负责的」
 */
export function 有管理范围(me: 谁, org: 组织 | null): boolean {
  if (!org) return false;
  return 是管理层(me, org) || 能看全部(me, org) || 只读角色(me, org) || 是兼管理员(me, org) || 有(org, me.id, 市场角色) || !!只看的人(org, me.id) || !!按线范围of(org, me.id);
}

/**
 * 「管理层」：总管理、销售管理、市场管理，或手下有人（直属 / 虚线上级）；设了「只看某人」的不算（11-03）。
 * 首页、复盘按人看、给下属推必填这类「管人」的入口用；不等于能编辑别人的项目
 */
export function 是管理层(me: 谁, org: 组织 | null): boolean {
  if (老()) return 老管(me);
  if (!org || 只看的人(org, me.id)) return false;
  if (新功能开着(策略表开关)) return 查表("管理层", me, org) || 实线下属(org, me.id, 1).size > 0 || 虚线下属(org, me.id, 1).size > 0;
  return 有(org, me.id, ["director", "admin", "coach", "sales_mgr", "marketing_mgr"]) || 实线下属(org, me.id, 1).size > 0 || 虚线下属(org, me.id, 1).size > 0;
}

export { 能删除, 能删一些, 能真删, 能恢复 } from "./permissions-delete";
