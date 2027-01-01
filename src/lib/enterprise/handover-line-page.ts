/**
 * T-1733 离职交接页每一行的业务线：和服务端实际交接同一个取法（handover-line-filter.ts 交接的线）。
 * 对象的线 判得出的照旧；判不出的客户用页面已读到的地址、离职人线补，不另查库；判不出的项目一次查齐地址。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 各对象的线 } from "./owner-same-line-pick";
import { 交接的线, type 交接线行 } from "./handover-line-filter";
import type { 组织 } from "@/lib/project-core/org-core";
import type { 线名 } from "@/lib/biz-core/owner-same-line-core";
import type { 离职待交接 } from "./offboard-handover";

const 地址列 = { addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true } as const;

export async function 离职页行线(人们: readonly 离职待交接[], 离职线: ReadonlyMap<string, string | null>, org: 组织): Promise<Map<string, 线名 | null>> {
  const 出 = await 各对象的线(人们.flatMap((p) => p.客户.map((c) => c.id)), 人们.flatMap((p) => p.项目.map((x) => x.id)));
  // 对象的线 已经判过是 null：这里只走地址和离职人线两步（标「暂不分配」让它直接落到后两步）
  const 补 = (行: Partial<交接线行>, 人: string) => 交接的线({ ...行, bizLine: "暂不分配", ownerId: null }, 离职线.get(人), org);
  for (const p of 人们) for (const c of p.客户) if (!出.get(`c:${c.id}`)) 出.set(`c:${c.id}`, 补({ addrCountry: c.国家, addrProvince: c.省, addrCity: c.市, addrDistrict: c.区 }, p.id));
  const 缺 = 人们.flatMap((p) => p.项目.filter((x) => !出.get(`p:${x.id}`)).map((x) => ({ id: x.id, 人: p.id })));
  if (!缺.length) return 出;
  const 行们 = await 分段查(缺.map((x) => x.id), (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, bizLine: true, ...地址列, customer: { select: { bizLine: true, ...地址列 } } } })));
  const 行of = new Map(行们.map((r) => [r.id, r]));
  for (const x of 缺) {
    const r = 行of.get(x.id);
    // 项目自己没标、客户标了：照现行取法，不在这里另判
    if (r && !(!r.bizLine && (r.customer.bizLine === "内贸" || r.customer.bizLine === "外贸"))) 出.set(`p:${x.id}`, 补({ ...r.customer, 项目地址: r }, x.人));
  }
  return 出;
}
