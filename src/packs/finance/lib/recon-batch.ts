/**
 * 核对表导入 · 一批的写入和撤回（T-0576）。脚本和页面（T-0611）都调这里：开核对批次 → 写核对批次（没写完接着调）→ 要撤就 撤核对批次（没撤完接着调）。
 *   - 一步一个小事务（写函数自己的那个）：写、记快照、往前走一格在同一个事务里（带钩写），断在哪里都能接着写，不会重写、不会漏记。
 *   - 一步没写成，这一单后面的步骤不做、列出来，别的单照写。
 *   - 同一时刻只有一批在写或在撤：最近 5 分钟有进度的算在写；超过的算断了，导入的人或系统管理员可以接着写，或撤回已写的部分。
 *     每次进来换一个执行号，旧进程醒过来对不上号就让出，不会两边一起写。
 *   - 撤回倒着来，只还「现在仍是当时写进去的」那几组；后来被改过、被确认、提成已固定的留着并列出。
 *   - 批次表里只有编号和值：plan = 步骤，note = 没写成的，report = 数目和没打算写的格、行，finishedAt = 最近一次进度（写完后就是写完时刻），mapping = 执行号。没有客户名、订单名、备注。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 红冲清零号们 } from "@/packs/finance/lib/red-zero"; import { 事务里读 } from "@/lib/pack-read";
import { 照记的红字, type 照记红字 } from "@/packs/finance/lib/recon-red";
import { randomUUID } from "node:crypto";
import type { EntImportBatch, Prisma } from "@/generated/prisma";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 带钩写, 库忙错误, 查完再写, type 事务钩 } from "@/lib/check-then-write";
import type { FxDeps } from "@/lib/fx";
import { 权限组织 } from "@/lib/enterprise/org";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 看全部, 凭证写, 合同写, 结算写 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 开票条件 } from "@/packs/finance/lib/invoiced-state";
import { 取回款汇率 } from "@/packs/finance/lib/payment-fx-db";
import { 撤销回款确认 } from "@/packs/finance/lib/proof-db";
import { 带确认拒话, 接着写拒话 } from "@/packs/finance/lib/recon-formula-note";
import { 导入拒, 比对带原行, 没写的, 退没看过, 外币缺汇率话, 没取到汇率不固定话, 要汇率的格, type 核对计划 } from "@/packs/finance/lib/recon-import";
import type { 读到的表 } from "@/packs/finance/lib/recon-read";
import { 核对写 } from "@/lib/project-core/recon-scope";
import type { 数据页 } from "@/packs/finance/lib/recon-sheet";
import { 不在范围话, 做快照, 拆两表, 排步骤, 核期, 组of, 落盘话, 写一步, 读现状, 还项目, type 列值, type 快照, type 操作人, type 步, type 现状 } from "@/packs/finance/lib/recon-steps";
import { 撤销确认结算 } from "@/packs/finance/lib/settle-write";

const prisma = 包库("财务");

export const 断了毫秒 = 5 * 60_000;
const 默认段长 = 20_000;
const 前缀 = "recon:";
type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });
class 让位 extends Error {}
export const 让位话 = "这一批已经由另一处接着做了，刷新看看";

export type 没成 = { 页: 数据页; 行号: number; 行编号: string; 订单编号: string; 字段: string[]; 因: string };
/** 开批时就没打算写的（没写成的步骤不在内）：只有页、行号、列名和原因，不带金额、名字，也不带表里的编号（可能被人改成别的字） */
export type 另没写 = { 格: number; 行: number; 格们: { 页: 数据页; 行号: number; 字段: string; 因: string }[]; 行们: { 页: 数据页; 行号: number; 因: string }[] };
type 批报告 = { 依据: string; /** 早先的批次没记 */ 带确认?: boolean; 预演: { 单: number; 格: number; 会固定: number }; 固定了: number; /** 预演会固定的那几单、其中写完没固定的（编号）；早先的批次没有这两项 */ 会固定单?: string[]; 没固定?: string[]; 另没写?: Pick<另没写, "格们" | "行们"> };
const 解 = <T,>(s: string | null, 空: T): T => (s ? (JSON.parse(s) as T) : 空);
const 列出 = (步们: 步[], 记: { i: number; 因: string; 字段?: string[] }[]): 没成[] => 记.map(({ i, 因, 字段 }) => ({ 页: 步们[i].页, 行号: 步们[i].行号, 行编号: 步们[i].行编号, 订单编号: 步们[i].单, 字段: 字段 ?? 步们[i].字段, 因 }));

const 在动 = ["applying", "reverting"];
const 在动的: Prisma.EntImportBatchWhereInput = { OR: 在动.map((status) => ({ status })) };
const 还新 = (b: { finishedAt: Date | null; createdAt: Date }) => Date.now() - (b.finishedAt ?? b.createdAt).getTime() < 断了毫秒;
/** 占住：别的批次最近有进度 = 拒；断了的那些把执行号抹掉（旧进程醒来就让出）。要在事务里、写自己那行之前调 */
async function 占住(tx: 包库型<"财务">, 自己?: string): Promise<string | null> {
  const 别的 = await tx.entImportBatch.findMany({ where: { kind: "recon", ...在动的, ...(自己 ? { id: { not: 自己 } } : {}) }, select: { id: true, userId: true, status: true, createdAt: true, finishedAt: true } });
  const 忙 = 别的.find(还新);
  if (忙) {
    const 谁 = 忙.userId ? (await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: 忙.userId }, select: { name: true } }))?.name : null;
    return `${谁 ?? "有人"}正在${忙.status === "applying" ? "写入" : "撤回"}一批核对表（批次 ${忙.id}），等它完了再来`;
  }
  for (const b of 别的) await tx.entImportBatch.updateMany({ where: { kind: "recon", ...在动的, id: b.id }, data: { mapping: null } });
  return null;
}
/** 往前走：执行号、状态、位置都对得上才算数，对不上 = 别处接走了，这一笔整个回滚 */
async function 走(tx: 包库型<"财务">, id: string, 执行: string, 状态: string, 位: { 从?: number }, data: Prisma.EntImportBatchUpdateManyMutationInput): Promise<void> {
  const n = await tx.entImportBatch.updateMany({ where: { id, status: 状态, mapping: 执行, ...(位.从 !== undefined ? { cursor: 位.从 } : {}) }, data: { finishedAt: new Date(), ...data } });
  if (n.count !== 1) throw new 让位();
}
const 让一下 = () => new Promise<void>((r) => setImmediate(r));

// ---------------------------------------------------------------- 开一批

export type 开批选项 = {
  /** 依据（E-xxxx）：进批次和操作日志 */ 依据: string;
  /** 预演时的指纹：给了就必须一样，不一样整批不写（脚本用） */ 指纹?: string;
  /** 预演时给人看过的格（格键）：给了就只写这些，别的当「系统里改过」列出（页面用） */ 看过?: readonly string[];
  /** 预演时给人看过、会当场固定提成的单（带确认才用）：现在多出一单 = 整批不写（页面用） */ 看过固定?: readonly string[];
  /** 确认结算、已确认单补底价也写（会当场固定提成） */ 带确认?: boolean;
  取汇率?: Partial<FxDeps>;
};
export const 固定变多话 = "预览之后，会当场固定提成的单变多了，请重新预览";
/** 重新比对一遍、占住、把步骤存成一批；还没写任何业务数据。批次Id 空 = 没有要写的 */
export async function 开核对批次(me: 操作人, 表: 读到的表, 选: 开批选项): Promise<{ ok: true; 批次Id: string | null; 计划: 核对计划 } | 错> {
  const 依据 = 选.依据.trim();
  if (!依据 || [...依据].length > 20) return 拒("要写依据，最多 20 个字");
  const 不带 = 选.带确认 ? 带确认拒话("页面") : null; // 脚本在备份之前已经用自己的话拒过
  if (不带) return 拒(不带);
  const r = await 比对带原行(me, 表, new Date(), { 带确认: 选.带确认 });
  if (!r.ok) return r;
  const { 计划, 原行 } = r;
  if (选.指纹 !== undefined && 选.指纹 !== 计划.指纹) return 拒("和预演的时候不一样了（有人在系统里改过，或换了表），请重新预演");
  if (选.带确认 && 选.看过固定 && 计划.会固定.some((id) => !选.看过固定!.includes(id))) return 拒(固定变多话);
  if (选.看过) 退没看过(计划.格们, new Set(选.看过));
  // 外币结算：写之前按「币种 + 进订单那天」先取一遍（去重；取到的进缓存，填结算时直接用），取不到的整单不写；这次不写结算也不确认的（确认暂缓）不取、不拦
  const 取过 = new Map<string, boolean>();
  for (const x of 计划.外币缺汇率) {
    if (!x.日 || !计划.格们.some((g) => g.订单编号 === x.订单编号 && 要汇率的格(g))) continue;
    const 键 = `${x.币种} ${x.日}`;
    if (!取过.has(键)) { const f = await 取回款汇率(x.币种, x.日, 选.取汇率); 取过.set(键, f.ok && f.列.fxRate !== null); }
    if (!取过.get(键)) for (const g of 计划.格们) if (g.订单编号 === x.订单编号 && g.结果 === "要写") { g.结果 = "不写"; g.因 = 外币缺汇率话; }
    // 取不到 = 这一单不写也不固定：从名单里退出来，照实记原因
    if (!取过.get(键) && 计划.会固定.includes(x.订单编号)) {
      计划.会固定 = 计划.会固定.filter((id) => id !== x.订单编号);
      计划.取到汇率后会固定 = 计划.取到汇率后会固定.filter((id) => id !== x.订单编号);
      计划.不固定[没取到汇率不固定话] = (计划.不固定[没取到汇率不固定话] ?? 0) + 1;
    }
  }
  const 要 = 计划.格们.filter((g) => g.结果 === "要写");
  计划.计数 = { 要写: 0, 已是: 0, 以系统为准: 0, 不写: 0, 暂缓: 0, 单: new Set(要.map((g) => g.订单编号)).size };
  for (const g of 计划.格们) 计划.计数[g.结果]++;
  const 步们 = 排步骤(计划, 原行);
  if (!步们.length) return { ok: true, 批次Id: null, 计划 };
  const 固定单 = new Set(计划.会固定);
  const 会固定单 = [...new Set(步们.filter((s) => (s.类 === "结算确认" || (s.类 === "补底价" && 原行.项目.get(s.单)?.settleStatus === "已确认")) && 固定单.has(s.单)).map((s) => s.单))];
  const 没 = 没写的(计划);
  const 报告: 批报告 = { 依据, 带确认: !!选.带确认, 预演: { 单: 计划.计数.单, 格: 要.length, 会固定: 会固定单.length }, 固定了: 0, 会固定单,
    另没写: { 格们: 没.格们.map((g) => ({ 页: g.页, 行号: g.行号, 字段: g.字段, 因: g.因 ?? "" })), 行们: 没.行们.map((x) => ({ 页: x.页, 行号: x.行号, 因: x.因 })) } };
  return 核对写(() => 查完再写((tx) => 看全部(async () => {
    const 忙 = await 占住(tx);
    if (忙) return 拒(忙);
    const b = await tx.entImportBatch.create({ data: { source: "recon", kind: "recon", status: "applying", userId: me.id, plan: JSON.stringify(步们), report: JSON.stringify(报告), finishedAt: new Date(), total: 步们.length, skipped: 计划.格们.length - 要.length } });
    return { ok: true as const, 批次Id: b.id, 计划 };
  })));
}

// ---------------------------------------------------------------- 写

export type 写结果 = { ok: true; 批次Id: string; 完了: boolean; 写成步: number; 总步: number; 没写: 没成[]; 固定了: number; 预演会固定: number; /** 预演说会固定、写完没固定的单（没写完 = 空）；原因看 没写 */ 没固定: string[]; 另没写: 另没写; /** 照记了、但原票已作废的红字（T-1396） */ 红字们: 照记红字[] } | (错 & { /** 这一批现在不许接着写，再点也一样（接着写拒话） */ 不能写?: true });

/** 能不能接着做这一批：导入的人本人或系统管理员 */
async function 找批(me: 操作人, id: string): Promise<{ b: EntImportBatch; 管: boolean } | 错> {
  const 挡 = await 导入拒(me);
  if (挡) return 拒(挡);
  const b = await prisma.entImportBatch.findUnique({ where: { id } });
  if (!b || b.kind !== "recon") return 拒("找不到这一批核对表");
  const 管 = 是系统管理员(me, await 权限组织());
  return 管 || b.userId === me.id ? { b, 管 } : 拒("只有导入的人或系统管理员能接着写或撤回这一批");
}

/** 接上：换执行号。同一批在别处正写着（执行号还在、最近有进度）= 拒 */
async function 接上(id: string, 从状态: readonly string[], 到状态: string): Promise<{ 执行: string } | 错> {
  const 执行 = randomUUID();
  return 查完再写((tx) => 看全部(async () => {
    const b = await tx.entImportBatch.findUniqueOrThrow({ where: { id } });
    if (!从状态.includes(b.status)) return 拒(让位话);
    const 忙 = (b.mapping && 在动.includes(b.status) && 还新(b) ? `这一批（批次 ${id}）正在别处做，断了的话 5 分钟后可以接着来` : null) ?? (await 占住(tx, id));
    if (忙) return 拒(忙);
    await tx.entImportBatch.update({ where: { id }, data: { status: 到状态, mapping: 执行, finishedAt: new Date() } });
    return { 执行 };
  }));
}
/** 这一段做完了还没全完：放开执行号，本人接着调就能进 */
const 放开 = (id: string, 执行: string) => prisma.entImportBatch.updateMany({ where: { id, mapping: 执行 }, data: { mapping: null, finishedAt: new Date() } });

/** 写这一批（或接着写）：到段长就回来，完了 = false 时再调一次。库忙这类临时的错照抛，已写的都记着账，再调接着来 */
export async function 写核对批次(me: 操作人, 批次Id: string, 选: { 段长毫秒?: number; 取汇率?: Partial<FxDeps> } = {}): Promise<写结果> {
  const 找 = await 找批(me, 批次Id);
  if ("ok" in 找) return 找;
  if (找.b.status === "done") return 写的结果(批次Id);
  if (找.b.status !== "applying") return 拒("这一批已经撤回，或正在撤回");
  const 不许 = await 接着写拒话(批次Id);
  if (不许) return { ok: false, error: 不许, 不能写: true };
  return 核对写(async () => {
    const 接 = await 接上(批次Id, ["applying"], "applying");
    if ("ok" in 接) return 接;
    const { 执行 } = 接;
    const b = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } });
    const 步们 = 解<步[]>(b.plan, []), 记 = 解<{ i: number; 因: string }[]>(b.note, []), 报告 = 解<批报告 | null>(b.report, null)!;
    const 依据 = `核对表导入 ${报告.依据}`;
    const 截止 = Date.now() + (选.段长毫秒 ?? 默认段长);
    let i = b.cursor;
    try {
      for (let 头一步 = true; i < 步们.length && (头一步 || Date.now() < 截止); 头一步 = false) {
        const s = 步们[i], 从 = i;
        const 因 = await 走一步(me, 批次Id, 执行, 从, s, 依据, 选.取汇率);
        i++;
        if (因 !== null) {
          记.push({ i: 从, 因: 落盘话(s, 因) });
          for (; i < 步们.length && 步们[i].单 === s.单; i++) 记.push({ i, 因: "这一单前面一步没写成" });
          await 查完再写((tx) => 走(tx, 批次Id, 执行, "applying", { 从 }, { cursor: i, failed: 记.length, note: JSON.stringify(记) }));
        }
        if (步们[i]?.单 !== s.单) {
          await 让一下();
          if (报告.带确认 && 带确认拒话()) break; // 写到一半开了「每人选」：这一单写完就停，下一段开头会拒（T-0836）
        }
      }
      if (i >= 步们.length) await 收尾(me, 批次Id, 执行, 报告);
      else await 放开(批次Id, 执行);
    } catch (e) {
      if (e instanceof 让位) return 拒(让位话);
      await 放开(批次Id, 执行).catch(() => {}); // 放不开也不要紧：5 分钟没进度就能接
      throw e;
    }
    return 写的结果(批次Id);
  });
}

/** 写一步：核 → 写 → 记快照 → 往前走，一个事务。写成 = null，没写成 = 原因 */
async function 走一步(me: 操作人, 批次Id: string, 执行: string, i: number, s: 步, 依据: string, deps?: Partial<FxDeps>): Promise<string | null> {
  let 前: 现状 | null = null;
  const 钩: 事务钩 = {
    前: async (tx) => { 前 = await 读现状(tx, s.实体, s.行编号); return 核期(s, 前); },
    后: async (tx, r) => {
      if ((r as { ok?: unknown } | null)?.ok !== true) return;
      const 后 = (await 读现状(tx, s.实体, s.行编号))!;
      const 照: 快照 = 做快照(s.实体, 前!, 后);
      await tx.entImportRow.create({ data: { batchId: 批次Id, entity: `${前缀}${s.类}`, externalId: String(i), targetId: s.行编号, kind: "update", before: JSON.stringify(照.前), written: JSON.stringify(照) } });
      await 走(tx, 批次Id, 执行, "applying", { 从: i }, { cursor: i + 1, updated: { increment: 1 } });
    },
  };
  try {
    const r = await 带钩写(钩, () => 写一步(me, s, 依据, deps));
    return r.ok ? null : (r.error ?? "没写成");
  } catch (e) {
    if (e instanceof 让位 || e instanceof 库忙错误) throw e;
    console.error(`核对表导入：批次 ${批次Id} 第 ${i} 步（${s.类}）出错`, (e as { code?: string }).code ?? (e as Error).name);
    return "写的时候出错了，请系统管理员看一下";
  }
}

async function 收尾(me: 操作人, 批次Id: string, 执行: string, 报告: 批报告): Promise<void> {
  await 查完再写(async (tx) => {
    const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: { in: [`${前缀}结算确认`, `${前缀}补底价`] } }, select: { targetId: true, written: true } });
    const 固定行 = 行们.filter((r) => { const 照 = 解<快照 | null>(r.written, null); return !!照 && 照.组.includes("固定的提成") && 照.固定; });
    const 固定了 = 固定行.length, 固定单 = new Set(固定行.map((r) => r.targetId)), { 会固定单 = [], ...报 } = 报告;
    const 没固定 = 会固定单.filter((id) => !固定单.has(id));
    await 走(tx, 批次Id, 执行, "applying", {}, { status: "done", mapping: null, report: JSON.stringify({ ...报告, 固定了, 没固定 }) });
    const b = await tx.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } });
    const { 另没写: _清单, ...账 } = 报; // 逐格清单只留在批次里，不进操作日志
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "recon-import", entity: "ReconSheet", entityId: 批次Id, summary: `导入核对表（${报告.依据}）：要写 ${报告.预演.单} 单 ${报告.预演.格} 格，写成 ${b.updated} 步，没写成 ${b.failed} 步，跳过 ${b.skipped} 格，固定提成 ${固定了} 单`, detail: JSON.stringify({ 批次: 批次Id, ...账, 固定了, 没固定, 写成步: b.updated, 没写步: b.failed, 跳过格: b.skipped }) });
  });
}
async function 写的结果(批次Id: string): Promise<写结果> {
  const b = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } });
  const 报告 = 解<批报告 | null>(b.report, null)!;
  const { 格们, 行们 } = 报告.另没写 ?? { 格们: [], 行们: [] };
  const 步们 = 解<步[]>(b.plan, []);
  return { ok: true, 红字们: await 照记的红字(批次Id, 步们), 批次Id, 完了: b.status !== "applying", 写成步: b.updated, 总步: b.total, 没写: 列出(步们, 解(b.note, [])), 固定了: 报告.固定了, 预演会固定: 报告.预演.会固定, 没固定: 报告.没固定 ?? [], 另没写: { 格: 格们.length, 行: 行们.length, 格们, 行们 } };
}

// ---------------------------------------------------------------- 撤

export type 撤结果 = { ok: true; 批次Id: string; 完了: boolean; 撤了步: number; 留下: 没成[] } | 错;
type 留 = { i: number; 因: string; 字段?: string[] };
export const 含确认不能撤话 = "这一批里有确认，只有系统管理员能撤回";
const 先撤确认话 = "写入后结算已确认，先由系统管理员撤销确认";
const 被改过话 = "写入后有人改过，留着现在的";

/** 整批撤回（或接着撤）。批次里有「确认」的只有系统管理员能撤；写到一半断了的也能撤 */
export async function 撤核对批次(me: 操作人, 批次Id: string, 原因: string, 选: { 段长毫秒?: number } = {}): Promise<撤结果> {
  const 说 = 原因.trim();
  if (!说 || [...说].length > 100) return 拒("撤回要写原因，最多 100 个字");
  const 找 = await 找批(me, 批次Id);
  if ("ok" in 找) return 找;
  if (找.b.status === "reverted") return 拒("这一批已经撤回过了");
  if (!找.管 && (await prisma.entImportRow.count({ where: { batchId: 批次Id, entity: { in: [`${前缀}结算确认`, `${前缀}回款确认`] } } }))) return 拒(含确认不能撤话);
  return 核对写(async () => {
    const 接 = await 接上(批次Id, ["applying", "done", "reverting"], "reverting");
    if ("ok" in 接) return 接;
    const { 执行 } = 接;
    const b = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } });
    const 步们 = 解<步[]>(b.plan, []), 留们 = 解<留[]>(b.revertNote, []);
    const 行们 = (await prisma.entImportRow.findMany({ where: { batchId: 批次Id, undo: null } })).sort((x, y) => Number(y.externalId) - Number(x.externalId));
    const 截止 = Date.now() + (选.段长毫秒 ?? 默认段长);
    let 做了 = 0;
    try {
      for (const 行 of 行们) {
        if (做了 && Date.now() >= 截止) break;
        const i = Number(行.externalId), 照 = JSON.parse(行.written) as 快照;
        let 待: 留[] = [];
        const 记 = async (tx: 包库型<"财务">, 撤了: boolean, 新留: 留[]) => {
          待 = 新留; // 事务撞上别的写入会整段重来：先放一边，提交了再并进去
          const n = await tx.entImportRow.updateMany({ where: { id: 行.id, undo: null }, data: { undo: 撤了 ? "撤了" : "留下" } });
          if (n.count !== 1) throw new 让位();
          await 走(tx, 批次Id, 执行, "reverting", {}, { revertNote: JSON.stringify([...留们, ...新留]) });
        };
        const 因 = await 撤一步(me, 步们[i], i, 照, `撤回核对表导入：${说}`, 记);
        if (因 !== null) await 查完再写((tx) => 记(tx, false, [{ i, 因 }]));
        留们.push(...待);
        做了++;
        await 让一下();
      }
      if (做了 >= 行们.length) {
        await 查完再写(async (tx) => {
          await 走(tx, 批次Id, 执行, "reverting", {}, { status: "reverted", mapping: null, revertedAt: new Date() });
          const 撤了 = await tx.entImportRow.count({ where: { batchId: 批次Id, undo: "撤了" } });
          await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "recon-undo", entity: "ReconSheet", entityId: 批次Id, summary: `撤回核对表导入：撤了 ${撤了} 步，留下 ${留们.length} 处（原因：${说}）`, detail: JSON.stringify({ 批次: 批次Id, 撤了步: 撤了, 留下: 留们.length }) });
        });
      } else await 放开(批次Id, 执行);
    } catch (e) {
      if (e instanceof 让位) return 拒(让位话);
      await 放开(批次Id, 执行).catch(() => {});
      throw e;
    }
    const 后 = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } });
    return { ok: true as const, 批次Id, 完了: 后.status === "reverted", 撤了步: await prisma.entImportRow.count({ where: { batchId: 批次Id, undo: "撤了" } }), 留下: 列出(步们, 解<留[]>(后.revertNote, [])) };
  });
}

type 记账 = (tx: 包库型<"财务">, 撤了: boolean, 留: 留[]) => Promise<void>;
/** 撤一步：确认走现成的撤销函数（提成跟着退回），别的按组还原。整步撤不了 = 回原因 */
async function 撤一步(me: 操作人, s: 步, i: number, 照: 快照, 说: string, 记: 记账): Promise<string | null> {
  if (s.类 === "结算确认" || s.类 === "回款确认") {
    const 钩: 事务钩 = {
      前: async (tx) => {
        const 现 = await 读现状(tx, s.实体, s.行编号);
        if (!现) return "系统里找不到这一行";
        if (!现.项.在) return 不在范围话;
        return Object.keys(照.后).every((k) => 照.后[k] === (现.列[k] ?? null)) ? null : "写入后撤销过又重新确认，或更正过，留着现在的";
      },
      后: async (tx, r) => { if ((r as { ok?: unknown } | null)?.ok === true) await 记(tx, true, []); },
    };
    const r = await 带钩写(钩, async (): Promise<{ ok: true } | 错> => (s.类 === "结算确认" ? 撤销确认结算(me, s.行编号, 说, Date.parse(String(照.后.settleConfirmedAt))) : 撤销回款确认(me, s.行编号, 说)));
    return r.ok ? null : r.error;
  }
  return 结算写(() => 合同写(() => 凭证写(() => 查完再写((tx) => 看全部(async () => {
    const 现 = await 读现状(tx, s.实体, s.行编号);
    if (!现) return "系统里找不到这一行";
    if (!现.项.在) return 不在范围话;
    const 挡 = await 整步不能撤(tx, s, 照, 现);
    if (挡) return 挡;
    const 留: 留[] = [], 还: 列值 = {}, 名们: string[] = [];
    for (const 名 of 照.组) {
      const z = 组of(s.实体, 名);
      if (z.比.some((k) => (现.列[k] ?? null) !== 照.后[k])) { 留.push({ i, 因: 被改过话, 字段: [名] }); continue; }
      for (const k of [...z.比, ...z.带]) 还[k] = 照.前[k];
      名们.push(名);
    }
    if (名们.length) {
      const { 主, 底价行 } = 拆两表(还), where = { id: s.行编号 };
      if (Object.keys(主).length) {
        if (s.实体 === "项目") await 还项目(tx, s.行编号, 主);
        else if (s.实体 === "合同") await tx.entProjectContract.update({ where, data: 主 });
        else if (s.实体 === "回款") await tx.entProjectPayment.update({ where, data: 主 });
        else await tx.entProjectInvoice.update({ where, data: 主 });
      }
      if (Object.keys(底价行).length) await tx.entCommission.updateMany({ where: { projectId: s.行编号 }, data: 底价行 });
      // 摘要只写改了哪几样，不写数：里面可能有底价
      await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "recon-undo", entity: "Project", entityId: 现.项.id, summary: `撤回核对表导入：${名们.join("、")}还原成导入前的（${现.项.name}）`, detail: JSON.stringify({ 行: s.行编号, 还原: 名们 }) });
    }
    await 记(tx, 名们.length > 0, 留);
    return null;
  })))));
}

/** 数没变、但后来被用掉了：整步不撤 */
async function 整步不能撤(tx: 包库型<"财务">, s: 步, 照: 快照, 现: 现状): Promise<string | null> {
  if (照.组.includes("固定的提成")) return "补底价那一刻固定了提成，由系统管理员撤销确认后再改";
  if (["结算", "补底价", "已开票"].includes(s.类) && ((现.项.已确认 && !照.已确认) || (现.项.固定 && !照.固定))) return 先撤确认话;
  if (s.类 === "可开票" && (await 事务里读("财务", "项目", tx).project.count({ where: { AND: [{ id: s.行编号 }, 开票条件.已开(await 红冲清零号们(tx))] } }))) return "写入后这一单已经开过票，可开票金额留着现在的";
  if (s.实体 === "回款" && 现.列.confirmedAt !== null) return "写入后这笔回款已确认，先由系统管理员撤销回款确认";
  if (s.类 === "合同" && 现.列.status !== "生效") return "这份合同后来作废了";
  if (s.实体 !== "发票") return null;
  if (s.类 === "发票" && 现.列.voidedAt !== null) return "这张发票后来作废了";
  if (现.项.已确认 && !照.已确认) return 先撤确认话;
  // 号码：要还回去的那个号被别的有效发票用着，或现在这个号别的订单也录了 = 还了会撞号、会丢首张标记；只还金额、币种也查现在的号，还了几单合计会超过整张。回收站里的订单也算（同 查号）
  const 号们 = [...(照.组.includes("发票号码") ? [照.前.invoiceNo, 照.后.invoiceNo] : []), ...(照.组.includes("发票金额") || s.类 === "发票作废" ? [现.列.invoiceNo] : [])].filter((x): x is string => typeof x === "string");
  if (号们.length && (await 看已删(() => tx.entProjectInvoice.count({ where: { OR: 号们.map((invoiceNo) => ({ invoiceNo })), voidedAt: null, id: { not: s.行编号 } } })))) return "这个发票号现在有别的有效发票在用";
  return null;
}
