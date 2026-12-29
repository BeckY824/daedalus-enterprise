/**
 * 推进必填里的「底价」（T-0610，Even E-1435「底价需要在方案环节就有」、E-1436 完成「方案敲定」时列进必填、E-1513 第 2 条本人填）。
 * 判定只放这一处：读必填数据（改节点、自动推、看板预检、项目页还差、试算都用它）调 读底价格；谁能填、找谁填的话调 底价谁填。
 * 这里回给页面的只有「填没填、谁能填」，不带底价的数：看不到底价的人不能从补填框看到。
 */
import { 平台单提示 } from "./finance-board/required-slots";
import { 没设财务, 没设财务话 } from "./finance-board/price-rules";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import type { 组织 } from "@/lib/enterprise/org";
import { 不催底价, 能填底价, 本人填底价, 不能写底价话, 底价对我隐藏, 事务里负责人的口径 } from "./commission-db";
import { 有效底价, type 结算口径 } from "./commission";
import { 底价名 } from "./settle-names";
import { 能填结算 } from "@/lib/enterprise/permissions";
import { 结算开着 } from "./settle-switch";
import { 节点必填, 节点推进管, 必填叫法, 所属联系人缺联系方式, 缺联系方式前半, 缺联系方式后半, type 必填数据, type 必填项 } from "./required";
import { 字典of, 节点序号 } from "./nodes";
import type { 组织规则 } from "./org-rules";
import { 有效线索节点 } from "./stage-gates";

type 谁 = { id: string; role?: string | null; name?: string };
type 项目 = { ownerId: string; pooledAt?: Date | null; phase: string };

/** 这个节点（或算有效沟通要看的线索验证节点）配没配底价；没配一句库都不多查 */
export const 要读底价 = (规则: 组织规则 | undefined, node: string): boolean => !!规则 && [node, 有效线索节点].some((n) => 节点必填(规则, n).includes("底价"));

/**
 * 底价填没填、这个项目要不要底价。
 *   - 大于 0 才算填了（E-1540 第 4 条），空和旧的 0 都是没填；提成已经固定的不再要（那时底价改不了）
 *   - 不要底价：提成已线下结清（不在系统计提）、负责人此刻按结算金额、或没用到底价的自定义公式提成（T-0699；用到底价的公式照要；「每人选结算口径」没开 = 都按底价）
 */
export async function 读底价格(tx: Prisma.TransactionClient, projectId: string): Promise<{ 填了: boolean; 不要: boolean }> {
  // 只判填没填、不回给页面：绕开可见范围读（同 读必填数据 读客户）
  const p = await 看全部(() => tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true, commissionOfflineSettledAt: true, entCommission: { select: { basePrice: true, fixedAt: true } } } }));
  if (!p) return { 填了: false, 不要: false };
  const 填了 = 有效底价(p.entCommission?.basePrice) != null || !!p.entCommission?.fixedAt;
  return { 填了, 不要: !填了 && (!!p.commissionOfflineSettledAt || (await 事务里负责人的口径(tx, p.ownerId)).底价视同 !== "底价") };
}

/** 差底价时：这个人能不能当场填，下一步该怎么办（补填框、被拦的那句话共用）。权限和 存项目底价 同一个判断（不能写底价话）；负责人口径 = 负责人此刻的结算口径 */
export function 底价谁填(me: 谁, p: 项目, org: 组织 | null, 负责人名: string | null | undefined, 负责人口径: 结算口径): { 能填: boolean; 话: string } {
  const 我 = { id: me.id, role: me.role ?? "" };
  const 订单 = 结算开着() && p.phase === "订单";
  const 拒 = 不能写底价话(我, p, org, 负责人口径);
  if (订单 ? 本人填底价(我, p, org, 负责人口径) : !拒) return { 能填: true, 话: `在「完成节点」的框里直接填，或在「提成」卡的${底价名(结算开着(), 订单)}里填` };
  // 负责人自己也填不了（市场管理当负责人、只看某人等，能编辑项目 不放行）：现有规则里没有别人能填，不叫人去找他（他本人看就成了找自己）
  const 名 = 负责人名 ? `「${负责人名}」` : "";
  // 订单阶段没填时财务（和系统管理员）可以在结算卡补（E-1540 第 5 条）；补填框不给他们，只说去哪补
  const 财务看 = 订单 && 能填结算(我, org);
  if (org && !p.pooledAt && !能填底价({ id: p.ownerId, role: "" }, p, org)) return { 能填: false, 话: `项目负责人${名}没有填底价的权限，请${财务看 ? "在「结算」里补" : 订单 ? "找财务在「结算」里补" : "找系统管理员处理"}` };
  // 按结算金额提成的负责人本人：不用填，不叫他去找自己
  if (拒 && me.id === p.ownerId) return { 能填: false, 话: 拒 };
  return { 能填: false, 话: `底价由项目负责人${名}填，请先找 TA 填好${财务看 ? "；TA 没填时你可以在「结算」里补" : 订单 ? "；TA 没填时财务可以在「结算」里补" : ""}` };
}

/** 改节点 被「还差底价」拦下时接在后面的那句（看板、完成节点、首页 AI 都回这句） */
export async function 底价没填话(tx: Pick<Prisma.TransactionClient, "user" | "setting">, me: 谁, p: 项目, org: 组织 | null): Promise<string> {
  const 负责人 = p.ownerId ? await tx.user.findUnique({ where: { id: p.ownerId }, select: { name: true } }) : null;
  return 底价谁填(me, p, org, 负责人?.name, (await 事务里负责人的口径(tx, p.ownerId)).底价视同).话;
}

/** 缺节点必填被拦的那整句：改节点（真推）和 看板推进预检（弹确认框之前）共用，两处一字不差（T-0755） */
export async function 缺必填话(tx: Pick<Prisma.TransactionClient, "user" | "setting">, me: 谁, p: 项目, org: 组织 | null, 节点: string, 差: readonly 必填项[], 数据: 必填数据): Promise<string> {
  // 差项里有所属联系人、且是挂着的联系人没联系方式：追加白话原因（别的差项、联系人没选时原话不变）
  const 因 = 差.includes("主联系人") && 所属联系人缺联系方式(数据) ? `${缺联系方式前半}，${缺联系方式后半}` : null;
  const 底因 = 差.includes("底价") ? await 底价没填话(tx, me, p, org) : null;
  const 价因 = 差.includes("建议成交价") ? (没设财务(org) ? 没设财务话 : 数据.需求类型们?.length ? "等财务填参考底价" : "先选需求类型；选的是标品就不用等财务") : null;
  return `「${节点}」还差必填：${[差.map(必填叫法).join("、"), 因, 底因, 价因, 平台单提示(差, 数据.财务)].filter(Boolean).join("；")}；补齐再推`;
}

/**
 * 项目页头部「没填底价」标记的商机那一半（Even E-1436「已过方案敲定、没底价的，项目页会提示补填」；订单那一半是 commission-db.ts 读底价提示）：
 * 商机阶段、没结局、不在公海、已经过了配「底价」的节点，底价没填又要填。只回能不能填，不带数。
 * 不催底价（待判定等，T-0750）的不标；只是不标，必填拦截仍看 读底价格。
 * 没配底价、节点推进不管这个项目：直接回，不查库
 */
export async function 商机漏底价(
  规则: 组织规则, me: 谁, p: 项目 & { id: string; node: string; result?: string | null; createdAt: Date; commissionOfflineSettledAt?: Date | null; commissionOfflinePendingAt?: Date | null }, org: 组织 | null, db: Prisma.TransactionClient,
): Promise<{ 能填: boolean } | null> {
  if (p.phase !== "商机" || p.result || p.pooledAt || 不催底价(p) || !节点推进管(规则, p)) return null;
  const 字典 = 字典of(true), 在 = 节点序号(p, 字典);
  const 过了 = (["线索", "商机"] as const).some((phase) => 字典.节点们[phase].some((node) => 节点必填(规则, node).includes("底价") && 节点序号({ phase, node }, 字典) < 在));
  if (!过了) return null;
  // 底价对他藏的人不标（和订单那一半同一个判断，T-0696）
  if (await 底价对我隐藏({ id: me.id, role: me.role ?? "" }, p.ownerId, org, db)) return null;
  const 底 = await 读底价格(db, p.id);
  return 底.填了 || 底.不要 ? null : { 能填: 能填底价({ id: me.id, role: me.role ?? "" }, p, org) };
}
