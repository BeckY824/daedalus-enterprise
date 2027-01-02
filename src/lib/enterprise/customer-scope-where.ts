import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 是客户范围 } from "@/lib/enterprise/customer-scope";
import { requireUser } from "@/lib/auth";
import { 客户id集合 } from "@/lib/biz-core/search-keyword";
import { 待跟客户ids } from "@/lib/enterprise/customer-due";
import { 现在的创建人客户 } from "@/lib/team-scope";
import { defaultClient } from "@/lib/prisma";
import { 并入留下客户, 组员客户编号 } from "@/lib/biz-core/visibility";

/** 「范围」那一层条件：mine = 负责人是我；joined = 负责人不是我、我是名下项目的组员（同 组员客户编号）或创建人；visible / 没带 = 不收窄（限定层照旧管） */
export async function 客户范围条件(scope: string | undefined, userId?: string): Promise<Prisma.CustomerWhereInput | null> {
  if (!有规矩("客户") || !是客户范围(scope) || scope === "visible") return null;
  const me = userId ?? (await requireUser()).id;
  if (scope === "mine") return { salesOwnerId: me };
  if (scope === "due") return 客户id集合(await 待跟客户ids(me));
  // 组员客户 500 个一批拼成 OR（客户id集合，同 32C）：一句 IN 带全过 999 位时受限身份会报 P2029。创建人只读（E-602）的客户也算「我参与的」
  const 创建 = await 现在的创建人客户(defaultClient);
  // 没有名单的（市场成员、过上限、没开按组织看）按关联写，不写这段市场成员自己建的就不在任何一项里
  const 创建段: Prisma.CustomerWhereInput = 创建?.length ? 客户id集合(创建) : { creator: { userId: me }, pool: { is: null } };
  const 并入 = await 并入留下客户(defaultClient, [me]); // 自己建的被合并走后留下的也算我创建的（P-看-05）
  const 并入段: Prisma.CustomerWhereInput[] = 并入.length ? [{ AND: [客户id集合(并入), { pool: { is: null } }] }] : [];
  return { AND: [{ salesOwnerId: { not: me } }, { OR: [客户id集合(await 组员客户编号(defaultClient, [me])), 创建段, ...并入段] }] };
}
