/**
 * T-1814 丙：本人关着「接收新线索」时，工作日早上（免打扰结束，默认 08:30）提醒一次。
 * 间隔存在本人那格接收设置里（提醒间隔：1–7 个自然日，0 = 不提醒，没存 = 1）；到期那天是休息日就顺到下个工作日。
 * 一天只扫一遍（Setting 水位，重启不重发）；上次发在哪天看通知的去重键。停了几天看接收设置版本，查不到就不写天数。
 */
import { prisma } from "@/lib/prisma";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 查完再写 } from "@/lib/check-then-write";
import { 分段查 } from "@/lib/sql-chunk";
import { 不能当负责人 } from "@/lib/enterprise/owners";
import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 北京日, 是工作日, 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 过了早间提醒时刻 } from "@/lib/biz-core/morning-notice-time";
import { 认一人, 本人接收key, 读本人接收表 } from "./receive-self";
import { 认停表设置 } from "./stop-clock-version";
import { 参与状态表 } from "./assign-eta";
import { notify } from "./notify";

export const 提醒水位key = "entReceiveOffRemindDay";
const 键头 = "recvoff:";

const 认表 = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const 合法 = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 7;
export const 认提醒间隔 = (格: unknown): number => {
  const n = 认表(格).提醒间隔;
  return 合法(n) ? n : 1;
};
export async function 读提醒间隔(userId: string): Promise<number> {
  return 认提醒间隔((await 读本人接收表())[userId]);
}

/** 本人存自己的间隔（调用方保证 userId 就是登录人）；只在自己关着接收时能改。返回是否存上 */
export async function 存提醒间隔(userId: string, n: number): Promise<boolean> {
  if (!合法(n)) return false;
  const 成 = await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 本人接收key } });
    let 表: Record<string, unknown> = {};
    try { 表 = 认表(行 ? JSON.parse(行.value) : {}); } catch { /* 坏了当空 */ }
    if (认一人(表[userId]).接收) return false;
    表[userId] = { ...认表(表[userId]), 提醒间隔: n };
    await tx.setting.update({ where: { key: 本人接收key }, data: { value: JSON.stringify(表) } });
    return true;
  });
  invalidateSettingsCache();
  return 成;
}

/** 这一段是哪天关的（北京日）；版本里找不到「开着 → 关了」那一下 = null */
async function 关于哪天(userId: string): Promise<string | null> {
  const 行们 = await prisma.entReceiveVersion.findMany({ where: { userId }, orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }, { id: "desc" }] });
  let 关于: Date | null = null;
  for (const r of 行们) {
    let 格: unknown;
    try { 格 = JSON.parse(r.snapshot); } catch { continue; }
    if (认停表设置(认表(格).设置).接收) return 关于 ? 北京日(关于) : null;
    关于 = r.effectiveAt;
  }
  return null;
}

const 隔几天 = (从: string, 到: string): number => Math.round((Date.parse(到) - Date.parse(从)) / 86_400_000);

/** 钟上那一遍（nightly.ts 调）。返回发了几条。别的版本没人能关接收、表是空的，notify 也不发，这里不另判 */
export async function 钟上接收关着提醒(现在: Date = new Date()): Promise<number> {
  await 刷新公司自定日();
  const 今 = 北京日(现在);
  if (!是工作日(今) || !过了早间提醒时刻(现在)) { 记夜扫没跑("接收关着提醒"); return 0; }
  if ((await getSetting<string>(提醒水位key)) === 今) return 0;
  const 表 = await 读本人接收表();
  const 关着 = Object.keys(表).filter((id) => !认一人(表[id]).接收 && 认提醒间隔(表[id]) > 0);
  const 人们 = await 分段查(关着, (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }));
  // 手拨暂停 / 禁止、回收次数满的人打开了也分不到，不提醒
  const 停着的 = await 参与状态表(现在);
  let 发了 = 0;
  for (const { id } of 人们) {
    if (停着的[id] || (await 不能当负责人(id))) continue;
    const 停于 = await 关于哪天(id);
    const 上条 = await prisma.entNotice.findFirst({ where: { userId: id, dedupeKey: { startsWith: 键头 } }, orderBy: { dedupeKey: "desc" }, select: { dedupeKey: true } });
    const 上次 = 上条?.dedupeKey.slice(键头.length) ?? null;
    // 重新关过的（上次提醒早于这次关的那天）从头算
    if (上次 && (!停于 || 上次 >= 停于) && 隔几天(上次, 今) < 认提醒间隔(表[id])) continue;
    const 天 = 停于 ? 隔几天(停于, 今) : 0;
    发了 += await notify([id], {
      kind: "接收关着",
      title: "接收新线索还关着",
      body: `接收新线索还关着${天 > 0 ? `，已停 ${天} 天` : ""}。轮到你的照记一条、不补。点这里打开`,
      link: "/settings?tab=profile",
      key: `${键头}${今}`,
    });
  }
  await setSetting(提醒水位key, 今);
  return 发了;
}
