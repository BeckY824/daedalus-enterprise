/**
 * 团队版项目模式 1a 的读写（2026-10-23，D-31）。取值规矩在 lib/project-core/nodes.ts，界面的写在 app/(app)/projects/actions.ts。
 * 这里不管登录、不管开关，只管「谁能改」和「改了留什么痕」，方便单测直接调。
 */
import { 读答复 } from "@/lib/biz-core/reject-reason";
import { 退回解锁拦 } from "./node-back-gate";
import { 改节点计时 } from "@/lib/biz-core/step-timing";
import { 带交接痕于 } from "@/lib/biz-core/offboard-trace";

import { Prisma, type Project } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 分段查 } from "../sql-chunk";
import type { 看到值 } from "@/lib/project-core/edit-seen";
import { 查完再写 } from "../check-then-write";
import { 改节点问题, 原因上限, 要写原因, 终止结局, 下一步, 节点序号, 是往前推, 字典of, 本套位置, 本套名, 同名们, 是交付, 结局叫法, type 位置 } from "@/lib/project-core/nodes";
import { 被并项目拦 } from "@/lib/biz-core/project-merge-guard";
import { 入组结束话, 进程被改过话 } from "@/lib/project/apply-ended-words";
import { 还差, 必填叫法, 节点推进生效, 项目按必填走, 节点推进管, 只管新建之后, 节点必填, 按必填走, 有效线索判定, 有效沟通还差, type 必填数据 } from "@/lib/biz-core/required";
import { 是导入项目 } from "@/lib/project-core/imported-db";
import { type 向导项目 } from "./wizard";
import { 负责人可推, type 组织规则 } from "@/lib/project-core/org-rules";
import { 企业版推进关, 有效线索节点, 缺本节点沟通, 要读底价, 发货撤回理由 } from "@/lib/biz-core/stage-gates";
import { 记必填拦截, type 拦截入口, type 拦截种类 } from "@/lib/biz-core/required-block";
import { 等复核拦, 复核判死拦 } from "@/lib/biz-core/lead-verify-guard";
import { 有规矩 } from "@/lib/house-rules";
import { 能力, 能力表 } from "@/lib/capability";
import { 直属上级of, 权限组织, type 组织 } from "@/lib/biz-core/org";

import { 进订单签约 } from "./sign-date";
import { 能放回公海 as 能放回公海判, 是系统管理员, 只读角色, 有业务角色, 只看的人, 只看换话, 有教练身份, 能看项目, 权限项目选, 带已加入 } from "@/lib/biz-core/permissions";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 请归原因, 登结束原因 } from "@/lib/biz-core/reason-write";
import type { 手写结束原因 } from "@/lib/biz-core/reason-write";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 挡改设置 } from "@/lib/biz-core/edit-perm";
import { 已签收物流状态 } from "@/lib/biz-core/dict";
import type { 已签收认法结果 } from "@/lib/biz-core/dict";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 拼备注 } from "@/lib/project-core/note-join";
import { 是仅记录用 } from "@/lib/project-core/system-created";
import { 系统 } from "@/lib/project-core/timeout";

import { recordAudit } from "../audit";
import { 看全部, 系统写 } from "../team-scope";
import { 正在切换视图, 视图中跳过, 视图只读错误 } from "@/lib/biz-core/view-as";
import { 下一步文字上限 } from "@/lib/project-core/project-fields";
import { 改项目节点 } from "@/lib/biz-core/node-write";
import { 记推记号 } from "@/lib/project-core/follow-push-mark";
import { 客户在公海不能改回话 } from "@/lib/project-core/pool-rules";
import { 字段权限of, 改不了的话 } from "@/lib/biz-core/field-perm";
import { 读产品需求 } from "./profile-rules";
import type { 项目级别和地址, 项目成交钱 } from "./profile-rules";
import { 读状态选项 } from "@/lib/biz-core/status-dict-read";
import { 备货状态们 } from "@/lib/biz-core/proj-fields";
import type { 项目新字段, 备货单号 } from "@/lib/biz-core/proj-fields";
import { 客户状态自动, 跟着项目重算, 项目变了重算 } from "@/lib/biz-core/cust-status-auto-db";

import { 项目口 } from "@/packs/project-steps";

import { 卡点随项目换人 } from "@/lib/biz-core/blocker-move";
import { 移出组员接手理由 } from "@/lib/biz-core/blocker-owner";
import { 改写合同列 } from "./contracts-db";
import { 待分配占位, 待分配不能动 } from "@/lib/biz-core/await-assign";
import { 隐藏潜客培育不能进, 入组申请状态, 入组申请有效天, 申请已过期, 原下一步备注 } from "@/lib/project-core/db";
import type { 谁 } from "@/lib/project-core/db";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 记转让 } from "@/lib/biz-core/owner-trace-write";
export type 结果 = { ok: true } | { ok: false; error: string };

/** 组员角色字典的默认 4 个。字典空着时第一次读顺手建上（迁移只建表、不写数据） */
export const 默认角色们 = ["产品研发", "售后", "商务方案", "项目经理"] as const;
/** 默认 4 个角色的固定 id：每台机器建出来的一样，团队版同步（1b）按 id 对得上 */
export const 默认角色id: Record<(typeof 默认角色们)[number], string> = { 产品研发: "rd", 售后: "after-sales", 商务方案: "solution", 项目经理: "pm" };
/** 企业版的默认 6 个（10-26 用户：「可以，后续也可以自定义角色即可」）：管理员在后台照样能加、改名 */
export const 企业版默认角色们 = ["项目组长", "产品顾问", "研发顾问", "项目顾问", "项目助理", "售后支撑"] as const;
export const 企业版默认角色id: Record<(typeof 企业版默认角色们)[number], string> = {
  项目组长: "ent-lead", 产品顾问: "ent-product", 研发顾问: "ent-rd", 项目顾问: "ent-consult", 项目助理: "ent-assist", 售后支撑: "ent-after-sales",
};
export const 角色名上限 = 20;

/**
 * 能改组员（换角色、移出、拉人）：能管项目的人；企业版公海里的项目再加上系统管理员（X-72、P-组员-01，公海项目没负责人、能管项目都是 false）
 */
export function 能改组员(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null): boolean {
  return 能管项目(me, p, org) || (有规矩("项目") && !!p.pooledAt && 是系统管理员(me, org));
}
/**
 * 能往项目组里加人（V3.5.1）：能管项目的人；企业版再加上已进组的项目组员（project_ops，不是负责人也能拉人），公海里的不算。
 * 组员拉的人照旧发邀请、对方同意才进组，并通知负责人
 */
export function 能加组员(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null, 我在组里: boolean): boolean {
  if (能改组员(me, p, org)) return true;
  return 有规矩("项目") && !!org && 我在组里 && !p.pooledAt && 有业务角色(me, org, "project_ops") && !只读角色(me, org) && !只看的人(org, me.id);
}
/** 节点这一块和别的内容一个口径（11-01 起直属上级、总管理不再代推，C2） */
export const 能改节点 = 能管项目;
export const 只有负责人改进程 = "只有项目负责人或系统管理员能改进程（上级、条线总管理只能看、转让）";
/** 客户整体进了公海：有结局的项目（交付结清、丢单……pooledAt 永远空，不跟客户进公海）不能改回进程，不然公海客户名下冒出在推项目（同 记售后回访 按客户判公海）。话放在 pool-rules（项目页灰按钮也用） */
export { 客户在公海不能改回话 };

/**
 * 企业版 D-37：负责人有直属上级时，手动往前推节点只给这位直属上级、老板和组织里的总管理员；负责人本人、隔级上级、
 * 虚线上级（D-39 只读）都不行，本人填齐必填照样自动推。往后退、点结局、进异常不归这条管。
 * 负责人没设直属上级（组织还没配）照旧，免得谁都推不动。org = null（不是企业版）→ 不拦。
 * 返回拦下的话，null = 能推
 */
/**
 * 「直属才能推」跟「按组织架构看客户」开关走（F10，10-25 实测）：开关关着就是团队版，谁的项目谁推，
 * 往前推不给 拿到 null。直属上级能改节点、能代管必填（能改节点 / 代管节点）不跟这个开关，照旧给
 */
export async function 直属才推(org: 组织 | null): Promise<组织 | null> {
  return org && (await 规则开着("按组织看客户")) ? org : null;
}

/**
 * 往前推这一步拦不拦（只管「推进权限」这条规则，谁能改节点另由 能改节点 / 上级只推 管，两样都过才推得动）：
 *   - 负责人可推（组织规则 阶段.推进权限，10-26 决定 #18，默认）：负责人本人往前推；系统管理员能改节点也能推。
 *     11-01 C2 起直属上级只看、只转让——这里对上级、总管理返回 null 只是不在这一步拦，能改节点 已经不给上级
 *   - 仅上级推：负责人有直属上级时只给直属上级（上级只推）和总管理往前推
 */
export function 往前推不给(me: 谁, ownerId: string, org: 组织 | null, 负责人可推 = false): string | null {
  if (!org || (负责人可推 && me.id === ownerId)) return null;
  const 上级 = 直属上级of(org, ownerId);
  if (!上级 || me.id === 上级 || 是系统管理员(me, org)) return null;
  return me.id === ownerId ? (只读角色({ id: 上级 }, org) ? "往前推进程要由总管理来推" : "往前推进程要由你的直属上级来推") : 负责人可推 ? "只有负责人能往前推进程" : "只有负责人的直属上级能往前推进程";
}

/** 企业版「仅上级推」：没在公海、我是负责人的直属上级（只读角色：纯教练、只读管理员不算，不顺延）→ 这一步能往前推（只往前推，改节点里另拦往后退、点结局） */
export function 上级只推(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, 推的组织: 组织 | null, 规则: 组织规则): boolean {
  return 有规矩("项目") && !!推的组织 && !负责人可推(规则) && !p.pooledAt && 直属上级of(推的组织, p.ownerId) === me.id && !只看的人(推的组织, me.id) && !只读角色(me, 推的组织);
}

/** 组员角色字典：按排序列出（停用的也列，界面自己挑），空着就先建默认的（企业版 6 个，别的版本 4 个） */
export async function 角色字典(db: Prisma.TransactionClient = prisma) {
  // 先取列表，有行就直接用（11-12 客户详情速度：原来每次先数一遍再取，两句）；空着才建默认、再取
  const 有 = await db.projectRole.findMany({ orderBy: [{ sort: "asc" }, { createdAt: "asc" }] });
  if (有.length) return 有;
  // 两个窗口同时第一次读：按名字 upsert，后到的那个什么都不改
  const 种子: [string, string][] = 有规矩("项目")
    ? 企业版默认角色们.map((n) => [企业版默认角色id[n], n])
    : 默认角色们.map((n) => [默认角色id[n], n]);
  // 切换视图（只读预览）：不落库，内存里给默认的
  if (await 视图中跳过()) return 种子.map(([id, name], sort) => ({ id, name, sort, active: true, createdAt: new Date(0) }));
  // 系统写：管理员（admin，只读）打开页面时也得建得上
  await 系统写(async () => {
    for (const [i, [id, name]] of 种子.entries()) {
      await db.projectRole.upsert({ where: { name }, update: {}, create: { id, name, sort: i } });
    }
  });
  return db.projectRole.findMany({ orderBy: [{ sort: "asc" }, { createdAt: "asc" }] });
}

/**
 * 两本字典谁能改：不是企业版只有老板（和项目模式开关同一条规矩）；
 * 企业版按「后台设置谁能改」的「异常类别、组员角色、企业选项字典」一行，默认老板和总管理员（B2 第 6 条，10-26）
 */
async function 挡字典(me: 谁, 叫法: string): Promise<string | null> {
  const 挡 = await 挡改设置(me, "字典");
  return 挡 && `${叫法}${挡}`;
}

function 规整角色名(name: unknown): string | { error: string } {
  const n = typeof name === "string" ? name.trim() : "";
  if (!n) return { error: "角色名不能空着" };
  if (n.length > 角色名上限) return { error: `角色名请控制在 ${角色名上限} 字以内` };
  return n;
}

/** 加一个角色，排在最后。谁能改见 挡字典 */
export async function 加角色(me: 谁, name: unknown): Promise<结果 & { id?: string }> {
  const 挡 = await 挡字典(me, "组员角色");
  if (挡) return { ok: false, error: 挡 };
  const n = 规整角色名(name);
  if (typeof n !== "string") return { ok: false, ...n };
  return 查完再写(async (tx) => {
    const 有 = await tx.projectRole.findUnique({ where: { name: n } });
    // 停用过的同名角色：重新启用，已经用它的组员接着认
    if (有) {
      if (有.active) return { ok: false as const, error: `已经有「${n}」这个角色了` };
      await tx.projectRole.update({ where: { id: 有.id }, data: { active: true } });
      return { ok: true as const, id: 有.id };
    }
    const 末 = await tx.projectRole.aggregate({ _max: { sort: true } });
    const r = await tx.projectRole.create({ data: { name: n, sort: (末._max.sort ?? -1) + 1 } });
    return { ok: true as const, id: r.id };
  });
}

/** 改角色名 / 停用 / 启用。不删：删了的只停用，已经用它的组员不丢 */
export async function 改角色(me: 谁, id: string, patch: { name?: unknown; active?: boolean }): Promise<结果> {
  const 挡 = await 挡字典(me, "组员角色");
  if (挡) return { ok: false, error: 挡 };
  const data: { name?: string; active?: boolean } = {};
  if (patch.name !== undefined) {
    const n = 规整角色名(patch.name);
    if (typeof n !== "string") return { ok: false, ...n };
    data.name = n;
  }
  if (patch.active !== undefined) data.active = patch.active === true;
  return 查完再写(async (tx) => {
    const r = await tx.projectRole.findUnique({ where: { id: String(id ?? "") } });
    if (!r) return { ok: false as const, error: "这个角色已经不在了，刷新看看" };
    if (data.name && data.name !== r.name && (await tx.projectRole.findUnique({ where: { name: data.name } }))) {
      return { ok: false as const, error: `已经有「${data.name}」这个角色了` };
    }
    await tx.projectRole.update({ where: { id: r.id }, data });
    return { ok: true as const };
  });
}

/** 异常类别字典的默认 3 个（12-03 加「作废」，E-672），固定 id 同角色字典（团队版同步按 id 对得上）。字典空着时第一次读顺手建上 */
export const 默认异常类别们 = ["纠纷取消", "项目停滞", "作废"] as const;
export const 默认异常类别id: Record<(typeof 默认异常类别们)[number], string> = { 纠纷取消: "dispute-cancel", 项目停滞: "stalled", 作废: "void" };

/** 异常类别字典：按排序列出（停用的也列，界面自己挑），空着就先建默认 3 个 */
export async function 异常类别字典(db: Prisma.TransactionClient = prisma) {
  // 同 角色字典：有行直接用，空着才建默认再取
  const 有 = await db.projectExceptionCategory.findMany({ orderBy: [{ sort: "asc" }, { createdAt: "asc" }] });
  if (有.length) return 有;
  if (await 视图中跳过()) return 默认异常类别们.map((name, sort) => ({ id: 默认异常类别id[name], name, sort, active: true, createdAt: new Date(0) }));
  await 系统写(async () => {
    for (const [i, name] of 默认异常类别们.entries()) {
      await db.projectExceptionCategory.upsert({ where: { name }, update: {}, create: { id: 默认异常类别id[name], name, sort: i } });
    }
  });
  return db.projectExceptionCategory.findMany({ orderBy: [{ sort: "asc" }, { createdAt: "asc" }] });
}

function 规整类别名(name: unknown): string | { error: string } {
  const n = typeof name === "string" ? name.trim() : "";
  if (!n) return { error: "类别名不能空着" };
  if (n.length > 角色名上限) return { error: `类别名请控制在 ${角色名上限} 字以内` };
  return n;
}

/** 加一个异常类别，排在最后。谁能改见 挡字典；停用过的同名类别重新启用 */
export async function 加异常类别(me: 谁, name: unknown): Promise<结果 & { id?: string }> {
  const 挡 = await 挡字典(me, "异常类别");
  if (挡) return { ok: false, error: 挡 };
  const n = 规整类别名(name);
  if (typeof n !== "string") return { ok: false, ...n };
  return 查完再写(async (tx) => {
    const 有 = await tx.projectExceptionCategory.findUnique({ where: { name: n } });
    if (有) {
      if (有.active) return { ok: false as const, error: `已经有「${n}」这个类别了` };
      await tx.projectExceptionCategory.update({ where: { id: 有.id }, data: { active: true } });
      return { ok: true as const, id: 有.id };
    }
    const 末 = await tx.projectExceptionCategory.aggregate({ _max: { sort: true } });
    const r = await tx.projectExceptionCategory.create({ data: { name: n, sort: (末._max.sort ?? -1) + 1 } });
    return { ok: true as const, id: r.id };
  });
}

/** 改类别名 / 停用 / 启用。不删：停用的不能再选，已经在用它的项目不丢 */
export async function 改异常类别(me: 谁, id: string, patch: { name?: unknown; active?: boolean }): Promise<结果> {
  const 挡 = await 挡字典(me, "异常类别");
  if (挡) return { ok: false, error: 挡 };
  const data: { name?: string; active?: boolean } = {};
  if (patch.name !== undefined) {
    const n = 规整类别名(patch.name);
    if (typeof n !== "string") return { ok: false, ...n };
    data.name = n;
  }
  if (patch.active !== undefined) data.active = patch.active === true;
  return 查完再写(async (tx) => {
    const r = await tx.projectExceptionCategory.findUnique({ where: { id: String(id ?? "") } });
    if (!r) return { ok: false as const, error: "这个类别已经不在了，刷新看看" };
    if (data.name && data.name !== r.name && (await tx.projectExceptionCategory.findUnique({ where: { name: data.name } }))) {
      return { ok: false as const, error: `已经有「${data.name}」这个类别了` };
    }
    await tx.projectExceptionCategory.update({ where: { id: r.id }, data });
    return { ok: true as const };
  });
}

/** 自动推进了才带上 自动推到（没推的返回和原来一模一样） */
export const 带推进 = (到: string[], 推前?: 推前): { 自动推到?: string[]; 原约?: string } => (到.length ? { 自动推到: 到, ...(推前?.下一步时间 ? { 原约: 推前.下一步时间 } : {}) } : {});

export async function 改节点(
  me: 谁, projectId: string, 到: 位置, 异常?: { categoryId?: string | null; 备注?: string | null },
  选项?: {
    手写原因?: 手写结束原因;
    验证放行?: boolean;
    /** 撤销（11-20 审查）：项目现在应该在的那一格（= 刚推到的）；对不上 = 推完又被人改过，不撤，说一句 */
    期望在?: 位置;
    /** 撤销条点的（退回上一步也带 期望在，不带这个） */
    是撤销?: boolean;
    /** 撤销时带回推之前的下一步（推进 / 完成节点清掉的那一份）；只和 期望在 一起认 */
    恢复下一步?: { 文字?: string | null; 时间?: string | null } | null;
    /** 回 原（改之前在哪、下一步是什么）：项目页撤销条要（改项目节点 带上），别的调用方不要 */
    回原?: boolean;
    /** 被缺必填拦下时记哪个入口（lib/project/required-block.ts）；不给记「其他」 */
    入口?: 拦截入口; 看到在?: (现在: 位置) => void; /* 外层整次计时用（T-0854）：读到项目就报它现在在哪，被拦的也报 */ 签约日期?: string | null; /* 推进到订单时在弹窗里填的签约日期（193） */
    /**
     * 系统代推（线索验证时限到期替负责人落定，P-线索-05）：调用方传 系统 身份进来，这里只跳过「能改节点 / 仅上级推 / 字段权限（阶段只读）」四道谁能推的闸，
     * 必填、推进关、被并拦照旧；缺必填被拦时不写必填拦截记录（不是负责人自己点的）；节点变更的操作人记 系统。不传 = 和原来一样
     */
    系统代推?: boolean;
    /** 系统代推时在节点变更备注末尾补一句（创建人代判：写「X 代判」，项目历史看得出是谁），不传 = 不加 */
    留痕备注?: string;
    /**
     * 市场判定判不合格选终止（E-951）：市场成员建线索当场终止自己刚建、名下暂不分配的项目。只跳过「能改节点」和「待分配占位」两道闸（市场不是销售 / 销管，建的人又占着待分配一格），
     * 且只认项目负责人就是操作人本人；操作人照记本人，字段权限、必填、被并拦照旧。别的入口不要传
     */
    市场判定终止?: boolean;
    /** 在改项目之前、同一个事务里先做的一步（线索验证到期落定：先抢验证这一步 + 写痕）；返回失败 = 什么都没写、整笔不动，把话原样回出去 */
    同事务?: (tx: Prisma.TransactionClient) => Promise<{ ok: false; error: string } | null>;
  },
): Promise<结果 & { 变了?: boolean; 自动推到?: string[]; 原?: 推前 & { result: string | null } }> {
  const { 步, 整笔 } = 改节点计时(String(projectId ?? "")); // 分段计时（T-0722）：一段 >= 500ms 才记一行，不改顺序、不改结果
  const { 规则, org, 推的组织, 级别, 状态开 } = await 步("事务外读", async () => {
    const 规则 = await 生效组织规则(), org = await 权限组织();
    // 级别 = 企业版字段权限（规则没开 = 全能改，不读库）：「阶段 / 节点」只能看的角色改不了节点和结局；状态开 = 客户状态跟着项目算（cust-status-auto-db.ts）
    return { 规则, org, 推的组织: await 直属才推(org), 级别: await 字段权限of(me.id), 状态开: await 客户状态自动() };
  });
  const 代 = !!选项?.系统代推;
  const 市场终 = !!选项?.市场判定终止;
  // 提成「待判定」的项目推到交付结清：事务提交后提醒财务（E-566，commission-offline.ts 待判定结清提醒）。查完再写可能重跑，每轮先清
  let 待判定提醒: { id: string; name: string; ownerId: string; pendingAt: Date } | null = null; let 刚进订单 = false;
  // 财务项没齐被拦：事务回滚后提醒财务名单里的人（T-0573）
  let 归类号: string | null = null; let 财务提醒: (() => Promise<string | null>) | null = null, 推成提醒: (() => Promise<string | null>) | null = null; // 推成提醒：两道拦设成只提醒时，推成了才发
  const 结 = await 整笔((包) => 查完再写(包(async (tx) => {
    待判定提醒 = null; 刚进订单 = false; 财务提醒 = null; 推成提醒 = null;
    const p = await 步("读项目", () => tx.project.findUnique({ where: { id: String(projectId ?? "") } }));
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" }; 选项?.看到在?.(p);
    // 「仅上级推」开着（企业版组织规则）：负责人自己推不动，直属上级只给往前推这一步，别的照旧只给负责人（11-01 闭环）
    const 本人市场终 = 市场终 && p.ownerId === me.id && !p.pooledAt;
    const 上级代推 = !代 && !本人市场终 && !能改节点(me, p, org) && 上级只推(me, p, 推的组织, 规则);
    if (!代 && !本人市场终 && !能改节点(me, p, org) && !上级代推) return { ok: false as const, error: p.pooledAt ? "这个项目在公海里，先领取再改" : 有规矩("项目") ? 只有负责人改进程 : "只有项目负责人、老板或主管能改进程" };
    // 待分配期间占着负责人一格的建的人不能推进、退回、点结局（P-转-21、X-68）：节点、结局都不给动，字段照改
    if (!本人市场终 && 待分配占位(me, p)) return { ok: false as const, error: 待分配不能动 };
    // 合并客户第二批 2a：被并掉的项目 30 天内不能重启、改结局（要动先撤回合并，免得撤回对不上；project-merge-guard.ts）。
    // 放在权限判断后面：没权限改的人照原样说没权限，不提示「先撤回合并」（2a 审查）
    const 已并入 = await 步("被并项目拦", () => 被并项目拦(tx, p.id));
    if (已并入) return { ok: false as const, error: 已并入 };
    // 企业版有结局的改回进程：客户在公海就拦（项目页 / 客户页交付结清页签的「改回进程」按客户判公海藏掉，load.ts 客户在公海）。
    // 包 看全部：原负责人看不到公海里的这位客户（回避），限定着查不到公海那一行
    if (有规矩("项目") && p.result && !到.result && p.customerId) {
      const 在公海 = await 步("查客户在公海", () => 看全部(() => tx.customerPool.findUnique({ where: { customerId: p.customerId! }, select: { customerId: true } })));
      if (在公海) return { ok: false as const, error: 客户在公海不能改回话 };
    }
    // 企业版线索验证（P12）在等复核 / 等销售处理：别从这里绕过去（lead-verify.ts 带 验证放行 进来）
    const 等着 = 选项?.验证放行 ? null : await 步("等复核拦", () => 等复核拦(tx, p.id));
    if (等着) return { ok: false as const, error: 等着 };
    const 是企业版 = 有规矩("项目"), 字典 = 字典of(是企业版, 是企业版 ? 规则.阶段.出口叫法 : null);
    // 旧客户端交上来的旧名（企业版 验收交付、成功交付）按新名存；库里存着旧名的项目也先对到新名再比变没变（企业版 10-31 改名）
    到 = 本套位置({ ...到, result: 到.result || null }, 字典);
    const result = 到.result || null;
    const 现 = 本套位置(p, 字典);
    if (选项?.期望在) {
      const 期 = 本套位置({ ...选项.期望在, result: 选项.期望在.result || null }, 字典);
      if (期.phase !== 现.phase || 期.node !== 现.node || (期.result || null) !== (现.result || null)) {
        return { ok: false as const, error: 进程被改过话(现) };
      }
    }
    // 企业版点交付结清：验收认「验收通过」勾或项目附件「验收报告」里有一份（M-必填-11），数一下那一格
    const 有验收报告 = 有规矩("项目") && !!result && 是交付(result) && !p.acceptancePassed
      ? (await 步("数验收报告", () => tx.attachment.count({ where: { projectId: p.id, tag: "验收报告", priceLogId: null } }))) > 0
      : false;
    // 交付结清只在尾款结算（客户 11-19 定稿）：跟「节点推进」开关一起生效（11-19 定；节点推进管 = 开着、且这个项目在管的范围里）；
    // 项目页 load.ts 交付只在尾款 用同一个判断
    const 问题 = 改节点问题({ ...到, result }, { ...p, 有验收报告 }, 异常, 有规矩("项目"), 字典, 有规矩("项目") && 节点推进管(规则, p));
    if (问题) return { ok: false as const, error: 问题 };
    // 隐藏潜客培育（M-节点-12 ④）：开着时手动改节点 / 回退都不能进潜客培育（判 MQL 不合格、手动退回等都走这里）；撤销（带 是撤销）还原原位不拦
    if (规则.阶段.隐藏潜客培育 === true && !result && 到.phase === "线索" && 同名们(到.node).includes("潜客培育") && !(现.phase === "线索" && 现.node === 到.node) && !选项?.是撤销) {
      return { ok: false as const, error: 隐藏潜客培育不能进 };
    }
    // 系统代推：操作人是系统身份、不在组织成员里，字段权限规则开着会一律回「藏」，不是人在改，不查
    const 挡 = !代 && (到.phase !== 现.phase || 到.node !== 现.node || result !== 现.result) ? 改不了的话(级别, ["商机阶段"]) : null;
    if (挡) return { ok: false as const, error: 挡 };
    // 有结局的改回进行中也按节点比：改回到后面的节点同样算往前推，必填门、推进关照拦（11-03 测试 A5-1：终止再改回绕过必填和线索验证）
    const 往前 = !result && 是往前推(到, p, 字典);
    const 带挪 = 项目口.结局带往前话(p, 到, 字典); if (带挪) return { ok: false as const, error: 带挪 }; // 参考底价（T-1056）
    if (p.result && !result) {
      const 判死 = await 步("复核判死拦", () => 复核判死拦(tx, p.id));
      if (判死) return { ok: false as const, error: 判死 };
    }
    const 取消拦 = 现.result === "异常状态" ? await 项目口.取消改回拦(tx, p.id, result) : null; if (取消拦) return { ok: false as const, error: 取消拦 }; const 退拦 = await 退回解锁拦(tx, p, 现, 到, !!选项?.是撤销); if (退拦) return { ok: false as const, error: 退拦 }; // 退回解开合同金额锁（T-1270）
    if (上级代推 && !往前) return { ok: false as const, error: 只有负责人改进程 };
    const 不给 = 往前 && !代
      ? 往前推不给(me, p.ownerId, 推的组织, 负责人可推(规则))
      : null;
    if (不给) return { ok: false as const, error: 不给 };
    // 缺必填被拦下记一行（必填拦截记录，客户 11-23）：入口、代推跟着记；没权限那几种上面已经回了，不记
    const 记拦 = (种: 拦截种类, 缺: readonly string[]) => 代 ? Promise.resolve() :
      记必填拦截(tx, { userId: me.id, p: { id: p.id, customerId: p.customerId, phase: 现.phase, node: 现.node }, 到, 种, 缺, 入口: 选项?.入口 ?? "其他", 代推: 上级代推 });
    if (往前) {
      // 推进关要的「还差」读一遍留着：拦下时记缺哪几项，不再读第二遍
      let 差记: string[] | null = null;
      const 差fn = 有效沟通差of(tx, p, 规则);
      const 关 = await 步("企业版推进关", () => 企业版推进关(tx, p, 到, 规则, async () => (差记 = await 差fn())));
      if (关) {
        const 节 = 现.node;
        await (关 === 缺本节点沟通(节) ? 记拦("本节点沟通", [`${节}的沟通`]) : 记拦("线索验证", 差记 ?? ["需求状态"]));
        return { ok: false as const, error: 关 };
      }
    } const 货 = await 项目口.发货堵走(tx, p, 到, !!result && 是交付(result)); if (货) return { ok: false as const, error: 货 }; // 发货没放行（T-1056）
    const 价低 = 往前 ? await 项目口.推进低价话(tx, p, 到) : null; if (价低) return { ok: false as const, error: 价低 }; // 参考底价（T-1056）
    // 企业版节点必填（D-37）：配了必填的节点，缺着必填谁都不能往前推（客户 11-19 定稿「必须全员统一规则必须填齐」：
    // 原来总管理、销售管理能留空先推，去掉了；首页 AI、看板拖动、项目页都走这里）；填齐了（占位值不算填了）点「完成节点」照样能推（M-节点-05/09）
    // 节点推进管的项目才拦（项目按必填走）：默认全部项目，存量也要补齐（客户 11-19）；设置成只管新建的时，生效时刻之前建的照手动推
    // 订单阶段且是导入来的项目豁免节点必填（Even E-735 / E-737），只查这一个条件成立的，不给线索 / 商机多查库
    const 导入的 = 往前 && p.phase === "订单" && 节点推进管(规则, p) && 按必填走(规则, p.node) ? await 步("是导入项目", () => 是导入项目(tx, p)) : false;
    if (往前 && 项目按必填走(规则, { ...p, 导入的 })) {
      const 数据 = await 步("读必填数据", () => 读必填数据(tx, p, 规则));
      // 线索核验判有效（lead-verify.ts 带 验证放行 进来）：先推进程、推成了才写判定，这一步的「线索验证结果」按判了有效算
      const 差 = 还差(规则, 选项?.验证放行 ? { ...数据, 线索验证: { verdict: 有效线索判定, finalResult: 有效线索判定, pending: null } } : 数据);
      if (差.length) {
        await 记拦("节点必填", 差.map(必填叫法));
        return { ok: false as const, error: await 步("缺必填话", () => 项目口.缺必填话(tx, me, p, org, 现.node, 差, 数据)) };
      }
    }
    // 推进必填里的财务项（T-0573，E-1435）：离开首款到账要首款回款财务确认过；点交付结清要结算已确认、已开票、回款收齐。
    // 只在「财务确认」开关开着且节点推进管这个项目时查；关着第一行就返回、一个库也不读（和改前一字不差）
    {
      const 点结清 = !!result && 是交付(result) && !(现.result && 是交付(现.result));
      const 财 = await 步("财务拦下", () => 项目口.财务拦下(tx, 规则, org, p, { 往前, 点交付结清: 点结清 }));
      if (财?.只提醒) 推成提醒 = 财.发提醒; else if (财) {
        await 记拦("节点必填", 财.缺);
        财务提醒 = 财.发提醒;
        return { ok: false as const, error: 财.话 };
      }
    }
    /* 188 / 193：进订单要签约日期 */ const 签约 = 进订单签约(是企业版 && !代 && 往前 && 到.phase === "订单" && 现.phase !== "订单", p.signDate, 选项?.签约日期, new Date()); if ("error" in 签约) return { ok: false as const, error: 签约.error };
    let 类别: string | null = null, 备注: string | null = null;
    if (result === "异常状态") {
      类别 = String(异常?.categoryId);
      // 已经在用的类别停用了也能留着（只改备注）；换成的得是在用的
      if (类别 !== p.exceptionCategoryId) {
        const c = await 步("读异常类别", () => tx.projectExceptionCategory.findUnique({ where: { id: String(类别) } }));
        if (!c) return { ok: false as const, error: "这个异常类别已经不在了，刷新看看" };
        if (!c.active) return { ok: false as const, error: `「${c.name}」已经停用了，换一个` };
      }
      备注 = (异常?.备注 ?? "").trim().slice(0, 原因上限) || null;
    }
    // 线索流失、丢单的原因只记在节点变更里，项目上的 exceptionReason 是异常状态专用
    const 原因 = 有规矩("项目") && 要写原因(result) ? (异常?.备注 ?? "").trim().slice(0, 原因上限) || null : 备注;
    if (现.phase === 到.phase && 现.node === 到.node && 现.result === result && p.exceptionCategoryId === 类别 && (p.exceptionReason ?? null) === 备注) {
      return { ok: true as const, 变了: false };
    }
    // 同事务钩子（如占用凭证）放在「状态没变就返回」之后：重复提交同一结局不占凭证
    if (选项?.同事务) {
      const 先 = await 步("同事务钩子", () => 选项.同事务!(tx));
      if (先) return { ok: false as const, error: 先.error };
    }
    // 企业版换了节点：下一步计划 / 时间只算当前节点的，清掉，老值记进这次节点变更（换下一步）。
    // 撤销（带 期望在）且带回了推之前的下一步：换成那一份，不清（11-20 审查：撤销 = 回到原样）。
    // 只认往回退、且是能改节点的人自己撤（11-20 复审）：「仅上级推」时直属上级代推只许往前推，带 期望在 + 任意下一步往前推
    // 会把下属项目的下一步写成上级传的；往前推、上级代推带来的一律不认，照旧清掉
    let 撤了 = 0; // 撤了几条自动培育计划（撤销条据此提示「计划不随撤销恢复」）
    const 清下一步 = 有规矩("项目") && (到.phase !== 现.phase || 到.node !== 现.node); 刚进订单 = 到.phase === "订单" && 现.phase !== "订单"; // 刚进订单那一次才补取汇率
    const 往回 = !result && !现.result && 节点序号(到, 字典) < 节点序号(p, 字典);
    const 恢 = 选项?.期望在 && 往回 && !上级代推 && 选项.恢复下一步 && typeof 选项.恢复下一步 === "object" ? 选项.恢复下一步 : null;
    const 恢时 = 恢 && typeof 恢.时间 === "string" && 恢.时间 ? new Date(恢.时间) : null;
    const 换下一步 = 恢
      ? { nextStepText: typeof 恢.文字 === "string" ? 恢.文字.trim().slice(0, 下一步文字上限) || null : null, nextStepAt: 恢时 && !Number.isNaN(恢时.getTime()) ? 恢时 : null }
      : 清掉的下一步;
    // 写项目 + 提成 + 撤培育计划 + 作废补位 + 留痕 + 客户状态重算，固定顺序都在收口里（node-write.ts，2C）
    撤了 = await 步("改项目节点", () => 改项目节点(tx, {
      projectId: p.id,
      从: { phase: 现.phase, node: 现.node, result: 现.result },
      到: { phase: 到.phase, node: 到.node, result },
      操作人: me, 点出来的: !代,
      另写: {
        exceptionCategoryId: 类别, exceptionReason: 备注,
        closedAt: result ? (现.result === result ? p.closedAt : new Date()) : null,
        ...(清下一步 ? 换下一步 : {}), ...(签约.值 ? { signDate: 签约.值 } : {}),
      },
      留痕: { userId: 代 ? 系统.id : me.id, categoryId: 类别, reason: 清下一步 || 选项?.留痕备注 ? 拼备注(原因, 清下一步 ? 原下一步备注(p) : null, 选项?.留痕备注) : 原因 },
      // 手动往前推本身就是这次的一格（客户 11-19 定稿：一次只推一格）：推到的节点就算也齐了，也不接着自动推，等下一次保存或再点「完成节点」
      状态重算: { 开: 状态开, 客户ids: [p.customerId] },
    }));
    if (选项?.手写原因 && result && result !== 现.result) 归类号 = await 登结束原因(tx, 选项.手写原因, p.id, result, me.id);
    // 提成「待判定」的项目推到交付结清：事务提交后提醒财务（E-566；只在这里记，提交后发）
    if (有规矩("项目") && result && 是交付(result) && !(现.result && 是交付(现.result)) && p.commissionOfflinePendingAt && !p.commissionOfflineSettledAt) {
      待判定提醒 = { id: p.id, name: p.name, ownerId: p.ownerId, pendingAt: p.commissionOfflinePendingAt };
    }
    // 原 = 改之前在哪、下一步是什么：撤销条按它回去（不按页面上可能过时的那份，11-20 审查）
    return { ok: true as const, 变了: true, ...(撤了 ? { 撤了培育计划: 撤了 } : {}), ...(选项?.回原 ? { 原: { phase: 现.phase, node: 现.node, result: 现.result || null, 下一步文字: p.nextStepText ?? null, 下一步时间: p.nextStepAt ? p.nextStepAt.toISOString() : null } } : {}) };
  })));
  const 发财务提醒 = 财务提醒 as (() => Promise<string | null>) | null;
  if (!结.ok && 发财务提醒) 结.error = (await 步("发财务提醒", 发财务提醒)) ?? 结.error; else if (结.ok && 结.变了 && 推成提醒) await 步("发财务提醒", 推成提醒 as () => Promise<string | null>);
  const 要提醒 = 待判定提醒 as { id: string; name: string; ownerId: string; pendingAt: Date } | null;
  if (结.ok && 结.变了 && 要提醒) await 步("发待判定提醒", () => 项目口.待判定结清提醒(要提醒));
  if (结.ok && 归类号) 请归原因([归类号]); if (结.ok && 结.变了 && 刚进订单) void 项目口.进订单补取(projectId); if (结.ok && 刚进订单) await 项目口.记签约事件(me, projectId); return 结; // 补取不等结果，不拖慢推进
}

/**
 * 企业版「终止进程」（M-节点-04）：按项目现在所在的阶段落到「没走成」的结局——线索→线索流失、商机→丢单、订单→异常状态，
 * 节点停在现在这个。线索流失、丢单要写原因（附.备注），异常状态要选在用的异常类别（附.categoryId，备注可空）。
 * 权限、校验、节点变更、提成、客户状态都走 改节点（结局不算往前推）
 */
export async function 终止进程(
  me: 谁, projectId: string, 附?: { categoryId?: string | null; 备注?: string | null },
  选项?: { 同事务?: (tx: Prisma.TransactionClient) => Promise<{ ok: false; error: string } | null>; 市场判定终止?: boolean; 手写原因?: 手写结束原因 },
): Promise<结果 & { 变了?: boolean; 到?: 位置 }> {
  if (!有规矩("项目")) return { ok: false, error: "终止进程只在企业版有" };
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { phase: true, node: true, result: true } });
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (p.result) return { ok: false, error: "项目已经有结局了，不用再终止" };
  const 规则 = await 生效组织规则();
  const 字典 = 字典of(true, 规则.阶段.出口叫法);
  const 结局 = 终止结局(p, 字典);
  if (!结局) return { ok: false, error: "认不出项目在哪个阶段，刷新看看" };
  const 到: 位置 = { ...本套位置({ phase: p.phase, node: p.node }, 字典), result: 结局 };
  const r = await 改节点(me, projectId, 到, { categoryId: 附?.categoryId ?? null, 备注: 附?.备注 ?? null }, 选项?.同事务 || 选项?.市场判定终止 || 选项?.手写原因 ? { ...(选项?.手写原因 ? { 手写原因: 选项.手写原因 } : {}), ...(选项?.同事务 ? { 同事务: 选项?.同事务 } : {}), ...(选项?.市场判定终止 ? { 市场判定终止: true } : {}) } : undefined);
  return r.ok ? { ...r, 到 } : r;
}

export const 交付项们 = { balanceSettled: "尾款结清", acceptancePassed: "验收通过" } as const;
export type 交付项 = keyof typeof 交付项们;

/** 勾 / 取消尾款结清、验收通过，记谁、何时。已经成功交付的不让取消（先把节点改回去） */
export async function 勾交付(me: 谁, projectId: string, 项: 交付项, 勾: boolean): Promise<结果 & { 变了?: boolean; 自动推到?: string[] }> {
  if (!(项 in 交付项们)) return { ok: false, error: "没有这一项" };
  const 规则 = await 生效组织规则();
  const 状态开 = await 客户状态自动();
  const org = await 权限组织();
  return 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (!能管项目(me, p, org)) return { ok: false as const, error: 只看换话(org, me.id, "只有项目负责人能勾") };
    if (p[项] === 勾) return { ok: true as const, 变了: false };
    if (!勾 && 是交付(p.result)) return { ok: false as const, error: `已经${结局叫法(p.result!, 字典of(有规矩("项目")))}了；要取消「${交付项们[项]}」，先把进程改回去` };
    const 今 = new Date(), 谁勾 = 项 === "balanceSettled" ? { balanceSettledById: 勾 ? me.id : null, balanceSettledAt: 勾 ? new Date() : null } : { acceptancePassedById: 勾 ? me.id : null, acceptancePassedAt: 勾 ? 今 : null };
    await tx.project.update({ where: { id: p.id }, data: { [项]: 勾, ...谁勾 } }); if (项 === "acceptancePassed") await 项目口.验收勾选事件在(tx, p, 勾); // 「验收后 N 天」的段算应收日（T-1056、T-1157）
    const { 到: 推进, 推前 } = await 按必填推进详(tx, 规则, me, p.id);
    if (推进.length) await 跟着项目重算(tx, 状态开, [p.customerId]);
    return { ok: true as const, 变了: true, ...带推进(推进, 推前) };
  });
}

/** 负责人、上级、组员都得是在职成员 */
export async function 在职(tx: Prisma.TransactionClient, userId: string) {
  return (await tx.user.findUnique({ where: { id: userId }, select: { active: true } }))?.active === true;
}

/** 改项目 收的改动；字段规矩见 lib/flows/edit-project.ts 改项目（类型留在这里，required-fill.ts 也要） */
export type 编辑项目改动 = Partial<向导项目> & { contactId?: string | null; expectedDealAt?: string | null; projTag?: string | null; logisticsStatus?: string | null } & Partial<Record<keyof 项目级别和地址, string | null>>
  & Partial<{ [K in keyof 项目成交钱]: 项目成交钱[K] }> & Partial<项目新字段> & Partial<备货单号> & { 看到的?: 看到值; 确认?: import("@/lib/biz-core/cross-line-confirm").线确认[] };
/**
 * 谁能把项目放回公海（11-01 用户「项目详情页没有退回公海」）：权限在 permissions.ts 能放回公海——
 * 企业版 = 能编辑的负责人，或能转让的总管理 / 实线上级；不是企业版 = 负责人本人、老板、业务主管。阶段另核
 */
export function 能放回公海(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null): boolean {
  return 能放回公海判(me, p, org);
}

/** 组员拉人后告诉负责人的那一下，由调用方给（页面动作传企业版的 notify） */
type 组员通知 = (收: string[], n: { kind: "项目组"; title: string; link: string }) => Promise<unknown>;

/**
 * 加组员：能管项目的人拉，1a 直接进组（inviteStatus = JOINED）。
 * 企业版（10-26）= 发邀请（INVITED），对方在自己那边点同意才进组，同意前不算组员、看不到项目；
 * 拒绝过的（DECLINED）可以再邀一次；拉自己直接进组。组长 = 项目负责人。
 * 角色可空；停用的角色不让新选，已经用它的组员不动
 */
export async function 加组员(me: 谁, projectId: string, userId: string, roleId: string | null | undefined, 发通知: 组员通知): Promise<结果 & { 批申请于?: number }> {
  const org = await 权限组织();
  let 组员拉: { 项目: string; 名: string; 负责人: string; 谁: string } | null = null;
  const r = await 查完再写<结果 & { 批申请于?: number }>(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, pooledAt: true, result: true } });
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    const 负责人拉 = 能改组员(me, p, org);
    if (!负责人拉) {
      const 我 = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
      if (!能加组员(me, p, org, 我?.inviteStatus === "JOINED")) return { ok: false as const, error: "只有项目负责人和项目组员能加组员" };
    }
    const uid = String(userId ?? "");
    if (!(await 在职(tx, uid))) return { ok: false as const, error: "这位成员不存在或已停用" };
    const 角色 = await 可用角色(tx, roleId);
    if (typeof 角色 === "object" && 角色) return 角色;
    const 发邀请 = 有规矩("项目") && uid !== me.id;
    const 有 = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: uid } } });
    if (有 && 发邀请 && 有.inviteStatus === "DECLINED") {
      await tx.projectMember.update({ where: { id: 有.id }, data: { roleId: 角色, inviteStatus: "INVITED", invitedById: me.id } });
      return { ok: true as const };
    }
    // 他申请过入组、该项目负责人本人直接拉他 = 批准（没过期的）；系统管理员、组员拉都不算（P-教练-28 只有负责人批），过期的当没申请，改发邀请
    if (有?.inviteStatus === 入组申请状态) {
      const 批 = p.ownerId === me.id && !p.pooledAt && !申请已过期(有.createdAt);
      // 12-10 补（P-教练-28）：负责人直接拉 = 批准，项目已有结局时同 批入组申请 一律作废：清行、说原因，不改 JOINED、不发通过通知
      if (批 && p.result) {
        await 看全部(() => tx.projectMember.deleteMany({ where: { id: 有.id, inviteStatus: 入组申请状态 } }));
        return { ok: false as const, 已清掉: true as const, error: await 入组结束话(tx, p.id, "这个项目已经结束了，这条入组申请已作废；需要的话请对方在进行中的项目上再申请", "这条入组申请已作废；需要的话请对方在并入后的项目上再申请") };
      }
      // 负责人拉 = 批准，批的时候再核申请人仍是销售教练（同 批入组申请）：不是了就清掉这行并明说
      if (批 && !有教练身份({ id: uid }, org)) {
        await 看全部(() => tx.projectMember.delete({ where: { id: 有.id } }));
        return { ok: false as const, 已清掉: true as const, error: "申请的人现在已经不是销售教练了，这条申请已清掉；需要的话直接邀请他" };
      }
      const 申请于 = 有.createdAt.getTime();
      await tx.projectMember.update({ where: { id: 有.id }, data: { roleId: 角色, inviteStatus: 批 ? "JOINED" : 发邀请 ? "INVITED" : "JOINED", invitedById: me.id, createdAt: new Date() } });
      if (!批 && !负责人拉) 组员拉 = { 项目: p.id, 名: p.name, 负责人: p.ownerId, 谁: uid }; // 组员拉申请人也要告诉负责人（P-组员-01）
      return 批 ? { ok: true as const, 批申请于: 申请于 } : { ok: true as const };
    }
    if (有) return { ok: false as const, error: 有.inviteStatus === "INVITED" ? "已经邀请过这位了，等对方同意" : "这位已经在项目组里了" };
    await tx.projectMember.create({ data: { projectId: p.id, userId: uid, roleId: 角色, inviteStatus: 发邀请 ? "INVITED" : "JOINED", invitedById: me.id } });
    if (!负责人拉) 组员拉 = { 项目: p.id, 名: p.name, 负责人: p.ownerId, 谁: uid };
    return { ok: true as const };
  });
  if (r.ok) 忘掉企业版范围(); // 自己加自己直接进组，组员看得到的客户名单变了
  // 组员拉人（V3.5.1）：留痕 + 告诉负责人。事务外写，不和上面的写锁抢
  const 拉 = 组员拉 as { 项目: string; 名: string; 负责人: string; 谁: string } | null;
  if (r.ok && 拉) {
    const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [me.id, 拉.谁] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const 话 = `${名.get(me.id)} 邀请 ${名.get(拉.谁)} 加入项目「${拉.名}」`;
    await recordAudit({ user: { id: me.id, name: 名.get(me.id) ?? "" }, action: "update", entity: "Project", entityId: 拉.项目, summary: 话 });
    await 发通知([拉.负责人], { kind: "项目组", title: 话, link: `/projects/${拉.项目}` });
  }
  return r;
}

/** 企业版：被邀请的人回邀请。只有本人能回、只回还在等的；同意 = 进组（JOINED），拒绝 = DECLINED（负责人那边看得到「没接受」，能再邀） */
export async function 回邀请(me: 谁, memberId: string, 同意: boolean, 理由?: string, 附言?: string): Promise<结果 & { projectId?: string }> {
  // 切换视图（总管在看别人视角）是只读预览，本人回应不能替被看的人写库
  if (await 正在切换视图()) return { ok: false, error: new 视图只读错误().message };
  return 查完再写(async (tx) => {
    // 同意前看不到项目（团队范围里只算 JOINED 的组员），这一行按 id 取、只认本人
    const m = await 看全部(() => tx.projectMember.findUnique({ where: { id: String(memberId ?? "") }, select: { id: true, userId: true, projectId: true, inviteStatus: true } }));
    if (!m || m.userId !== me.id) return { ok: false as const, error: "这个邀请已经不在了，刷新看看" };
    if (m.inviteStatus !== "INVITED") return { ok: false as const, error: m.inviteStatus === "JOINED" ? "你已经在项目组里了" : "你已经拒绝过这个邀请了" };
    const 写了 = 读答复(同意, 理由, 附言);
    if (!写了.ok) return 写了;
    // 回邀请的是本人（上面认过 userId），纯教练是只读角色：这一行是他自己的进组回复，不是改项目数据
    await 系统写(() => 看全部(() => tx.projectMember.update({ where: { id: m.id }, data: { inviteStatus: 同意 ? "JOINED" : "DECLINED" } })));
    return { ok: true as const, projectId: m.projectId };
  }).then((r) => { if (r.ok) 忘掉企业版范围(); return r; }); // 同意了马上看得到客户
}

export type 待回邀请 = { id: string; projectId: string; 项目: string; 负责人: string; 邀请人: string; 角色: string | null; createdAt: Date };

/** 企业版：等我回的项目组邀请（只带项目名、负责人、谁邀的、角色，项目里的东西同意了才看得到） */
export async function 待我回的邀请(me: 谁): Promise<待回邀请[]> {
  if (!有规矩("项目")) return [];
  const rows = await 看全部(() => prisma.projectMember.findMany({
    where: { userId: me.id, inviteStatus: "INVITED" },
    select: { id: true, projectId: true, invitedById: true, createdAt: true, role: { select: { name: true } }, project: { select: { name: true, ownerId: true } } },
    orderBy: { createdAt: "desc" },
  }));
  const ids = [...new Set(rows.flatMap((r) => [r.project.ownerId, r.invitedById].filter((x): x is string => !!x)))];
  const 名 = new Map((await 看全部(() => prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }))).map((u) => [u.id, u.name || u.email]));
  return rows.map((r) => ({
    id: r.id, projectId: r.projectId, 项目: r.project.name, 负责人: 名.get(r.project.ownerId) ?? "—",
    // invitedById 空 = 系统发的（同号再次录入，lib/enterprise/same-number-collab.ts）
    邀请人: r.invitedById ? 名.get(r.invitedById) ?? "—" : "系统（同号再次录入）", 角色: r.role?.name ?? null, createdAt: r.createdAt,
  }));
}

/** 能不能点「申请入组」：有销售教练角色（含叠在别的角色上的）、不是负责人、还没进组、项目不在公海、项目没结束（合并后被并项目结束为「重复线索」，不能再挂人）。能不能看到这个项目由调用方（页面）先判 */
export function 能申请入组(me: 谁, p: { ownerId: string; pooledAt: Date | null; result?: string | null }, org: 组织 | null, 已加入: boolean): boolean {
  return 能力(能力表.项目) && !!org && 有教练身份(me, org) && !已加入 && !p.pooledAt && !p.result && p.ownerId !== me.id;
}

/** 教练申请入组：写一行 APPLYING 给项目负责人批。回负责人、项目名给调用方发通知 */
export async function 申请入组(me: 谁, projectId: string): Promise<(结果 & { 负责人?: string; 项目名?: string; 申请于?: number })> {
  if (!能力(能力表.项目)) return { ok: false, error: "入组申请是企业版的功能" };
  const org = await 权限组织(); // 非企业版 = null
  if (!org) return { ok: false, error: "入组申请是企业版的功能" };
  if (await 正在切换视图()) return { ok: false, error: new 视图只读错误().message };
  if (!有教练身份(me, org)) return { ok: false, error: "只有销售教练能申请入组；别的角色请让项目负责人邀请你" };
  const r = await 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ...权限项目选 } });
    // P-教练-28：申请人得看得到这个项目（同项目详情那套 能看项目，含「只看某人」收窄）；看不到的与不存在同一句，不露存在
    if (!p || p.deletedAt || !能看项目(me, await 带交接痕于(org, me.id, 带已加入(p), tx), org)) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (p.result) return { ok: false as const, error: await 入组结束话(tx, p.id, "这个项目已结束，不能申请入组", "不能申请入组；需要的话请在并入后的项目上申请") };
    if (p.pooledAt) return { ok: false as const, error: "这个项目在公海里，没有负责人，领走以后才能申请入组" };
    if (p.ownerId === me.id) return { ok: false as const, error: "你就是这个项目的负责人" };
    const 有 = await 看全部(() => tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } } }));
    if (有?.inviteStatus === "JOINED") return { ok: false as const, error: "你已经在项目组里了" };
    if (有?.inviteStatus === "INVITED") return { ok: false as const, error: "负责人已经邀请你了，在项目列表顶上或通知里点「同意」就进组" };
    if (有?.inviteStatus === 入组申请状态 && !申请已过期(有.createdAt)) return { ok: false as const, error: "已经申请过了，等项目负责人处理（7 天没处理会自动作废，到时可以再申请）" };
    // 身份上面已判过（有教练身份）；纯教练是只读角色，这一行是他自己的申请，不是改项目数据
    const 现在 = new Date();
    // 已有行（过期的 APPLYING / 被拒的 DECLINED）重置：申请人对该项目没有写范围（非负责人、非组员），限定层会把 update 挡成 0 行（3703 实操：销售 + 教练过期后重申报「改不了」）；
    // where 写死「这一行的 id + 本人 + 不是已进组 / 已邀请」，不扩大到别人的行，所以包 看全部（同 撤回入组申请）；拿到 0 行 = 刚被别处改过，说已处理过
    if (有) {
      const 动 = await 看全部(() => 系统写(() => tx.projectMember.updateMany({ where: { id: 有.id, userId: me.id, inviteStatus: { notIn: ["JOINED", "INVITED"] } }, data: { inviteStatus: 入组申请状态, invitedById: null, roleId: null, createdAt: 现在 } })));
      if (动.count === 0) return { ok: false as const, error: "你的申请状态刚刚变了，刷新看看" };
      return { ok: true as const, 负责人: p.ownerId, 项目名: p.name, 申请于: 现在.getTime() };
    }
    await 系统写(() => tx.projectMember.create({ data: { projectId: p.id, userId: me.id, inviteStatus: 入组申请状态, invitedById: null, createdAt: 现在 } }));
    return { ok: true as const, 负责人: p.ownerId, 项目名: p.name, 申请于: 现在.getTime() };
  });
  return r;
}

export type 待批申请 = { id: string; projectId: string; 项目: string; 申请人: string; userId: string; createdAt: Date };

/** 等我批的入组申请（我是负责人的项目，不在公海；没过期的）：项目列表顶上、通知点进来都用这一份 */
export async function 待我批的申请(me: 谁): Promise<待批申请[]> {
  if (!能力(能力表.项目)) return [];
  if (!(await 权限组织())) return []; // 非企业版 = null
  const rows = await 看全部(() => prisma.projectMember.findMany({
    where: { inviteStatus: 入组申请状态, project: { ownerId: me.id, pooledAt: null, deletedAt: null, result: null } }, // 已结束的项目（含合并后的重复线索）不再等批
    select: { id: true, userId: true, projectId: true, createdAt: true, project: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  }));
  const 活的 = rows.filter((r) => !申请已过期(r.createdAt));
  if (!活的.length) return [];
  const 名 = new Map((await 分段查([...new Set(活的.map((r) => r.userId))], (段) => 看全部(() => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, email: true } })))).map((u) => [u.id, u.name || u.email]));
  return 活的.map((r) => ({ id: r.id, projectId: r.projectId, 项目: r.project.name, 申请人: 名.get(r.userId) ?? "—", userId: r.userId, createdAt: r.createdAt }));
}

/** 批准 / 拒绝入组申请：只有该项目负责人（不在公海）。批的时候再核申请人仍是销售教练（不是了就当没这回事、清掉这行）、仍不在组（行还是 APPLYING 才算没进组）。批准 = 进组（JOINED，同被邀请同意）；拒绝 = 删这行（可再申请）；过期的一律「已作废」 */
export async function 批入组申请(me: 谁, memberId: string, 同意: boolean, 理由?: string, 附言?: string): Promise<(结果 & { projectId?: string; 申请人?: string; 项目名?: string; 申请于?: number; /** 这一行已被清掉（作废）：前端要把卡片收掉并刷新，不留「同意 / 拒绝」 */ 已清掉?: true })> {
  if (!能力(能力表.项目)) return { ok: false, error: "入组申请是企业版的功能" };
  const org = await 权限组织();
  if (!org) return { ok: false, error: "入组申请是企业版的功能" };
  if (await 正在切换视图()) return { ok: false, error: new 视图只读错误().message };
  const r = await 查完再写(async (tx) => {
    const m = await 看全部(() => tx.projectMember.findUnique({ where: { id: String(memberId ?? "") }, include: { project: { select: { name: true, ownerId: true, pooledAt: true, deletedAt: true, result: true } } } }));
    if (!m || m.inviteStatus !== 入组申请状态) return { ok: false as const, error: "这条申请已经处理过或已经不在了，刷新看看" };
    if (申请已过期(m.createdAt)) return { ok: false as const, error: `这条申请超过 ${入组申请有效天} 天没处理，已经作废了；需要的话请对方重新申请，或直接邀请他` };
    if (m.project.deletedAt) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (m.project.pooledAt) return { ok: false as const, error: "项目在公海里，先领取再处理申请" };
    if (m.project.ownerId !== me.id) return { ok: false as const, error: "只有项目负责人能批入组申请" };
    const 写了 = 读答复(同意, 理由, 附言);
    if (!写了.ok) return 写了;
    // 12-10 补：项目已结束（含丢单 / 线索流失 / 异常、合并后的重复线索）时批同意一律作废：清掉这行并说原因；拒绝照常
    if (同意 && m.project.result) {
      await 看全部(() => tx.projectMember.deleteMany({ where: { id: m.id, inviteStatus: 入组申请状态 } }));
      return { ok: false as const, 已清掉: true as const, error: await 入组结束话(tx, m.projectId, "这个项目已经结束了，这条入组申请已作废；需要的话请对方在进行中的项目上再申请", "这条入组申请已作废；需要的话请对方在并入后的项目上再申请") };
    }
    if (同意 && !(await 在职(tx, m.userId))) return { ok: false as const, error: "申请的人已经停用了，不能批准" };
    if (同意 && !有教练身份({ id: m.userId }, org)) {
      await 看全部(() => tx.projectMember.delete({ where: { id: m.id } }));
      return { ok: false as const, 已清掉: true as const, error: "申请的人现在已经不是销售教练了，这条申请已清掉；需要的话直接邀请他" };
    }
    // 状态条件更新防重：负责人批和申请人撤回同时来，谁先把 APPLYING 行改掉谁算数，后到的拿到 0 行 = 已处理过（以先落库的为准）
    const 动 = 同意
      ? await 看全部(() => tx.projectMember.updateMany({ where: { id: m.id, inviteStatus: 入组申请状态 }, data: { inviteStatus: "JOINED", invitedById: me.id } }))
      : await 看全部(() => tx.projectMember.deleteMany({ where: { id: m.id, inviteStatus: 入组申请状态 } }));
    if (动.count === 0) return { ok: false as const, error: "这条申请已经处理过或已经不在了（可能对方刚撤回），刷新看看" };
    return { ok: true as const, projectId: m.projectId, 申请人: m.userId, 项目名: m.project.name, 申请于: m.createdAt.getTime() };
  });
  if (r.ok) 忘掉企业版范围(); // 批准了他马上进组
  return r;
}

/** 申请人撤回自己还没处理的入组申请（删行，可再申请）。条件删除：行已被批准 / 拒绝 / 作废就拿到 0 行，说「已处理过」，不会把已进组的人删掉 */
export async function 撤回入组申请(me: 谁, projectId: string): Promise<(结果 & { 项目名?: string; 负责人?: string })> {
  const org = await 权限组织();
  if (!org) return { ok: false, error: "入组申请是企业版的功能" };
  if (await 正在切换视图()) return { ok: false, error: new 视图只读错误().message };
  return 查完再写(async (tx) => {
    const m = await 看全部(() => tx.projectMember.findUnique({ where: { projectId_userId: { projectId: String(projectId ?? ""), userId: me.id } }, include: { project: { select: { name: true, ownerId: true } } } }));
    if (!m || m.inviteStatus !== 入组申请状态) return { ok: false as const, error: "这条申请已经处理过或已经不在了，刷新看看" };
    // 纯教练是只读角色，这一行是他自己的申请（同 申请入组 的写法），走 系统写
    // 申请人对该项目没有写范围（非负责人、非组员），限定层会把 deleteMany 挡成 0 行（3703 实操：销售 + 教练撤不掉）；
    // 条件已写死「这一行的 id + 本人 + APPLYING」，不扩大到别人的行，所以包 看全部 绕开范围限定（读行时同样用 看全部）
    const 动 = await 看全部(() => 系统写(() => tx.projectMember.deleteMany({ where: { id: m.id, userId: me.id, inviteStatus: 入组申请状态 } })));
    if (动.count === 0) return { ok: false as const, error: "这条申请已经处理过或已经不在了，刷新看看" };
    return { ok: true as const, 项目名: m.project.name, 负责人: m.project.ownerId };
  });
}

/** 角色 id → 能用的角色 id（null = 不选）；停用的、不在的给一句话 */
async function 可用角色(tx: Prisma.TransactionClient, roleId: string | null | undefined): Promise<string | null | { ok: false; error: string }> {
  if (!roleId) return null;
  const r = await tx.projectRole.findUnique({ where: { id: String(roleId) } });
  if (!r) return { ok: false, error: "这个角色已经不在了，刷新看看" };
  if (!r.active) return { ok: false, error: `「${r.name}」已经停用了，换一个` };
  return r.id;
}

/** 换组员的角色。原来那个停用了也能换走；换成的得是在用的 */
export async function 换组员角色(me: 谁, memberId: string, roleId: string | null): Promise<结果> {
  const org = await 权限组织();
  return 查完再写(async (tx) => {
    const m = await tx.projectMember.findUnique({ where: { id: String(memberId ?? "") }, include: { project: { select: { ownerId: true, pooledAt: true } } } });
    if (!m) return { ok: false as const, error: "这位已经不在项目组里了，刷新看看" };
    if (!能改组员(me, m.project, org)) return { ok: false as const, error: 只看换话(org, me.id, "只有项目负责人能改组员") };
    if ((roleId || null) === m.roleId) return { ok: true as const };
    const 角色 = await 可用角色(tx, roleId);
    if (typeof 角色 === "object" && 角色) return 角色;
    await tx.projectMember.update({ where: { id: m.id }, data: { roleId: 角色 } });
    return { ok: true as const };
  });
}

/**
 * 移出项目组。被移出的人在这个项目卡点上没完成的认领行转给项目负责人（B5）；
 * 项目在公海里（没负责人）就原样留着，等有人领走时跟着 记转让 走
 */
export async function 移出组员(me: 谁, memberId: string): Promise<结果> {
  const org = await 权限组织();
  return 查完再写(async (tx) => {
    const m = await tx.projectMember.findUnique({ where: { id: String(memberId ?? "") }, include: { project: { select: { ownerId: true, pooledAt: true } } } });
    if (!m) return { ok: true as const };
    if (!能改组员(me, m.project, org)) return { ok: false as const, error: 只看换话(org, me.id, "只有项目负责人能改组员") };
    await tx.projectMember.delete({ where: { id: m.id } });
    if (m.project.pooledAt === null && m.project.ownerId && m.userId !== m.project.ownerId) {
      await 卡点随项目换人(tx, m.projectId, m.userId, m.project.ownerId, me.id, 移出组员接手理由);
    }
    return { ok: true as const };
  }).then((r) => { if (r.ok) 忘掉企业版范围(); return r; }); // 移出了马上看不到
}

/** 读必填数据 要的项目列（整行传进来就行） */
type 必填项目行 = Pick<Project,
  "id" | "createdAt" | "customerId" | "node" | "contactId" | "nextStepAt" | "nextStepText" | "expectedDealAt" | "amount" | "remark" | "acceptancePassed" | "balanceSettled"
  | "painPoints" | "contractStatus" | "demandStatus" | "productNeeds" | "name" | "channelId" | "addrCountry" | "level" | "projTag" | "dealDemand" | "contractAmount" | "depositAmount"
  | "stockStatus" | "logisticsStatus" | "trackingNo"
  | "budgetLevel" | "priceSense" | "decisionChain" | "purchaseCycle" | "productFit" | "valueFit" | "decisionReach" | "competitor" | "deployFit" | "siteStatus"> & Partial<Pick<Project, "assignMode">>;

/**
 * 算「还差」要的数据（企业版节点必填，D-37）：客户（含外贸字段）、客户下的联系人、项目上的沟通各在哪个节点记的。
 * 11-01 按客户矩阵加：每条沟通的发起主体 / 内容 / 方式、项目分配记录的分配方式、线索验证结果。
 * 带上 规则 才读「线索验证」节点配的必填项（算有效沟通用，11-05）；不带 = 有效沟通看需求状态。
 * 只用 tx：保存的那笔事务里调，刚写的也读得到。
 * 签收：渲染路径（项目页 load.ts）传页面字典算好的已签收认法，不另查一句（客户详情查询条数上限）；写库路径不传，用 tx 现读
 */
export async function 读必填数据(tx: Prisma.TransactionClient, p: 必填项目行, 规则?: 组织规则, 签收已读?: Pick<已签收认法结果, "名们">): Promise<必填数据> {
  const [c, 联系人们, 沟通, 合同附件数, 回款笔数, 项目方案数, 分配, 验证, 验收报告数, 签收] = await Promise.all([
    // 只用来判必填齐没齐、不回给页面：绕开可见范围读，组员看不到客户时也不误报「所属客户」（11-03 B6-1）
    看全部(() => tx.customer.findUnique({
      where: { id: p.customerId },
      select: {
        phone: true, assignWay: true, touchpoint: true, addrCountry: true, channelId: true,
        // 客户本身的号（联系方式子表里没挂联系人的那几行，企业版客户页「号码」几行写这里；审核 11-18 P1-5）
        contactMethods: { where: { contactId: null }, select: { kind: true, value: true } },
        extra: { select: { country: true, whatsapp: true, wechat: true, email: true, source: true, level: true, alibabaId: true } },
      },
    })),
    看全部(() => tx.contact.findMany({ where: { customerId: p.customerId }, select: { id: true, name: true, phone: true, email: true, wechat: true, contactMethods: { select: { kind: true, value: true } } } })),
    tx.followUpProject.findMany({ where: { projectId: p.id, followUp: { deletedAt: null } }, select: { node: true, followUp: { select: { initiator: true, content: true, method: true } } } }),
    tx.attachment.count({ where: { projectId: p.id, tag: "合同", priceLogId: null } }),
    tx.entProjectPayment.count({ where: { projectId: p.id } }),
    tx.attachment.count({ where: { projectId: p.id, tag: "方案", priceLogId: null } }),
    tx.entLeadAssign.findFirst({ where: { projectId: p.id, way: { not: null } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { way: true } }),
    tx.entLeadVerify.findUnique({ where: { projectId: p.id }, select: { verdict: true, finalResult: true, pending: true } }),
    // 验收报告（M-必填-11）：「项目附件」里验收报告那一格传了几份
    tx.attachment.count({ where: { projectId: p.id, tag: "验收报告", priceLogId: null } }),
    // 物流状态里算「已签收」的名字（客户 11-19 定稿）：按字典默认项 id 认，改了名也认
    签收已读 ?? 已签收物流状态(tx),
  ]);
  // 多合同开着、有有效合同行：合同金额取合同合计（项目那一格空着也算有）；关着原数组、不查库（金额第二刀 B2）
  const 合同后 = (await 改写合同列([{ id: p.id, contractAmount: p.contractAmount, contractCurrency: null, currency: null }]))[0];
  return {
    项目: {
      node: p.node, contactId: p.contactId, nextStepAt: p.nextStepAt, expectedDealAt: p.expectedDealAt, amount: p.amount, remark: p.remark, acceptancePassed: p.acceptancePassed, demandStatus: p.demandStatus ?? null, assignMode: p.assignMode ?? null,
      name: p.name, channelId: p.channelId, addrCountry: p.addrCountry, level: p.level, projTag: p.projTag, dealDemand: p.dealDemand, nextStepText: p.nextStepText,
      contractAmount: 合同后.contractAmount ?? null, depositAmount: p.depositAmount, balanceSettled: p.balanceSettled,
      stockStatus: p.stockStatus, logisticsStatus: p.logisticsStatus, trackingNo: p.trackingNo,
      budgetLevel: p.budgetLevel, priceSense: p.priceSense, decisionChain: p.decisionChain, purchaseCycle: p.purchaseCycle, productFit: p.productFit,
      valueFit: p.valueFit, decisionReach: p.decisionReach, competitor: p.competitor, deployFit: p.deployFit, siteStatus: p.siteStatus,
    },
    客户: {
      phone: c?.phone ?? null, extra: c?.extra ?? null, assignWay: c?.assignWay ?? null, touchpoint: c?.touchpoint ?? null,
      addrCountry: c?.addrCountry ?? null, channelId: c?.channelId ?? null, contactMethods: c?.contactMethods ?? [],
    },
    有客户: !!c,
    联系人们,
    沟通节点们: [...new Set(沟通.map((x) => x.node))],
    沟通们: 沟通.map((x) => ({ node: x.node, initiator: x.followUp.initiator, content: x.followUp.content, method: x.followUp.method })),
    合同附件数, 回款笔数, ...(await 项目口.读财务必填(tx, p.id)),
    痛点标注: p.painPoints, 合同状态: p.contractStatus, 项目方案数, 验收报告数,
    ...(要读底价(规则, p.node) ? { 底价: await 项目口.读底价格(tx, p.id) } : {}),
    需求类型们: 读产品需求(p.productNeeds),
    分配方式: 分配?.way ?? null,
    线索验证: 验证 ?? null,
    线索验证必填: 规则 && 节点推进管(规则, p) ? 节点必填(规则, 有效线索节点) : [], // 节点推进不管的存量项目当没配，只看需求状态（T-0881）
    已签收物流们: 签收.名们,
    // 4.1：备货状态可加项。库里存的值不在原来三项里才读字典（平时零查询），「选了任一项就算」认字典里有的值
    ...(p.stockStatus && !(备货状态们 as readonly string[]).includes(p.stockStatus) ? { 备货状态值们: (await 读状态选项("stockStatus", tx)).map((o) => o.值) } : {}),
  };
}

/** 企业版推进关 要的「有效沟通还差」：线索验证节点配的必填项（不含有效沟通、线索验证结果）缺哪几样，没配看需求状态（11-05）；
 * 所有角色都走这道闸门，经理也不例外（11-05 客户：「该规则适用于所有角色」） */
export function 有效沟通差of(tx: Prisma.TransactionClient, p: 必填项目行, 规则: 组织规则): () => Promise<string[]> {
  return async () => 有效沟通还差(await 读必填数据(tx, p, 规则)).map(必填叫法);
}

export const 自动推进理由 = "必填齐了，自动推进";

/**
 * 企业版换节点（手动改节点、按必填自动推）清项目上的下一步计划 / 时间：下一步只算在当前节点写的。
 * 库里没有「下一步更新时间」，带着上个节点的下一步进新节点，新节点配了下一步必填就直接算齐、一进来就被推走。
 * 老值不丢：写进这次节点变更的备注（原下一步：文字 · 时间）；记沟通时写的时间沟通记录上另有一份
 */
const 清掉的下一步 = { nextStepText: null, nextStepAt: null } as const;

/**
 * 是不是往前走进现在这个节点的：最后一行进这个节点的节点变更是往前（或建项目那一行）。
 * 退回来的不自动推（退回一般是要重做，等上级手动推）
 */
async function 往前进来的(tx: Prisma.TransactionClient, p: { id: string; phase: string; node: string }): Promise<boolean> {
  const 们 = await tx.projectNodeLog.findMany({
    where: { projectId: p.id, kind: "node", toPhase: p.phase, toNode: { in: 同名们(p.node) }, toResult: null, OR: [{ reason: null }, { reason: { not: 发货撤回理由 } }] },
    orderBy: [{ at: "desc" }, { id: "desc" }], take: 1,
    select: { fromPhase: true, fromNode: true },
  });
  const 上次 = 们[0];
  if (!上次?.fromPhase || !上次.fromNode) return true;
  const 字典 = 字典of(有规矩("项目"));
  return 是往前推(p, { phase: 上次.fromPhase, node: 上次.fromNode }, 字典);
}

/**
 * 这个人现在存一下，项目会不会按必填自动推一格：会 = 推到的位置，不会 = null。只查不写；按必填推进 和项目页「存一下会自动推」提示共用。
 * 节点推进没生效由调用方先挡（按必填推进 开头挡了）。
 * 已读：渲染路径（项目页 load.ts）已经读好的 读必填数据 结果，传了就不再读；写库路径（按必填推进）不传，用 tx 现读
 */
export async function 自动推得到(tx: Prisma.TransactionClient, 规则: 组织规则, me: { id: string }, p: Project, 已读?: () => Promise<必填数据>, 换阶段也算 = false): Promise<{ phase: string; node: string } | null> {
  if (!节点推进生效(规则)) return null;
  // 节点推进不管的项目不自动推（项目按必填走：默认全部都管；设置成只管新建的时看 createdAt）；已结束、在公海的不推
  if (p.pooledAt || p.result || !项目按必填走(规则, p)) return null;
  // 仅记录用的（X-147，来源仅记录用、还停在潜客培育）不自动推：口径「一律停在潜客培育」，记沟通、存字段把潜客培育必填填齐了也不推出去，
  // 要真跟由负责人自己点「完成节点」往前推（推出去以后就是普通线索，照常自动推）。记项目沟通、客户页连带推、项目页「存一下会自动推」提示都经这里
  if (是仅记录用(p)) return null;
  // 待分配期间占位的建的人改字段：字段照存，不跟着自动推进（P-转-21、X-68 建的人不能推进）
  if (待分配占位(me, p)) return null;
  // 线索在等复核 / 复核有结果在等销售处理（EntLeadVerify.pending 不空）：改节点那边被「等复核拦」，这里也不自动推（潜客培育等复核时补齐必填节点不动）；
  // 撤回、接受复核之后 pending 清了，照常推。项目页「存一下会自动推」提示共用本函数，一起对
  if (await 等复核拦(tx, p.id)) return null;
  const 下 = 下一步(p, 字典of(有规矩("项目")));
  if (!下) return null;
  if (!字典of(有规矩("项目")).节点们[下.phase].includes(本套名(p.node, 字典of(有规矩("项目"))))&& 下.phase === p.phase) return null; // 停在别阶段节点上的不自动推，等人点（T-1375）
  // [待客户定 A] 下一格换了阶段（线索→商机、商机→订单）不自动推：企业版跨阶段退不回去（nodes.ts 改节点问题），停在本格，
  // 等人点「完成节点」（项目页、看板都先弹确认）；项目页提示「必填齐了，点「完成节点」进商机 / 订单」。同阶段内照旧自动推一格
  if (有规矩("项目") && 下.phase !== p.phase && !换阶段也算) return null; // 换阶段也算：只拿来问一句（T-0662），不推
  // 退回来的节点不推（退回一般是要重做）
  if (!(await 往前进来的(tx, p)) || (await 项目口.发货堵走(tx, p, 下)) || (await 项目口.推进低价话(tx, p, 下))) return null;
  // 财务项没齐不自动推（T-0573）：和手动推同一个判断，只读不发提醒
  if ((await 项目口.财务步还差(tx, 规则, p, { 往前: true, 点交付结清: false }))?.只提醒 === false) return null;
  const 数据 = 已读 ?? (() => 读必填数据(tx, p, 规则));
  const 读到 = await 数据();
  // 打开财务板块前就停在方案敲定、没填建议成交价的老单只提醒：不因为存了一下资料就自动推走，要走自己点「完成节点」（T-1056）
  if (读到.财务?.建议价只提醒 || 还差(规则, 读到).length) return null;
  if (await 企业版推进关(tx, p, 下, 规则, 已读 ? async () => 有效沟通还差(await 已读()).map(必填叫法) : 有效沟通差of(tx, p, 规则))) return null;
  return 下;
}

/**
 * 企业版节点必填（D-37）：现在的节点配了必填、全齐了、是往前走进来的，就往前推一步，记一行节点变更（理由写明自动推进，操作人 = 这次保存的人）。
 * 一次最多推一格（客户 11-19 定稿）：推到的节点就算也配了、也齐了，也停在那，等下一次保存（或人点「完成节点」）再推。
 * 返回推到的节点（没推 = 空，推了 = 一个）。没生效时一行都不查。在保存的那笔事务里调，规则在事务外读好传进来。
 * 保存项目字段、画像、勾交付、记回款、记沟通、客户资料连带推（客户项目按必填推进）、看板就地补填都走这一个
 */
export async function 按必填推进(tx: Prisma.TransactionClient, 规则: 组织规则, me: { id: string }, projectId: string): Promise<string[]> {
  return (await 按必填推进详(tx, 规则, me, projectId)).到;
}

/** 自动推之前项目在哪、下一步是什么（撤销用：回到这一格、带回这一份下一步，11-20 审查） */
export type 推前 = { phase: string; node: string; 下一步文字: string | null; 下一步时间: string | null };

/**
 * 按必填推进 + 回推之前在哪（推前）。
 * 留下一步（11-20 审查）：同一次保存里刚写了下一步（项目上记沟通填了下一步）就不清——那是员工这次刚交的，被这次自动推进清掉 = 悄悄丢输入；
 * 不清时节点变更备注里也不记「原下一步」。手动「完成节点」（改节点）、没写下一步的保存照旧清，老值记进备注
 */
export async function 按必填推进详(tx: Prisma.TransactionClient, 规则: 组织规则, me: { id: string }, projectId: string, opt: { 留下一步?: boolean } = {}): Promise<{ 到: string[]; 推前?: 推前 }> {
  if (!节点推进生效(规则)) return { 到: [] };
  const p = await tx.project.findUnique({ where: { id: projectId } });
  if (!p) return { 到: [] };
  const 下 = await 自动推得到(tx, 规则, me, p);
  if (!下) return { 到: [] };
  // 推到下一个节点：带过去的下一步不算新节点的（不然新节点配了下一步必填就直接齐了），清掉，老值记进这行节点变更
  const 自 = 本套位置({ phase: p.phase, node: p.node, result: null }, 字典of(有规矩("项目")));
  // 写项目 + 提成 + 撤培育计划（只认离开培育）+ 留痕走收口（2C）；客户状态重算这里不做：函数里没有 状态开，调用方各自补（第 2 批再并）
  await 改项目节点(tx, {
    projectId: p.id,
    从: { phase: p.phase, node: 自.node, result: null },
    到: { phase: 下.phase, node: 下.node, result: null },
    操作人: me,
    另写: opt.留下一步 ? {} : 清掉的下一步,
    留痕: { userId: me.id, reason: 拼备注(自动推进理由, opt.留下一步 ? null : 原下一步备注(p)) },
  });
  return { 到: [下.node], 推前: { phase: 自.phase, node: 自.node, 下一步文字: p.nextStepText ?? null, 下一步时间: p.nextStepAt ? p.nextStepAt.toISOString() : null } };
}

/**
 * 客户这边存了东西（客户资料、联系人、客户上的跟进）：这位客户名下停在配了必填节点上的项目，齐了的往前推。
 * 每个项目一笔事务；没生效时不查库。返回推了的项目和推到的节点（操作日志用）。
 * 企业版只推我能改节点的项目（能改节点，按项目逐个判，11-20 复审）：客户名下同事负责、我只是组员的不推（P-沟通-05 组员记沟通不触发自动推进），
 * 销售管理 / 总管理改下属的客户、沟通也不推下属的项目（11-01 起直属上级、总管理不再代推，C2）；推了的节点变更操作人是我，不能落到别人的项目上。
 * 例外 新建的：建档向导、客户页新建项目、线索转化这一次刚建的那个项目（可能指定给了别人），建的时候带的首条跟进齐了照推（原来就推，不改）
 */
export async function 客户项目按必填推进(me: { id: string; name?: string; role?: string | null }, customerId: string, opt: { 新建的?: string; 沟通?: string } = {}): Promise<{ id: string; name: string; 到: string[] }[]> {
  const 规则 = await 生效组织规则();
  if (!节点推进生效(规则) || !customerId) return [];
  const 配了的 = Object.keys(规则.节点推进.必填).filter((n) => 节点必填(规则, n).length);
  // 配置的 key 已按本套名换成新名（org-rules.ts）；库里还存着旧节点名的项目（10-31 改名前的）新旧名一起认（同名们），不然漏推。
  // 范围是「只管开启之后新建的」时，生效时刻之前建的存量项目不查（按必填推进 里也会再挡一遍）；默认「全部」都查（客户 11-19 最新口径）
  const 起 = 只管新建之后(规则);
  const 们 = await prisma.project.findMany({ where: { customerId, pooledAt: null, result: null, node: { in: [...new Set(配了的.flatMap(同名们))] }, ...(起 ? { createdAt: { gte: new Date(起) } } : {}) }, select: { id: true, name: true, ownerId: true, pooledAt: true } });
  const org = 有规矩("项目") && 们.length ? await 权限组织() : null;
  const 推了: { id: string; name: string; 到: string[] }[] = [];
  for (const { ownerId, pooledAt, ...p } of 们) {
    // 企业版只认业务角色、不看账号 role（Actor 不带 role 时补空）
    if (有规矩("项目") && p.id !== opt.新建的 && !能改节点({ ...me, role: me.role ?? "" }, { ownerId, pooledAt }, org)) continue;
    const 到 = await 查完再写(async (tx) => {
      const 到 = await 按必填推进(tx, 规则, me, p.id);
      if (到.length && opt.沟通) await 记推记号(tx, me, opt.沟通, p.id);
      return 到;
    });
    if (到.length) 推了.push({ ...p, 到 });
  }
  // 推了节点（可能进了商机 / 首款到账，旧名首款支付）：客户状态跟着重算一次
  if (推了.length) await 项目变了重算([customerId]);
  return 推了;
}
