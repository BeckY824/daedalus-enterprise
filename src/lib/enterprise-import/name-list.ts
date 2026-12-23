/**
 * 名称待核（T-0850，E-1516 第三节第 4 项、E-1540 第 7、8 题）：导入 / 同步进来的客户名照常写入，
 * 是对个人的称呼、和联系人同名、看着像人名的在报告 / 导入结果里逐条列出。只记不拦，仅企业版。
 * 判法和页面新建、改名同一份（customer-name-rule.ts），这里只管：拿哪几条去判、哪几条不用记。
 *   - 以前导过的：只在这次会把名字改掉时才记（和 apply.ts 三方比对同口径：原系统改了、我们这边没改过）；
 *   - 操作日志里确认过「是单位名称」的不记（同页面：称呼、和联系人同名这种确认不了的照记）。
 * 不逐行查库：先用纯函数挑出要记的，有才查，分段查；查不出来就不列，导入照常走。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 号键 } from "@/lib/phone";
import { 看全部 } from "@/lib/team-scope";
import { 企业版 } from "@/lib/enterprise/switch";
import { 判客户名, 日志里确认过的, 确认日志标, 简称格 } from "@/lib/enterprise/customer-name-rule";
import type { 本地索引, 清洗结果 } from "./clean";
import { 去联系人名渠道词 } from "./contact-name";
import type { 来源, 待写, 问题 } from "./types";

type 名格 = "name" | "shortName";
/** 判不过的一个名字。可确认 = 人确认过「是单位名称」就不用再记 */
type 疑名 = { 格: 名格; 名: string; 话: string; 可确认: boolean };

const 串 = (v: unknown) => String(v ?? "").trim();

function 判(格: 名格, v: unknown, 联系人名们: readonly string[]): 疑名[] {
  const 名 = 串(v);
  const r = 判客户名({ 名, 联系人名们 });
  if (r.档 === "放行") return [];
  const 可确认 = r.档 === "提醒";
  return [{ 格, 名, 可确认, 话: `${格 === "shortName" ? 简称格 : ""}${r.话}${可确认 ? "名字会照常导入，确实是单位名称的不用改。" : "名字会照常导入，请导完再改。"}` }];
}

/** 有能确认的才查操作日志，一批只查一次 */
async function 确认过的名(疑: readonly 疑名[]): Promise<Set<string>> {
  if (!疑.some((x) => x.可确认)) return new Set();
  const 日志 = await 看全部(async () => prisma.auditLog.findMany({ where: { summary: { contains: 确认日志标 } }, select: { summary: true } }));
  return new Set(日志.flatMap((x) => 日志里确认过的(x.summary)));
}

/** 以前导过的客户，这次真会改掉的那几格：`外部ID|格`。原系统没改、或我们这边改过（记冲突、不覆盖）的都不在里面 */
async function 会改名的(源: 来源, 们: readonly 待写[]): Promise<Set<string>> {
  const 改 = new Set<string>();
  const [对照们, 客户们] = await 看全部(async () =>
    Promise.all([
      分段查(们.map((w) => w.外部ID), (段) => prisma.entExternalRef.findMany({ where: { source: 源, entity: "customer", externalId: { in: 段 } }, select: { externalId: true, written: true } })),
      分段查(们.map((w) => w.目标!.本地ID), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, shortName: true } })),
    ]),
  );
  const 上次 = new Map(对照们.map((x) => [x.externalId, 解(x.written)]));
  const 现 = new Map(客户们.map((c) => [c.id, c]));
  for (const w of 们) {
    const [旧, 今] = [上次.get(w.外部ID), 现.get(w.目标!.本地ID)];
    if (!旧 || !今) continue;
    for (const 格 of ["name", "shortName"] as const) if (串(w.值[格]) !== 串(旧[格]) && 串(今[格]) === 串(旧[格])) 改.add(`${w.外部ID}|${格}`);
  }
  return 改;
}
function 解(v: string): Record<string, unknown> {
  try {
    return (JSON.parse(v) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** 迁移导入 / 同步：清洗完、出报告前调。要记的排在问题最前面（报告只列前 5000 条，别被别的提醒挤掉），一位客户一条 */
export async function 记名称待核(结果: 清洗结果, 源: 来源, 项目: boolean, 本地: Pick<本地索引, "客户号">): Promise<void> {
  if (!企业版()) return;
  try {
    await 记(结果, 源, 项目, 本地);
  } catch (e) {
    console.error("名称待核：没列出来，导入照常", e);
  }
}
async function 记(结果: 清洗结果, 源: 来源, 项目: boolean, 本地: Pick<本地索引, "客户号">): Promise<void> {
  // 同一批里这家的联系人：按外部 ID 挂的、按我们这边客户 id 挂的
  const 联系人 = new Map<string, string[]>();
  for (const w of 结果.待写) {
    if (w.实体 !== "contact" || !w.父客户 || !串(w.值.name)) continue;
    const k = "外部ID" in w.父客户 ? `外|${w.父客户.外部ID}` : `本|${w.父客户.本地ID}`;
    const a = 联系人.get(k);
    if (a) a.push(串(w.值.name));
    else 联系人.set(k, [串(w.值.name)]);
  }

  const 疑: { w: 待写; 们: 疑名[] }[] = [];
  const 本批号 = new Set<string>();
  const 占号 = (w: 待写) => {
    const k = 号键(串(w.值.phone));
    if (!k) return false;
    const 有 = 本批号.has(k) || !!本地.客户号.get(k)?.length;
    本批号.add(k);
    return 有;
  };
  for (const w of 结果.待写) if (w.实体 === "customer") 占号(w);
  for (const w of 结果.待写) {
    if (w.并入 || w.没变) continue;
    let 们: 疑名[] = [];
    if (w.实体 === "customer") {
      const 人 = [...(联系人.get(`外|${w.外部ID}`) ?? []), ...(w.目标 ? (联系人.get(`本|${w.目标.本地ID}`) ?? []) : [])];
      们 = [...判("name", w.值.name, 人), ...(串(w.值.shortName) === 串(w.值.name) ? [] : 判("shortName", w.值.shortName, 人))];
    } else if (w.实体 === "lead" && 项目 && !w.目标 && w.值.status !== "已转化" && w.值.status !== "已放弃" && !占号(w)) {
      // 只用项目时，新线索会按线索名建一位客户（apply.ts 线索落项目）；挂到同号客户上的不建，不判
      们 = 判("name", w.值.name, [串(w.值.contact)]);
    }
    if (们.length) 疑.push({ w, 们 });
  }
  if (!疑.length) return;

  const 导过 = 疑.filter((x) => x.w.目标).map((x) => x.w);
  const [改, 确认] = await Promise.all([会改名的(源, 导过), 确认过的名(疑.flatMap((x) => x.们))]);
  const 要记: 问题[] = [];
  for (const { w, 们 } of 疑) {
    const 留 = 们.filter((x) => (!w.目标 || 改.has(`${w.外部ID}|${x.格}`)) && !(x.可确认 && 确认.has(x.名)));
    if (留.length) 要记.push({ 级别: "提醒", 类别: "名称待核", 实体: w.实体, 外部ID: w.外部ID, 行号: w.行号, 出处: w.出处, 说明: 留.map((x) => x.话).join("") });
  }
  结果.问题 = [...要记, ...结果.问题];
}

/** 客户页普通导入：新建了的一行判一次（只有客户名称，没有简称列），联系人名去掉渠道词再比（和落库的一样） */
export type 待核行 = { 行号: number; 疑: 疑名 };
export const 判导入行 = (r: { 行号: number; 值: { name?: string; contactName?: string } }): 待核行[] =>
  判("name", r.值.name, [去联系人名渠道词(r.值.contactName).名 ?? ""]).map((疑) => ({ 行号: r.行号, 疑 }));

/** 去掉确认过的，成导入结果里的那一格；一条都没有就不带。这时客户已经写完，查日志出错不能抛（抛了会被当成没导成、重来一批），当没人确认过 */
export async function 名称待核结果(行们: readonly 待核行[]): Promise<{ 名称待核?: { 行号: number; 原因: string }[] }> {
  if (!行们.length) return {};
  const 确认 = await 确认过的名(行们.map((x) => x.疑)).catch((e) => {
    console.error("名称待核：没查到确认过的名字，全列", e);
    return new Set<string>();
  });
  const 名称待核 = 行们.filter((x) => !(x.疑.可确认 && 确认.has(x.疑.名))).map((x) => ({ 行号: x.行号, 原因: x.疑.话 }));
  return 名称待核.length ? { 名称待核 } : {};
}
