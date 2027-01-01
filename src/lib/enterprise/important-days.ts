/**
 * 重要日子提醒（T-0754）：钟上每天早间提醒时刻起发一遍，一人一条站内通知（飞书走现有通道）。
 * 节假日 / 自定义日期发给名下有客户的在职同事；联系人生日发给这位客户现在的负责人；公海、删掉的不算。
 * 通知里只写几件几位，不写名字：点进 /customers/important-days 按看的人现在看得到的列。
 * 不重发：当天水位 + 每件事发过就记（改小提前天数不会再发一次）+ 通知去重键。改设置会清水位，当天新增的件还能发。
 */
import { 分段查 } from "@/lib/sql-chunk";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { beijingDay } from "@/lib/business-clock";
import { 看全部 } from "@/lib/team-scope";
import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 有规矩 } from "@/lib/house-rules";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 过了早间提醒时刻 } from "@/lib/biz-core/morning-notice-time";
import { notify } from "./notify";
import { 今天的事, 生日月日们, 认月日, 规整设置, 重要日子key, 重要日子已发key, 重要日子水位key } from "./important-days-core";

export const 重要日子kind = "重要日子";
const 页 = "/customers/important-days";

/** 生日落在这几天的联系人（只要名下客户：不在公海、没删） */
export async function 过生日的(生日日: string[], 负责人?: string) {
  const 日of = new Map(生日日.flatMap((d) => 生日月日们(d).map((md) => [md, d] as const)));
  if (!日of.size) return [];
  const 们 = await prisma.contact.findMany({
    where: { birthday: { not: null }, deletedAt: null, customer: { deletedAt: null, pool: { is: null }, ...(负责人 ? { salesOwnerId: 负责人 } : {}) } },
    select: { id: true, name: true, birthday: true, customerId: true, customer: { select: { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true } } },
    orderBy: [{ customerId: "asc" }, { id: "asc" }],
  });
  return 们.flatMap((c) => {
    const 日 = 日of.get(认月日(c.birthday) ?? "");
    return 日 ? [{ ...c, 日 }] : [];
  });
}

const 月日话 = (d: string) => `${+d.slice(5, 7)} 月 ${+d.slice(8)} 日`;

export async function 钟上重要日子提醒(现在: Date = new Date()): Promise<number> {
  const 跳 = () => { 记夜扫没跑("重要日子提醒"); return 0; };
  if (!有规矩("跟进")) return 跳();
  const 设 = 规整设置(await getSetting<unknown>(重要日子key));
  if (!设.开) return 跳();
  await 刷新公司自定日();
  if (!过了早间提醒时刻(现在)) return 跳();
  const 今 = beijingDay(现在);
  if ((await getSetting<string>(重要日子水位key)) === 今) return 0;
  if (await 视图中跳过()) return 跳();

  const 原记 = (await getSetting<Record<string, string>>(重要日子已发key)) ?? {};
  const 记 = Object.fromEntries(Object.entries(原记).filter(([, 日]) => 日 >= 今)); // 事情过去了的记号清掉
  const { 事们: 全事, 生日日 } = 今天的事(设, 今);
  const 事键 = (e: { 类: string; 标: string; 日: string }) => `${e.类}:${e.标}:${e.日}`;
  const 事们 = 全事.filter((e) => !记[事键(e)]);

  const 发 = await 看全部(async () => {
    const 生 = (await 过生日的(生日日)).filter((c) => !记[`生日:${c.id}:${c.日}`]);
    const 客主 = 事们.length
      ? await prisma.customer.findMany({ where: { deletedAt: null, pool: { is: null } }, distinct: ["salesOwnerId"], select: { salesOwnerId: true } })
      : [];
    const ids = [...new Set([...客主.map((c) => c.salesOwnerId), ...生.map((c) => c.customer.salesOwnerId)])];
    const 在职 = await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true, NOT: { email: 无负责人占位邮箱 } }, select: { id: true } }));
    const 有客 = new Set(客主.map((c) => c.salesOwnerId));
    return { 生, 人们: 在职.map((u) => ({ id: u.id, 事: 有客.has(u.id) ? 事们 : [], 生: 生.filter((c) => c.customer.salesOwnerId === u.id) })) };
  });

  let 条 = 0;
  for (const { id, 事, 生 } of 发.人们) {
    if (!事.length && !生.length) continue;
    const 键们 = [...事.map(事键), ...生.map((c) => `生日:${c.id}:${c.日}`)].sort();
    const 标题 = [...事.map((e) => e.名), ...(生.length ? [`${生.length} 位联系人生日`] : [])].join("、");
    const 行 = [
      ...事.map((e) => `${月日话(e.日)} ${e.名}${e.类 === "节假日" ? "：记得给客户发祝福" : ""}`),
      ...[...new Set(生.map((c) => c.日))].sort().map((d) => `${月日话(d)}过生日的联系人 ${生.filter((c) => c.日 === d).length} 位，点开看是谁`),
    ];
    const q = new URLSearchParams();
    for (const e of 事) q.append("e", `${e.日}_${e.名}`);
    for (const d of new Set(生.map((c) => c.日))) q.append("b", d);
    条 += await notify([id], {
      kind: 重要日子kind,
      title: `重要日子提醒：${标题}`,
      body: 行.join("\n"),
      link: `${页}?${q}`,
      key: `impday:${今}:${createHash("sha1").update(键们.join("|")).digest("hex").slice(0, 12)}`,
    });
  }
  for (const e of 事们) 记[事键(e)] = e.日;
  for (const c of 发.生) 记[`生日:${c.id}:${c.日}`] = c.日;
  await setSetting(重要日子已发key, 记);
  await setSetting(重要日子水位key, 今);
  return 条;
}
