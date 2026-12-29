/**
 * T-1484：上级问下属项目时，也说出系统自动填了哪几项画像、哪天填的、自己能不能改（本人那半在记沟通的回话里，T-0814）。
 * 只认留痕里带 沟通 的那两条自动填路；现值已不是系统写的、或填完后有人改过的项不提。
 * 调用方只传已经按可见范围筛过的项目 id。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 企业版 } from "@/lib/enterprise/switch";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 权限组织 } from "@/lib/enterprise/org";
import { 有业务角色, 看得到下属的, 能编辑项目 } from "@/lib/enterprise/permissions";
import { 非别线公海客户条件 } from "@/lib/enterprise/pool-line-view";
import { 读现值 } from "@/lib/project/profile-suggest";
import { 画像项名 } from "@/lib/agent/apply-project";
import { dayjs } from "@/lib/utils";
import { 项目画像项 } from "@/lib/enterprise/dict-kinds";
import { 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project/pool-cond";

/** 哪天填了什么、能不能改并成一整句：分两个字段时模型常只说前半（T-1514）。键名就是对回答的要求 */
export type 自动填说明 = { 项目id: string; "这句原样带上（并说是哪个项目）": string };

/** 一次问得出几个项目才带；长名单不逐个说 */
const 最多项目 = 5;

export async function 上级看的自动填(userId: string, 项目ids: string[]): Promise<自动填说明[]> {
  if (!企业版() || !项目ids.length || 项目ids.length > 最多项目) return [];
  const org = await 权限组织();
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true } });
  if (!org || !u) return [];
  const 管 = 有业务角色(u, org, "director", "sales_mgr", "coach");
  // 客户在别线公海：项目页不给画像，这里也不说
  const 本线 = await 非别线公海客户条件(u);
  const 项目们 = (await 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...项目不在公海, ...(本线 ? { customer: { is: 本线 } } : {}) },
    select: { id: true, ownerId: true, pooledAt: true, ...Object.fromEntries(项目画像项.map((x) => [x.键, true])) },
  })) as unknown as ({ id: string; ownerId: string; pooledAt: Date | null } & Record<string, unknown>)[])
    .filter((p) => p.ownerId !== userId && (管 || 看得到下属的(org, userId, p.ownerId)));
  if (!项目们.length) return [];
  // 留痕是负责人写的：上级按自己的范围读不到
  const 这些项目的 = { OR: 项目们.map((p) => ({ detail: { contains: `"项目":${JSON.stringify(p.id)}` } })) };
  const 填 = await 看全部(() => prisma.auditLog.findMany({
    where: { action: "ai_apply", entity: "Ai", entityId: "project_profile", AND: [{ detail: { contains: `"沟通":` } }, 这些项目的] },
    select: { detail: true, at: true }, orderBy: { at: "desc" },
  }));
  if (!填.length) return [];
  const 改 = await 看全部(() => 分段查(项目们.map((p) => p.id), (段) => prisma.auditLog.findMany({ where: { action: "update", entity: "Project", entityId: { in: 段 }, summary: { contains: "：改了" } },
    select: { entityId: true, summary: true, at: true },
  })));
  const 视图 = await 视图中跳过();
  const 出: 自动填说明[] = [];
  for (const p of 项目们) {
    const 现 = 读现值(p) as Record<string, string[]>;
    const 看过 = new Set<string>();
    const 按天 = new Map<string, string[]>();
    for (const 行 of 填) {
      const 画像 = (JSON.parse(行.detail ?? "null") as { 画像?: { 项目?: string; 写入?: { 键: string; 新: string[] }[] } } | null)?.画像;
      if (画像?.项目 !== p.id) continue;
      const 后改 = new Set(改.filter((x) => x.entityId === p.id && x.at > 行.at).flatMap((x) => x.summary.split("：改了").at(-1)?.split("、") ?? []));
      for (const w of 画像.写入 ?? []) {
        if (看过.has(w.键)) continue;
        看过.add(w.键);
        if (!w.新.length || JSON.stringify(现[w.键]) !== JSON.stringify(w.新) || 后改.has(画像项名(w.键))) continue;
        const 天 = dayjs(行.at).format("MM-DD");
        按天.set(天, [...(按天.get(天) ?? []), `${画像项名(w.键)}＝${w.新.join("、")}`]);
      }
    }
    if (!按天.size) continue;
    const 句 = [...按天].map(([天, 项]) => `系统 ${天} 自动填了：${项.join("、")}`).join("；");
    出.push({ 项目id: p.id, "这句原样带上（并说是哪个项目）": `${句}（${!视图 && 能编辑项目(u, p, org) ? "不对可以改，在项目画像里改" : "要改请负责人改"}）` });
  }
  return 出;
}
