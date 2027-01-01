/**
 * 记沟通「顺便排下次跟进」（T-0283，UI-1209 U-54）：3 天后 / 7 天后 / 自定义 + 主题，
 * 一次提交同时落沟通和跟进计划（走 saveFollowUp 的 附带.plan，同一个事务，计划写失败整单回滚）。
 * 纯函数，客户端 / 服务端共用，不碰库；「现在」由调用方注入，日界按北京（D15），不读宿主时区。
 *
 * 企业版口径（T-0563 / 概念地图「下一步」行）：项目模式下记沟通的「下一步 + 下一步时间」就是项目下一步（1 个直写、
 * 有多个沟通上选的那个项目），本块不重复摆；本块只在没有项目的客户模式（沟通记在客户上）摆，计划写客户跟进计划。
 */
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

export const 顺排预设 = [{ 叫: "3 天后", 天: 3 }, { 叫: "7 天后", 天: 7 }] as const;
export type 顺排选 = (typeof 顺排预设)[number]["天"] | "自定义";
export type 顺排输入 = { 选: 顺排选 | null | undefined; 自定义日: string | null | undefined; 主题: string | null | undefined; 方式: string };
export type 顺排结果 = { ok: true; plan: { subject: string; plannedAt: string; method: string } | null } | { ok: false; error: string };

/** 今天（北京日）往后推几天，YYYY-MM-DD */
export function 顺排日(天: number, 现在: Date): string {
  const 今 = 时刻转北京墙钟(现在)!.slice(0, 10);
  const 日数 = Date.UTC(+今.slice(0, 4), +今.slice(5, 7) - 1, +今.slice(8, 10)) / 86_400_000;
  return new Date((日数 + 天) * 86_400_000).toISOString().slice(0, 10);
}

/** 自定义日期框里「早于今天」的格子置灰：按北京日比，不读宿主时区（日 = YYYY-MM-DD） */
export function 顺排日已过(日: string, 现在: Date): boolean {
  return 日 < 顺排日(0, 现在);
}

/** 没选 = 不排；选了：主题必填、自定义日不能早于今天（北京日）。返回交给 saveFollowUp 附带.plan 的那一条 */
export function 顺排附带(x: 顺排输入, 现在: Date): 顺排结果 {
  if (x.选 == null) return { ok: true, plan: null };
  const 主题 = (x.主题 ?? "").trim();
  if (!主题) return { ok: false, error: "请写下次跟进的主题" };
  let 日: string;
  if (x.选 === "自定义") {
    const d = (x.自定义日 ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: false, error: "请选下次跟进的日期" };
    if (d < 顺排日(0, 现在)) return { ok: false, error: "下次跟进的日期不能早于今天" };
    日 = d;
  } else 日 = 顺排日(x.选, 现在);
  return { ok: true, plan: { subject: 主题, plannedAt: 日, method: x.方式 } };
}
