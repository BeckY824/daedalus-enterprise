"use server";

import { 培育行 } from "@/lib/enterprise-import/nurture-rows";
import { prisma } from "@/lib/prisma"; import { 分段查 } from "@/lib/sql-chunk"; import { 照原样搬 } from "@/lib/enterprise/name-restore";
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 重新试跑, type 试跑报告, type 映射改动 } from "@/lib/enterprise-import/report";
import { 等着写的, 提醒设置页撞上的 } from "@/lib/enterprise-import/hit-report";
import { 写一批, 定这批业务线, type 写入结果 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批, 留下说法, type 撤回结果, type 留下明细 } from "@/lib/enterprise-import/revert";
import { 失败上限, type 失败明细 } from "@/lib/enterprise-import/apply";
import { 数没写格, type 没写格 } from "@/lib/enterprise-import/cell-skip";
import { 列冲突, 定冲突, type 冲突选择, type 定冲突结果, type 冲突条目 } from "@/lib/enterprise-import/resolve";
import { 读同步设置, 改同步设置, 同步业务拒绝, 已认映射, 同步一次, 拉全量试跑, 能同步的来源, 正在同步, type 同步设置, type 同步频率, type 同步一次结果 } from "@/lib/enterprise-import/sync";
import { 切换, 列快照, 导出快照, type 切换结果 } from "@/lib/enterprise-import/cutover";
import { 合法值, 值说法, 值对照 } from "@/lib/enterprise-import/mapping";
import { 导出对照表, 读回对照表 } from "@/lib/enterprise-import/template";
import { 负责人候选 } from "@/lib/owners";
import { 来源们, 来源名, type 来源, type 值对照名 } from "@/lib/enterprise-import/types";
import { 最高管理, 导入挡话 } from "@/lib/enterprise/import-perm";
import { 导入分配方式已锁话 } from "@/lib/enterprise/assign-lock";
import { 视图外部拦 } from "@/lib/enterprise/view-as";
import { 接口接好了 } from "@/lib/enterprise-import/adapter";
import { 业务拒绝转原因, 拒了, type 导入拒绝 } from "@/lib/enterprise-import/refuse";

/**
 * 设置页「企业版导入」那一栏的服务端动作。上传文件走 /api/enterprise-import/upload（server action 默认只收 1 MB）。
 *
 * 每个动作都先过 要管理员()：企业版开着、是老板或总管理员、不是共享试用区。栏目只在这时才摆出来，
 * 但 server action 能被直调，这里再挡一次。
 * 写入、撤回、恢复都是「一段一段」：每调一次干 20 秒左右就返回，界面看 完了 再接着调，一万条不会卡死一个请求。
 */

async function 要管理员() {
  if (!企业版()) throw new Error("企业版没开");
  const me = await requireUser();
  // 10-27 会议：导入只给老板和总管理员（lib/enterprise/import-perm.ts）
  if (!(await 最高管理(me))) throw new Error("只有总管理能做企业版导入");
  return me;
}

/** 会写的动作（试跑、导入、撤回、恢复、定冲突、同步、切换）：再拦设了「只看某人」的（T-0929）；看概况、看报告、下载照旧只过 要管理员 */
async function 要能导入() {
  const me = await 要管理员();
  const 挡 = await 导入挡话(me);
  if (挡) throw new Error(挡);
  return me;
}

function 认来源(s: string): 来源 {
  if (!(来源们 as string[]).includes(s)) throw new Error("来源不对");
  return s as 来源;
}

function 解<T>(s: string | null | undefined, 缺: T): T {
  if (!s) return 缺;
  try {
    return JSON.parse(s) as T;
  } catch {
    return 缺;
  }
}

export type 批次行 = {
  id: string;
  来源: 来源;
  类型: string;
  状态: string;
  总数: number;
  写到: number;
  新建: number;
  更新: number;
  跳过: number;
  冲突: number;
  失败: number;
  /** 为这批新建、还没撤掉的潜客培育项目个数（整批撤回确认框里说） */
  培育项目: number;
  人名: string;
  时间: string;
  完成时间: string | null;
  撤回时间: string | null;
  /** 最近一次撤回 / 恢复的账 */
  撤回账: { 动作: string; 改挂?: number; 删掉: number; 还原: number; 恢复: number; 留下数: number; 留下: string[] } | null;
  /** 行写了、有的格没写进去的有几处（失败的行不算）；和写完框、报告同一个数（T-0944） */
  没写格: 没写格;
  /** 写不进去的那几条（最多列 50 条） */
  失败明细: string[];
};

export type 企业版概况 = {
  /** 会写的按钮灰着写的那句（设了「只看某人」，T-0929）；看、下载不管；能写 = null */
  写挡话: string | null;
  批次们: 批次行[];
  /** 三个来源都列：Excel 没有自动同步（能同步 false），但也能切换、留快照 */
  /** 在同步：这一刻正在拉的那次（定时或别人点的也算），界面显示「正在同步」 */
  同步: { 来源: 来源; 名: string; 能同步: boolean; /** 接口凭据填齐了：没填齐拉全量的按钮灰着 */ 接好了: boolean; /** 做过一次正式导入（有认过的映射）：没做过开不了自动同步 */ 做过首次导入: boolean; 设置: 同步设置; 在同步: { 开始: string; 谁: string } | null }[];
  待定冲突: number;
  快照们: { id: string; 来源: 来源; 名: string; 条数: number; 人名: string; 时间: string }[];
  成员们: { id: string; name: string; email: string }[];
  /** 已停用成员 id → 名字：映射里存着停用成员时，下拉按名字显示「（已停用）」，不露 id */
  全部成员名: Record<string, string>;
  /** 报告上改「原值 → 我们的值」时能选的（跟进方式存英文，说法是中文） */
  合法值们: Record<值对照名, { 值: string; 说法: string }[]>;
};

/** 撤回 / 恢复一段的结果：留下的那几条已经拼成给人看的话 */
export type 撤回一段结果 = Omit<撤回结果, "留下"> & { 留下: string[] };

/** 这一批有几处没写进去：批次列表、写完框、报告都走这里（T-0944） */
const 这批没写格 = (b: { note: string | null; failed: number }): 没写格 => 数没写格(解<失败明细[]>(b.note, []), b.failed, 失败上限);

/** 列表最多给多少批（同步每小时一批，没变化的不留，几个月下来也就几百批） */
const 列多少批 = 200;

export async function 企业版导入概况(): Promise<企业版概况> {
  const 写挡话 = await 导入挡话(await 要管理员());
  const 项目 = await 企业版只用项目();
  const [批们, 待定冲突, 快照们, 成员们, 同步, 下拉候选] = await Promise.all([
    prisma.entImportBatch.findMany({
      // 冲突处理批（定冲突「采用原系统」建的）也列：能撤回、恢复，不列界面上就撤不了（11-03 完成度 D7-2）
      where: { kind: { in: ["full", "sync", "resolve"] } },
      orderBy: { createdAt: "desc" },
      take: 列多少批,
      select: { id: true, source: true, kind: true, status: true, total: true, cursor: true, created: true, updated: true, skipped: true, conflicts: true, failed: true, userId: true, createdAt: true, finishedAt: true, revertedAt: true, revertNote: true, note: true },
    }),
    prisma.entConflict.count({ where: { status: "待定" } }),
    列快照(),
    prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, active: true } }),
    Promise.all(来源们.map(async (源) => ({ 来源: 源, 名: 来源名[源], 能同步: 能同步的来源.includes(源), 接好了: await 接口接好了(源), 做过首次导入: !!(await 已认映射(源)), 设置: await 读同步设置(源), 在同步: 正在同步(源) }))),
    负责人候选(),
  ]);
  const 名 = new Map(成员们.map((u) => [u.id, u.name]));
  const 培育数 = new Map((await 分段查(批们.map((b) => b.id), (段) => prisma.entImportRow.groupBy({ by: ["batchId"], where: { batchId: { in: 段 }, entity: 培育行, kind: "create", undo: null }, _count: { _all: true } }))).map((g) => [g.batchId, g._count._all]));
  return {
    写挡话,
    批次们: 批们.map((b) => {
      const 账 = 解<{ 动作: string; 删掉: number; 还原: number; 恢复: number; 留下数: number; 留下: 留下明细[] } | null>(b.revertNote, null);
      return {
        id: b.id,
        来源: b.source as 来源,
        类型: b.kind,
        状态: b.status,
        总数: b.total,
        写到: b.cursor,
        新建: b.created,
        更新: b.updated,
        跳过: b.skipped,
        冲突: b.conflicts,
        失败: b.failed,
        培育项目: 培育数.get(b.id) ?? 0,
        人名: (b.userId && 名.get(b.userId)) || "",
        时间: b.createdAt.toISOString(),
        完成时间: b.finishedAt?.toISOString() ?? null,
        撤回时间: b.revertedAt?.toISOString() ?? null,
        撤回账: 账 ? { ...账, 留下: (账.留下 ?? []).map(留下说法) } : null,
        没写格: 这批没写格(b),
        // 1213A-small9：合并的「分配方式已锁定」那一条固定放最前，不被前 50 条的截断挤掉
        失败明细: 解<{ 原因: string; 行号?: number; 出处?: string; 外部ID: string }[]>(b.note, [])
          .sort((a, c) => Number(c.原因.startsWith(导入分配方式已锁话)) - Number(a.原因.startsWith(导入分配方式已锁话)))
          .slice(0, 50)
          .map((f) => `${f.出处 ? `${f.出处}${f.行号 ? ` 第 ${f.行号} 行` : ""}` : f.外部ID}：${f.原因}`),
      };
    }),
    同步,
    待定冲突,
    快照们: 快照们.map((s) => ({ id: s.id, 来源: s.来源, 名: 来源名[s.来源] ?? s.来源, 条数: s.条数, 人名: (s.人Id && 名.get(s.人Id)) || "", 时间: s.时间.toISOString() })),
    成员们: 下拉候选.map((u) => ({ id: u.id, name: u.name, email: u.email })),
    全部成员名: Object.fromEntries(成员们.filter((u) => !u.active).map((u) => [u.id, u.name])),
    合法值们: Object.fromEntries(
      (Object.keys(值对照) as 值对照名[]).map((名) => [名, 合法值(名, 项目).map((v) => ({ 值: v, 说法: 值说法(名, v) }))]),
    ) as 企业版概况["合法值们"],
  };
}

/** 发给页面的报告去掉「撞上」：那份只给导完发提醒用，名单大时会很长 */
const 给页面 = (报告: 试跑报告): 试跑报告 => ({ ...报告, 撞上: undefined });

/** 打开一次试跑的报告（上传完、或者回头再看） */
export async function 取试跑报告(批次Id: string): Promise<{ 状态: string; 报告: 试跑报告; 没写格: 没写格 } | null> {
  await 要管理员();
  const b = await prisma.entImportBatch.findUnique({ where: { id: 批次Id }, select: { status: true, report: true, note: true, failed: true } });
  const 报告 = 解<试跑报告 | null>(b?.report, null);
  return b && 报告 ? { 状态: b.status, 报告: 给页面(报告), 没写格: 这批没写格(b) } : null;
}

/** 在报告上改了映射：重新试跑（不再问 AI） */
export async function 改映射重新试跑(批次Id: string, 改: 映射改动): Promise<试跑报告 | 导入拒绝> {
  const me = await 要能导入();
  return 业务拒绝转原因(async () => 给页面((await 重新试跑(批次Id, 改, me.id)).报告));
}

/** 对照表：报告里列、值、负责人怎么对的导成一张 CSV，给原系统那边的人填 */
export async function 下载对照表(批次Id: string): Promise<string | 导入拒绝> {
  await 要管理员();
  await 视图外部拦();
  const r = await 取试跑报告(批次Id);
  if (!r) return 拒了("找不到这次试跑，请重新上传");
  return 导出对照表(r.报告, await 负责人候选());
}

/** 填好的对照表传回来：和报告不一样的当人改的，重新试跑一遍；填错的行不算，列在 问题 里 */
export async function 填回对照表(批次Id: string, 表单: FormData): Promise<{ 报告: 试跑报告; 改了: number; 问题: string[] } | 导入拒绝> {
  const me = await 要能导入();
  const f = 表单.get("file");
  if (!f || typeof f === "string") return 拒了("没收到对照表，请重新选一下");
  const r = await 取试跑报告(批次Id);
  if (!r) return 拒了("找不到这次试跑，请重新上传");
  const 读 = 读回对照表({ 名: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, r.报告, await 负责人候选());
  return 业务拒绝转原因(async () => {
    const 报告 = 读.改了 ? 给页面((await 重新试跑(批次Id, 读.改, me.id)).报告) : r.报告;
    return { 报告, 改了: 读.改了, 问题: 读.问题 };
  });
}

/** 不要这次试跑了：只删还没开始导入的 */
export async function 丢掉试跑(批次Id: string): Promise<void> {
  await 要能导入();
  await prisma.entImportBatch.deleteMany({ where: { id: 批次Id, status: "preview" } });
}

/** 正式导入：写一段，界面看 完了 再接着调 */
export async function 正式导入一段(批次Id: string, 业务线?: string): Promise<(写入结果 & { 没留批次?: true; 没写格?: 没写格 }) | 导入拒绝> {
  const me = await 要能导入();
  // T-1682：同来源有一批撤回 / 恢复还没做完，新的一批（还没开始写的）不让导；写了一半的接着写不拦
  if (await 前一批在撤(批次Id)) return 拒了("上一批还在撤回，先点『接着撤回』做完再导");
  return 业务拒绝转原因(async () => {
    // 企业版这批新建的落哪条业务线：第一段带上，存进映射，接着导入和之后的同步照它
    if (业务线) await 定这批业务线(批次Id, 业务线);
    const 要提醒 = await 等着写的(批次Id);
    const w = await 写一批(批次Id, { id: me.id, name: me.name });
    // 撞上老客户的给负责人发一条（T-1554）；放在删空批次之前，整份都撞上的也要收到
    if (要提醒 && w.完了) await 提醒设置页撞上的(批次Id, me.id);
    // 写完了才数：有几处没写进去，和批次列表同一份明细（T-0944）
    const 批 = w.完了 ? await prisma.entImportBatch.findUnique({ where: { id: 批次Id }, select: { note: true, failed: true } }) : null;
    const 没写 = 批 ? 这批没写格(批) : undefined;
    // 全是和上次一样的：什么也没写，这一批没东西可撤，同 sync 写完 不留空批次（11-03 完成度 D7-9）
    if (w.完了 && w.新建 + w.更新 + w.冲突 + w.失败 === 0 && !没写?.数 && !(await prisma.entImportRow.count({ where: { batchId: 批次Id } }))) {
      await prisma.entImportBatch.delete({ where: { id: 批次Id } });
      return { ...w, 没留批次: true as const };
    }
    return 没写 ? { ...w, 没写格: 没写 } : w;
  });
}

async function 前一批在撤(批次Id: string): Promise<boolean> {
  const b = await prisma.entImportBatch.findUnique({ where: { id: 批次Id }, select: { source: true, status: true } });
  return b?.status === "preview" && (await prisma.entImportBatch.count({ where: { source: b.source, status: { in: ["reverting", "restoring"] } } })) > 0;
}

/**
 * 整批撤回一段。开始撤（done 那一刻）时，这个来源的自动同步要先关：
 * 一边撤一边同步，刚撤掉的下一小时又被拉回来，人会以为撤回没起作用。
 */
export async function 撤回一段(批次Id: string): Promise<撤回一段结果 | 导入拒绝> {
  const me = await 要能导入();
  const b = await prisma.entImportBatch.findUnique({ where: { id: 批次Id }, select: { source: true, status: true } });
  if (b?.status === "done" && 能同步的来源.includes(b.source as 来源) && (await 读同步设置(b.source as 来源)).开) {
    return 拒了(`${来源名[b.source as 来源]}的自动同步开着：先暂停同步再撤回，不然下次同步会把撤掉的又拉回来`);
  }
  return 业务拒绝转原因(async () => 说清留下(await 照原样搬(() => 撤回一批(批次Id, { id: me.id, name: me.name }))));
}

export async function 恢复一段(批次Id: string): Promise<撤回一段结果 | 导入拒绝> {
  const me = await 要能导入();
  return 业务拒绝转原因(async () => 说清留下(await 照原样搬(() => 恢复一批(批次Id, { id: me.id, name: me.name }))));
}

const 说清留下 = (r: 撤回结果): 撤回一段结果 => ({ ...r, 留下: r.留下.map(留下说法) });

/* ───────────────────────── 冲突 ───────────────────────── */

export async function 冲突列表(opts: { 来源?: string; 跳过?: number; 取?: number }): Promise<{ 总数: number; 条目: (Omit<冲突条目, "记下时间"> & { 记下时间: string })[] }> {
  await 要管理员();
  const r = await 列冲突({ 来源: opts.来源 ? 认来源(opts.来源) : undefined, 跳过: opts.跳过, 取: opts.取 });
  return { 总数: r.总数, 条目: r.条目.map((c) => ({ ...c, 记下时间: c.记下时间.toISOString() })) };
}

export async function 定这些冲突(ids: string[], 选: 冲突选择): Promise<定冲突结果 | 导入拒绝> {
  const me = await 要能导入();
  if (选 !== "采用原系统" && 选 !== "保留我们") return 拒了("只能选采用原系统或保留我们");
  return 定冲突(ids, 选, { id: me.id, name: me.name });
}

/* ───────────────────────── 同步 / 切换 ───────────────────────── */

/* 开不了（还没做首次导入、已切换过、频率 / 几点不合法）是要给人看的原话，不能 throw：生产构建只剩「没成功，请重试」（POST 500） */
export async function 改同步(源: string, 改: { 开?: boolean; 频率?: 同步频率; 几点?: number }): Promise<{ ok: true; 设置: 同步设置 } | { ok: false; 原因: string }> {
  const me = await 要能导入();
  const 来 = 认来源(源);
  try {
    return { ok: true, 设置: await 改同步设置(来, 改, { id: me.id, name: me.name }) };
  } catch (e) {
    /* 只有业务拒绝回原因；库错等其余异常照旧抛，不把内部信息原样给用户 */
    if (!(e instanceof 同步业务拒绝)) throw e;
    return { ok: false, 原因: e.message.trim().split("\n").pop()!.trim().slice(0, 200) || "没改成，请稍后再试" };
  }
}

export async function 立即同步(源: string): Promise<同步一次结果> {
  const me = await 要能导入();
  await 视图外部拦();
  return 同步一次(认来源(源), { 用户: { id: me.id, name: me.name } });
}

/** 接口来的首次导入：拉全量出报告，后面和 Excel 同一套（看报告 → 改映射 → 正式导入） */
export async function 从接口拉全量(源: string): Promise<{ ok: true; 批次Id: string; 报告: 试跑报告 } | { ok: false; error: string }> {
  const me = await 要能导入();
  await 视图外部拦();
  /* 没接、一条都没拉到、对方接口报错，都是要给人看的原话；抛出去生产构建只剩「Minified React error #441」（11-03 完成度 D7-3） */
  try {
    return { ok: true, ...(await 拉全量试跑(认来源(源), me.id)) };
  } catch (e) {
    return { ok: false, error: ((e instanceof Error ? e.message : String(e)).trim().split("\n").pop() ?? "").trim().slice(0, 200) || "没拉成，请稍后再试" };
  }
}

export async function 切换这个来源(源: string): Promise<切换结果> {
  const me = await 要能导入();
  return 切换(认来源(源), { id: me.id, name: me.name });
}

export async function 下载快照(id: string): Promise<{ 文件名: string; 内容: string } | null> {
  await 要管理员();
  await 视图外部拦();
  return 导出快照(id);
}
