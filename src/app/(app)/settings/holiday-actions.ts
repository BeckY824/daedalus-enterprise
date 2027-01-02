"use server";
/**
 * 设置 →「公司自定放假日 / 补班日」（P-转-49，客户 E-490 第 7 条）：系统管理员录公司自己定的放假日、补班日，所有按工作日算的时限都认
 * （超时转、合并申请 5 个工作日、离职交接 15 个工作日、线索验证超时，经 lib/enterprise/cn-workday.ts 是工作日）。
 *   读：任何登录的企业版成员都能看（别人只读）；写：只有系统管理员（能改后台设置，服务端各自判，不信前端灰着）。
 *   留痕：每次保存记一条操作日志（EntCompanyDays，带新增 / 删除 / 改了说明的日子和整份前后），设置页卡片上也列最近几次。
 *   只开这一项：其余常量（1 小时、30 分钟、3 次、5 / 15 个工作日……）照旧钉死，不在这里改
 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { getSetting } from "@/lib/settings";
import { 合着存设置 } from "@/lib/settings-merge-save";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";
import { 公司自定日实体, 公司自定日key, 公司自定日上限, 规整公司自定日, 设公司自定日, 缺节假日表的年, type 公司自定日 } from "@/lib/biz-core/cn-workday";

type 拒 = { ok: false; error: string };

export type 公司自定日现状 = {
  ok: true;
  能改: boolean;
  列表: 公司自定日[];
  /** 还没录国务院节假日安排的年份（当年；10 月起连下一年）（空 = 都录了）；设置页提示系统管理员，缺表时按周一到周五算 */
  缺表年: number[];
  /** 最近几次改动（新的在前）：谁、几点、一句话 */
  最近: { 谁: string; 时间: string; 话: string }[];
};

export async function 读公司自定日(): Promise<公司自定日现状 | 拒> {
  const me = await requireUser();
  if (!有规矩("线索分配")) return { ok: false, error: "公司自定放假日是企业版的设置" };
  const org = await 权限组织();
  const 列表 = 规整公司自定日(await getSetting<unknown>(公司自定日key));
  // 这张卡谁都能看，改动是系统管理员记的：放开查，只拿谁、几点、那一句
  const 日志 = await 看全部(() => prisma.auditLog.findMany({ where: { entity: 公司自定日实体 }, orderBy: { at: "desc" }, take: 5, select: { userName: true, at: true, summary: true } }));
  const 缺表年 = 缺节假日表的年(new Date());
  if (缺表年.length) console.error(`[工作日] ${缺表年.join("、")} 年的法定节假日安排还没录（lib/enterprise/cn-workday.ts 节假日表），那几年先按周一到周五算`);
  return { ok: true, 能改: 能改后台设置(me, org), 列表, 缺表年, 最近: 日志.map((l) => ({ 谁: l.userName, 时间: l.at.toISOString(), 话: l.summary })) };
}

const 话 = (x: 公司自定日) => `${x.日}${x.类型}${x.说明 ? `（${x.说明}）` : ""}`;

/** 存整份（界面里增删改后交整张表，带上打开时看到的那份：别人刚录、刚删的不盖掉，T-1594）；没变化不留痕 */
export async function 存公司自定日(交来: unknown, 看到的?: unknown): Promise<{ ok: true; 变了: boolean } | 拒> {
  const me = await requireUser();
  if (!有规矩("线索分配")) return { ok: false, error: "公司自定放假日是企业版的设置" };
  const org = await 权限组织();
  if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改公司自定的放假日、补班日" };
  if (!Array.isArray(交来)) return { ok: false, error: "格式不对，刷新再试" };
  if (交来.length > 公司自定日上限) return { ok: false, error: `最多录 ${公司自定日上限} 天` };
  const 我 = 规整公司自定日(交来);
  if (我.length !== new Set(交来.map((x) => (x as { 日?: unknown } | null)?.日)).size) return { ok: false, error: "有日期或类型不对（日期要 YYYY-MM-DD，类型是放假或补班），刷新再试" };
  const r = await 合着存设置<公司自定日[]>(公司自定日key, 我, 看到的 === undefined ? undefined : 规整公司自定日(看到的), {
    读: 规整公司自定日,
    摊: (们) => Object.fromEntries(们.map((x) => [x.日, { 类型: x.类型, 说明: x.说明 }])),
    收: (合) => Object.entries(合).map(([日, x]) => ({ 日, ...(x as Pick<公司自定日, "类型" | "说明">) })).sort((a, b) => (a.日 < b.日 ? -1 : 1)),
    叫: ([日]) => 日,
    验: (们) => (们.length > 公司自定日上限 ? `最多录 ${公司自定日上限} 天` : null),
  });
  if ("error" in r) return { ok: false, error: r.error };
  const { 旧, 新 } = r;
  const 旧of = new Map(旧.map((x) => [x.日, x])), 新of = new Map(新.map((x) => [x.日, x]));
  const 加 = 新.filter((x) => !旧of.has(x.日));
  const 删 = 旧.filter((x) => !新of.has(x.日));
  const 改 = 新.filter((x) => { const o = 旧of.get(x.日); return !!o && (o.类型 !== x.类型 || o.说明 !== x.说明); });
  if (!加.length && !删.length && !改.length) return { ok: true, 变了: false };
  设公司自定日(新);
  const 分 = [加.length ? `新增 ${加.map(话).join("、")}` : "", 删.length ? `删除 ${删.map(话).join("、")}` : "", 改.length ? `改成 ${改.map(话).join("、")}` : ""].filter(Boolean);
  await recordAudit({
    user: me, action: "update", entity: "EntCompanyDays", entityId: null,
    summary: `公司自定放假 / 补班日：${分.join("；")}`.slice(0, 480),
    detail: { 新增: 加, 删除: 删, 改成: 改, 前: 旧, 后: 新 },
  });
  return { ok: true, 变了: true };
}
