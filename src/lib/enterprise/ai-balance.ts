/**
 * AI 账户余额不足（T-0925，只企业版）：员工看一句「暂时用不了」，系统管理员收一条站内通知去充值。
 *
 * - 同一次断供只发一条：断供记在 Setting「aiBalanceOutage:账户指纹」里，带一个随机编号，通知去重键用这个编号（不带日期）。
 *   几个进程同时撞上，靠写库时比对旧值定出同一个编号，再靠 EntNotice 的唯一键（同一人同一键一行）只落一条
 * - 恢复 = 最近一次失败之后发出的请求成了；恢复过、且离上次失败超过 静默毫秒 再断，才算新的一次。
 *   余额见底时小请求能过、大请求被拒，会来回跳，不隔开就会刷屏
 * - 每次失败都补发一遍（重复的不落库）：发通知那一下没成，下次失败会补上
 * - 从不抛：记账、通知出错都不能盖掉原来的错误，也不能连累成功的调用
 */
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "./switch";
import { 是余额不足 } from "../upstream-alert";

type 账户 = { baseUrl: string; apiKey: string };
type 断供 = { 次: string; 上次失败: number; 恢复于?: number };

export const AI停用话 = "AI 暂时用不了，已通知管理员";
const AI停用没通知到话 = "AI 暂时用不了，请稍后再试";
export const 静默毫秒 = 10 * 60_000;

export const 断供键 = (c: 账户) =>
  `aiBalanceOutage:${createHash("sha256").update(`${c.baseUrl.replace(/\/+$/, "")}|${c.apiKey}`).digest("hex").slice(0, 16)}`;

function 认断供(value: string | undefined): 断供 | null {
  try {
    const j = JSON.parse(value ?? "null") as 断供 | null;
    return j && typeof j.次 === "string" && typeof j.上次失败 === "number" ? j : null;
  } catch {
    return null;
  }
}

/** 记一次失败，返回这次断供的编号。别的进程抢先改了就重读再判 */
async function 记失败(key: string, now: number): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const 行 = await prisma.setting.findUnique({ where: { key } });
    const 旧 = 认断供(行?.value);
    const 新一次 = !旧 || (旧.恢复于 !== undefined && now - 旧.上次失败 >= 静默毫秒);
    const 新: 断供 = { 次: 新一次 ? randomUUID() : 旧.次, 上次失败: Math.max(now, 新一次 ? 0 : 旧.上次失败) };
    const value = JSON.stringify(新);
    if (!行) {
      // upsert 不靠撞唯一约束（同 notify.ts）：回来的是谁写的就用谁的编号
      const r = await prisma.setting.upsert({ where: { key }, create: { key, value }, update: {} });
      if (r.value === value) return 新.次;
    } else if ((await prisma.setting.updateMany({ where: { key, value: 行.value }, data: { value } })).count) return 新.次;
    else if (!新一次) return 新.次; // 只是没更新上失败时刻，编号没变
  }
  throw new Error("断供记录一直被别的进程改");
}

/**
 * 上游回了错：是余额不足就通知系统管理员，返回给员工看的话；不是（或不是企业版）返回 null，调用方照原来的说。
 * 正文只拿来判断，不进通知、不进返回的话
 */
export async function 认余额不足(c: 账户, status: number, 正文: string, now = Date.now()): Promise<string | null> {
  try {
    // DeepSeek 官方文档：402 就是余额不足。我们自己网关的 402 是个人次数用完，不算
    const 是 = 是余额不足(正文) || (status === 402 && !/\/api\/gateway\/v1\/?$/.test(c.baseUrl));
    if (!是 || !企业版()) return null;
  } catch {
    return null;
  }
  try {
    const 次 = await 记失败(断供键(c), now);
    const [{ 读组织 }, { 系统管理员们 }, { notify }] = await Promise.all([import("./org"), import("./tri-state-people"), import("./notify")]);
    const 管们 = 系统管理员们(await 读组织());
    const key = `ai-balance:${次}`;
    await notify(管们, {
      kind: "设置",
      title: "AI 账户余额不足，AI 功能暂时用不了",
      body: "AI 接口返回账户余额不足，首页 X³、AI 解析、客户背调等都会受影响。请给 AI 账户充值，充值后自动恢复，不用改设置。",
      link: "/settings",
      key,
    });
    // notify 从不抛，没落库它不说：查一下真有才写「已通知」
    return (await prisma.entNotice.count({ where: { dedupeKey: key } })) ? AI停用话 : AI停用没通知到话;
  } catch (e) {
    console.warn("[AI 余额] 断供通知没发成：", e instanceof Error ? e.message : e);
    return AI停用没通知到话;
  }
}

/** 上游回了成功：有没恢复的断供就记恢复。发出 = 这次请求发出的时刻，断供之前就发出去的不算恢复 */
export async function 记AI恢复(c: 账户, 发出: number): Promise<void> {
  try {
    if (!企业版()) return;
    const key = 断供键(c);
    const 行 = await prisma.setting.findUnique({ where: { key } });
    const 旧 = 认断供(行?.value);
    if (!行 || !旧 || 旧.恢复于 !== undefined || 发出 <= 旧.上次失败) return;
    await prisma.setting.updateMany({ where: { key, value: 行.value }, data: { value: JSON.stringify({ ...旧, 恢复于: 发出 }) } });
  } catch (e) {
    console.warn("[AI 余额] 恢复没记上：", e instanceof Error ? e.message : e);
  }
}
