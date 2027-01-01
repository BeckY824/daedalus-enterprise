/**
 * 一位客户下挂着同事负责的项目（企业版，V3.5.1 X-05「一位客户多个项目分属不同人」，11-05）：
 *   - P-删-05：同事负责、还没结束的项目挡住删客户（系统管理员除外）；结束了的跟着客户进回收站
 *   - P-公海-06 / M-公海-02 例外二：同事负责、还没结束的项目挡住客户进公海（放进公海、项目退回带客户、超时回收都算）
 * 「还没结束」照 在推项目条件（没结局、不在项目公海），不另起一套。
 * 「同事」= 负责人不是客户负责人；项目公海里没负责人（空串）的不算。Prisma 比不了两列，取出来在内存里比
 */
import type { Prisma } from "@/generated/prisma";
import { 在推项目条件 } from "@/lib/project-core/active";
import { 看全部 } from "@/lib/team-scope";
import { 同事项目名单话, 同事项目列几个, type 同事项目条 } from "@/lib/carry-over";
import { 分段查 } from "@/lib/sql-chunk";

type 客户 = { id: string; salesOwnerId: string };

/** 这批客户里，名下有同事负责、还没结束的项目的那几位（客户 id）。看全部：同事的项目调用方本来就看不到 */
export async function 有同事在推的客户(db: Pick<Prisma.TransactionClient, "project">, 们: readonly 客户[]): Promise<Set<string>> {
  return new Set((await 同事在推项目(db, 们)).keys());
}

type 同事项目 = { ownerId: string; name: string; createdAt: Date };

/** 客户 id → 名下同事负责、还没结束的项目（先建的在前）。挡放公海 / 删客户的提示写前几个的项目名和负责人，其余只看有没有 */
async function 同事在推项目(db: Pick<Prisma.TransactionClient, "project">, 们: readonly 客户[]): Promise<Map<string, 同事项目[]>> {
  const 主 = new Map(们.map((c) => [c.id, c.salesOwnerId]));
  const 有 = new Map<string, 同事项目[]>();
  const ids = [...主.keys()];
  const 项目 = await 分段查(ids, (段) => 看全部(() => db.project.findMany({ where: { customerId: { in: 段 }, ...在推项目条件 }, select: { customerId: true, ownerId: true, name: true, createdAt: true } })),
  );
  项目.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const p of 项目) if (p.ownerId && p.ownerId !== 主.get(p.customerId)) 有.set(p.customerId, [...(有.get(p.customerId) ?? []), p]);
  return 有;
}

/**
 * 放公海 / 删客户被拦时说拦住的同事项目（E-1016，Even 12-08 选 A：写项目名和负责人；原来 P-看-12 例外、Even C4 只写个数）。
 * 一位：「有同事在推的项目：「甲」（张三）、「乙」（李四）」，超过 3 个补「等 N 个」；多位：「客户A」有同事在推的项目：…；「客户B」…，没有的客户不列。
 * 负责人名查不到写「—」，项目名空写「（没写名字）」，不露别的
 */
export async function 同事在推项目说法(db: Pick<Prisma.TransactionClient, "project" | "user">, 们: readonly (客户 & { name: string })[], 带客户名 = 们.length > 1): Promise<string> {
  const 有 = await 同事在推项目(db, 们);
  const 要的 = 们.filter((c) => 有.get(c.id)?.length);
  const 人名 = await 负责人名们(db, 要的.flatMap((c) => 有.get(c.id)!.slice(0, 同事项目列几个).map((p) => p.ownerId)));
  return 要的
    .map((c) => {
      const 全 = 有.get(c.id)!;
      const 条: 同事项目条[] = 全.slice(0, 同事项目列几个).map((p) => ({ 项目: p.name, 负责人: 人名.get(p.ownerId) ?? "" }));
      return `${带客户名 ? `「${c.name}」` : ""}${同事项目名单话(条, 全.length)}`;
    })
    .join("；");
}

async function 负责人名们(db: Pick<Prisma.TransactionClient, "user">, ids: readonly string[]): Promise<Map<string, string>> {
  const 要 = [...new Set(ids.filter(Boolean))];
  if (!要.length) return new Map();
  return new Map((await 分段查(要, (段) => 看全部(() => db.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })))).map((u) => [u.id, u.name]));
}

/** P-删-05 挡删的话：一位说名字，多位说几位。项目 = 同事在推项目说法（E-1016：写拦住的项目名和负责人），没给只说有没有 */
export function 同事在推不能删话(名: string[], 客户叫法 = "客户", 项目 = ""): string {
  return 名.length === 1
    ? `「${名[0]}」名下${项目 || "有同事负责、还没结束的项目"}，先转走或让负责人删`
    : `${名.length} 位${客户叫法}名下有同事负责、还没结束的项目${项目 ? `：${项目}` : ""}，整批已阻止。先转走或让负责人删`;
}

/** P-公海-06 挡放进公海的话；项目 = 同事在推项目说法（拦住的同事项目名和负责人，E-1016） */
export function 同事在推不能放公海话(名: string[], 客户叫法 = "客户", 项目 = ""): string {
  if (名.length === 1) return `「${名[0]}」名下${项目 || "有同事负责、还没结束的项目"}，先转走或结束再放进公海`;
  return `${名.length} 位${客户叫法}名下有同事负责、还没结束的项目${项目 ? `：${项目}` : ""}，先转走或结束再放进公海`;
}

/**
 * 放公海被拦的订单项目怎么说：点的人自己负责的写名字（最多 3 个，再多说「等 N 个」）；
 * 别人负责的写项目名和负责人（E-1016，Even 12-08 选 A；原来只给个数），人名表没给 / 查不到的人写「—」
 */
export function 订单项目说法(们: readonly { name: string; ownerId: string }[], 我: string, 人名: ReadonlyMap<string, string> = new Map()): string {
  const 我的 = 们.filter((p) => p.ownerId === 我).map((p) => `「${p.name}」`);
  const 别人们 = 们.filter((p) => p.ownerId !== 我);
  return [
    我的.length ? `${我的.slice(0, 3).join("")}${我的.length > 3 ? ` 等 ${我的.length} 个` : ""}` : "",
    别人们.length ? `${我的.length ? "另外" : ""}${同事项目名单话(别人们.slice(0, 同事项目列几个).map((p) => ({ 项目: p.name, 负责人: 人名.get(p.ownerId) ?? "" })), 别人们.length)}` : "",
  ].filter(Boolean).join("；");
}
