/**
 * 手动改 / 新建客户时写外贸档案（T-1064）：查占用和写在同一个写事务里，先拿写锁再查——
 * 原来先查后写分两步，两个人同时把两位客户改成同一个没人占的号，两边都存成
 */
import type { Prisma } from "@/generated/prisma";
import { defaultClient } from "@/lib/prisma";
import { 看全部, 读的我 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import { 查完再写 } from "@/lib/check-then-write";
import { 写外贸档案 } from "@/lib/customer-extra-db";
import { 外贸键, 外贸字段名, type 外贸档案 } from "@/lib/customer-extra";
import { 有规矩 } from "@/lib/house-rules";
import { 档案号撞着, 撞着话, type 撞着 } from "@/lib/enterprise/customer-phone-db";

export type 档改 = { 原: Partial<外贸档案> | null; 改: Partial<外贸档案>; 变了: (keyof 外贸档案)[] };

/** 抛出来整笔回滚 */
class 档案号占着 extends Error {
  constructor(readonly 撞: 撞着, readonly 变了: (keyof 外贸档案)[]) { super("档案号撞号"); }
}

/** 事务外接住：是撞号回给人看的那句，别的错照抛 */
export async function 撞号话(e: unknown, 我: string): Promise<string> {
  if (e instanceof 档案号占着) return 撞着话(e.撞, 我);
  throw e;
}

/**
 * 在事务外备好，回来的函数在写事务里调。
 * 看全部：编辑客户时这一步在客户主表存完之后——业务员同一次把负责人改成了同事，这时他已经看不到这位客户，
 * 限定层下读档案拿到空、再按空补齐写回去，其余几格就被清掉了。能走到这里说明保存前他看得到这位、这次改动是他做的
 */
export async function 备写档案(改: Partial<外贸档案>, 我: string) {
  const 企 = 有规矩("客户"), 读我 = 企 ? await 读的我(defaultClient) : null;
  return (tx: Prisma.TransactionClient, id: string, 碰版本 = true): Promise<档改> => 看全部(async () => {
    await tx.$executeRaw`UPDATE "Customer" SET "id" = "id" WHERE "id" = ${id}`; // 先拿写锁，再查
    const 原 = await tx.customerExtra.findUnique({ where: { customerId: id } });
    const 变了 = 外贸键.filter((k) => 改[k] !== undefined && (原?.[k] ?? null) !== (改[k] ?? null));
    if (!变了.length) return { 原, 改, 变了 };
    const 撞 = 企 ? await 档案号撞着(tx, id, 原, 改, 我, 读我) : null;
    if (撞) throw new 档案号占着(撞, 变了);
    await 写外贸档案(tx, id, Object.fromEntries(变了.map((k) => [k, 改[k] ?? null])), 碰版本);
    return { 原, 改, 变了 };
  });
}

/** 单独写一次（自己开事务）；撞号回 { 错 }。不记留痕 */
export async function 查占写档案(id: string, 改: Partial<外贸档案>, 我: string): Promise<{ 错?: string }> {
  const 写 = await 备写档案(改, 我);
  try {
    await 查完再写((tx) => 写(tx, id));
    return {};
  } catch (e) {
    return { 错: await 撞号话(e, 我) };
  }
}

/**
 * 编辑客户时外贸档案那几格：和库里现值比，只写变了的、留一条痕。
 * 在旁表里，不进客户那道版本号闸门——五格各自独立，两个人同时改不同的格互不影响；改同一格后写的为准。
 * 已写 = 跟着客户主表那笔事务写过了，这里只记痕。撞号整笔不写，回「哪几格没存 + 撞号那句」
 */
export async function 改外贸档案(me: { id: string; name: string }, id: string, 名: string, 改: Partial<外贸档案>, 叫: string, 已写?: 档改): Promise<string | undefined> {
  if (!Object.keys(改).length) return;
  let 档 = 已写;
  if (!档) {
    const 写 = await 备写档案(改, me.id);
    try {
      档 = await 查完再写((tx) => 写(tx, id));
    } catch (e) {
      const 话 = await 撞号话(e, me.id); // 别的错在这里照抛
      return `外贸档案的 ${(e as 档案号占着).变了.map((k) => 外贸字段名[k]).join("、")} 没存，${话}`;
    }
  }
  const { 原, 变了 } = 档;
  if (!变了.length) return;
  await recordAudit({
    user: me, action: "update", entity: "Customer", entityId: id,
    summary: `修改${叫}「${名}」：${变了.map((k) => 外贸字段名[k]).join("、")}`,
    detail: 变了.map((k) => ({ 字段: 外贸字段名[k], 原值: 原?.[k] ?? "（空）", 新值: 改[k] ?? "（空）" })),
  });
}
