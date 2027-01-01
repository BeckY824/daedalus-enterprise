/**
 * 企业版组织架构的纯函数（2026-10-24）：组织里谁是谁、谁管谁。
 *
 * 不碰数据库，所以 Prisma 那一层的限定（lib/enterprise/visibility.ts）也能直接用，不会绕回 lib/prisma.ts；
 * 从库里读组织在 org.ts。
 */
import { 业务角色 as 角色顺序, 部门最多层数, 是兼管理员们, type 业务角色, type 业务线 } from "@/lib/role-policy";
import type { 组织部门 } from "@/lib/project-core/org-tree";
import { 建接任表, 建快照表, type 接任行 } from "@/lib/project-core/post-handover-core";

export type 组织成员 = {
  userId: string;
  deptId: string | null;
  /** 主角色 = 角色们里排最前的那个（按 dept-policy 的顺序）；没设业务角色 = null */
  bizRole: 业务角色 | null;
  /** 一个人可以兼几个角色（10-27 会议）。11-01 起空着 = 没设业务角色 = 什么权限都没有（不再按账号角色推） */
  角色们: 业务角色[];
  line: 业务线 | null;
  /** 两边都做（T-1755）：和没设业务线分开；只在 line 为空时为 true。建组织 总会填 */
  两边?: boolean;
  /** 「能用教练」明确关了（T-1816）；没关的不带这一项 */
  教练关了?: true;
  managerId: string | null;
  dottedManagerId: string | null;
  /** 「不管设置」（迁移 108）：总管理勾上以后进不了设置页 */
  不管设置: boolean;
  /** 账号的职位（User.title，去首尾空格）；读组织 带上，财务的 认「职位含财务」（E-375）。没带 = 空串 */
  职位?: string;
};
/** 只含在职（User.active）的人：停用的人不当任何人的上级，也不算谁的下属 */
export type 组织 = {
  成员: Map<string, 组织成员>;
  部门: Map<string, 组织部门>;
  /** 回收站副手（V3.5.1）：系统管理员之外能看、能恢复回收站的人。Setting enterprise.trash_helpers（逗号串 userId），org.ts 读组织 填 */
  回收站副手?: ReadonlySet<string>;
  /** 只看某人（V3.5.1 市管特例）：本人 → 那个人；业务数据只看那个人是创建人或负责人的。Setting enterprise.watch_only（JSON），org.ts 读组织 填 */
  只看某人?: ReadonlyMap<string, string>;
  /**
   * 系统管理员标记（P-判定-06）：设了业务线的总管理里，哪几位同时还是系统管理员。Setting enterprise.sysadmin_flag（JSON 数组 userId），org.ts 读组织 填。
   * 没设业务线的总管理不用进这份，读的时候就算系统管理员（老数据不丢权限，不用跑迁移）；见 是系统管理员of
   */
  系统管理员标记?: ReadonlySet<string>;
  /** 停用（离职）的人手填的直属上级：成员里不收停用的人，市场复核要找「离职创建人的直属市场管理」（客户 11-05）时查这里。建组织 填 */
  离职上级?: ReadonlyMap<string, string>;
  /** 停用（离职）的人停用前的虚线上级：只给「遮金额」的名单用（T-0753，amount-mask.ts），不放任何「看」。建组织 填 */
  离职虚线上级?: ReadonlyMap<string, string>;
  /** 岗位接任（T-0565②，E-1456）：接任者 → 他直接接任过的原岗位人们；接任者按只读看「停用前上级是原岗位人」的停用成员建的客户 / 项目（offboard-scope.ts）。没登记过 = undefined。建组织 填 */
  接任来源?: ReadonlyMap<string, ReadonlySet<string>>;
  /** 岗位接任的快照（审后修复 R2）：接任者 → 登记当时原岗位人已停用的直属下属们（他登记的各条的并集）；可见只认这里的人。建组织 填 */
  接任快照?: ReadonlyMap<string, ReadonlySet<string>>;
  /** 停用（离职）的人停用前的业务角色们（EntMember 行里存着的）：转满提醒要认「离职的建线索人是不是销售」，不再逐条查库。建组织 填 */
  离职角色?: ReadonlyMap<string, readonly 业务角色[]>;
  /** 停用（离职）的人：通知找人时认得出「负责人停用了」，停用前上级也不在职就推系统管理员（M-公海-49）。建组织 填 */
  停用的?: ReadonlySet<string>;
  /**
   * 无主线索复核人（11-18）：项目创建人、客户创建人两条链都找不到能市场复核的人时由他复核（见 市场复核人们）。
   * Setting enterprise.orphan_lead_reviewer（userId），org.ts 读组织 填；没设、人停用了 = null，落到系统管理员
   */
  无主线索复核人?: string | null;
  /**
   * 可标已开票（12-15 第三批，客户 E-337「系统管理员能勾，并可给指定的人开『可标已开票』，不新增角色」）：系统管理员之外能勾项目「已开票」的人。
   * Setting enterprise.invoice_markers（JSON 数组 userId），org.ts 读组织 填；只留在职的。取消勾选不看这份（只有系统管理员，packs/finance/lib/invoiced.ts）
   */
  可标已开票?: ReadonlySet<string>;
  /** 财务板块的指定人（T-1056，finance-people.ts）：用之前先判 finance-board 开没开，关着当没设；没填的那份 = 用默认（财务 = permissions.ts 开票列表财务，其余 = 没有人） */
  指定人?: Partial<Record<"财务" | "生产" | "发运", ReadonlySet<string>>>;
  /** 岗位账号（T-1056）：只能进发货待办的人，finance-people-fill.ts 填，总开关关着也装；判的时候用 finance-people.ts 是岗位账号（现判开关） */
  岗位账号?: ReadonlySet<string>;
  /**
   * 「线索分配」规则开关（Setting enterprise.rule.lead_assign，认法同 rules-table.ts 开关值开着、visibility.ts 数据层）。org.ts 读组织 填；
   * 没填（测试里手搭的组织）= 关。能看项目 的待分配本线放开（await-assign-open.ts）按它判，和数据层同一口径（P-转-42 审查）
   */
  线索分配开着?: boolean;
  /**
   * 「新建客户限角色」开关（1212A-71，Setting enterprise.create_roles.on，只有存了 true 才算开）。org.ts 读组织 填（和上一项同一句 findMany，条数不涨）；
   * 没填 = 关 = 谁能新建照旧。开着时只有角色含 销售 / 渠道运营 / 项目运营 任一的人能新建客户、线索（permissions.ts 能新建）
   */
  新建限角色开着?: boolean;
  /**
   * 教练范围收窄（6.3，coach-scope.ts）：教练 userId → 被设的人们。总开关（Setting enterprise.coach_scope.on）关着 = 不填（undefined）= 所有判断回不收窄。
   * org.ts 读组织、visibility.ts 算原 用 填教练范围 填
   */
  教练范围?: ReadonlyMap<string, readonly string[]>;
  /**
   * 已结束的项目、结束后又转过手的：项目编号 → { 现：现在的负责人，结束时：结束时的负责人（closedAt 之后第一条转让留痕的原负责人） }（coach-scope-closed.ts）。
   * 只在教练范围开着、有教练设了名单时才读；教练范围按「结束时的负责人」认这些项目（E-1220），没读 = 按现在的负责人
   */
  已结项转手?: ReadonlyMap<string, { 现: string; 结束时: string }>;
};

/** 新建限角色开关存的 Setting 键（只有系统管理员能拨，设置 → 组织架构 → 功能开关） */
export const 新建限角色开关key = "enterprise.create_roles.on";
/** 新建限角色开着时能新建客户、线索的业务角色（多角色取并集；其余角色都不能新建，包括销售管理、市场管理、总管理） */
export const 能新建的业务角色: readonly 业务角色[] = ["sales", "channel_ops", "project_ops"];

/** 回收站副手名单存的 Setting 键（设置页存 JSON 数组；手写的逗号串也认） */
export const 回收站副手键 = "enterprise.trash_helpers";
/** 只看某人存的 Setting 键（JSON {本人 userId: 那个人 userId}），设置页「组织架构」里配 */

export const 只看某人键 = "enterprise.watch_only";
/** 系统管理员标记存的 Setting 键（JSON 数组 userId）：成员管理里总管理那一格的「系统管理员」开关写它 */
export const 系统管理员标记键 = "enterprise.sysadmin_flag";
/** 无主线索复核人存的 Setting 键（JSON 字符串 userId）：设置页「组织架构」里配，默认空（= 系统管理员） */
export const 无主线索复核人键 = "enterprise.orphan_lead_reviewer";
/** 可标已开票名单存的 Setting 键（JSON 数组 userId）：设置页「组织架构」里配，默认空（= 只有系统管理员能勾） */
export const 可标已开票键 = "enterprise.invoice_markers";

/** Setting 原文：JSON 解得开就解（setSetting 存的），解不开当原样字符串（库里手写的逗号串） */
function 解码(v: string | null | undefined): unknown {
  if (!v) return null;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

/** 名单原文里的 userId（不按在职过滤）：设置页要看到名单里已停用的人，服务端保存时也要认「本来就在名单里」 */
export function 名单原文ids(v: string | null | undefined): string[] {
  const 解 = 解码(v);
  const 们 = Array.isArray(解) ? 解 : typeof 解 === "string" ? 解.split(",") : [];
  return 们.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean);
}

/** userId 名单（JSON 数组，或手写的逗号串）：只留在职的 */
function 解名单(v: string | null | undefined, org: 组织): Set<string> {
  const 解 = 解码(v);
  const 们 = Array.isArray(解) ? 解 : typeof 解 === "string" ? 解.split(",") : [];
  return new Set(们.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter((x) => org.成员.has(x)));
}

/**
 * 读完 Setting 后补上组织里的几份名单（org.ts 读组织、visibility.ts 算 共用）：回收站副手（逗号串）、只看某人（JSON）、系统管理员标记（JSON 数组）。
 * 标记没传（undefined）= 不动 org 上原有的，传 null = 没设
 */
export function 填组织设置(org: 组织, 副手: string | null | undefined, 只看: string | null | undefined, 标记?: string | null, 无主复核人?: string | null, 可标?: string | null): 组织 {
  org.回收站副手 = 解名单(副手, org);
  org.只看某人 = 规整只看某人(只看, org);
  if (标记 !== undefined) org.系统管理员标记 = 解名单(标记, org);
  if (无主复核人 !== undefined) org.无主线索复核人 = 解一个人(无主复核人, org);
  if (可标 !== undefined) org.可标已开票 = 解名单(可标, org);
  return org;
}

/** 单个 userId 的设置（JSON 字符串或手写原样）：在职才留，不然 null */
function 解一个人(v: string | null, org: 组织): string | null {
  const 解 = 解码(v);
  const id = typeof 解 === "string" ? 解.trim() : "";
  return id && org.成员.has(id) ? id : null;
}

/**
 * 系统管理员（V3.5.1 P-判定-03、P-判定-06）：业务角色有总管理（director），并且 没设业务线，或 带着系统管理员标记。
 * 两个身份并存：设了业务线又带标记的，同时是那条线的条线总管理（line-viewer.ts 条线的线）。
 * 纯函数，permissions.ts 是系统管理员、view-as.ts 能切换视图 都走这里；老规矩（不是企业版）在 permissions.ts 里另判
 */
export function 是系统管理员of(org: 组织, userId: string): boolean {
  const m = org.成员.get(userId);
  return !!m && m.角色们.includes("director") && (!m.line || !!org.系统管理员标记?.has(userId));
}

/** 能管设置的系统管理员：是系统管理员、没勾「不管设置」（同 permissions.ts 能进设置）。组织架构、成员管理、停用的「留一位」守卫都按这个数 */
export const 能管设置of = (org: 组织, userId: string): boolean => 是系统管理员of(org, userId) && !org.成员.get(userId)?.不管设置;
/** 「留一位」守卫那一句；事务里写完重查不过就抛 留一位系统管理员错，事务回滚，调用方换成这句话回给界面 */
export const 留一位系统管理员话 = "至少要留一位能管设置的系统管理员（业务角色总管理、是系统管理员、没勾「不管设置」）";
export class 留一位系统管理员错 extends Error {}
/** 还有没有一位能管设置的系统管理员；一位都没有就没人能再改角色、进设置了 */
export const 有人能管设置 = (org: 组织, 除了?: string): boolean => [...org.成员.keys()].some((id) => id !== 除了 && 能管设置of(org, id));

/**
 * 解析 enterprise.watch_only（{本人: 那个人}）：本人、那个人都在库里（在职或已停用）、不是同一个人才留；存坏了当没设。
 * 本人停用也留：停用的人登不进来，留着不露数据；不留的话设置页保存会把映射冲掉，启用后收窄还是放宽说不准（总控 12-21 采纳审查 a）。
 * 那个人停用了照留（T-0676，同 E-1456 A / E-1432 精神：停用人的数据对原来看得到的人继续只读可见）：不留的话读时退回普通市场管理，
 * 设置页下一次保存（整张表规整后覆盖）还会把这条永久冲掉
 */
export function 规整只看某人(value: unknown, org: 组织): Map<string, string> {
  const m = new Map<string, string>();
  let o: unknown = typeof value === "string" ? 解码(value) : value;
  // setSetting 再包一层 JSON：解出来还是字符串就再解一次
  if (typeof o === "string") o = 解码(o);
  if (!o || typeof o !== "object" || Array.isArray(o)) return m;
  for (const [k, v] of Object.entries(o)) if (typeof v === "string" && k !== v && (org.成员.has(k) || !!org.停用的?.has(k)) && (org.成员.has(v) || !!org.停用的?.has(v))) m.set(k, v);
  return m;
}

/**
 * 账号角色 → 业务角色的老对照：管理员 → 总管理员，主管 → 销售管理，其余 → 销售。
 * 11-01 起**不再拿来兜底权限**（没设业务角色 = 没权限，见 建组织）；只剩设置页「从账号角色带一个初始勾选」这类提示用
 */
export function 推业务角色(账号角色: string | null | undefined): 业务角色 {
  return 账号角色 === "ADMIN" ? "director" : 账号角色 === "MANAGER" ? "sales_mgr" : "sales";
}

/**
 * EntMember.bizRole 存逗号串（10-27：业务角色可多选，不加字段）：拆开、丢掉不认识的、去重、按固定顺序排。
 * 老数据就是一个角色，拆出来还是它自己。
 */
export function 拆角色(s: string | null | undefined): 业务角色[] {
  const 有 = new Set(String(s ?? "").split(",").map((x) => x.trim()));
  return 角色顺序.filter((r) => 有.has(r));
}
/** 存回库里的样子；空数组 = 空串（调用方自己挡） */
export const 合角色 = (们: readonly string[]): string => 拆角色(们.join(",")).join(",");

const 是业务线 = (x: unknown): x is 业务线 => x === "内贸" || x === "外贸";

export function 建组织(
  users: readonly { id: string; role: string; active: boolean; title?: string | null }[],
  members: readonly { userId: string; deptId: string | null; bizRole: string; line: string | null; bothLines?: boolean | null; canCoach?: boolean | null; managerId: string | null; dottedManagerId: string | null; noSettings?: boolean | null }[],
  depts: readonly 组织部门[],
  接任们?: readonly 接任行[],
): 组织 {
  const 行 = new Map(members.map((m) => [m.userId, m]));
  const 部门 = new Map(depts.map((d) => [d.id, d]));
  const 成员 = new Map<string, 组织成员>();
  const 离职上级 = new Map<string, string>();
  const 离职虚线上级 = new Map<string, string>();
  const 离职角色 = new Map<string, 业务角色[]>();
  const 停用的 = new Set<string>();
  for (const u of users) {
    if (!u.active) {
      停用的.add(u.id);
      const 上 = 行.get(u.id)?.managerId;
      if (上 && 上 !== u.id) 离职上级.set(u.id, 上);
      const 虚 = 行.get(u.id)?.dottedManagerId;
      if (虚 && 虚 !== u.id) 离职虚线上级.set(u.id, 虚);
      const 角 = 拆角色(行.get(u.id)?.bizRole);
      if (角.length) 离职角色.set(u.id, 角);
      continue;
    }
    const m = 行.get(u.id);
    // 11-01 用户定「兜底不留，没设业务角色就没权限」：没有 EntMember 行、或角色串是空的 = 角色们空着，不再按账号角色推
    const 角色们 = 拆角色(m?.bizRole);
    成员.set(u.id, {
      userId: u.id,
      // 部门被删了的当没分部门
      deptId: m?.deptId && 部门.has(m.deptId) ? m.deptId : null,
      bizRole: 角色们[0] ?? null,
      角色们,
      line: m && 是业务线(m.line) ? m.line : null,
      两边: !!m?.bothLines && !是业务线(m.line),
      ...(m?.canCoach === false ? { 教练关了: true as const } : {}),
      managerId: m?.managerId ?? null,
      dottedManagerId: m?.dottedManagerId ?? null,
      不管设置: !!m?.noSettings,
      职位: (u.title ?? "").trim(),
    });
  }
  const 接任来源 = 建接任表(接任们);
  const 接任快照 = 建快照表(接任们);
  return { 成员, 部门, 离职上级, 离职虚线上级, 离职角色, 停用的, ...(接任来源 ? { 接任来源 } : {}), ...(接任快照 ? { 接任快照 } : {}) };
}

/**
 * 直属上级（11-03 C10-1 定）：只认手填的「直属上级」（managerId）。没填、填的人停用了、填的是自己 = 没有上级，
 * 不再按部门往上找销售管理。权限（上级看下属、转让、办离职）、通知、卡点、提成都只认这一处
 */
export function 直属上级of(org: 组织, userId: string): string | null {
  const m = org.成员.get(userId);
  if (!m?.managerId || m.managerId === userId || !org.成员.has(m.managerId)) return null;
  return m.managerId;
}

/**
 * 这件事要告诉谁（通知用）：负责人 + 他的直属上级。只留在职的（org.成员 只有在职的）、去重、去掉操作者。
 * 负责人停用了：改发他停用前手填的直属上级（还在职才算），同三态 T12（审核 11-18 通知 P2-7：原来谁都不发，挂着没交接的没人知道）
 */
export function 负责人和上级(org: 组织, ownerId: string, 排除?: string): string[] {
  const 们 = [ownerId, 直属上级of(org, ownerId) ?? 离职直属上级(org, ownerId), ...停用没上级兜底(org, ownerId)].filter((id): id is string => !!id && org.成员.has(id) && id !== 排除);
  return [...new Set(们)];
}

/** 只该发给负责人本人的通知：他在职就是他；停用了改发停用前的直属上级（在职才算），上级也不在了推系统管理员（M-公海-49） */
export function 在职负责人或上级(org: 组织, ownerId: string): string[] {
  if (org.成员.has(ownerId)) return [ownerId];
  const 上 = 离职直属上级(org, ownerId);
  return 上 ? [上] : 停用没上级兜底(org, ownerId);
}

/** 负责人停用了、停用前的直属上级也不在职（或没填）：推系统管理员（M-公海-49，审核 11-18 通知 P2-7）。别的情况 = 空 */
function 停用没上级兜底(org: 组织, ownerId: string): string[] {
  if (!org.停用的?.has(ownerId) || 离职直属上级(org, ownerId)) return [];
  return [...org.成员.keys()].filter((id) => 是系统管理员of(org, id));
}

/** 虚线上级：只认显式指定的，停用了 = 没有 */
export function 虚线上级of(org: 组织, userId: string): string | null {
  const d = org.成员.get(userId)?.dottedManagerId;
  return d && d !== userId && org.成员.has(d) ? d : null;
}

/** 顺着「上级」往下走出所有下属（不含自己），成环不会转圈。层数 1 = 只要直接下属 */
function 下属(org: 组织, 上级of: (org: 组织, id: string) => string | null, 我: string, 层数: number): Set<string> {
  const 下面 = new Map<string, string[]>();
  for (const id of org.成员.keys()) {
    const up = 上级of(org, id);
    if (up) 下面.set(up, [...(下面.get(up) ?? []), id]);
  }
  const 结果 = new Set<string>();
  const 见过 = new Set([我]);
  let 这层 = [我];
  for (let 层 = 0; 层 < 层数 && 这层.length; 层++) {
    const 下层: string[] = [];
    for (const a of 这层) for (const b of 下面.get(a) ?? []) if (!见过.has(b)) { 见过.add(b); 结果.add(b); 下层.push(b); }
    这层 = 下层;
  }
  return 结果;
}

/** 实线下属：直属上级链往下，默认整条链 */
export const 实线下属 = (org: 组织, 我: string, 层数 = Infinity) => 下属(org, 直属上级of, 我, 层数);
/** 实线隔级下属（直属一级以外的实线下属；E-1292 / E-1293：他们建的客户，市场管理也不许在它下面直接建项目，同虚线客户） */
export const 实线隔级下属 = (org: 组织, 我: string): Set<string> => { const 直 = 下属(org, 直属上级of, 我, 1); return new Set([...下属(org, 直属上级of, 我, Infinity)].filter((x) => !直.has(x))); };
/** 虚线下属：只顺虚线往下（A 虚线管 B、B 虚线管 C，A 也看 C），同团队版 虚线上级规则 */
export const 虚线下属 = (org: 组织, 我: string, 层数 = Infinity) => 下属(org, 虚线上级of, 我, 层数);

/**
 * 全部下级（上下级第一步「只改看」，E-1228）：从我出发，实线边、虚线边混着走、不限层数，成环不转圈。
 * - 实线：只顺直属上级链往下（同 实线下属）；**写范围只认它**，不放大
 * - 经虚线：路上至少走过一条虚线边才到得了的人（含「实线下属的虚线下属」「虚线下属的实线下属的虚线下属」……）；
 *   和 实线 可以重叠（同一个人既在实线链上、又被虚线管着，按虚线算，不按业务线滤，同原来）。
 * 「看」的范围 = 实线（按线滤）∪ 经虚线；「改」不用这个函数。结果都不含自己。
 */
export function 全部下级(org: 组织, 我: string): { 实线: Set<string>; 经虚线: Set<string> } {
  const 实 = new Map<string, string[]>();
  const 虚 = new Map<string, string[]>();
  for (const id of org.成员.keys()) {
    const a = 直属上级of(org, id);
    if (a) 实.set(a, [...(实.get(a) ?? []), id]);
    const d = 虚线上级of(org, id);
    if (d) 虚.set(d, [...(虚.get(d) ?? []), id]);
  }
  const 走 = (起点: Iterable<string>, 边们: Map<string, string[]>[], 禁?: string): Set<string> => {
    const 见过 = new Set<string>(起点);
    let 这层 = [...见过];
    while (这层.length) {
      const 下层: string[] = [];
      for (const a of 这层) for (const 边 of 边们) for (const b of 边.get(a) ?? []) if (b !== 禁 && !见过.has(b)) { 见过.add(b); 下层.push(b); }
      这层 = 下层;
    }
    return 见过;
  };
  const 实线 = 走([我], [实]);
  实线.delete(我);
  // 任何边都能走到的人 = 虚线边的合法起点；从它们的虚线下属出发，再混着往下走
  const 全 = 走([我], [实, 虚]);
  const 虚起点 = new Set<string>();
  for (const a of 全) for (const b of 虚.get(a) ?? []) 虚起点.add(b);
  // 虚线上级同时是自己的实线下属（设置页不拦这种环）时，自己会成虚线起点、把全部实线下属都带成「经虚线」：走之前排除自己，途中也不再回到自己
  虚起点.delete(我);
  const 经虚线 = 走(虚起点, [实, 虚], 我);
  经虚线.delete(我);
  return { 实线, 经虚线 };
}

/**
 * 企业版管理员类别（10-24）：销售管理 / 市场管理 / 总管理员；别的角色 = 不是管理员。
 * 11-01 晚拆开：总管理员只有 director；admin（管理员）单列一类「管理员」= 看全部、只读（lib/enterprise/permissions.ts 只读角色），
 * 所以问「能不能改」时 .has("总管理员") 不再放 admin 进来
 */
export type 管理员类别 = "销售管理" | "市场管理" | "总管理员" | "管理员";
/** 兼几个角色的人，几类都算（10-27）：销售管理兼市场管理的，两边的权都有 */
export function 管理员类别们of(org: 组织, userId: string): Set<管理员类别> {
  const 们 = new Set<管理员类别>();
  // 设了「只看某人」的人角色挂着也不算任何一类管理员（V3.5.1 市管特例，11-03）：不收复核、满额 / 待分配提醒，不管渠道、不做市场复核
  if (org.只看某人?.has(userId)) return 们;
  const 角 = org.成员.get(userId)?.角色们 ?? [];
  // 兼管理员（兼销售 / 销售管理，P-角色-02）按所兼角色算：不再记「管理员」这一类（它在这里的意思是「只读」，会让他新建客户时能选别人当负责人）
  const 兼 = 是兼管理员们(角);
  for (const r of 角) {
    if (r === "director") 们.add("总管理员");
    else if (r === "admin") { if (!兼) 们.add("管理员"); }
    else if (r === "sales_mgr") 们.add("销售管理");
    else if (r === "marketing_mgr") 们.add("市场管理");
  }
  return 们;
}
/** 市场复核要看的项目：创建人、负责人，再带上客户创建人（CustomerCreator）；读库时用 市场复核要读的 一起取 */
export type 复核看的项目 = {
  creatorId?: string | null; ownerId: string; customer?: { creator?: { userId: string } | null } | null;
  /** E-1006：销售初判是别人代判的（创建人 / 直属上级 / 总管理代判）时那位的 id；复核名单排除他，不自问自答（Even） */
  代判人?: string | null;
};
/** 从验证行认出「初判是谁代判的」：初判记录写着「创建人代判 / 直属上级代判 / 总管理代判」开头；不是代判 = null */
export function 初判代判者(v: { verifiedById?: string | null; verifyNote?: string | null } | null | undefined): string | null {
  return v?.verifiedById && /^(创建人|直属上级|总管理)代判/.test(v.verifyNote ?? "") ? v.verifiedById : null;
}
/** 读项目时并进 select：市场复核人们 要的那几格 */
export const 市场复核要读的 = { creatorId: true, ownerId: true, customer: { select: { creator: { select: { userId: true } } } } } as const;

/** 市场成员（只认业务角色）：有渠道运营 / 市场管理、不兼销售（兼任按销售算，同 客户在市场手里）；设了「只看某人」的不算 */
export function 是市场成员of(org: 组织, id: string | null | undefined): boolean {
  if (!id || org.只看某人?.has(id)) return false;
  return 角色们算市场成员(org.成员.get(id)?.角色们 ?? []);
}
/** 市场成员的角色判定（纯函数，是市场成员of 和设置页展示共用，不要在别处另写一份） */
export function 角色们算市场成员(们: readonly string[]): boolean {
  return 们.some((r) => r === "marketing_mgr" || r === "channel_ops") && !们.some((r) => r === "sales" || r === "sales_mgr");
}

/**
 * 兼管理角色（条线总管理 director、销售管理 sales_mgr；系统管理员也是 director）手动指定不按市场那几道挡限人（11-18 用户「按之前的口径」）：
 * 不按分配方向（P-转-26 末句，Even 11-18 问 1 选 A）、不走市场分配指定挡（接手人照 P-转-01）。一人多角色取并集、任一角色放行（P-判定-01）
 */
export const 管理指定不限of = (org: Pick<组织, "成员">, id: string): boolean =>
  (org.成员.get(id)?.角色们 ?? []).some((r) => r === "director" || r === "sales_mgr");

/**
 * 「市场复核」谁能拍、通知发给谁（同一份名单，收到通知的人一定拍得了）。11-05 客户定 P-线索-03，11-18 补兜底（审核 11-18 §3.5）：
 * 1. 项目创建人这条链：创建人在职、是市场成员、不是负责人 → 他本人；他的直属上级是市场管理 → 那位（离职的人按离职前手填的那位）。
 *    建的人自己就是负责人（初判是他判的，不复核自己）只剩直属市场管理。两个都有就两个都能拍
 * 2. 第 1 步一个都找不到（创建人是 system 补建的、停用了又没有直属市场管理、不是市场成员比如总管理建的）：客户创建人照第 1 步再找一遍
 * 3. 还找不到：设置里的「无主线索复核人」（在职、不是负责人）
 * 4. 最后：系统管理员（是系统管理员of）。
 * 别的市场管理不能复核。虚线上级接手等虚线上级能操作以后再加（迭代备忘）
 */
export function 市场复核人们(org: 组织, p: 复核看的项目): string[] {
  const 市管 = (id: string) => 管理员类别们of(org, id).has("市场管理");
  const 一条链 = (c: string | null | undefined): string[] => {
    if (!c) return [];
    const 在 = org.成员.has(c);
    const 出: string[] = [];
    if (在 && c !== p.ownerId && c !== p.代判人 && 是市场成员of(org, c)) 出.push(c);
    // 在职的不是市场成员（总管理、销售建的）：整条链不算，交下一步
    if (在 && !是市场成员of(org, c)) return [];
    const 上 = 在 ? 直属上级of(org, c) : 离职直属上级(org, c);
    if (上 && 市管(上) && 上 !== p.代判人 && !出.includes(上)) 出.push(上);
    return 出;
  };
  const 项目链 = 一条链(p.creatorId);
  if (项目链.length) return 项目链;
  const 客户链 = 一条链(p.customer?.creator?.userId);
  if (客户链.length) return 客户链;
  const 兜 = org.无主线索复核人;
  // 回退口径待 Even 定（见下方最后一步）
  if (兜 && org.成员.has(兜) && 兜 !== p.ownerId && 兜 !== p.代判人) return [兜];
  // 回退口径待 Even 定：排除代判人后一个都不剩时，现在回退给代判人本人（他自问自答）
  const 管们 = [...org.成员.keys()].filter((id) => 是系统管理员of(org, id) && id !== p.代判人);
  return 管们.length ? 管们 : [...org.成员.keys()].filter((id) => 是系统管理员of(org, id));
}

/** 能不能拍「市场复核」：在 市场复核人们 里（通知、拍板、待我复核列表都走这一份） */
export function 能市场复核(org: 组织, me: string, p: 复核看的项目): boolean {
  return 市场复核人们(org, p).includes(me);
}
/** 离职（停用）的人离职前手填的直属上级，且那位还在职 */
export function 离职直属上级(org: 组织, userId: string): string | null {
  const 上 = org.离职上级?.get(userId);
  return 上 && org.成员.has(上) ? 上 : null;
}
/** 最高的那一类：总管理员 > 销售管理 > 市场管理 > 管理员（只读）；只问「是不是总管理员 / 是不是管理员」时用，问别的类用 管理员类别们of */
export function 管理员类别of(org: 组织, userId: string): 管理员类别 | null {
  const 们 = 管理员类别们of(org, userId);
  return 们.has("总管理员") ? "总管理员" : 们.has("销售管理") ? "销售管理" : 们.has("市场管理") ? "市场管理" : 们.has("管理员") ? "管理员" : null;
}

/** 部门在第几层（一级部门 = 1，null = 顶上 = 0）；断链、成环 = Infinity */
export function 部门层数(部门: ReadonlyMap<string, 组织部门>, id: string | null): number {
  let n = 0;
  for (let cur = id; cur; cur = 部门.get(cur)!.parentId) {
    if (!部门.has(cur) || ++n > 部门最多层数 + 1) return Infinity;
  }
  return n;
}
/** 子树最深几层（自己 = 1）；成环的那一圈不往下走 */
function 子树深(部门: ReadonlyMap<string, 组织部门>, id: string, 见过 = new Set<string>()): number {
  见过.add(id);
  const 下面 = [...部门.values()].filter((d) => d.parentId === id && !见过.has(d.id));
  return 1 + Math.max(0, ...下面.map((d) => 子树深(部门, d.id, 见过)));
}

/**
 * 建部门（id = null）或把部门挪到 parentId 底下之前查一遍：返回出错原因，null = 可以。
 * 规则同团队版：挪完整棵子树仍不超过 部门最多层数 层、不能挪到自己或自己的下级部门底下。
 */
export function 部门挪动问题(部门: ReadonlyMap<string, 组织部门>, id: string | null, parentId: string | null): string | null {
  if (parentId && !部门.has(parentId)) return "上级部门不存在";
  if (id) {
    if (!部门.has(id)) return "部门不存在";
    for (let cur = parentId, i = 0; cur && i < 部门最多层数 + 2; cur = 部门.get(cur)?.parentId ?? null, i++) {
      if (cur === id) return "不能挪到自己或自己的下级部门底下";
    }
  }
  const 深 = id ? 子树深(部门, id) : 1;
  return 部门层数(部门, parentId) + 深 > 部门最多层数 ? `部门最多 ${部门最多层数} 层` : null;
}

/**
 * 给 userId 设直属 / 虚线上级之前查一遍：返回出错原因，null = 可以（上级 = null 是清掉，总是可以）。
 * 不能是自己、不能是停用的人、不能是自己（实线 / 虚线）链上的下属——否则上级链成环，谁也管不到谁。
 */
export function 上级设置问题(org: 组织, userId: string, 上级: string | null, 种类: "直属" | "虚线"): string | null {
  if (!上级) return null;
  if (!org.成员.has(userId)) return "这个人不在职";
  if (上级 === userId) return "上级不能是自己";
  if (!org.成员.has(上级)) return "选的上级不在职";
  if (种类 === "直属" && org.只看某人?.has(上级)) return "选的人设了「只看某人」，不能当别人的实线上级";
  const 下面 = 种类 === "直属" ? 实线下属(org, userId) : 虚线下属(org, userId);
  return 下面.has(上级) ? `选的人是他的${种类 === "直属" ? "" : "虚线"}下属，不能反过来当他的上级` : null;
}
