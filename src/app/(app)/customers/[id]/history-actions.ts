"use server";

/**
 * 客户详情「历史变更」弹窗取数（11-24，HistoryChanges.tsx）：点开才取，不进页面首屏。
 * 每个动作都先过客户详情同一道（限定层看得到这位客户），项目再过客户详情项目页签同一把尺（history-data.ts 客户页可看项目）；
 * 看不到的项目不回名字也不回变更，只回个数。号码按看的人过一次 号码脱敏器（电话设成「藏」的角色、销售教练打码，同客户详情 page.tsx）
 */
import { requireUser } from "@/lib/auth";
import { 历史备注打过码, 按客户打过码 } from "@/lib/biz-core/name-mask";
import { 有规矩 } from "@/lib/house-rules";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 号码脱敏器按客户, 公海脱敏, 在公海的客户们, 微信脱敏器 } from "@/lib/biz-core/phone-mask";
import { 号码种类表, 种类叫法 } from "@/lib/enterprise/customer-v2-db";

/** 历史变更里的号码（资料修改的原值 / 新值、理由里像号码的串）：公海客户的按公海码打（E-628 三），不在公海同客户页 */
async function 历史号出口(userId: string, customerId: string) {
  const [按客户, 在公海, 微, 种类表] = await Promise.all([号码脱敏器按客户([customerId], userId), 在公海的客户们([customerId]), 微信脱敏器(userId), 号码种类表()]);
  const 号 = 按客户(customerId);
  const 公 = 在公海.has(customerId);
  const 出 = 公海脱敏(号, 公);
  // 带上「在公海」交给历史页：微信、邮箱、联系号码里的非号码也要按公海打（号码器本身只会打号码）
  return Object.assign(<T extends string | null>(p: T): T => 出(p), { 在公海: 公, 微: { 出: 微(customerId), 叫法: 种类叫法(种类表, "wechat") } });
}
import { 客户历史口 } from "@/packs/customer-history";
import { 看得到的客户, 客户历史页, 客户页可看项目, 历史项目们, 项目历史页, 项目结算可见 } from "./history-data";
import { 是历史筛选, type 历史游标 } from "@/lib/biz-core/history-types";

const 不在 = { ok: false as const, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
const 项目不在 = { ok: false as const, error: "这个项目不存在或当前账号无权查看，请刷新确认" };
const 游标坏了 = { ok: false as const, error: "历史变更的页码已失效，请关掉重开" };
const 是id = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 256;
const 游标对 = (b: unknown): b is 历史游标 | undefined | null => b == null || (typeof b === "object" && 是id((b as 历史游标).id)
  && typeof (b as 历史游标).at === "string" && Number.isFinite(new Date((b as 历史游标).at).getTime())
  && new Date((b as 历史游标).at).toISOString() === (b as 历史游标).at);

/** 客户块一页：类型筛选在服务端筛（翻页跟着筛）；第一页带建档一格 */
export async function 读客户历史(customerId: string, 筛: string, before?: 历史游标 | null) {
  const me = await requireUser();
  if (!有规矩("客户") || !是id(customerId)) return 不在;
  if (!是历史筛选(筛) || !游标对(before)) return 游标坏了;
  const c = await 看得到的客户(customerId);
  if (!c) return 不在;
  if (await 别线公海只读(me, customerId)) return 不在;
  // 同号再次录入挂在我看不到的项目上的不出：可看项目和项目块同一份
  const [可看, 号] = await Promise.all([
    企业版只用项目().then(async (开) => (开 ? (await 客户页可看项目(me, customerId)).flatMap((p) => (p.只给名 ? [] : [p.id])) : [])),
    历史号出口(me.id, customerId),
  ]);
  return 按客户打过码({ ok: true as const, ...(await 历史备注打过码(await 客户历史页(me, c, 筛, 可看, 号, before), customerId)) }, customerId, true);
}

/** 项目块：看得到的项目一节一节（名字、阶段、条数）+ 看不到的个数；展开 = 顺带取这一个的第一页（当前打开的项目默认展开） */
export async function 读项目历史们(customerId: string, 展开?: string | null) {
  const me = await requireUser();
  if (!有规矩("客户") || !是id(customerId)) return 不在;
  const 客 = await 看得到的客户(customerId);
  if (!客) return 不在;
  if (await 别线公海只读(me, customerId)) return 不在;
  if (!(await 企业版只用项目())) return { ok: true as const, 项目们: [], 看不到: 0, 展开: null };
  const 号 = await 历史号出口(me.id, customerId);
  // E-1016：只有客户负责人本人（客户不在公海）多得同事项目一行行；号 的 在公海 同客户页判法
  const { 不给钱ids, ...r } = await 历史项目们(me, customerId, 号, { 客户负责人: 客.salesOwnerId === me.id && !号.在公海 });
  const 开 = 是id(展开) && r.项目们.some((p) => p.id === 展开 && !p.只给名) ? 展开 : null;
  return 按客户打过码({ ok: true as const, ...r, 展开: 开 ? { id: 开, ...(await 历史备注打过码(await 项目历史页(开, 号, null, await 项目结算可见(me, 开), 不给钱ids.includes(开), await 客户历史口.我看得到的费用字段ids(me, 开)), customerId)) } : null }, customerId, true);
}

/** 一个项目的一页（展开别的项目、往下翻「更早的」）：项目必须在客户页可看项目里 */
export async function 读项目历史(customerId: string, projectId: string, before?: 历史游标 | null) {
  const me = await requireUser();
  if (!有规矩("客户") || !是id(customerId)) return 不在;
  if (!是id(projectId)) return 项目不在;
  if (!游标对(before)) return 游标坏了;
  if (!(await 看得到的客户(customerId))) return 不在;
  if (await 别线公海只读(me, customerId)) return 不在;
  if (!(await 企业版只用项目())) return 项目不在;
  const 本项目 = (await 客户页可看项目(me, customerId)).find((p) => p.id === projectId);
  if (!本项目) return 项目不在;
  if (本项目.只给名) return { ok: true as const, 建档: null, 行们: [], 更早: null };
  return 按客户打过码({ ok: true as const, ...(await 历史备注打过码(await 项目历史页(projectId, await 历史号出口(me.id, customerId), before, await 项目结算可见(me, projectId), !本项目.钱可见, await 客户历史口.我看得到的费用字段ids(me, projectId)), customerId)) }, customerId, true);
}
