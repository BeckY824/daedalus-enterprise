import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";

/** 接手后落点（F-078）：最多前 3 位的 id 与名字 + 总数，横幅「已转到你名下：…」用 */
export type 接手名单 = { 总数: number; 客户: { id: string; name: string }[]; /** 只交项目 / 全部交给带了项目时：项目总数和前几个（横幅给项目链接） */ 项目总数?: number; 项目?: { id: string; name: string }[] };
const 落点几位 = 3;
/** 确认成功后读接手的前几位名字（公海名照样打码）；读不到的跳过，总数照给 */
async function 读接手名单(ids: readonly string[], 项目ids: readonly string[] = []): Promise<接手名单> {
  const 前 = ids.slice(0, 落点几位);
  const 行 = await 分段查([...前], (段) => 看全部(() => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } })));
  const 名 = new Map(行.map((c) => [c.id, 公海名打码(客户显名(c), !!c.pool)]));
  const 项目前 = 项目ids.slice(0, 落点几位);
  const 项目行 = 项目前.length ? await 分段查([...项目前], (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customer: { select: { pool: { select: { customerId: true } } } } } }))) : [];
  const 项目名 = new Map(项目行.map((p) => [p.id, 公海名打码(p.name, !!p.customer.pool)]));
  return {
    总数: ids.length, 客户: 前.flatMap((id) => (名.has(id) ? [{ id, name: 名.get(id)! }] : [])),
    ...(项目ids.length ? { 项目总数: 项目ids.length, 项目: 项目前.flatMap((id) => (项目名.has(id) ? [{ id, name: 项目名.get(id)! }] : [])) } : {}),
  };
}
/** 名单读失败就不返回 接手：客户已经转成，横幅照样出「已接手」，只是不列落点 */
export async function 尽力读名单(ids: readonly string[], 项目ids: readonly string[] = []): Promise<{ 接手?: 接手名单 }> {
  try { return { 接手: await 读接手名单(ids, 项目ids) }; } catch (e) { console.error("[确认交接] 取落点名单失败（客户已转成，不返回接手名单）", e); return {}; }
}
