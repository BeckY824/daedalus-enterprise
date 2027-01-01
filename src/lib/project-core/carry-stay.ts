/**
 * 1212A-70f：别线项目留给原负责人（转让 / 离职交接 都一样）时，挂在这些项目上的待办和跟进计划也留下，不随客户带走。
 * 认法照转让带待办（carry-tasks.ts 转让带待办）：跟进计划看 projectId / afterSaleProjectId；待办没有项目列，只认标题里点名「项目名」。
 * 没挂项目的（计划 projectId 空且标题没点名任何本客户项目）照旧随客户走。按「客户 + 原负责人」整批认：调用方先按客户、负责人把待办 / 计划取出，再用这里的判定滤。
 * 项目 id 不往 SQL 里塞（客户 id 一段 400 个以内），在内存里判。
 */
import type { Prisma } from "@/generated/prisma";
import { 分片 } from "@/lib/sql-chunk";

type 项目名 = { id: string; customerId: string; name: string };

export type 留下判 = {
  待办: (t: { customerId: string; title: string }) => boolean;
  计划: (p: { customerId: string; subject: string; projectId: string | null; afterSaleProjectId: string | null }) => boolean;
};

const 点名 = (文: string, 们: readonly 项目名[]) => 们.some((p) => p.name && 文.includes(`「${p.name}」`));

/** 一批项目（只含要用到的客户的）按「留下 / 走」造判；留下们为空 = null */
function 造判(全: readonly 项目名[], 留下ids: ReadonlySet<string>): 留下判 | null {
  const 留下们 = 全.filter((p) => 留下ids.has(p.id));
  if (!留下们.length) return null;
  const 留 = new Map<string, 项目名[]>(), 走 = new Map<string, 项目名[]>();
  for (const p of 全) {
    const m = 留下ids.has(p.id) ? 留 : 走;
    (m.get(p.customerId) ?? m.set(p.customerId, []).get(p.customerId)!).push(p);
  }
  const 按名 = (客户: string, 文: string) => 点名(文, 留.get(客户) ?? []) && !点名(文, 走.get(客户) ?? []);
  return {
    待办: (t) => 按名(t.customerId, t.title),
    计划: (p) => {
      const 挂 = [p.projectId, p.afterSaleProjectId].filter((x): x is string => !!x);
      if (挂.length) return 挂.some((id) => 留下ids.has(id)) && !挂.some((id) => !留下ids.has(id));
      return 按名(p.customerId, p.subject);
    },
  };
}

/** 留下项目 = 这批客户里被留在原负责人名下的别线项目 id；没有 = null（调用方不用滤） */
export async function 建留下判(db: Pick<Prisma.TransactionClient, "project">, 客户ids: readonly string[], 留下ids: ReadonlySet<string>): Promise<留下判 | null> {
  if (!留下ids.size || !客户ids.length) return null;
  const 全: 项目名[] = [];
  for (const 段 of 分片([...new Set(客户ids)], 400)) {
    全.push(...(await db.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { id: true, customerId: true, name: true } })));
  }
  return 造判(全, 留下ids);
}

/**
 * 建留下判 的整批版（批量转客户一段 400 位里有别线项目的客户，原来每位各查一次项目名）：一次把这些客户的项目名读回来，再按客户各造各的判，
 * 每位客户的判只看他自己的项目和他自己的留下项目 id，结果同逐位各调一次 建留下判（没有留下项目的客户不在返回里 = 同回 null）
 */
export async function 建留下判们(db: Pick<Prisma.TransactionClient, "project">, 留下按客户: ReadonlyMap<string, ReadonlySet<string>>): Promise<Map<string, 留下判>> {
  const 出 = new Map<string, 留下判>();
  const 客户们 = [...留下按客户].filter(([, ids]) => ids.size).map(([c]) => c);
  for (const 段 of 分片(客户们, 400)) {
    const 行 = await db.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { id: true, customerId: true, name: true } });
    const 按客户 = new Map<string, 项目名[]>();
    for (const p of 行) (按客户.get(p.customerId) ?? 按客户.set(p.customerId, []).get(p.customerId)!).push(p);
    for (const c of 段) {
      const 判 = 造判(按客户.get(c) ?? [], 留下按客户.get(c)!);
      if (判) 出.set(c, 判);
    }
  }
  return 出;
}
