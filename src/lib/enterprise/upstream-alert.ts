/**
 * 中转站余额不足的告警（10-17：AC 回放实验用的是正式服务器那把 Key，把中转站余额花光，线上 AI 停了一阵，没人第一时间知道）。
 *
 * 中转站余额不足回的是 **400**（b.ai：`insufficient_user_quota` / `credit insufficient balance: balance=… required=…`），
 * 不是 402——原来网关按「400 是请求本身的毛病」处理：不退用户次数、英文原文直接甩到界面上、日志里也不醒目。
 * 现在认出来就当成我们这边的问题（退次数、背调记失败），并且：
 *   - 每次都打一行 `[告警][中转站余额不足]`，运维 grep 告警 就能捞到；
 *   - 配了 SMTP 的，最多每 30 分钟发一封告警邮件给 ALERT_TO（没配就发给线索邮箱，lib/lead.ts 的 收件人）。
 */
import { smtpConfigured, 建立SMTP } from "@/lib/tenant/notify";
import { 收件人 } from "@/lib/lead";

/** 各家中转站 / OpenAI 兼容接口说「钱不够了」的几种说法 */
const 余额不足的说法 = /insufficient[_ ]user[_ ]quota|insufficient[_ ](balance|quota|credit)|credit insufficient|exceeded your current quota|quota (has been )?exceeded|余额不足|额度不足/i;

export function 是余额不足(text: string): boolean {
  return 余额不足的说法.test(text);
}

const 邮件间隔毫秒 = 30 * 60_000;
let 上次发信 = 0;

type 发信 = (m: { to: string; subject: string; text: string }) => Promise<void>;
const 默认发信: 发信 = async (m) => {
  const t = await 建立SMTP();
  await t.sendMail({ from: process.env.SMTP_FROM!, ...m });
};
let 当前发信: 发信 = 默认发信;

/** 测试用：换掉真正的 SMTP、清掉节流。传 null 恢复默认 */
export function 设置告警发信(fn: 发信 | null) {
  当前发信 = fn ?? 默认发信;
  上次发信 = 0;
}

/**
 * 记告警。哪 = 在哪儿撞上的（gateway / research/search），原文 = 已经抹掉密钥的上游回应。
 * 发信失败不影响这次请求，只记日志
 */
export async function 余额告警(哪: string, 原文: string, now = Date.now(), env: NodeJS.ProcessEnv = process.env): Promise<void> {
  console.error(`[告警][中转站余额不足] ${哪}：线上 AI 用不了了，赶紧给中转站充值。上游原文：${原文.slice(0, 300)}`);
  if (!smtpConfigured(env) || now - 上次发信 < 邮件间隔毫秒) return;
  上次发信 = now;
  try {
    await 当前发信({
      to: env.ALERT_TO?.trim() || 收件人(env),
      subject: "【告警】中转站余额不足，线上 AI 停了",
      text: `${new Date(now).toISOString()} ${哪} 撞上中转站余额不足，用户这边的 AI 次数照退，但线上 AI 用不了，请尽快充值。\n\n上游原文：${原文.slice(0, 500)}\n\n（30 分钟内不再重复发信，日志里每次都有 [告警][中转站余额不足]）`,
    });
  } catch (e) {
    console.error("[告警] 余额告警邮件发不出去：", e instanceof Error ? e.message : e);
  }
}

/**
 * 每分钟的钟上扫描「这一遍没扫成」的告警（11-30：超时转扫描撞 SQLite 999 变量上限，整遍停了、之后每分钟都败，只有日志没人知道）。
 * 同一套：每次打一行 `[告警][扫描没扫成]`（运维 grep 告警），配了 SMTP 的发邮件给 ALERT_TO；
 * 同一原因（哪一套扫描 + 错误码 / 错误头）连续失败，间隔逐次拉长：第 1 次后 30 分钟、第 2 次后 2 小时、之后每天一次，不刷屏；别的原因各算各的。成功了清零，下次再败重新从头告警（日志里每次失败照旧由各扫描自己逐次写）
 */
const 扫描告警上次 = new Map<string, { 时: number; 次: number }>();
/** 已告警 n 次之后，到下一次告警要隔多久：30 分钟 → 2 小时 → 之后每天一次 */
export function 扫描告警间隔毫秒(已告警次数: number): number {
  return 已告警次数 <= 1 ? 邮件间隔毫秒 : 已告警次数 === 2 ? 2 * 60 * 60_000 : 24 * 60 * 60_000;
}

/** 测试用：清掉扫描告警的节流记录 */
export function 清扫描告警记录() { 扫描告警上次.clear(); }

/** 这一遍扫成了：清掉这套扫描的节流记录，下次再败马上告警 */
export function 扫描扫成了(哪: string) {
  for (const k of [...扫描告警上次.keys()]) if (k.startsWith(`${哪}|`)) 扫描告警上次.delete(k);
}

/** 记扫描没扫成的告警；从不抛。返回这次有没有真的告警（被节流 = false） */
export async function 扫描没扫成告警(哪: string, 错: unknown, now = Date.now(), env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  try {
    const 码 = (错 as { code?: unknown } | null)?.code;
    const 头 = (错 instanceof Error ? 错.message : String(错)).split("\n").map((x) => x.trim()).filter(Boolean).pop() ?? "";
    const 原因 = typeof 码 === "string" && 码 ? 码 : 头.replace(/\d+/g, "N").slice(0, 80);
    const 键 = `${哪}|${原因}`;
    const 上次 = 扫描告警上次.get(键);
    if (上次 !== undefined && now - 上次.时 < 扫描告警间隔毫秒(上次.次)) return false;
    扫描告警上次.set(键, { 时: now, 次: (上次?.次 ?? 0) + 1 });
    console.error(`[告警][扫描没扫成] ${哪}：这一遍没扫成、之后每分钟会接着失败，直到原因排掉（原因 ${原因}；同一原因会隔 30 分钟、2 小时、1 天逐次拉长再告警）。原文：${头.slice(0, 300)}`);
    if (!smtpConfigured(env)) return true;
    await 当前发信({
      to: env.ALERT_TO?.trim() || 收件人(env),
      subject: `【告警】${哪}扫描没扫成`,
      text: `${new Date(now).toISOString()} ${哪}这一遍没扫成，原因 ${原因}。\n\n原文：${头.slice(0, 500)}\n\n（同一原因逐次拉长间隔再发信：30 分钟、2 小时、之后每天一次；日志里有 [告警][扫描没扫成]）`,
    });
    return true;
  } catch (e) {
    console.error("[告警] 扫描没扫成的告警本身出错：", e instanceof Error ? e.message : e);
    return false;
  }
}
