/**
 * 客户终止凭证（EntInvalidProof）谁看得到（T-0876）：客户、项目没进公海时，和这条线索上的沟通附件同一套遮挡——同一张聊天截图，挂在沟通上打不开的，当凭证也打不开。
 * 公海里的客户两样不一致，是有意的：无效客户的凭证摆在客户页给大家看，普通销售、财务看得到凭证，沟通附件照沟通自己那套收着；别业务线的照 ③ 遮。
 * 客户页、项目页的凭证列表，「待复核的线索」（待复核带凭证）和直接按附件地址取（api/attachments/access.ts 认凭证附件）都过这一个，别处不要另判。
 *   遮：① 挂的项目被遮（被遮项目们，P-看-20 / E-1292 / E-1293）；② 只给本人记的那批客户（仅创建或市管，E-602 / T-0527）；③ 别业务线公海的客户、项目（P-公海-21）；
 *       ④ 只因是同客户另一条项目的组员才看得到客户、凭证挂的那条项目自己看不到的（客户负责人、看得到他名下东西的上级不算，照给）。
 *   照给：本人上传的（E-585）；①②④ 里市场对自己（市场管理含直属下级）创建的客户（E-745）；①②④ 里这条线索的审批人——正等我复核的、我复核或终判过的（E-647 凭证可抽查）；换了角色照给，
 *       被设成「只看某人」的只剩那个人范围里的线索（P-看-09）。
 *   ③ 没有例外（本人上传的除外）：客户或项目进了别业务线的公海，审批人判过的、E-745 那条也看不到。
 * 没挂项目的凭证（公海标无效传的）不看 ①④。
 * 入口：给看的凭证们 从头判起（附件地址、待复核的线索用）；看得到的凭证们 只往下收，能不能看这位客户由调用方先判；看不到客户的人走 审批人看得到的凭证们，只认上面「审批人」那一条，
 * 只放开凭证附件这一样，客户页、项目页、沟通附件各照各的判，不跟着放。
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 有规矩 } from "@/lib/house-rules";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers"; import { 项目在公海 } from "@/lib/project-core/pool-cond";
import { 读组织, 权限组织 } from "@/lib/biz-core/org";
import { 能看项目, 能管公海, 只看的人 } from "@/lib/biz-core/permissions";
import { 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 附件名公海码 } from "@/lib/biz-core/pool-attach-name";
import { 列无效凭证 } from "@/lib/biz-core/invalid-attach-gate";
import { 仅创建或市管 } from "@/lib/biz-core/market-built-scope";
import { 是市场创建全看客户, 被遮项目们 } from "@/lib/biz-core/market-view-db"; import { 等我复核的 } from "@/lib/biz-core/market-detail-db";
import { 公海按线开着 } from "@/lib/pool-by-line-switch";
import { 别线公海客户们, 别线公海项目只给名 } from "@/lib/biz-core/pool-line-view";

type 凭证行 = { customerId: string; projectId: string | null; createdById: string };

/** 我是这几条线索的审批人：正等我市场复核的，或我复核 / 终判过的。设了「只看某人」的，再去掉不在他范围里的（带限定的 prisma 查不到的） */
async function 我审的(我: string, projectIds: string[]): Promise<Set<string>> {
  if (!projectIds.length) return new Set();
  const [等, 痕] = await Promise.all([
    读组织().then((org) => 等我复核的(我, org, projectIds)),
    看全部(() => 分段查(projectIds, (段) => defaultClient.entLeadVerifyLog.findMany({ where: { projectId: { in: 段 }, userId: 我, step: { in: ["市场复核", "总管理终判"] } }, select: { projectId: true } }))),
  ]);
  const 审 = new Set([...等, ...痕.map((x) => x.projectId)]);
  if (!审.size || !只看的人(await 读组织(), 我)) return 审;
  return new Set((await 分段查([...审], (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).map((p) => p.id));
}

/** ④ 这几份里挂的项目我看不到、只因在同客户另一条项目的组里才看得到客户的（回凭证挂的项目 id）。公海里的客户谁都看得到，不算「只因组员」 */
async function 只因别的组员的(我: { id: string; role: string }, 们: 凭证行[]): Promise<Set<string>> {
  const 挂的 = 们.flatMap((c) => (c.projectId ? [{ 项目: c.projectId, 客户: c.customerId }] : []));
  if (!挂的.length) return new Set();
  const 看得到 = new Set((await 分段查([...new Set(挂的.map((x) => x.项目))], (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).map((p) => p.id));
  const 剩 = 挂的.filter((x) => !看得到.has(x.项目));
  if (!剩.length) return new Set();
  const 在组 = new Set((await 分段查([...new Set(剩.map((x) => x.客户))], (段) => defaultClient.projectMember.findMany({ where: { userId: 我.id, inviteStatus: "JOINED", project: { deletedAt: null, customerId: { in: 段 } } }, select: { project: { select: { customerId: true } } } }))).map((m) => m.project.customerId));
  if (!在组.size) return new Set();
  const [org, 客户们] = await Promise.all([
    读组织(),
    分段查([...在组], (段) => defaultClient.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, bizLine: true, pool: { select: { customerId: true } } } })),
  ]);
  // 去掉组员这条路还看不看得到：拿「客户负责人名下的一条项目」去问同一把尺（本人、实线虚线上级、条线、看全部都在里面）
  const 只因组员 = new Set(客户们.filter((c) => !c.pool && !能看项目(我, { ownerId: c.salesOwnerId ?? "", bizLine: c.bizLine }, org)).map((c) => c.id));
  return new Set(剩.filter((x) => 只因组员.has(x.客户)).map((x) => x.项目));
}

/**
 * 看不到客户、也不管公海的审批人（建线索的渠道运营、无主线索复核人）能看的凭证：挂在他正等着判 / 判过的那条线索上的（T-0876）。
 * 客户、项目进了回收站的不给；别业务线公海照 ③ 遮。只传已经挂上无效记录的
 */
export async function 审批人看得到的凭证们<T extends 凭证行>(我: { id: string; role: string }, 们: T[]): Promise<T[]> {
  const 审 = 有规矩("财务") ? await 我审的(我.id, [...new Set(们.flatMap((c) => (c.projectId ? [c.projectId] : [])))]) : new Set<string>();
  if (!审.size) return [];
  const 在 = new Set((await 分段查([...审], (段) => defaultClient.project.findMany({ where: { id: { in: 段 }, deletedAt: null, customer: { deletedAt: null } }, select: { id: true } }))).map((p) => p.id));
  return 看得到的凭证们(我, 们.filter((c) => c.projectId && 在.has(c.projectId)));
}

/**
 * 从头判起，这几份里给我看的：看得到这位客户的，或能管公海、且客户或挂的项目真在公海的（公海里的客户限定层可能看不到），过 看得到的凭证们；
 * 都够不着的走 审批人看得到的凭证们，只给已经挂上无效记录的。整批一起查，不逐条
 */
export async function 给看的凭证们<T extends 凭证行 & { usedAt: Date | null }>(我: { id: string; role: string }, 们: T[]): Promise<T[]> {
  if (!们.length) return [];
  const 看得到 = await 看得到的客户([...new Set(们.map((c) => c.customerId))]);
  const 剩 = 们.filter((c) => !看得到.has(c.customerId));
  let 客池 = new Set<string>(), 项池 = new Set<string>();
  if (剩.length && 能管公海(我, await 权限组织())) {
    [客池, 项池] = await Promise.all([
      在公海的客户们(剩.map((c) => c.customerId)),
      分段查([...new Set(剩.flatMap((c) => (c.projectId ? [c.projectId] : [])))], (段) => defaultClient.project.findMany({ where: { id: { in: 段 }, deletedAt: null, ...项目在公海 }, select: { id: true } })).then((x) => new Set(x.map((p) => p.id))),
    ]);
  }
  const 够得着 = (c: T) => 看得到.has(c.customerId) || 客池.has(c.customerId) || (!!c.projectId && 项池.has(c.projectId));
  const 给 = new Set([...(await 看得到的凭证们(我, 们.filter(够得着))), ...(await 审批人看得到的凭证们(我, 们.filter((c) => !够得着(c) && c.usedAt)))]);
  return 们.filter((c) => 给.has(c));
}

/**
 * 「待复核的线索」每条带上我看得到的凭证（审批人多半进不了客户页、项目页，只能在这里点开）：只给复核两步，没有凭证的不带这一格。
 * 只传已经判过归我拍板的；别放进 看全部 里调（看不看得到客户要按本人的范围判）
 */
export async function 待复核带凭证<T extends { projectId: string; 步: string }>(我: { id: string; role: string }, 行们: T[]): Promise<(T & { 无效凭证?: { attachmentId: string; name: string }[] })[]> {
  const ids = 行们.filter((r) => r.步 === "市场复核" || r.步 === "总管理终判").map((r) => r.projectId);
  if (!ids.length) return 行们;
  // 列无效凭证 只列已经挂上的，usedAt 随便给个有值的
  const 全 = (await 分段查(ids, (段) => 列无效凭证({ projectId: { in: 段 } }, defaultClient))).map((c) => ({ ...c, usedAt: c.createdAt }));
  const 给 = await 给看的凭证们(我, 全);
  if (!给.length) return 行们;
  const 池 = await 在公海的客户们(给.map((c) => c.customerId));
  const 按项目 = new Map<string, { attachmentId: string; name: string }[]>();
  for (const c of 给) for (const { attachmentId, name } of 附件名公海码([c], 池.has(c.customerId))) 按项目.set(c.projectId!, [...(按项目.get(c.projectId!) ?? []), { attachmentId, name }]);
  return 行们.map((r) => (按项目.has(r.projectId) ? { ...r, 无效凭证: 按项目.get(r.projectId) } : r));
}

/** 从这几份凭证里去掉该遮的；没有凭证不读库 */
export async function 看得到的凭证们<T extends 凭证行>(我: { id: string; role: string }, 们: T[]): Promise<T[]> {
  const 别人传的 = 们.filter((c) => c.createdById !== 我.id);
  if (!有规矩("财务") || !别人传的.length) return 们;
  const 客户们 = [...new Set(别人传的.map((c) => c.customerId))];
  const 项目们 = [...new Set(别人传的.flatMap((c) => (c.projectId ? [c.projectId] : [])))];
  const 按线 = await 公海按线开着();
  const [遮项目, 仅本人, 别组, 别线项目, 别线客户] = await Promise.all([
    被遮项目们(我, 项目们),
    仅创建或市管(defaultClient, 客户们),
    只因别的组员的(我, 别人传的),
    按线 ? 别线公海项目只给名(我.id, 项目们) : new Set<string>(),
    按线 ? 别线公海客户们(我, 客户们) : new Set<string>(),
  ]);
  const 遮了 = (c: 凭证行) => (!!c.projectId && (遮项目.has(c.projectId) || 别组.has(c.projectId))) || 仅本人.has(c.customerId);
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
