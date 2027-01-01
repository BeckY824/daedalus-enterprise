/**
 * 打法（T-0670 甲）：行业 / 教练两层的存稿、送审、审过、退回。和客户数据分开存，正文里不许有号码、邮箱、客户全名。
 * 能力开关、教练包装没装、界面上谁能写谁能审由调用方判；这里只守数据本身的规矩。现在时刻一律由参数传入。
 * 一条打法同一时刻最多一版「草稿 / 待审」；liveVersion 指着正在用的那一版（状态一定是「生效过」）。
 */
import type { Prisma } from "@/generated/prisma";
import { 包库带原始 } from "@/lib/pack-db";
import { 事务里记日志, 有客户全名, 账号在用, 账号名们 } from "@/lib/pack-read/accounts";
import { 打法写 } from "@/lib/playbook-write-scope";
import { 分段查 } from "@/lib/sql-chunk";
import type { 一条打法, 打法层 } from "@/lib/playbook-slot";
import { 读附言 } from "@/lib/enterprise/reject-reason";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 打法通过附言通知 } from "@/lib/enterprise/notice-playbook-approved";

const prisma = 包库带原始("教练");
type 库 = Prisma.TransactionClient;

export type 存打法层 = Exclude<打法层, "本人">;
export type 操作人 = { id: string; name: string; role: string };
export type 草稿入 = {
  /** 空 = 新建一条 */
  id?: string;
  层: 存打法层;
  标题: string;
  业务线: "内贸" | "外贸" | null;
  阶段: string | null;
  信号: string;
  怎么判断: string;
  怎么说: string;
  不许说: string;
};
/** 送审于 = 审的人看到的那次送审时刻：撤回改过又送的，不能按旧页面审过 */
export type 审入 = { versionId: string; 送审于: Date; 能审: boolean };
type 结果<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const 取打法上限 = 500;
const 客户名起比字数 = 4;
const 过期话 = "刚被别人改过，请刷新";

/** 认号码前先去掉点、横线、空格、括号（换行留着，免得两行的数字接成一串） */
const 去分隔 = (s: string) => s.replace(/[ \t\u00a0.\-\u2010-\u2015()]/g, "");
const 手机号样 = /(?<!\d)(?:1[3-9]\d{9}|0\d{9,11})(?!\d)|\+\d{8,}/;
const 邮箱样 = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;

/** 逐格查号码、邮箱、客户全名；有就返回指明哪一格的话 */
export async function 查真数据(db: 库, 格们: readonly (readonly [string, string])[]): Promise<string | null> {
  for (const [格, 原] of 格们) {
    const 文 = 原.normalize("NFKC");
    const 是什么 = 邮箱样.test(文) ? "邮箱" : 手机号样.test(去分隔(文)) ? "手机号" : null;
    if (是什么) return `「${格}」里有${是什么}，请删掉再存`;
    if (await 有客户全名(db, 原, 客户名起比字数)) return `「${格}」里有客户全名，请改成泛称再存`;
  }
  return null;
}

/** 事务里发现状态已变：抛出去整笔回滚 */
export class 拒 extends Error {}

export async function 事务<T>(fn: (tx: 库) => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await 打法写(() => prisma.$transaction((tx) => fn(tx as 库), { maxWait: 10_000, timeout: 15_000 }));
  } catch (e) {
    if (e instanceof 拒) return { ok: false, error: e.message };
    throw e;
  }
}

export const 改到 = (r: { count: number }) => {
  if (r.count === 0) throw new 拒(过期话);
};

export async function 记(tx: 库, 人: 操作人, action: "create" | "update", id: string, summary: string, 附言?: string) {
  await 事务里记日志(tx, 人, { action, entity: "EntPlaybook", entityId: id, summary, ...(附言 ? { detail: JSON.stringify({ 附言 }) } : {}) });
}

async function 读条(tx: 库, id: string) {
  const 条 = await tx.entPlaybook.findFirst({ where: { id, deletedAt: null } });
  if (!条) throw new 拒("这条打法不存在或已删除");
  return 条;
}

export async function 读版(tx: 库, versionId: string) {
  const 版 = await tx.entPlaybookVersion.findUnique({ where: { id: versionId } });
  if (!版) throw new 拒("没有这一版");
  return { 版, 条: await 读条(tx, 版.playbookId) };
}

/** 改过这一版的所有人 */
export function 改过的人(版: { editorId: string | null; editorIds: string | null }): string[] {
  const 列表 = 版.editorIds ? (JSON.parse(版.editorIds) as string[]) : [];
  return [...new Set([...列表, ...(版.editorId ? [版.editorId] : [])])];
}

/** 作者这边的动作（改、送审、撤回）：教练层只认作者本人，否则改的人能审自己改的 */
function 要是作者(条: { authorId: string | null }, 人: 操作人) {
  if (条.authorId && 条.authorId !== 人.id) throw new 拒("只有作者本人能改这条打法");
}

export async function 存草稿(人: 操作人, 入: 草稿入, 现在: Date): Promise<结果<{ id: string; versionId: string; 第几版: number }>> {
  const 条项 = { title: 入.标题.trim(), bizLine: 入.业务线, stage: 入.阶段?.trim() || null, signal: 入.信号.trim() };
  const 版项 = { judge: 入.怎么判断.trim(), say: 入.怎么说.trim(), avoid: 入.不许说.trim() };
  if (!条项.title) return { ok: false, error: "请填标题" };
  if (!版项.say) return { ok: false, error: "请填怎么说" };
  return 事务(async (tx) => {
    const 错 = await 查真数据(tx, [["标题", 条项.title], ["阶段", 条项.stage ?? ""], ["什么情况用", 条项.signal], ["怎么判断", 版项.judge], ["怎么说", 版项.say], ["不许说", 版项.avoid]]);
    if (错) throw new 拒(错);
    const 旧 = 入.id ? await 读条(tx, 入.id) : null;
    if (旧) 要是作者(旧, 人);
    const 作者 = 旧 ? 旧.authorId : 入.层 === "教练" ? 人.id : null;
    if (作者 && !(await 账号在用(tx, 作者))) throw new 拒("作者账号已停用，这条打法不能再改");

    if (!旧) {
      const 条 = await tx.entPlaybook.create({ data: { ...条项, layer: 入.层, authorId: 作者, createdAt: 现在, updatedAt: 现在 } });
      const 版 = await tx.entPlaybookVersion.create({ data: { ...版项, editorId: 人.id, editorIds: JSON.stringify([人.id]), playbookId: 条.id, no: 1, status: "草稿", createdAt: 现在 } });
      await 记(tx, 人, "create", 条.id, `新建打法「${条项.title}」第 1 版草稿`);
      return { ok: true as const, id: 条.id, versionId: 版.id, 第几版: 1 };
    }

    const 末 = await tx.entPlaybookVersion.findFirst({ where: { playbookId: 旧.id }, orderBy: { no: "desc" } });
    if (末?.status === "待审") throw new 拒("这条正在审，先撤回才能改");
    // 标题和适用情况不分版本：生效过的条目改了会不经审就上线
    const 条项变了 = (Object.keys(条项) as (keyof typeof 条项)[]).some((k) => 条项[k] !== 旧[k]);
    if (旧.liveVersion !== null && 条项变了) throw new 拒("已生效的打法不能改标题、业务线、阶段和什么情况用；要改请另建一条");
    改到(await tx.entPlaybook.updateMany({ where: { id: 旧.id, deletedAt: null, liveVersion: 旧.liveVersion }, data: { ...条项, updatedAt: 现在 } }));
    if (末?.status === "草稿") {
      改到(await tx.entPlaybookVersion.updateMany({ where: { id: 末.id, status: "草稿" }, data: { ...版项, editorId: 人.id, editorIds: JSON.stringify([...new Set([...改过的人(末), 人.id])]) } }));
      await 记(tx, 人, "update", 旧.id, `改打法「${条项.title}」第 ${末.no} 版草稿`);
      return { ok: true as const, id: 旧.id, versionId: 末.id, 第几版: 末.no };
    }
    const no = (末?.no ?? 0) + 1;
    // 上一版没审过（退回、作废）：新版多半接着它改，改过它的人一起记
    const 前人 = 末 && 末.status !== "生效过" ? 改过的人(末) : [];
    const 版 = await tx.entPlaybookVersion.create({ data: { ...版项, editorId: 人.id, editorIds: JSON.stringify([...new Set([...前人, 人.id])]), playbookId: 旧.id, no, status: "草稿", createdAt: 现在 } });
    await 记(tx, 人, "create", 旧.id, `打法「${条项.title}」出第 ${no} 版草稿`);
    return { ok: true as const, id: 旧.id, versionId: 版.id, 第几版: no };
  });
}

export async function 送审(人: 操作人, versionId: string, 现在: Date): Promise<结果> {
  return 事务(async (tx) => {
    const { 版, 条 } = await 读版(tx, versionId);
    要是作者(条, 人);
    if (版.status !== "草稿") throw new 拒(过期话);
    if (条.authorId && !(await 账号在用(tx, 条.authorId))) throw new 拒("作者账号已停用，不能送审");
    // 存稿以后可能才建了同名客户
    const 错 = await 查真数据(tx, [["标题", 条.title], ["阶段", 条.stage ?? ""], ["什么情况用", 条.signal], ["怎么判断", 版.judge], ["怎么说", 版.say], ["不许说", 版.avoid]]);
    if (错) throw new 拒(错);
    改到(await tx.entPlaybookVersion.updateMany({ where: { id: 版.id, status: "草稿" }, data: { status: "待审", submittedAt: 现在 } }));
    await 记(tx, 人, "update", 条.id, `打法「${条.title}」第 ${版.no} 版送审`);
    return { ok: true as const };
  });
}

export async function 撤回(人: 操作人, versionId: string): Promise<结果> {
  return 事务(async (tx) => {
    const { 版, 条 } = await 读版(tx, versionId);
    要是作者(条, 人);
    改到(await tx.entPlaybookVersion.updateMany({ where: { id: 版.id, status: "待审" }, data: { status: "草稿", submittedAt: null } }));
    await 记(tx, 人, "update", 条.id, `打法「${条.title}」第 ${版.no} 版撤回`);
    return { ok: true as const };
  });
}

export type 打分边 = "把关人" | "Claude";

/** 这一次送审以后的打分，每边最后一行算数；撤回改过再送的，旧分不算。总分 = 两边平均，缺一边是 null */
export async function 本轮两边(tx: 库, 版: { id: string; submittedAt: Date | null }) {
  const 行们 = 版.submittedAt
    ? await tx.entPlaybookScore.findMany({ where: { versionId: 版.id, at: { gte: 版.submittedAt } }, orderBy: [{ at: "asc" }, { id: "asc" }] })
    : [];
  const 把关人 = 行们.findLast((x) => x.side === "把关人");
  const claude = 行们.findLast((x) => x.side === "Claude");
  return { 把关人, claude, 总分: 把关人 && claude ? (把关人.score + claude.score) / 2 : null };
}
/** 总分高于它才生效 */
export const 生效线 = 90;

/** 审过和退回修改共用：定这一版的去向。作者停用的当场作废（这一笔要落库，所以是返回而不是抛） */
type 结论型 = { status: "生效过" } | { status: "没通过"; rejectNote: string };
type 定稿结果 = 结果<{ 通过?: { playbookId: string; 标题: string; 第几版: number; editorId: string | null; authorId: string | null } }>;

async function 定稿(人: 操作人, 入: 审入, 现在: Date, 结论: 结论型, 附言 = ""): Promise<定稿结果> {
  if (!入.能审) return { ok: false, error: "你不能审打法" };
  return 事务((tx) => 定在事务里(tx, 人, 入, 现在, 结论, 附言));
}

/** 定稿的事务体：打分凑齐两边时在同一事务里走这里。审人id 记为审的人、不能是写的人；操作日志记 人 */
export async function 定在事务里(tx: 库, 人: 操作人, 入: 审入, 现在: Date, 结论: 结论型, 附言 = "", 审人id = 人.id): Promise<定稿结果> {
  const { 版, 条 } = await 读版(tx, 入.versionId);
  if (条.authorId === 审人id || 改过的人(版).includes(审人id)) throw new 拒("自己写的要由别人审");
  const 还是那次 = { id: 版.id, status: "待审", submittedAt: 入.送审于 };
  if (条.authorId && !(await 账号在用(tx, 条.authorId))) {
    改到(await tx.entPlaybookVersion.updateMany({ where: 还是那次, data: { status: "作废" } }));
    await 记(tx, 人, "update", 条.id, `打法「${条.title}」第 ${版.no} 版作废（作者账号已停用）`);
    return { ok: false as const, error: "作者账号已停用，这一版已作废" };
  }
  if (结论.status === "没通过") {
    const 错 = await 查真数据(tx, [["退回意见", 结论.rejectNote]]);
    if (错) throw new 拒(错);
  }
  改到(await tx.entPlaybookVersion.updateMany({ where: 还是那次, data: { ...结论, reviewerId: 审人id, reviewedAt: 现在 } }));
  if (结论.status === "生效过") {
    // 放在认出「还是那次送审」之后：旧页面照旧报「被改过」，不过就整笔回滚
    const { 总分 } = await 本轮两边(tx, { id: 版.id, submittedAt: 入.送审于 });
    if (总分 === null || 总分 <= 生效线) throw new 拒("要两边打完分、总分高于 90 才生效");
    改到(await tx.entPlaybook.updateMany({ where: { id: 条.id, deletedAt: null }, data: { liveVersion: 版.no, updatedAt: 现在 } }));
  }
  await 记(tx, 人, "update", 条.id, `打法「${条.title}」第 ${版.no} 版${结论.status === "生效过" ? "审过生效" : "退回修改"}`, 附言);
  return { ok: true as const, ...(附言 ? { 通过: { playbookId: 条.id, 标题: 条.title, 第几版: 版.no, editorId: 版.editorId, authorId: 条.authorId } } : {}) };
}

export async function 审过(人: 操作人, 入: 审入 & { 附言?: unknown }, 现在: Date): Promise<结果> {
  if (!入.能审) return { ok: false, error: "你不能审打法" };
  const 写了 = 读附言(入.附言);
  if (!写了.ok) return 写了;
  const 附言 = 通知文字打码(写了.附言);
  const r = await 定稿(人, 入, 现在, { status: "生效过" }, 附言);
  if (!r.ok) return r;
  if (r.通过) await 打法通过附言通知(人.id, r.通过, 附言);
  return { ok: true };
}

export async function 退回修改(人: 操作人, 入: 审入 & { 意见: string }, 现在: Date): Promise<结果> {
  const rejectNote = 入.意见.trim();
  if (!rejectNote) return { ok: false, error: "请写退回意见" };
  const r = await 定稿(人, 入, 现在, { status: "没通过", rejectNote });
  return r.ok ? { ok: true } : r;
}

/** 让审过的某一版重新生效；留痕在操作日志 */
export async function 退回到某一版(人: 操作人, 入: { id: string; 第几版: number; 能审: boolean }, 现在: Date): Promise<结果> {
  if (!入.能审) return { ok: false, error: "你不能审打法" };
  return 事务(async (tx) => {
    const 条 = await 读条(tx, 入.id);
    if (条.authorId === 人.id) throw new 拒("自己写的要由别人审");
    const 版 = await tx.entPlaybookVersion.findUnique({ where: { playbookId_no: { playbookId: 条.id, no: 入.第几版 } } });
    if (!版) throw new 拒("没有这一版");
    if (版.status !== "生效过") throw new 拒("这一版没审过，不能退回到它");
    if (改过的人(版).includes(人.id)) throw new 拒("自己写的要由别人审");
    if (条.liveVersion === 版.no) throw new 拒(过期话);
    改到(await tx.entPlaybook.updateMany({ where: { id: 条.id, deletedAt: null, liveVersion: 条.liveVersion }, data: { liveVersion: 版.no, updatedAt: 现在 } }));
    await 记(tx, 人, "update", 条.id, `打法「${条.title}」从第 ${条.liveVersion} 版退回到第 ${版.no} 版`);
    return { ok: true as const };
  });
}

/** 正在用的那些版本。给了业务线时，不分线的（业务线空）也算；阶段和挑哪几条由调用方做 */
export async function 取生效的(问: { 层?: 存打法层; 作者?: string; 业务线?: "内贸" | "外贸" | null } = {}): Promise<一条打法[]> {
  const 条们 = await prisma.entPlaybook.findMany({
    where: {
      deletedAt: null,
      liveVersion: { not: null },
      ...(问.层 ? { layer: 问.层 } : {}),
      ...(问.作者 ? { authorId: 问.作者 } : {}),
      ...(问.业务线 ? { OR: [{ bizLine: 问.业务线 }, { bizLine: null }] } : {}),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: 取打法上限,
  });
  if (!条们.length) return [];
  const 版们 = await prisma.entPlaybookVersion.findMany({ where: { OR: 条们.map((x) => ({ playbookId: x.id, no: x.liveVersion! })) } });
  const 版表 = new Map(版们.map((v) => [v.playbookId, v]));
  const 作者ids = [...new Set(条们.flatMap((x) => (x.authorId ? [x.authorId] : [])))];
  const 名表 = await 账号名们(prisma, 作者ids);
  return 条们.flatMap((x) => {
    const v = 版表.get(x.id);
    if (!v) return [];
    return [{ id: x.id, 层: x.layer as 打法层, 标题: x.title, 什么情况用: x.signal, 阶段: x.stage, 怎么判断: v.judge, 怎么说: v.say, 不许说: v.avoid, 出处: { 作者: x.authorId ? (名表.get(x.authorId) ?? null) : null, 第几版: v.no } }];
  });
}

/** 动作判身份用：这一条在哪一层（按版本或按条目查） */
export async function 查层(问: { id: string } | { versionId: string }): Promise<存打法层 | null> {
  const id = "id" in 问 ? 问.id : (await prisma.entPlaybookVersion.findUnique({ where: { id: 问.versionId }, select: { playbookId: true } }))?.playbookId;
  if (!id) return null;
  return ((await prisma.entPlaybook.findFirst({ where: { id, deletedAt: null }, select: { layer: true } }))?.layer as 存打法层 | undefined) ?? null;
}

/**
 * 列打法：能写这一条的人看全部版本；把关人看得到待审和生效过的版本；其他人只看得到已生效的那一版，不带草稿和退回意见。
 */
export async function 列(谁: { id: string; 能写行业: boolean; 能写教练: boolean; 能审: boolean }) {
  const 条们 = await prisma.entPlaybook.findMany({ where: { deletedAt: null }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 取打法上限 });
  const 版们 = await 分段查(条们.map((x) => x.id), (段) => prisma.entPlaybookVersion.findMany({ where: { playbookId: { in: 段 } }, orderBy: { no: "desc" } }));
  const 分们 = 谁.能审
    ? await 分段查(版们.map((v) => v.id), (段) => prisma.entPlaybookScore.findMany({ where: { versionId: { in: 段 } }, orderBy: [{ at: "asc" }, { id: "asc" }] }))
    : [];
  const 人ids = [...条们.flatMap((x) => (x.authorId ? [x.authorId] : [])), ...版们.flatMap((v) => (v.reviewerId ? [v.reviewerId] : [])), ...分们.map((f) => f.byUserId)];
  const 名表 = await 账号名们(prisma, 人ids);
  return 条们.flatMap((x) => {
    const 是我的 = x.layer === "行业" ? 谁.能写行业 : 谁.能写教练 && x.authorId === 谁.id;
    const 版本 = 版们.filter((v) => v.playbookId === x.id && (是我的 || v.no === x.liveVersion || (谁.能审 && (v.status === "待审" || v.status === "生效过"))));
    if (!版本.length) return [];
    return [{
      id: x.id, 层: x.layer as 存打法层, 标题: x.title, 业务线: x.bizLine, 阶段: x.stage, 信号: x.signal,
      作者id: x.authorId, 作者: x.authorId ? (名表.get(x.authorId) ?? null) : null, 生效版: x.liveVersion,
      版本: 版本.map((v) => ({
        id: v.id, 第几版: v.no, 状态: v.status, 怎么判断: v.judge, 怎么说: v.say, 不许说: v.avoid,
        审人: v.reviewerId ? (名表.get(v.reviewerId) ?? null) : null, 审于: v.reviewedAt,
        自己写的: x.authorId === 谁.id || 改过的人(v).includes(谁.id),
        ...(谁.能审 ? { 打分: 分们.filter((f) => f.versionId === v.id).map((f) => ({
          边: f.side as 打分边, 分: f.score, 意见: f.note, 打分人: 名表.get(f.byUserId) ?? null, 时刻: f.at,
          本轮: !!v.submittedAt && f.at >= v.submittedAt,
        })) } : {}),
        ...(是我的 || 谁.能审 ? { 送审于: v.submittedAt, 退回意见: v.rejectNote } : {}),
      })),
    }];
  });
}
