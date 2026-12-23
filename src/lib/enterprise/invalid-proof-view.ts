/**
 * 客户终止凭证（EntInvalidProof）谁看得到（T-0876）：和这条线索上的沟通附件同一套遮挡——同一张聊天截图，挂在沟通上打不开的，当凭证也打不开。
 * 客户页、项目页的凭证列表和直接按附件地址取（api/attachments/access.ts 认凭证附件）都过这一个，别处不要另判。
 *   遮：① 挂的项目被遮（被遮项目们，P-看-20 / E-1292 / E-1293）；② 只给本人记的那批客户（仅创建或市管，E-602 / T-0527）；③ 别业务线公海的客户、项目（P-公海-21）。
 *   照给：本人上传的（E-585）；①② 里市场对自己（市场管理含直属下级）创建的客户（E-745）；①② 里这条线索的审批人——正等我复核的、我复核或终判过的（E-647 凭证可抽查）。
 * 没挂项目的凭证（公海标无效传的）不看 ①。这里只往下收：能不能看这位客户、能不能管公海由调用方先判。
 */
import { defaultClient } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 企业版 } from "./switch";
import { 读组织 } from "./org";
import { 仅创建或市管 } from "./market-built-scope";
import { 等我复核的, 是市场创建全看客户, 被遮项目们 } from "./market-view-db";
import { 公海按线开着 } from "./pool-by-line-switch";
import { 别线公海只读, 别线公海项目只给名 } from "./pool-line-view";

type 凭证行 = { customerId: string; projectId: string | null; createdById: string };

/** 我是这几条线索的审批人：正等我市场复核的，或我复核 / 终判过的 */
async function 我审的(我: string, projectIds: string[]): Promise<Set<string>> {
  if (!projectIds.length) return new Set();
  const [等, 痕] = await Promise.all([
    读组织().then((org) => 等我复核的(我, org, projectIds)),
    看全部(() => 分段查(projectIds, (段) => defaultClient.entLeadVerifyLog.findMany({ where: { projectId: { in: 段 }, userId: 我, step: { in: ["市场复核", "总管理终判"] } }, select: { projectId: true } }))),
  ]);
  return new Set([...等, ...痕.map((x) => x.projectId)]);
}

/** 从这几份凭证里去掉该遮的；没有凭证不读库 */
export async function 看得到的凭证们<T extends 凭证行>(我: { id: string; role: string }, 们: T[]): Promise<T[]> {
  const 别人传的 = 们.filter((c) => c.createdById !== 我.id);
  if (!企业版() || !别人传的.length) return 们;
  const 客户们 = [...new Set(别人传的.map((c) => c.customerId))];
  const 项目们 = [...new Set(别人传的.flatMap((c) => (c.projectId ? [c.projectId] : [])))];
  const 按线 = await 公海按线开着();
  const [遮项目, 仅本人, 别线项目, 别线客户] = await Promise.all([
    被遮项目们(我, 项目们),
    仅创建或市管(defaultClient, 客户们),
    按线 ? 别线公海项目只给名(我.id, 项目们) : new Set<string>(),
    按线 ? Promise.all(客户们.map(async (id) => ((await 别线公海只读(我, id)) ? [id] : []))).then((x) => new Set(x.flat())) : new Set<string>(),
  ]);
  const 遮了 = (c: 凭证行) => (!!c.projectId && 遮项目.has(c.projectId)) || 仅本人.has(c.customerId);
  const 审 = await 我审的(我.id, [...new Set(别人传的.filter(遮了).flatMap((c) => (c.projectId ? [c.projectId] : [])))]);
  const 出: T[] = [];
  for (const c of 们) {
    if (c.createdById !== 我.id) {
      if (别线客户.has(c.customerId) || (c.projectId && 别线项目.has(c.projectId))) continue;
      if (遮了(c) && !(c.projectId && 审.has(c.projectId)) && !(await 是市场创建全看客户(我.id, c.customerId))) continue;
    }
    出.push(c);
  }
  return 出;
}
