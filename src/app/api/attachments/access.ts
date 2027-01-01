import { prisma, defaultClient } from "@/lib/prisma";
import { 同事的客户, 只读话, 虚线只读线索, 改得了线索, 看全部 } from "@/lib/team-scope";
import { 仅创建或市管 } from "@/lib/biz-core/market-built-scope";
import { 给看的凭证们 } from "@/lib/enterprise/invalid-proof-view";
import { 有规矩 } from "@/lib/house-rules";
import { 别线公海只读, 别线公海项目只给名 } from "@/lib/enterprise/pool-line-view";
import { 沟通给看档 } from "@/lib/enterprise/pool-line-scope"; import { 冷却收起的沟通, 冷却内容不显示 } from "@/lib/enterprise/cooldown-talk-hide";
import { 公海按线开着 } from "@/lib/enterprise/pool-by-line-switch";
import { 别线自己的项目 } from "@/lib/enterprise/pool-line-own-project";
import { 附件个数, 项目分类附件数 } from "@/lib/attachments";
import { getCurrentUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 附件口 } from "@/packs/attachment-steps";
import { 能管项目 } from "@/lib/biz-core/project-can"; import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 露客户 } from "@/lib/project-core/db";
import { 能看合同 } from "@/lib/project/contracts-db";
import { 页面看得到的客户 } from "@/lib/project/visible-customers";
import { 权限组织 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 原负责人挡着 } from "@/lib/biz-core/pool-owner";
import type { 归属 } from "@/lib/attachment-rules";
import { 能改这条沟通 } from "@/lib/enterprise/follow-perm";
import { 沟通附件删权of } from "@/lib/enterprise/follow-attach-del";
import { 能删除, 能改客户, 没设业务角色, 只读角色, 只读话of, 只看的人, 只看某人话, 只看换话 } from "@/lib/biz-core/permissions";
import { 只有总管理能删话 } from "@/lib/enterprise/soft-delete";
import { 公海事项锁话 } from "@/lib/enterprise/colleague-item";
import { 能往项目记沟通, 核售后回访, 核沟通项目 } from "@/lib/biz-core/follow-needs-project";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 是交付 } from "@/lib/project-core/stage-dict";
import { 被遮项目们, 是市场创建全看客户, 是导入旧跟进们 } from "@/lib/enterprise/market-view-db";

/** 删附件时带上：上传人和入库时刻（沟通附件限时删用） */
type 删的附件 = { userId: string | null; createdAt: Date };

/** 只本人传的（用户 id）= 别线公海上我写的沟通，或看不到客户、只负责项目时我写的沟通（T-0806）：这条上的附件只给我自己传的 */
type 认下 = { 叫法: string; 删依据?: string; 只本人传的?: string; 批次id?: string } | { 错: string; 状态: number };
const 别线话 = "这位客户不存在或当前账号无权查看，请刷新确认";
/** 别线公海客户（公海按业务线开着，pool-line-view.ts）：附件和别的内容一样不给 */
async function 别线只读(客户: string, 我?: { id: string; role?: string | null } | null): Promise<boolean> {
  // 先判开关再取当前用户：关着时不多一次查询（与改前一致）
  if (!(await 公海按线开着())) return false;
  const u = 我 ?? (await getCurrentUser());
  return !!u && (await 别线公海只读(u, 客户));
}

/**
 * ?opportunityId= / ?leadId= / ?contactId= / ?projectId= / ?followUpId= / ?settleId= / ?settleReceiptId=（平台结算批次、到账凭证，T-1056），多选一（沟通记录的截图、录音 10-31 F-跟进-07）。
 * 线索、联系人、项目只有企业版认（联系人附件 2026-10-28，项目附件 P11 10-29）：不是企业版只认商机，别的当参数不对。?orderId= 随订单表 2026-10-29 删了，当参数不对
 */
export function 读归属(q: URLSearchParams): 归属 | null {
  const 好 = (s: string | null): s is string => !!s && /^[\w-]{1,64}$/.test(s);
  const 键们 = (有规矩("权限") ? (["opportunityId", "leadId", "contactId", "projectId", "followUpId", "settleId", "settleReceiptId"] as const) : (["opportunityId"] as const));
  const 给了 = (["opportunityId", "orderId", "leadId", "contactId", "projectId", "followUpId", "settleId", "settleReceiptId"] as const).filter((k) => q.get(k) !== null);
  if (给了.length !== 1 || !(键们 as readonly string[]).includes(给了[0])) return null;
  const k = 给了[0];
  const v = q.get(k);
  return 好(v) ? ({ [k]: v } as 归属) : null;
}

/**
 * 附件跟着它挂的商机 / 线索 / 联系人走权限：用加了限定的 prisma 去取那一条——看不到的那条，它的附件也看不到。
 * 要改（传、删）时再挡只读的客户（团队互看时同事的、企业版虚线下属的）。线索没转客户时，改得了线索才改得了附件（和改线索一个口径）。
 * 项目（企业版、项目模式开着）不走客户那条：看 = 看得到项目且露客户（公海里同事客户的项目，客户信息都不给，附件也不给）；
 * 改 = 能管项目（负责人、老板、主管），和编辑项目一个口径。
 * 沟通记录（企业版、项目模式开着，只认挂在项目上的沟通）：看 = 看得到那个项目；传 = 能改这条沟通的（身为负责人的管理）或记这条的本人（还能在这个在推项目上记沟通，含已进组的组员）；
 * 删 = 上传人本人 30 分钟内、系统管理员（P-删-11，11-28 E-490 第 6 条；原来跟沟通一个口径、身为负责人的管理也能删，现在不行）。
 * 返回给日志用的一句「商机「xx」」，不行就回一句人话
 */
export async function 认父记录(挂在: 归属, 要改: boolean | "删", 附件?: 删的附件): Promise<认下> {
  let 客户: string | null;
  let 叫法: string;
  /** 挂的线索（挂的是联系人时 undefined）：没挂客户的线索按能不能改它判附件 */
  let 线索: string | undefined;
  // 平台结算批次和到账凭证（T-1056）：只有财务和系统管理员
  if ("settleId" in 挂在 || "settleReceiptId" in 挂在) return 附件口.认批次附件(挂在, 要改);
  if ("followUpId" in 挂在) return 认沟通(挂在.followUpId, 要改, 附件);
  if ("projectId" in 挂在) return 认项目(挂在.projectId, !!要改, true);
  // 企业版只用项目：商机表由启动清理（lib/enterprise/legacy-cleanup.ts）清空、写入口全挡，挂商机的一律当不在，不再查库
  if ("opportunityId" in 挂在) return { 错: "这个商机已经不在了，刷新看看", 状态: 404 };
  if ("leadId" in 挂在) {
    if (!有规矩("权限")) return { 错: "此版本未开放线索附件", 状态: 404 };
    const l = await prisma.lead.findFirst({ where: { id: 挂在.leadId }, select: { name: true, customerId: true, ownerId: true } });
    if (!l) return { 错: "这条线索已经不在了，刷新看看", 状态: 404 };
    // 虚线下属没转客户的线索：看得到、改不了（改线索走写的范围），附件也只给看
    if (要改 && await 虚线只读线索(defaultClient, l)) return { 错: await 只读话(defaultClient), 状态: 403 };
    客户 = l.customerId;
    线索 = 挂在.leadId;
    叫法 = `线索「${l.name}」`;
  } else {
    if (!有规矩("权限")) return { 错: "此版本未开放联系人附件", 状态: 404 };
    const c = await prisma.contact.findFirst({ where: { id: 挂在.contactId }, select: { name: true, customerId: true } });
    if (!c) return { 错: "这位联系人已经不在了，刷新看看", 状态: 404 };
    客户 = c.customerId;
    叫法 = `联系人「${c.name}」`;
  }
  // 别线公海客户（公海按业务线开着）：只给名，联系人附件也不给
  if (客户 && await 别线只读(客户)) return { 错: 别线话, 状态: 404 };
  // 同事的客户（只读范围）先挡，话说「只能看」；再按企业版负责人挡
  if (要改 && 客户 && await 同事的客户(defaultClient, 客户)) return { 错: await 只读话(defaultClient), 状态: 403 };
  if (要改 && 有规矩("权限")) {
    const 挡 = await 企业版改附件挡(要改, 客户, 线索);
    if (挡) return { 错: 挡, 状态: 403 };
  }
  return { 叫法 };
}

/**
 * 企业版商机 / 线索 / 联系人附件（11-02）：没业务角色不能动；传跟着改客户走（负责人，公海里先领）。
 * 删和传同一个口径（P-删-04「能编辑这一行的人才能删附件」，11-23 改）：能传就能删；原来删按「能删除」判（客户负责人本人或系统管理员），
 * 能改客户的其他人（比如身为负责人的管理）传得上删不掉。系统管理员照旧能删公海里客户的附件（#403 审查）。
 * 线索没挂客户（客户 = null）：按能不能改这条线索判，和改线索同一道（team-scope 改得了线索）——负责人、系统管理员、
 * 按范围改得了的（市场管理改没分的、市场圈里的人负责的，管理改下属的）能传能删；只读角色、设了「只看某人」的、虚线上级、
 * 范围外的都不行（原来没客户直接放行，看得到的人都能传能删，11-23 审查）
 */
async function 企业版改附件挡(要改: true | "删", 客户: string | null, 线索?: string): Promise<string | null> {
  const 我 = await getCurrentUser();
  if (!我) return "请先登录";
  const org = await 权限组织();
  if (!org || 没设业务角色(org, 我.id)) return "你还没有业务角色，不能改数据，请找总管理设置";
  const c = 客户 ? await defaultClient.customer.findUnique({ where: { id: 客户 }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } }) : null;
  if (要改 === "删" && 能删除(我, org, c && !c.pool ? c.salesOwnerId : null)) return null;
  if (!c) return 没挂客户的线索挡(我, org, 要改, 线索);
  if (c.pool) return 要改 === "删" ? 只有总管理能删话 : 公海事项锁话;
  return 能改客户(我, { salesOwnerId: c.salesOwnerId, 在公海: false }, org) ? null : 只看换话(org, 我.id, 要改 === "删" ? "只有负责人能删附件" : "只有负责人能改附件");
}

/** 没挂客户的线索上的附件能不能传、删：改得了这条线索才行（同上 企业版改附件挡）。只读角色、只看某人先给各自那句话 */
async function 没挂客户的线索挡(我: { id: string; role?: string | null }, org: 组织, 要改: true | "删", 线索: string | undefined): Promise<string | null> {
  if (只读角色(我, org)) return 只读话of(我, org);
  if (只看的人(org, 我.id)) return 只看某人话;
  if (线索 && await 改得了线索(defaultClient, 线索)) return null;
  return 要改 === "删" ? "改不了这条线索，附件也不能删" : "改不了这条线索，附件也不能传";
}

/** 项目附件的权限：带限定的 prisma 取项目（看不到的项目当不在），再按 露客户 / 能管项目 挡 */
async function 认项目(projectId: string, 要改: boolean, 查被遮 = false): Promise<{ 叫法: string; 只本人传的?: string } | { 错: string; 状态: number }> {
  const 底 = await 认项目看(projectId);
  if ("错" in 底) return 底;
  const { 我, p } = 底;
  if (查被遮 && (await 项目附件被遮(我, p.id))) return 被遮话;
  if (要改 && !能管项目(我, p, await 权限组织())) return { 错: p.pooledAt ? "这个项目在公海里，先领取再改" : 有规矩("权限") ? 只看换话(await 权限组织(), 我.id, "只有项目负责人能改") : "只有项目负责人、老板或主管能改", 状态: 403 };
  return { 叫法: `项目「${p.name}」`, ...(底.只本人传的 ? { 只本人传的: 底.只本人传的 } : {}) };
}
/** 认项目 的「看」那半：看得到就给我和项目（要改 再在上面判 能管项目）。项目附件入口 看、改一起问，只走一遍这半（11-12 客户详情速度） */
/** 可见：接口里现读（看得到的客户）；只有页面渲染（项目附件入口）传请求内缓存的 页面看得到的客户 */
async function 认项目看(projectId: string, 可见: (ids: string[]) => Promise<Set<string>> = 看得到的客户): Promise<{ 错: string; 状态: number } | { 我: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>; p: { id: string; name: string; customerId: string; ownerId: string; pooledAt: Date | null }; /** 客户在别线公海、我是项目负责人（T-0759 乙）：只认我自己传的 */ 只本人传的?: string }> {
  if (!有规矩("权限") || (await getBusiness()).projectMode !== true) return { 错: "此版本未开放项目附件", 状态: 404 };
  const 我 = await getCurrentUser();
  if (!我) return { 错: "请先登录", 状态: 401 };
  const p = await prisma.project.findFirst({ where: { id: projectId }, select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true } });
  // 公海里我是历史负责人的项目：当不在（C-01，lib/project/pool-owner.ts）
  if (!p || (await 原负责人挡着(prisma, 我, p))) return { 错: "这个项目已经不在了，刷新看看", 状态: 404 };
  if (await 别线自己的项目(我, p)) return { 我, p, 只本人传的: 我.id };
  if (!露客户(我, p, await 可见([p.customerId]))) return { 错: "这个项目在公海里，先领取再看附件", 状态: 403 };
  if (await 别线只读(p.customerId, 我)) return { 错: 别线话, 状态: 404 };
  // 客户看得到、项目自己在别线公海（T-0766）：项目只给名，附件不给；沟通附件在 认沟通 里先判过，自己记的照给
  if (p.pooledAt && (await 别线公海项目只给名(我.id, [p.id])).has(p.id)) return { 错: "这个项目在别业务线的公海里，附件不显示", 状态: 404 };
  return { 我, p };
}

const 被遮话 = { 错: "这个项目已经不在了，刷新看看", 状态: 404 };
/** 和项目详情同一判定（被遮项目们：进不了详情的、隔级建的只看项目本身的，E-1292 / E-1293）：项目附件（合同、方案、验收报告等）不给取。
 * 只放在「按 projectId 取附件」和「项目附件入口」两处；沟通附件也走 认项目看，不能放在里面（误伤自己记的沟通截图，E-585） */
async function 项目附件被遮(我: { id: string; role?: string | null }, projectId: string): Promise<boolean> {
  return (await 被遮项目们(我, [projectId])).has(projectId);
}

/** E-745：有市场角色的人对自己（市场管理含直属下级）创建的客户，只读看非导入沟通的附件（包含挂在看不到的项目上的） */
async function 市场创建全看沟通附件(我: { id: string; role?: string | null }, followUpId: string): Promise<{ 叫法: string } | null> {
  const 记 = await 看全部(() => prisma.followUp.findFirst({
    where: { id: followUpId },
    select: { customerId: true, projectNode: { select: { project: { select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true, deletedAt: true } } } } },
  }));
  const p = 记?.projectNode?.project;
  if (!记 || !p || p.deletedAt) return null;
  if (!(await prisma.customer.findFirst({ where: { id: 记.customerId }, select: { id: true } }))) return null;
  if (!(await 是市场创建全看客户(我.id, 记.customerId))) return null;
  if ((await 是导入旧跟进们([followUpId])).has(followUpId)) return null;
  if (p.pooledAt) {
    if (await 原负责人挡着(prisma, 我, p)) return null;
    if (!露客户(我, p, await 看得到的客户([p.customerId]))) return null;
  }
  return { 叫法: `项目「${p.name}」的沟通记录` };
}

/**
 * 沟通记录的截图、录音（F-跟进-07）：沟通记录要挂在一个项目上，先按项目认「看」，再看能不能传、能不能删。
 * 传：能改这条沟通（身为负责人的管理，11-09），或这条是自己记的且自己还能在这个项目上记沟通；删：系统管理员或身为负责人的管理。
 * 企业版组员（F-054 对齐，11-25）：已进组（JOINED）的组员能在在推项目上记沟通（能往项目记沟通），给自己记的那条传截图 / 录音也放行；
 * 别人记的、项目结束了、退了组的照旧不行；删不跟着放宽（M-权限-09）
 */
async function 认沟通(followUpId: string, 要改: boolean | "删", 附件?: 删的附件): Promise<认下> {
  if (!有规矩("权限") || (await getBusiness()).projectMode !== true) return { 错: "此版本未开放沟通记录附件", 状态: 404 };
  const 我 = await getCurrentUser();
  if (!我) return { 错: "请先登录", 状态: 401 };
  const f = await prisma.followUp.findFirst({ where: { id: followUpId }, select: { id: true, ownerId: true, customerId: true, afterSale: true } });
  if (!f) {
    const 我记的 = await 看全部(() => prisma.followUp.findFirst({ where: { id: followUpId, ownerId: 我.id }, select: { id: true, ownerId: true, customerId: true } }));
    if (我记的 && (await 冷却收起的沟通(我, [我记的])).size) return { 错: 冷却内容不显示, 状态: 404 }; // 同下面，客户不在他可见范围里的（T-0804）
    // 创建人只读（E-613，同市场 P-看-20 按记录人判）：只因创建人身份看得到的客户，本人记的那条的截图、录音本人能看（限定层不放开沟通表，按 id 取全再核）；
    // 只放「看」：传、删、别人记的、没挂项目的一概照旧不行；挂在回收站项目 / 项目公海里的也不给（同负责人那边 认项目 404）
    if (!要改) {
      const 本人的 = await 看全部(() => prisma.followUp.findFirst({ where: { id: followUpId, ownerId: 我.id, projectNode: { is: { project: { is: { deletedAt: null, pooledAt: null } } } } }, select: { customerId: true, projectNode: { select: { projectId: true } } } }));
      if (本人的?.projectNode && (await 仅创建或市管(defaultClient, [本人的.customerId])).size) return { 叫法: "这条沟通记录" };
      const 全看 = await 市场创建全看沟通附件(我, followUpId);
      if (全看) return 全看;
    }
    return (await 认自己项目上的沟通(我, followUpId, 要改, 附件)) ?? { 错: "这条沟通记录已经不在了，刷新看看", 状态: 404 };
  }
  // 客户或项目在别线公海（T-0766）：记录人、上传人都得是本人（上传人由取附件的两处按 只本人传的 滤）。
  // 看：放；传、删：只在自己负责、没进公海的项目上放（T-0759 乙，删仍照 P-删-11 本人 30 分钟内），别的照旧不行
  const 给看 = (await 沟通给看档(我, [f])).get(f.id);
  if (给看?.档 === "收起·回避") return { 错: 冷却内容不显示, 状态: 404 }; // 本人回避期内正文收起的，图和录音一样不给（T-0804）
  if (给看?.别线) {
    // 别人传的，删也回 404（不回「超时了」那句，免得试出来有这个附件）
    if (给看.档 !== "本人正文" || (附件 && 附件.userId !== 我.id) || (要改 && !(await 别线能动沟通附件(我, f.id)))) return { 错: 别线话, 状态: 404 };
    const 权 = 要改 === "删" ? 沟通附件删权of(我, await 权限组织(), 附件 ?? { userId: null, createdAt: new Date(0) }) : null;
    if (权 && !权.可删) return { 错: 权.话, 状态: 403 };
    return { 叫法: "这条沟通记录", 只本人传的: 我.id, ...(权?.可删 ? { 删依据: 权.依据 } : {}) };
  }
  // 挂哪个项目这一格跟着项目可见范围滤：本人记的售后回访（客户负责人记在看不到的交付结清项目上的）按 id 取全，下面那一道再核
  const 本人售后 = 要改 !== "删" && f.afterSale && f.ownerId === 我.id;
  const 取挂 = () => prisma.followUpProject.findFirst({ where: { followUpId: f.id }, select: { projectId: true } });
  const 挂 = (await 取挂()) ?? (本人售后 ? await 看全部(取挂) : null);
  if (!挂) {
    if (!要改) {
      const 全看 = await 市场创建全看沟通附件(我, followUpId);
      if (全看) return 全看;
    }
    return { 错: "这条沟通记录没挂在项目上，不能传附件", 状态: 404 };
  }
  // 市场视角 / 部门市场看已分出去的项目上的沟通（尺 = 项目详情进不去，P-看-20）：别人记的截图、录音、附件一概不给（看、下载、直接按网址取、传、删都挡），先判这一道；
  // 记录人 = 我的不挡（E-585，本人记的本人能看、能看自己传的截图；传、删仍照下面原来的判）
  if (f.ownerId !== 我.id && (await 被遮项目们(我, [挂.projectId])).has(挂.projectId)) {
    if (!要改) {
      const 全看 = await 市场创建全看沟通附件(我, followUpId);
      if (全看) return 全看;
    }
    return { 错: "这条沟通记录已经不在了，刷新看看", 状态: 404 };
  }
  /*
    售后回访（11-25，E-283）：自己记的售后回访传截图 / 录音，照记售后回访同一道（核售后回访：客户不在公海、项目负责人 / 已进组组员 / 客户负责人）。
    项目已交付结清（下面组员那条会说「已经结束了」），客户负责人也不一定看得到别人负责的项目（企业版项目不跟客户走），所以先走这一道、按 id 取全；
    核不过的照下面原来的判。看（列、看大图、下载）同一道：客户页沟通记录收了「本人记的售后回访」那一段（customer-follow-feed.ts 本人售后项目），
    客户负责人在那里传的截图要点得开；删不跟着放宽
  */
  if (本人售后) {
    const 项 = await 看全部(() => prisma.project.findUnique({ where: { id: 挂.projectId }, select: { customerId: true, ownerId: true, result: true, members: { where: { userId: 我.id }, select: { inviteStatus: true } } } }));
    if (项 && 是交付(项.result) && !(await 核售后回访(我, 项, true))) return { 叫法: "这条售后回访" };
  }
  const 看 = await 认项目(挂.projectId, false);
  if ("错" in 看) {
    if (!要改) {
      const 全看 = await 市场创建全看沟通附件(我, followUpId);
      if (全看) return 全看;
    }
    return 看;
  }
  // 沟通记在我看得到的客户名下，挂的却是客户在别线公海的自己项目（老数据）：同上面别线那一道，只认本人记、本人传的，下面每个返回都带上标记
  if (看.只本人传的 && (f.ownerId !== 我.id || (附件 && 附件.userId !== 我.id))) return { 错: 别线话, 状态: 404 };
  const 下 = { 叫法: `${看.叫法}的沟通记录`, ...(看.只本人传的 ? { 只本人传的: 看.只本人传的 } : {}) };
  if (!要改) return 下;
  if (要改 === "删") {
    // P-删-11：上传人本人 30 分钟内、系统管理员；超时、别人（含负责人、身为负责人的管理）都不行。没带附件（拿不到上传人）只剩系统管理员
    const 权 = 沟通附件删权of(我, await 权限组织(), 附件 ?? { userId: null, createdAt: new Date(0) });
    return 权.可删 ? { ...下, 删依据: 权.依据 } : { 错: 权.话, 状态: 403 };
  }
  if (await 能改这条沟通(我, { customerId: f.customerId, id: f.id })) return 下;
  if (f.ownerId !== 我.id) return { 错: "只有负责人或记这条沟通的人能传附件", 状态: 403 };
  const p = await prisma.project.findFirst({ where: { id: 挂.projectId }, select: { id: true, ownerId: true, pooledAt: true, awaitAssignAt: true, result: true } });
  if (!p || p.pooledAt) return { 错: "这个项目在公海里，先领取再传", 状态: 403 };
  const org = await 权限组织();
  if (!能管项目(我, p, org)) {
    const 组员 = await defaultClient.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: 我.id } }, select: { inviteStatus: true } });
    if (有规矩("权限")) {
      // 企业版组员：照记沟通同一道（能往项目记沟通，公海 / 只读角色 / 没业务角色都不行），项目还在推才传
      if (组员?.inviteStatus !== "JOINED") return { 错: "只有项目负责人和项目组成员能传附件", 状态: 403 };
      if (p.result) return { 错: "这个项目已经结束了，传不了附件", 状态: 403 };
      if (!能往项目记沟通(我, p, org, 组员.inviteStatus)) return { 错: "你现在不能在这个项目上记沟通，也传不了附件", 状态: 403 };
    } else if (组员?.inviteStatus !== "JOINED") return { 错: "你已经不在这个项目组里了，传不了附件", 状态: 403 };
  }
  return 下;
}

/**
 * 只负责项目、看不到客户的人（T-0806）：沟通表跟客户限定，自己刚记的这条读不到，所以按 id 取全再核。
 * 只认：我记的、挂的项目我负责、没进公海、都没删，项目本身照 认项目 看得到（回避期、别线公海照旧挡）。
 * 传 = 核沟通项目（和记沟通同一份：结束了、只读、没业务角色都不行；售后回访照售后那道）；看、删只认自己传的，删另照 P-删-11。
 * 别的一律回 null（当不在），不说原因，免得试出来有这条
 */
async function 认自己项目上的沟通(我: { id: string; role: string }, followUpId: string, 要改: boolean | "删", 附件?: 删的附件): Promise<认下 | null> {
  if (附件 && 附件.userId !== 我.id) return null;
  const f = await 看全部(() => prisma.followUp.findFirst({
    where: { id: followUpId, ownerId: 我.id, deletedAt: null, projectNode: { is: { project: { is: { ownerId: 我.id, ...项目不在公海, deletedAt: null } } } } },
    select: { customerId: true, afterSale: true, projectNode: { select: { projectId: true } } },
  }));
  if (!f?.projectNode) return null;
  const { projectId } = f.projectNode;
  const 看 = await 认项目(projectId, false);
  if ("错" in 看) return null;
  const 下 = { 叫法: `${看.叫法}的沟通记录`, 只本人传的: 我.id };
  if (!要改) return 下;
  if (要改 === "删") {
    const 权 = 沟通附件删权of(我, await 权限组织(), 附件 ?? { userId: null, createdAt: new Date(0) });
    return 权.可删 ? { ...下, 删依据: 权.依据 } : { 错: 权.话, 状态: 403 };
  }
  const 挡 = await 核沟通项目(我, f.customerId, projectId, f.afterSale);
  return 挡 ? { 错: 挡, 状态: 403 } : 下;
}

/** 别线公海客户上我写的沟通，能不能传 / 删附件：挂的项目是我负责、没进公海、我还改得了 */
async function 别线能动沟通附件(我: { id: string; role: string }, followUpId: string): Promise<boolean> {
  const 挂 = await prisma.followUpProject.findFirst({ where: { followUpId }, select: { project: { select: { id: true, customerId: true, ownerId: true, pooledAt: true } } } });
  return !!挂?.project && 能管项目(我, 挂.project, await 权限组织()) && (await 别线自己的项目(我, 挂.project));
}

/** 改合同的签好件（带 contractChangeId）上有合同金额：看得到项目还不够，要过 能看合同。true = 我看不了。不看财务板块开关：传过的件关了也在 */
export async function 签好件看不了(projectId: string): Promise<boolean> {
  const [我, org, p] = await Promise.all([getCurrentUser(), 权限组织(), prisma.project.findFirst({ where: { id: projectId }, select: { ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } })]);
  return !我 || !p || !能看合同(我, org, { ...p, 已加入: p.members.map((m) => m.userId) });
}

/**
 * 一个附件按哪条父记录认权限：联系人优先（线索转过客户的两列都有），认不过再按线索认——
 * 联系人被删了、线索还在，线索页上照样能看能删
 */
export async function 认附件父记录(
  a: { opportunityId: string | null; leadId: string | null; contactId: string | null; projectId: string | null; followUpId?: string | null; userId?: string | null; createdAt?: Date; priceLogId?: string | null; contractChangeId?: string | null; settleId?: string | null; settleReceiptId?: string | null },
  要改: boolean | "删",
): Promise<认下> {
  // 到账凭证两列都有，按到账认（已确认的不能删、留痕写明是凭证）
  if (a.settleId) return 附件口.认批次附件(a.settleReceiptId ? { settleReceiptId: a.settleReceiptId } : { settleId: a.settleId }, 要改);
  // 改价的同意截图（T-1056）：只有项目负责人、财务、系统管理员。看按这一条定（财务名单里的人未必打得开项目）；传过了这道还照项目附件的老规矩；删一律不让
  if (a.priceLogId && a.projectId) {
    const 我 = await getCurrentUser();
    if (!我) return { 错: "请先登录", 状态: 401 };
    const 在 = await 看全部(() => prisma.project.findFirst({ where: { id: a.projectId!, deletedAt: null }, select: { id: true } }));
    if (!在 || !(await 附件口.能看改价全部(a.projectId, 我, await 权限组织()))) return { 错: "找不到这个附件", 状态: 404 };
    if (!要改) return { 叫法: "同意截图" };
    if (要改 === "删") return { 错: "这是改价的凭据，不能删；要换请重新登记一次改价", 状态: 403 }; // 谁都不行
  }
  // 项目附件只挂项目这一列（P11），沟通记录附件只挂沟通记录这一列（F-跟进-07）
  const 候选: 归属[] = a.followUpId ? [{ followUpId: a.followUpId }] : a.projectId ? [{ projectId: a.projectId }] : a.opportunityId ? [{ opportunityId: a.opportunityId }]
    : [...(a.contactId ? [{ contactId: a.contactId }] : []), ...(a.leadId ? [{ leadId: a.leadId }] : [])];
  if (!候选.length) return { 错: "找不到这个附件", 状态: 404 };
  // 先判：看不了合同的人连「只读不能删」那句也不给
  if (a.contractChangeId && a.projectId && (await 签好件看不了(a.projectId))) return { 错: "找不到这个附件", 状态: 404 };
  let 先错: { 错: string; 状态: number } | null = null;
  for (const 挂在 of 候选) {
    const r: 认下 = await 认父记录(挂在, 要改, a.createdAt ? { userId: a.userId ?? null, createdAt: a.createdAt } : undefined);
    if (!("错" in r) && r.只本人传的 && r.只本人传的 !== a.userId) return { 错: 别线话, 状态: 404 };
    if (!("错" in r)) return r;
    先错 ??= r;
  }
  return 先错!;
}

/**
 * 企业版项目详情页联系人那一行的「附件」入口（2026-10-28）：和接口同一个口径——
 * 认父记录 读不到就不给入口（同事的线索、别人的客户），改不了（同事的 / 虚线下属的客户）就只给看。不是企业版一律 null
 */
export async function 联系人附件入口(contactId: string): Promise<{ 个数: number; 只读: boolean } | null> {
  if (!有规矩("权限") || "错" in await 认父记录({ contactId }, false)) return null;
  const 个数 = (await 附件个数(defaultClient, { contactIds: [contactId] })).联系人.get(contactId) ?? 0;
  return { 个数, 只读: "错" in await 认父记录({ contactId }, true) };
}

/**
 * 企业版项目详情页的「附件」区（P11，10-29）：和接口同一个口径——看不到（不是企业版、项目模式关着、公海里同事客户的项目）
 * 就不给这一区，改不了（不是负责人 / 老板 / 主管）就只给看。10-31 分格：合同附件 / 项目方案 / 验收报告（11-08）/ 其它附件，各几个
 */
export async function 项目附件入口(projectId: string): Promise<{ 合同: number; 方案: number; 验收报告: number; 其它: number; 只读: boolean } | null> {
  if (!有规矩("权限")) return null;
  // 看、改一起问：「看」那半只走一遍（同 认父记录({ projectId }, false / true)：改 = 看得到且 能管项目）
  const 底 = await 认项目看(projectId, 页面看得到的客户);
  if ("错" in 底 || (await 项目附件被遮(底.我, projectId))) return null;
  const [个数, org] = await Promise.all([项目分类附件数(defaultClient, projectId, 底.只本人传的, () => 签好件看不了(projectId)), 权限组织()]);
  return { ...个数, 只读: !能管项目(底.我, 底.p, org) };
}

/**
 * 客户终止凭证（EntInvalidProof，E-637 新口径）这个附件的权限：不挂任何父记录，按凭证表认。
 * 看：能看到这位客户的人（带限定的客户查得到），或能管公海、且客户或挂的项目真在公海的人（公海里的客户限定层可能看不到），或上传人本人；
 *     前两种再过一道和沟通附件同样的遮挡（invalid-proof-view.ts 给看的凭证们，T-0876）：没进公海时沟通上打不开的图，当凭证也打不开，审批人除外；
 *     两样都够不着的审批人（建线索的渠道运营、无主线索复核人）只给他正等着判 / 判过的那条线索上、已经挂上的凭证（审批人看得到的凭证们）；
 * 删：看不到的人一律 404（同沟通附件，不露出有这份凭证）；看得到的里头只有上传人本人、且凭证还没挂到无效记录上（换一份用；挂上以后留着给事后抽查，不让删）。
 * 不是凭证的附件回 null，由调用方走原来的 认附件父记录
 */
export async function 认凭证附件(attachmentId: string, 要改: boolean | "删"): Promise<{ 叫法: string; 删依据?: string } | { 错: string; 状态: number } | null> {
  const c = await defaultClient.entInvalidProof.findUnique({ where: { attachmentId } });
  if (!c) return null;
  if (!有规矩("权限")) return { 错: "此版本未开放", 状态: 404 };
  const 我 = await getCurrentUser();
  if (!我) return { 错: "请先登录", 状态: 401 };
  const 叫法 = "客户终止凭证";
  if (c.createdById !== 我.id) {
    if (!(await 给看的凭证们(我, [c])).length) return { 错: "找不到这个附件", 状态: 404 };
    return 要改 ? { 错: "只有上传的人能删凭证", 状态: 403 } : { 叫法 };
  }
  if (要改 && c.usedAt) return { 错: "凭证已经挂到无效记录上，不能删", 状态: 403 };
  return { 叫法 };
}
