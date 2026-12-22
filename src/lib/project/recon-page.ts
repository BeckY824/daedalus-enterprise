/**
 * 开票页「导入核对表」（T-0611；Even E-1435 / E-1436 / E-1492）：上传 → 预览（不写库）→ 财务确认 → 分段写 → 能整批撤回。服务端专用。
 * 读表、比对、开批、写、撤都是 recon-read / recon-import / recon-batch 那一套（脚本用的同一份），这里只管给页面看的样子和批次列表。
 *   - 文件不存服务器：预览和确认各传一次，靠 摘要 认出是不是同一张。
 *   - 确认时带回财务看过的格（键），只写这些；预览之后变了的跳过、列出。
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { beijingWallIso } from "@/lib/business-clock";
import { 权限组织 } from "@/lib/enterprise/org";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 分段查 } from "@/lib/sql-chunk";
import { 导入拒, 格键, 比对核对表, 读核对表, type 格结果 } from "./recon-import";
import { 开核对批次, 断了毫秒, 含确认不能撤话, type 开批选项 } from "./recon-batch";
import { 数据页们, type 读到的表 } from "./recon-read";
import { 编号头, 规整文字, 订单编号头, 页名, type 数据页 } from "./recon-sheet";
import type { 操作人 } from "./recon-steps";

/**
 * 页面上「确认结算」「已确认单补底价」写不写（会当场固定提成）。和脚本的 --with-confirm 是同一个参数，先不写、只列出；
 * 提成算法和比例核完、线下已结清名单写进去之后，由总控改成 true。
 */
const 页面带确认 = false;
const 页面依据 = "开票页导入";
export const 表大小上限 = 20 * 1024 * 1024;
export const 表太大话 = "这张表超过 20 MB，请用系统导出的核对表";
export const 换了表话 = "这张表和预览的不是同一张，请重新预览";
export { 固定变多话 } from "./recon-batch";

type 位置 = { 页: string; 行号: number; 客户: string; 订单: string };
export type 预览格 = 位置 & { 键: string; 字段: string; /** 导出时、现在系统里、表里填的；空 = "" */ 原: string; 现: string; 新: string; 结果: 格结果; 因: string | null };
type 单名 = { 编号: string; 客户: string; 订单: string };
export type 核对预览 = {
  ok: true; 摘要: string; 带确认: boolean;
  /** 已经是这个数的不列，只在 计数 里 */
  格们: 预览格[];
  整行不写: (位置 & { 因: string })[];
  备注们: (位置 & { 文字: string })[];
  提示: string[]; 会固定: 单名[]; 提成已固定: 单名[];
  /** 自动 = 写之前按进订单那天自动取汇率，取不到这一单不写；否则要先在项目里补 */
  外币缺汇率: (单名 & { 币种: string; 自动: boolean })[];
  计数: Record<格结果, number> & { 单: number };
};
type 错 = { ok: false; error: string };

const 摘要of = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** 客户、订单名直接取表里白底那两格：导出时就给这个人看过的，不另查库 */
function 认名(表: 读到的表) {
  const 名of = (值?: Record<string, string>) => ({ 客户: 规整文字(值?.客户 ?? ""), 订单: 规整文字(值?.["项目 / 订单"] ?? "") });
  const 行 = new Map<string, ReturnType<typeof 名of>>(), 单 = new Map<string, ReturnType<typeof 名of>>();
  for (const 页 of 数据页们) for (const r of 表.页们[页]) {
    const n = 名of(r.值);
    行.set(`${页}:${r.行号}`, n);
    const 号 = 规整文字(r.值[页 === "主表" ? 编号头 : 订单编号头] ?? "");
    if (号 && !单.has(号)) 单.set(号, n);
  }
  return {
    位: (x: { 页: 数据页; 行号: number }): 位置 => ({ 页: 页名[x.页], 行号: x.行号, ...(行.get(`${x.页}:${x.行号}`) ?? 名of()) }),
    单: (id: string): 单名 => ({ 编号: id, ...(单.get(id) ?? 名of()) }),
  };
}

/** 先判身份再读文件：不能用的人不解压 */
async function 收表(me: 谁, bytes: Uint8Array): Promise<读到的表 | 错> {
  const 挡 = await 导入拒(me);
  if (挡) return { ok: false, error: 挡 };
  return bytes.byteLength > 表大小上限 ? { ok: false, error: 表太大话 } : 读核对表(bytes);
}

/** 上传后先看：要改哪几单哪几格、从多少改成多少。不写库 */
export async function 预览核对表(me: 谁, bytes: Uint8Array, { 带确认 = 页面带确认 }: { 带确认?: boolean } = {}): Promise<核对预览 | 错> {
  const 表 = await 收表(me, bytes);
  if (!表.ok) return 表;
  const 计 = await 比对核对表(me, 表, new Date(), { 带确认 });
  if (!计.ok) return 计;
  const { 位, 单 } = 认名(表);
  return {
    ok: true, 摘要: 摘要of(bytes), 带确认, 计数: 计.计数, 提示: 计.提示,
    格们: 计.格们.filter((g) => g.结果 !== "已是").map((g) => {
      const 作废因 = g.字段 === "状态" ? 计.作废原因[`${g.页}:${g.行编号}`] : undefined;
      return { ...位(g), 键: 格键(g), 字段: g.字段, 原: g.原, 现: g.现, 新: g.新 === null ? "" : String(g.新), 结果: g.结果, 因: g.因 ?? (作废因 ? `作废原因：${作废因}` : null) };
    }),
    整行不写: 计.整行不写.map((x) => ({ ...位(x), 因: x.因 })),
    备注们: 计.备注们.map((x) => ({ ...位(x), 文字: x.文字 })),
    会固定: 计.会固定.map(单), 提成已固定: 计.提成已固定.map(单),
    外币缺汇率: 计.外币缺汇率.map((x) => ({ ...单(x.订单编号), 币种: x.币种, 自动: x.日 !== null })),
  };
}

export type 确认带回 = { 看过: readonly string[]; 摘要: string; 看过固定: readonly string[] };
export type 确认结果 = { ok: true; /** 空 = 没有要写的 */ 批次Id: string | null; /** 预览时说要写、这次没写的 */ 跳过: (位置 & { 字段: string; 因: string })[] } | 错;

/** 财务点了确认：重新比一遍，只把看过的那些开成一批。这里还没改业务数据，接着调 写核对批次 直到写完 */
export async function 确认核对表(me: 操作人, bytes: Uint8Array, 回: 确认带回, 选: Pick<开批选项, "带确认" | "取汇率"> = {}): Promise<确认结果> {
  const 表 = await 收表(me, bytes);
  if (!表.ok) return 表;
  if (摘要of(bytes) !== 回.摘要) return { ok: false, error: 换了表话 };
  const r = await 开核对批次(me, 表, { 依据: 页面依据, 看过: 回.看过, 看过固定: 回.看过固定, 带确认: 页面带确认, ...选 });
  if (!r.ok) return r;
  const { 位 } = 认名(表);
  // 格键 = 页、行编号、字段、现、新：现在的数变了键就变，按前三样认是哪一格
  const 头三 = (k: string) => k.split("\u0000").slice(0, 3).join("\u0000");
  const 看过格 = new Set(回.看过.map(头三)), 看过行 = new Set(回.看过.map((k) => k.split("\u0000").slice(0, 2).join("\u0000")));
  return {
    ok: true, 批次Id: r.批次Id,
    跳过: [
      ...r.计划.格们.filter((g) => g.结果 !== "要写" && g.结果 !== "已是" && 看过格.has(头三(格键(g)))).map((g) => ({ ...位(g), 字段: g.字段, 因: g.因 ?? "" })),
      ...r.计划.整行不写.filter((x) => 看过行.has(`${x.页}\u0000${x.行编号}`)).map((x) => ({ ...位(x), 字段: "整行", 因: x.因 })),
    ],
  };
}

export type 批次行 = {
  id: string; 谁: string; /** 北京时间 */ 时刻: string; 状态: "没写完" | "写完了" | "没撤完" | "撤回了";
  走到: number; 总步: number; 写成步: number; 没写步: number;
  /** 正在另一处写或撤（最近有进度） */ 在动: boolean; /** 空 = 能撤 */ 不能撤: string | null;
};
const 状态字: Record<string, 批次行["状态"]> = { applying: "没写完", done: "写完了", reverting: "没撤完", reverted: "撤回了" };

/** 页面上能接着写、能撤的批次：没做完的全列，做完的列最近 5 批。本人的；系统管理员看所有人的 */
export async function 列核对批次(me: 谁): Promise<批次行[]> {
  if (await 导入拒(me)) return [];
  const 管 = 是系统管理员(me, await 权限组织());
  const 查 = (status: string[], take: number) => prisma.entImportBatch.findMany({ // take-ok: 只列最近几批
    where: { kind: "recon", OR: status.map((x) => ({ status: x })), ...(管 ? {} : { userId: me.id }) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take,
    select: { id: true, userId: true, status: true, cursor: true, total: true, updated: true, failed: true, mapping: true, createdAt: true, finishedAt: true },
  });
  const 们 = [...(await 查(["applying", "reverting"], 20)), ...(await 查(["done", "reverted"], 5))];
  if (!们.length) return [];
  const 有确认 = new Set((await 分段查(们.map((b) => b.id), (段) => prisma.entImportRow.groupBy({ by: ["batchId"], where: { batchId: { in: 段 }, entity: { in: ["recon:结算确认", "recon:回款确认"] } } }))).map((x) => x.batchId));
  const 名 = new Map((await 分段查(们.flatMap((b) => b.userId ?? []), (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 现 = Date.now();
  return 们.map((b) => {
    const 刻 = beijingWallIso(b.createdAt);
    return {
      id: b.id, 谁: 名.get(b.userId ?? "") ?? "已离开的成员", 时刻: `${刻.slice(0, 10)} ${刻.slice(11, 16)}`, 状态: 状态字[b.status], 走到: b.cursor, 总步: b.total, 写成步: b.updated, 没写步: b.failed,
      在动: !!b.mapping && ["applying", "reverting"].includes(b.status) && 现 - (b.finishedAt ?? b.createdAt).getTime() < 断了毫秒,
      不能撤: !管 && 有确认.has(b.id) ? 含确认不能撤话 : null,
    };
  });
}
