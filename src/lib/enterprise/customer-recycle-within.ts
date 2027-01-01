import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { requireUser } from "@/lib/auth";
import { 客户id集合 } from "@/lib/biz-core/search-keyword";
import { 将回公海的客户们 } from "@/lib/enterprise/home-cards-db";
import { 即将逾期天数 } from "@/lib/project-core/home-cards";

/**
 * 「3 天内回公海」筛选（1215A-16）：只认首页卡的天数（即将逾期天数）；条件 = 卡上数的那一批客户的 id（将回公海的客户们，同一个函数）。
 * 三态（客户回收）没开、值不对 = null（当没筛，同 triState）。userId 不给 = 当前登录的人；给了（AI / MCP）按他的角色算圈
 */
export async function 将回公海条件(raw: string | undefined, userId?: string): Promise<Prisma.CustomerWhereInput | null> {
  if (raw !== String(即将逾期天数)) return null; // 非企业版时 将回公海的客户们 → 回收匹配们 → 三态界面开着 = false，下面当没筛
  const user = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } }) : await requireUser();
  if (!user) return null;
  const r = await 将回公海的客户们({ id: user.id, role: user.role });
  return r.开 ? 客户id集合(r.匹配.map((m) => m.id)) : null;
}
