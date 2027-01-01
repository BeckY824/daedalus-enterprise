"use server";
/**
 * 客户三态的按钮（三态落地计划 P6）：我还在跟 / 写理由继续持有（上级代选同一个入口）、被挡裁决的暂缓回收 / 让同事结束项目。
 * 只套登录和刷新，规矩全在 lib/enterprise/tri-state-hold.ts。移交、放公海走现有的转让、放进公海动作。界面另做
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 继续持有, 暂缓回收动作, 让同事结束项目动作, type 三态动作结果 } from "@/lib/enterprise/tri-state-hold";
import { 存占位词, 存敷衍词 } from "@/lib/enterprise/tri-state-db"; import { 读占位词 } from "@/lib/biz-core/judge-words";
import { 重算无效标记 } from "@/lib/enterprise/meaningless-dup";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { beijingDay } from "@/lib/business-clock";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";
import { 开驻场暂缓, 撤驻场暂缓, 续驻场暂缓, 读驻场暂缓, 暂缓概览, 驻场暂缓没权限, type 暂缓结果, type 驻场暂缓行 } from "@/lib/enterprise/tri-state-onsite";
import type { 旧段 } from "@/lib/enterprise/tri-state-onsite-past";

const 刷新 = (id: string) => {
  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
};

/**
 * 只接写库被拦（切换视图只读、团队互看只读，code CRM_READONLY）：回那一句原话，同主干别的写入（not-there.ts 不在了() 的只读那一支）；
 * 不接的话异常抛到浏览器，状态条只能弹通用的「没办成」。别的错（P2025 / P2002 / P2003 等）照旧往外抛
 */
async function 接住(做: () => Promise<三态动作结果>): Promise<三态动作结果> {
  try {
    return await 做();
  } catch (e) {
    if ((e as { code?: string } | null)?.code === "CRM_READONLY") return { ok: false, error: (e as Error).message };
    throw e;
  }
}

/** 沉睡时「我还在跟」（理由可空）；待回收时「写理由继续持有」（理由必填）；直属上级点 = 代选 */
export async function 三态继续持有(customerId: string, 理由?: string | null, 沟通?: string | null): Promise<三态动作结果> {
  const me = await requireUser();
  // 沟通 = 直属上级代选时同时填的有效沟通记录（E-726，只在即将回收第一天；服务端 继续持有 里核，别的身份不看它）
  const r = await 接住(() => 继续持有(me, customerId, 理由, new Date(), 沟通));
  if (r.ok) 刷新(customerId);
  return r;
}

/** 被挡裁决：暂缓回收（不扣继续持有额度，30 天内不再推） */
export async function 三态暂缓回收(customerId: string, 理由?: string | null): Promise<三态动作结果> {
  const me = await requireUser();
  const r = await 接住(() => 暂缓回收动作(me, customerId, 理由));
  if (r.ok) 刷新(customerId);
  return r;
}

/** 被挡裁决：让同事结束项目（通知同事、留痕） */
export async function 三态让同事结束项目(customerId: string): Promise<三态动作结果> {
  const me = await requireUser();
  const r = await 接住(() => 让同事结束项目动作(me, customerId));
  if (r.ok) 刷新(customerId);
  return r;
}

/** 后台读占位词表（T2，界面以后做）：能改后台设置的人才读得到 */
export async function 三态读占位词(): Promise<{ ok: true; 词们: readonly string[] } | { ok: false; error: string }> {
  const me = await requireUser();
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有系统管理员能看占位词表" };
  return { ok: true, 词们: await 读占位词() };
}

/** 后台改占位词表（T2）：整张换掉，回规整后的 */
export async function 三态存占位词(词们: string[]): Promise<{ ok: true; 词们: string[] } | { ok: false; error: string }> {
  const me = await requireUser();
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有系统管理员能改占位词表" };
  if (!Array.isArray(词们)) return { ok: false, error: "词表格式不对" };
  const 旧 = [...(await 读占位词())];
  const 新 = await 存占位词(词们);
  await 词表改了(me, "占位词表", 旧, 新);
  return { ok: true, 词们: 新 };
}

/** 后台改敷衍短句词表（P-沟通-16 ②）：整张换掉，回规整后的；只有系统管理员；写操作留痕，改完重算无效标记（统计分列跟着词表走） */
export async function 三态存敷衍词(词们: string[]): Promise<{ ok: true; 词们: string[] } | { ok: false; error: string }> {
  const me = await requireUser();
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有系统管理员能改敷衍词表" };
  if (!Array.isArray(词们)) return { ok: false, error: "词表格式不对" };
  const 旧 = [...((await 读占位词()).敷衍 ?? [])];
  const 新 = await 存敷衍词(词们);
  await 词表改了(me, "敷衍词表", 旧, 新);
  return { ok: true, 词们: 新 };
}

/** 占位词 / 敷衍词表改了：留痕（加了哪些、删了哪些），再把「不算有效沟通」的标记按新词表重算一遍（只写和现状不一致的） */
async function 词表改了(me: { id: string; name: string }, 名: string, 旧: string[], 新: string[]) {
  const 加 = 新.filter((w) => !旧.includes(w));
  const 删 = 旧.filter((w) => !新.includes(w));
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: 名 === "敷衍词表" ? "entTriFillerPhrases" : "entTriPlaceholderWords",
    summary: `修改${名}：加 ${加.length} 个、删 ${删.length} 个，现有 ${新.length} 个`,
    detail: { 加, 删 },
  });
  if (加.length || 删.length) await 重算无效标记(prisma);
}

/**
 * 驻场暂缓（E-671 / E-675）：设置页「客户回收」里给一位负责人暂停回收计时。权限、同一人只能一条、操作日志都在 lib/enterprise/tri-state-onsite.ts，
 * 这里只套登录、带回最新几行，和只读被拦（切换视图、团队互看）的那一句。
 * 不 revalidatePath（T-1005）：一写它，这次回包就得等设置整页重算完，页面随后 router.refresh 又取一次整页。改成带回卡片要的几行先摆上，
 * 整页（含浏览器里存着的客户页）由 RecycleTab 办成后 router.refresh 一次更新
 */
type 暂缓动作结果 = 暂缓结果 & { 概览?: 驻场暂缓行[] };
async function 暂缓接住(做: (me: Awaited<ReturnType<typeof requireUser>>) => Promise<暂缓结果>): Promise<暂缓动作结果> {
  const me = await requireUser();
  try {
    const r = await 做(me);
    if (!r.ok) return r;
    // 已经办成了：这几行读不出来也照样回成功，等整页刷新带新的
    const 概览 = await 读驻场暂缓().then((存) => 暂缓概览(存, beijingDay(new Date()))).catch(() => undefined);
    return { ...r, 概览 };
  } catch (e) {
    if ((e as { code?: string } | null)?.code === "CRM_READONLY") return { ok: false, error: (e as Error).message };
    throw e;
  }
}
export async function 三态开驻场暂缓(userId: string, 起日: string): Promise<暂缓动作结果> {
  return 暂缓接住((me) => 开驻场暂缓(me, userId, 起日));
}
/**
 * 撤销（T-0857）：过了开始日的要带原因——「已回岗」= 今天起接着走；「填错了」= 整段当没设过，起日给页面上那一段的开始日。
 * 不带原因 = 当天开始的 / 还没开始的直接撤，服务端发现其实过了开始日（页面隔夜没刷新）就拒
 */
export async function 三态撤驻场暂缓(userId: string, 原因?: "已回岗" | "填错了", 起日?: string, 已结束 = false, 旧?: 旧段): Promise<暂缓动作结果> {
  return 暂缓接住(async (me) => {
    // 先判权限再判参数：没权限的人不管传什么都只回没权限
    if (!能改后台设置(me, await 权限组织())) return { ok: false, error: 驻场暂缓没权限 };
    if ((原因 !== undefined && 原因 !== "已回岗" && 原因 !== "填错了") || (原因 === "填错了" ? !起日 : !!旧)) return { ok: false, error: "页面不是最新的，请刷新后再撤销" };
    return 撤驻场暂缓(me, userId, new Date(), 原因 === "填错了" ? 起日 : undefined, 原因 === undefined, 已结束 === true, 旧 || undefined);
  });
}
export async function 三态续驻场暂缓(userId: string): Promise<暂缓动作结果> {
  return 暂缓接住((me) => 续驻场暂缓(me, userId));
}
