import { defaultClient } from "@/lib/prisma";
import { 组员只看自己条件 } from "@/lib/team-scope";
import { 非别线公海客户条件 } from "@/lib/enterprise/pool-line-view";
import type { 谁 } from "@/lib/enterprise/permissions";

/**
 * 计划页（整页、抽屉、补详情）在可见范围之外再加的收窄；null = 不加：
 *   - 组员只看自己（E-1218）；
 *   - 「公海按业务线」开着：同事在别线公海客户上的计划、待办不给（P-公海-21 只给客户名）。自己名下的照给，和左栏红数对得上
 */
export async function 计划页收窄(me: 谁): Promise<Record<string, unknown> | null> {
  const [组员, 非别] = await Promise.all([组员只看自己条件(defaultClient), 非别线公海客户条件(me)]);
  const 们 = [...(组员 ? [组员] : []), ...(非别 ? [{ OR: [{ ownerId: me.id }, { customer: { is: 非别 } }] }] : [])];
  return 们.length ? { AND: 们 } : null;
}
