"use server";

/**
 * 团队版项目模式 1a 的写（2026-10-23，D-31）。开关关着时每个动作都直接拦，一行不写。
 * 规矩在 lib/project-core/nodes.ts、读写在 lib/project/db.ts、建档向导在 lib/project/wizard.ts，这里只管登录、开关、操作日志和刷新。
 */
import { 自己负责的项目 } from "@/lib/biz-core/own-project-follow";
import { notify } from "@/lib/enterprise/notify"; import { 额度话 } from "@/lib/biz-core/release-cap-words"; import { 单条退回预告 } from "@/lib/enterprise/return-judge"; import { 公海码换回, 打码不能存话 } from "@/lib/biz-core/pool-mask-restore";
import { 本人限时可改of, 本人过时了, 本人改沟通过时话, 下一步跟着改of, 改沟通时顺带, 下一步没同步话, 看不到客户改不了, 看不到客户改不了话 } from "@/lib/enterprise/follow-perm"; import { 视图写拦 } from "@/lib/biz-core/view-as";
import { 带出下一步 } from "@/lib/biz-core/follow-next-step";
import { 留记of, 改前留下同事的, type 被顶的下一步 } from "@/lib/project/next-step-clash";

import { 写过下一步 } from "@/lib/enterprise/follow-edited";
import { revalidatePath } from "next/cache";
import { 没开, 开着, 刷新项目 } from "@/actions/project-action-common";
import { 读项目详情 } from "./[id]/load";
import type { 项目详情Props } from "./[id]/ProjectDetail";
import { prisma, defaultClient } from "@/lib/prisma";
import { 公海自领问题 } from "@/lib/enterprise/recycle-cap";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 查完再写 } from "@/lib/check-then-write";
import { 空值符 } from "@/lib/empty-value";
import { 北京墙钟转时刻, 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { beijingDay } from "@/lib/business-clock";
import { 记放回留痕 } from "@/lib/enterprise/pool-release-trace";
import { 不在了 } from "@/lib/not-there";
import { 只读客户, 只读话, 看全部 } from "@/lib/team-scope";
import type { Prisma } from "@/generated/prisma";
import { 判不合格 } from "@/lib/biz-core/market-judge-core";
import { 规整沟通, 下一步不能早于今天, type 向导跟进 } from "@/lib/project/wizard";
import { 读客户复制上一条 } from "@/lib/enterprise/copy-hint";
import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { 带待办勾 } from "@/lib/biz-core/carry-tasks";
import { 改沟通的下一步, 设出下一步的沟通, type 下一步痕 } from "@/lib/project-core/follow-next-step-write";
import { 项目动作口 } from "@/packs/project-actions";
import { 项目口 } from "@/packs/project-steps";
import { 切金额待核 } from "@/lib/project/amount-pending";
import { 核无效原因附件, 要附件佐证, 凭证附件编号 } from "@/lib/biz-core/invalid-attach-gate";
import { 读必填数据, 有效沟通差of, 往前推不给, 能改节点, 上级只推, 直属才推, 只有负责人改进程, 改节点, 终止进程, 勾交付, 加角色, 改角色, 加异常类别, 改异常类别, 交付项们, 加组员, 回邀请, 申请入组, 批入组申请, 撤回入组申请, 换组员角色, 移出组员 } from "@/lib/project/db";
import { 超时预览, 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 改项目 } from "@/lib/flows/edit-project";
import type { 交付项 } from "@/lib/project/db";
import { 领取公海项目 } from "@/lib/flows/claim-pool-project";
import { 放回公海 } from "@/lib/flows/release-to-pool";

import { 删项目 } from "@/lib/flows/delete-project-flow";
import { 能管项目, 能改项目下一步时间 } from "@/lib/biz-core/project-can";

import { 三态改动摘要, 负责人可推, type 规则改动 } from "@/lib/project-core/org-rules";
import { 冷项目新口径开着 } from "@/lib/enterprise/cold-days";
import { 组织规则改动摘要 } from "@/lib/project/org-rules-diff";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 规则表of, type 看到的规则 } from "@/lib/project/org-rules-merge"; import { 合着存组织规则, 试算组织规则 } from "@/lib/project/org-rules-save";
import { 有规矩 } from "@/lib/house-rules"; import { 退放 } from "@/lib/biz-core/pool-word";
import { 能力, 能力表 } from "@/lib/capability";
import { 只看换话 } from "@/lib/biz-core/permissions";
import { 挡改设置, 读改权限, 能改时限的节点, type 设置项名 } from "@/lib/biz-core/edit-perm";
import { 读组织, 权限组织 } from "@/lib/biz-core/org";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 验证待办通知, 邀请通知, 入组申请通知, 项目被删通知, 项目放回公海通知 } from "@/lib/enterprise/notice-sources";
import { 记沟通要下一步时间 } from "@/lib/project-core/timeout";
import { 项目按必填走, 节点推进管, 按必填走, 还差 as 必填还差, 必填叫法 } from "@/lib/biz-core/required";
import { 是导入项目 } from "@/lib/project-core/imported-db";
import { 字典of, 是交付 } from "@/lib/project-core/stage-dict";

import { 要写原因, 改节点问题, 本套位置, 节点序号, 是往前推, 下一步, type 位置 } from "@/lib/project-core/nodes";
import { 记必填拦截, 认入口 } from "@/lib/biz-core/required-block"; import { 计整次 } from "@/lib/biz-core/step-timing";
import { 企业版推进关, 缺本节点沟通 } from "@/lib/biz-core/stage-gates";
import { 待分配占位 } from "@/lib/biz-core/await-assign";
import { 判MQL, MQL合格去, MQL不合格去 } from "@/lib/project/mql";
import { 创建人代判, type 验证钟步, type 代判选 } from "@/lib/project/lead-verify-creator";
import { 销售初判, 市场复核, 销售终验, 总管理终判, 销售认领, 撤回验证, type 初判, type 谁 as 验证谁 } from "@/lib/project/lead-verify";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 入组申请结果通知, 邀请被拒通知, 原因和附, 组员说法 } from "@/lib/enterprise/notice-invite-answer";
import { 改送市场复核 } from "@/lib/project/lead-verify-terminate";
import { saveFollowUp, deleteFollowUp } from "@/actions/customer-detail-actions";
import { scheduleValue } from "@/lib/schedule-date";
import { 收原因, 项目退回缺原因 } from "@/lib/biz-core/reason-write";
import { 合无效原因 } from "@/lib/flows/end-reason";


import { 起链话 } from "@/lib/enterprise/reply-overdue";
import { 三态改天数预览 } from "@/lib/enterprise/tri-state-db";
import { 项目链接们 } from "@/lib/biz-core/project-links"; import { 名字打过码 } from "@/lib/biz-core/name-mask";
import { 邀请办结, 入组办结, 认领办结, 下一步办结 } from "@/lib/enterprise/notice-settle";

/** 改节点。进异常状态时带上异常类别（必选）和备注（可空）；企业版点线索流失、丢单时 备注 = 原因（必填） */
/**
 * 线索在潜客培育 / 线索验证里结局改线索流失（= 判无效：销售建的当场结束，其余送复核）（终止进程、进程下拉、看板、首页 AI、冷项目三选一的结束都走这两个入口）：改送市场复核（F-079 / E-1290，lead-verify-terminate.ts）。
 * 不适用 null；适用回判无效的结果（送复核 = 送给谁），并记一行审计
 */
async function 先送市场复核(me: 验证谁 & Parameters<typeof recordAudit>[0]["user"], projectId: string, 附: { 备注?: string | null; 无效原因?: string | null; 凭证?: string | null } | null | undefined, 到结局: string | null | undefined) {
  const r = await 改送市场复核(me, projectId, 附 && typeof 附 === "object" ? 附 : null, 到结局);
  if (!r) return null;
  if (!r.ok) return r;
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, node: true } });
  await recordAudit({ user: me, action: "update", entity: "Project", entityId: projectId, summary: r.已结束 ? `终止进程按判无效走：项目「${p?.name ?? ""}」在 线索·${p?.node ?? ""} 判无效，线索结束（销售建的，不用别人审核）` : `终止进程改送复核：项目「${p?.name ?? ""}」在 线索·${p?.node ?? ""} 判无效，送${r.送复核 ?? "市场复核"}`, detail: { 送复核: r.送复核 ?? null, 终止进程: true, ...(await 凭证detail(要附件佐证(附?.无效原因) ? 附?.无效原因 : null, 附?.凭证, me.id, projectId)) } });
  // 和「无效」按钮（验证一步）同一条：送复核 / 终判的通知复核人，销售建的当场结束的发结果通知（同一函数按验证行判，同一步只推一遍）
  await 验证待办通知(me, projectId);
  刷新项目(projectId, p?.customerId);
  revalidatePath("/leads");
  return { ...r, 变了: true as const, 成了话: r.已结束 ? "已判无效，这条线索结束" : r.送复核 === "总管理终判" ? "已送管理员最终确认" : "已送管理员复核（复核也判无效才结束）" };
}

/** 审计 detail 里写挂上的凭证附件编号（没用凭证的不写这一项） */
async function 凭证detail(原因: string | null | undefined, 凭证: unknown, 用户: string, 项目: string): Promise<{ 凭证附件?: string[] }> {
  if (!原因) return {};
  const 们 = await 凭证附件编号([凭证], { 用户, 项目 });
  return 们.length ? { 凭证附件: 们 } : {};
}

/** 附件门槛的钩子：交给 改节点 的 同事务，在权限、待分配、被并拦都过了之后、同一个事务里核（E-637 审查：没权限的人不该先被说缺附件） */
function 附件钩子(projectId: string, 原因: string | null | undefined, 用户: string, 凭证: unknown) {
  if (!原因) return undefined;
  return async (tx: Prisma.TransactionClient) => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
    const 客户 = p?.customerId ?? null;
    // 凭证在同一个事务里挂上（E-637 新口径：最近沟通带附件，或本次上传的客户终止凭证）
    const 错 = await 核无效原因附件(原因, 客户 ? [客户] : [], tx, { 凭证: 客户 && typeof 凭证 === "string" && 凭证 ? { [客户]: 凭证 } : null, 用户, 项目: projectId });
    return 错 ? { ok: false as const, error: 错 } : null;
  };
}

/**
 * 撤（11-20 审查，撤销条用）：期望在 = 项目现在应该在的那一格（刚推到的），对不上就不撤、说「已经被改过」；
 * 是撤销 = 撤销条点的；「退回上一步」也带 期望在、但不带它，合同锁和隐藏潜客培育照拦（T-1270）；
 * 下一步 = 推之前的下一步，撤销时一起带回（推进 / 完成节点会清掉它）
 */
export async function 改项目节点(projectId: string, 到: 位置, 异常?: { categoryId?: string | null; 备注?: string | null; 无效原因?: string | null; 凭证?: string | null } | null, 撤?: { 期望在?: 位置 | null; 是撤销?: boolean; 下一步?: { 文字?: string | null; 时间?: string | null } | null } | null, 入口?: string | null, 签约日期?: string | null) {
  return 计整次({ 步名: "改项目节点", projectId, 入口: 认入口(入口), 到 }, async (记从) => { try { // 每次记一行服务日志（T-0854），不改结果
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!到 || typeof 到 !== "object") return { ok: false as const, error: "要改到哪个进程？" };
    const 送 = await 先送市场复核(me, projectId, 异常, 到.result);
    if (送) return 送;
    const 因 = await 合无效原因(异常, () => 到.result);
    if (!因.ok) return { ok: false as const, error: 因.error };
    const 异 = 异常 && typeof 异常 === "object" ? { categoryId: 异常.categoryId ?? null, 备注: 因.备注 } : undefined;
    const 期望在 = 撤 && typeof 撤 === "object" && 撤.期望在 && typeof 撤.期望在 === "object" ? 撤.期望在 : null;
    const r = await 改节点(me, projectId, 到, 异, { 回原: true, 看到在: 记从, 入口: 认入口(入口), ...(签约日期 ? { 签约日期: String(签约日期) } : {}), ...(因.核附件原因 ? { 同事务: 附件钩子(projectId, 因.核附件原因, me.id, 异常?.凭证) } : {}), ...(因.手写原因 ? { 手写原因: 因.手写原因 } : {}), ...(期望在 ? { 期望在, 是撤销: 撤?.是撤销 === true, 恢复下一步: 撤?.下一步 ?? null } : {}) });
    if (r.ok && r.变了) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, signDate: true, exceptionCategory: { select: { name: true } } } }); const 签 = 到.phase === "订单" && p?.signDate ? beijingDay(p.signDate) : null; // 232：进订单这一步的签约日期也进日志
      const 类别 = 到.result === "异常状态" ? p?.exceptionCategory?.name ?? null : null, 企 = 有规矩("项目");
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `项目「${p?.name ?? ""}」改到 ${到.phase}·${到.node}${到.result ? `（${到.result}${类别 ? `：${类别}` : ""}）` : ""}${签 ? `，签约日期 ${签}` : ""}${期望在 && !到.result && !期望在.result && 节点序号(期望在, 字典of(企)) > 节点序号(到, 字典of(企)) ? "（退回）" : ""}`,
        detail: { 阶段: 到.phase, 节点: 到.node, ...(签 ? { 签约日期: 签 } : {}), 结局: 到.result ?? null, 异常类别: 类别, 备注: 类别 || (企 && 要写原因(到.result)) ? 异?.备注?.trim() || null : null, ...(await 凭证detail(因.核附件原因, 异常?.凭证, me.id, projectId)) },
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); } });
}

/**
 * 看板拖到别的进程之前先问一句（P-界面-45，原型 pr.drag / cu.board）：这一步往前推、当前进程配了必填、还没填齐的，
 * 回还差哪几项（显示名）。缺着必填谁都不能推（客户 11-19 定稿，全员统一；原来总管理、销售管理能留空先推，去掉了）。
 * 只是预演：真推照旧走 改项目节点，权限、推进关、必填都在那里再判一遍；改不了进程的人这里就回那句原因，卡片弹回
 */
/**
 * 看板拖动缺必填时就地补填（原型 pr.drag / cu.board「小框里直接填」）：给小框读和项目页同一份项目料（同一个 读项目详情，看得见才回）。
 * 能不能就地改的口径照项目页：能改 && 不在公海 && 企业版
 */
export async function 看板补必填料(projectId: string): Promise<
  | { ok: true; p: 项目详情Props["p"]; 联系人们: 项目详情Props["联系人们"]; 能就地改: boolean; 改不了话: string }
  | { ok: false; error: string }
> {
  // 认人放在 try 外：没登录照常抛（按未登录处理），不被下面「没读到这个项目」那句盖住
  const me = await requireUser();
  try {
    if (!(await 开着())) return 没开;
    const r = await 读项目详情(me, String(projectId ?? ""));
    if (r.种 !== "有") return { ok: false, error: "这个项目现在看不到，进项目里补" };
    const { p, 能改, 联系人们 } = r.props;
    return 名字打过码({
      ok: true as const, p, 联系人们,
      能就地改: 能改 && !p.pooled && !!p.企业版,
      改不了话: p.改不了话 ? p.改不了话 : p.企业版 ? "只有项目负责人能改，其他人只能看" : "只有项目负责人、老板或主管能改",
    });
  } catch {
    return { ok: false, error: "没读到这个项目，进项目里补" };
  }
}

/** 补填框（完成节点、看板拖动共用）里填底价：就是提成卡那个 存项目底价，权限、留痕、自动推都在里面（T-0610）。按币种 = 框里写的「按 X 填」，和库里要记的币种不一样就拒；没带的（旧页面）也拒。看到的 = 订单阶段由负责人本人填时（隐藏结算底价开着）页面上的结算币种和底价，不带 = 按对不上拒 */
export async function 补填项目底价(projectId: string, 底价: number | null, 按币种: string, 看到的?: Parameters<typeof 项目动作口.存项目底价>[2]) {
  if (typeof 按币种 !== "string" || !按币种) {
    await requireUser();
    return { ok: false as const, error: "页面旧了，不知道底价按哪种币填的，没存；刷新页面再填" };
  }
  return 项目动作口.存项目底价(projectId, 底价, 看到的 ?? null, null, 按币种);
}

export async function 看板推进预检(projectId: string, 到: 位置, 入口: unknown = "看板拖动"): Promise<{ ok: true; 还差: string[]; /** 项目页来问时：和 改节点 被拦同一句（看板就地补填，不用） */ 话?: string; /** 点交付结清、财务没齐但只提醒：确认框里加的那句 */ 提醒?: string; /** 离开异常状态会把取消时约定的金额清掉 */ 清取消金额?: true; /** 这一步会弹签约日期框：项目页不另弹确认框（退不回那句写在日期框里） */ 要签约日期?: true } | { ok: false; error: string }> {
  return 计整次({ 步名: "看板推进预检", projectId, 入口: 认入口(入口), 到 }, async (记从) => { try { // 每次记一行服务日志（T-0854），不改结果
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!到 || typeof 到 !== "object" || typeof 到.phase !== "string" || typeof 到.node !== "string") return { ok: false, error: "要改到哪个进程？" };
    const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" }; 记从(p);
    const [规则, org] = await Promise.all([生效组织规则(), 权限组织()]);
    const 推的组织 = await 直属才推(org);
    const 自己能 = 能改节点(me, p, org);
    if (!自己能 && !上级只推(me, p, 推的组织, 规则)) {
      return { ok: false, error: p.pooledAt ? "这个项目在公海里，先领取再改" : 有规矩("项目") ? 只有负责人改进程 : "只有项目负责人、老板或主管能改进程" };
    }
    const 是企业版 = 有规矩("项目"), 字典 = 字典of(是企业版, 是企业版 ? 规则.阶段.出口叫法 : null);
    // 旧名（企业版 10-31 改名）先对到新名：记的节点和 改节点、记完成节点被拦 一样是新名，同一节点不记两行、统计不拆两名
    const 现 = 本套位置(p, 字典);
    const 去 = 本套位置({ ...到, result: null }, 字典);
    const 往前 = !p.result && !到.result && 是往前推(去, 现, 字典);
    // 节点推进管不管这个项目（默认全部项目都管，客户 11-19；设置成只管新建的时存量不拦）：和 改节点 同一个判断
    // 导入的订单项目豁免节点必填（E-735 / E-737），和 改节点 同一个判断
    const 导入的 = 往前 && p.phase === "订单" && 节点推进管(规则, p) && 按必填走(规则, p.node) ? await 是导入项目(prisma, p) : false;
    const 点交付结清 = !!到.result && 是交付(到.result) && !是交付(p.result); // 项目页点交付结清也先来问（T-0755）
    if (!往前 && !点交付结清) return { ok: true, 还差: [], ...((p.result === "异常状态" || p.result === "丢单") && 到.result !== p.result && await 项目动作口.结清会清取消金额(prisma, p.id) ? { 清取消金额: true as const } : {}) }; // 取消过的单改回进行中、丢单、流失也清（T-1215）
    // 点交付结清：和 改节点 同样先看进程对不对（没到尾款结算、勾没齐），有问题直接回，不提醒财务、不记拦截（T-0755）
    if (点交付结清 && !待分配占位(me, p)) {
      const 有验收报告 = 是企业版 && !p.acceptancePassed && (await prisma.attachment.count({ where: { projectId: p.id, tag: "验收报告", priceLogId: null } })) > 0;
      const 问题 = 改节点问题(本套位置(到, 字典), { ...p, 有验收报告 }, undefined, 是企业版, 字典, 是企业版 && 节点推进管(规则, p));
      if (问题) return { ok: false, error: 问题 };
      const 取消拦 = p.result === "异常状态" ? await 项目口.取消改回拦(prisma, p.id, 到.result) : null; if (取消拦) return { ok: false, error: 取消拦 }; // 同 改节点（T-1290）
    }
    const 数据 = 往前 && 项目按必填走(规则, { ...p, 导入的 }) ? await 读必填数据(prisma, p, 规则) : null;
    const 差 = 数据 ? 必填还差(规则, 数据) : [];
    // 缺着必填拖不过去 = 被拦一次（必填拦截记录，客户 11-23）；卡片弹回、就地补填。补齐后真推再被拦，10 分钟内不重复记。和 记完成节点被拦 同一套排除：待分配占位、往前推不给（「仅上级推」时负责人本人往前推）是没权限，真推也推不动，不记
    const 没权限 = 待分配占位(me, p) || (往前 ? 往前推不给(me, p.ownerId, 推的组织, 负责人可推(规则)) : !自己能);
    const 价低 = 往前 && !没权限 ? await 项目口.推进低价话(prisma, p, 去) : null; if (价低) return { ok: false, error: 价低 }; // 参考底价（T-1056）：和 改节点 同一句；推不了的人不比，免得拿预检探价
    if (差.length && !没权限) {
      await 记必填拦截(prisma, {
        userId: me.id, p: { id: p.id, customerId: p.customerId, phase: 现.phase, node: 现.node }, 到: { phase: 去.phase, node: 去.node },
        种: "节点必填", 缺: 差.map(必填叫法), 入口: 认入口(入口), 代推: !自己能,
      });
    }
    // 财务项（T-0573）：必填齐了再看；和 改节点 同一个判断函数（财务拦下），拖之前就回原因、卡片不放行；关着不读库
    let 提醒 = ""; if (!差.length && !没权限) {
      const 财 = await 项目口.财务拦下(prisma, 规则, org, p, { 往前, 点交付结清 }); if (财?.只提醒 && 点交付结清) 提醒 = await 项目动作口.只提醒话(org, p.id, 财);
      if (财 && !财.只提醒) {
        await 记必填拦截(prisma, {
          userId: me.id, p: { id: p.id, customerId: p.customerId, phase: 现.phase, node: 现.node }, 到: { phase: 去.phase, node: 去.node },
          种: "节点必填", 缺: 财.缺, 入口: 认入口(入口), 代推: !自己能,
        });
        return { ok: false, error: (await 财.发提醒().catch(() => null)) ?? 财.话 };
      }
    }
    const 话 = 数据 && 差.length && 认入口(入口) !== "看板拖动" ? await 项目口.缺必填话(prisma, me, p, org, 现.node, 差, 数据) : null;
    const 签 = 是企业版 && 认入口(入口) === "完成节点" && !差.length && 到.phase === "订单" && 现.phase !== "订单" && !p.signDate; // 同 改节点 的 进订单签约
    // 取消过的单直接结清（T-1215）：结束确认框说取消金额会清掉
    const 取消结清 = 点交付结清 && (p.result === "异常状态" || p.result === "丢单");
    const 清额 = 取消结清 && await 项目动作口.结清会清取消金额(prisma, p.id);
    return { ok: true, 还差: 差.map(必填叫法), ...(话 ? { 话 } : {}), ...(提醒 ? { 提醒 } : {}), ...(清额 ? { 清取消金额: true as const } : {}), ...(签 ? { 要签约日期: true as const } : {}) };
  } catch (e) { return 不在了(e); } });
}

/**
 * 项目页「完成节点」被缺必填拦下、没经服务端推进时记一次被拦（必填拦截记录，客户 11-23）：
 *   - 这个节点还差必填、点了弹出补填框（节点必填）
 *   - 推过线索验证还缺几样、按钮灰着、点了灰按钮（线索验证 / 本节点沟通，节点推进开关关着也有）
 * 只认服务端自己算的，和 改节点 同一套判断、同样的先后：能推这个项目（负责人或「仅上级推」下的直属上级）、不是推进权限挡下的、
 * 往前一格；先看推进关、再看节点必填。界面交的只有项目 id。只留痕、不回话
 */
export async function 记完成节点被拦(projectId: string): Promise<void> {
  // 认人放在 try 外：没登录照常抛（按未登录处理）
  const me = await requireUser();
  try {
    if (!有规矩("项目") || !(await 开着())) return;
    const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p || p.pooledAt || p.result || p.deletedAt) return;
    const [规则, org] = await Promise.all([生效组织规则(), 权限组织()]);
    const 推的组织 = await 直属才推(org);
    const 自己能 = 能改节点(me, p, org);
    if (!自己能 && !上级只推(me, p, 推的组织, 规则)) return;
    if (待分配占位(me, p) || 往前推不给(me, p.ownerId, 推的组织, 负责人可推(规则))) return;
    const 字典 = 字典of(true, 规则.阶段.出口叫法);
    const 现 = 本套位置(p, 字典);
    const 下 = 下一步(现, 字典);
    if (!下) return;
    const 记 = (种: "节点必填" | "线索验证" | "本节点沟通", 缺: string[]) =>
      记必填拦截(prisma, { userId: me.id, p: { id: p.id, customerId: p.customerId, phase: 现.phase, node: 现.node }, 到: 下, 种, 缺, 入口: "完成节点", 代推: !自己能 });
    let 差记: string[] | null = null;
    const 差fn = 有效沟通差of(prisma, p, 规则);
    const 关 = await 企业版推进关(prisma, p, { ...下, result: null }, 规则, async () => (差记 = await 差fn()));
    if (关) return void (await (关 === 缺本节点沟通(现.node) ? 记("本节点沟通", [`${现.node}的沟通`]) : 记("线索验证", 差记 ?? ["需求状态"])));
    const 导入的 = p.phase === "订单" && 节点推进管(规则, p) && 按必填走(规则, p.node) ? await 是导入项目(prisma, p) : false;
    if (!项目按必填走(规则, { ...p, 导入的 })) return;
    const 差 = 必填还差(规则, await 读必填数据(prisma, p, 规则));
    if (差.length) await 记("节点必填", 差.map(必填叫法));
  } catch (e) {
    console.error("记完成节点被拦", e);
  }
}

/** 企业版「终止进程」（M-节点-04）：按所在阶段落到线索流失 / 丢单 / 异常状态；线索流失、丢单 备注 = 原因（必填），异常状态带类别。审计和 改项目节点 一样记 */
export async function 终止项目进程(projectId: string, 附?: { categoryId?: string | null; 备注?: string | null; 无效原因?: string | null; 凭证?: string | null } | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 送 = await 先送市场复核(me, projectId, 附, "线索流失");
    if (送) return 送;
    const 因 = await 合无效原因(附, async () => {
      const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { phase: true } });
      return p?.phase === "线索" ? "线索流失" : p?.phase === "商机" ? "丢单" : null;
    });
    if (!因.ok) return { ok: false as const, error: 因.error };
    const 带 = 附 && typeof 附 === "object" ? { categoryId: 附.categoryId ?? null, 备注: 因.备注 } : undefined;
    const r = await 终止进程(me, projectId, 带, { ...(因.核附件原因 ? { 同事务: 附件钩子(projectId, 因.核附件原因, me.id, 附?.凭证) } : {}), ...(因.手写原因 ? { 手写原因: 因.手写原因 } : {}) });
    if (r.ok && r.变了 && r.到) {
      const 到 = r.到;
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, exceptionCategory: { select: { name: true } } } });
      const 类别 = 到.result === "异常状态" ? p?.exceptionCategory?.name ?? null : null;
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `终止进程：项目「${p?.name ?? ""}」在 ${到.phase}·${到.node} 终止（${到.result}${类别 ? `：${类别}` : ""}）`,
        detail: { 阶段: 到.phase, 节点: 到.node, 结局: 到.result ?? null, 异常类别: 类别, 备注: 带?.备注?.trim() || null, 终止进程: true, ...(await 凭证detail(因.核附件原因, 附?.凭证, me.id, projectId)) },
      });
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** E-612：放回前预告今天会不会挂待上级审批（项目详情的放回框用）；取数在 return-judge.ts。带项目 id 再看要不要先选线索判断、能选哪几项（T-0895） */
export async function 项目放回额度预告(projectId?: string) {
  return 单条退回预告(await requireUser(), projectId);
}

/** 负责人把项目放回项目公海（线索 / 商机阶段）。线索判断：开关「退回前判断」开着、停在线索阶段的必带（T-0895），「无效」不收、走判无效 */
export async function 放回项目公海(projectId: string, 原因?: string | null, 线索判断?: unknown) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 缺 = await 项目退回缺原因(原因);
    if (缺) return { ok: false as const, error: 缺 };
    // E-628 四 / E-615 一：放回前读下原负责人（放回后负责人清空），放回后留代放回 / 2 分钟内放回的痕；只标不拦
    const 原负责人 = await 看全部(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { ownerId: true, customerId: true, name: true } })).catch(() => null);
    const r = await 放回公海(me, projectId, 原因, { 判断: { 值: 线索判断 } });
    // E-612：今天已超 20 条，挂了待直属上级审批，项目还在他名下、什么都没动
    if (r.ok && "待审批" in r) return { ok: false as const, error: 额度话.项目已提交(r.归), 待审批: true as const };
    if (r.ok && 原负责人) {
      // 原因像客户那条一样过字典（选的原因 / 选「其他」的前缀），不拿用户传来的原文
      const 选 = await 收原因("recycle", "项目退公海", 原因).catch(() => null);
      await 记放回留痕(me, [{ 类: "Project", id: projectId, 客户id: 原负责人.customerId, 原负责人: 原负责人.ownerId || null, 名: 原负责人.name }], 选?.ok ? 选.值 : null).catch(() => null);
    }
    if (r.ok) {
      // 放回之后他自己看不到这个项目了（原负责人回避，11-03），留痕要的名字绕开限定读
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, pooledAt: true, customer: { select: { pool: { select: { at: true } } } } } }));
      const 选了 = 有规矩("项目") && typeof 原因 === "string" && 原因.trim() ? 原因.trim() : null;
      await recordAudit({ user: me, action: "update", entity: "Project", entityId: projectId, summary: `把项目「${p?.name ?? ""}」${退放()}线索公海${选了 ? `（${选了}）` : ""}`, ...(选了 || "线索判断" in r ? { detail: { ...(选了 ? { 回收原因: 选了 } : {}), ...("线索判断" in r ? { 线索判断: r.线索判断 } : {}) } } : {}) });
      刷新项目(projectId, p?.customerId);
      // P-公海-03：别人放的，告诉原负责人一声（自己放自己的不发）
      await 项目放回公海通知(me, projectId, 选了);
      // 客户同一笔跟着进了客户公海（pool-link.ts 单项目客户跟进公海，两边同一个时刻）：告诉页面，提示条说清（11-03 B4-2）
      const 进的 = p?.customer.pool?.at;
      if (进的 && p?.pooledAt && 进的.getTime() === p.pooledAt.getTime()) return { ...r, 客户跟着: true as const };
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 从项目公海领取：领了就是负责人。带待办（C-06）：进公海时关掉的那批待办重新打开给我，没传按默认勾 */
export async function 领取项目(projectId: string, 带待办?: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 自领停 = await 公海自领问题(me.id);
    if (自领停) return { ok: false as const, error: 自领停 };
    const r = await 领取公海项目(me, projectId, 带待办勾(带待办));
    if (r.ok) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({ user: me, action: "update", entity: "Project", entityId: projectId, summary: `从线索公海领取项目「${p?.name ?? ""}」` });
      刷新项目(projectId, p?.customerId);
      // 领取成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：自己从公海领的也按首条 30 / 60 / 90
      const 话 = 有规矩("项目") ? await 起链话([projectId]) : null;
      if (话) return { ...r, 提示: 话 };
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 勾项目交付(projectId: string, 项: 交付项, 勾: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 勾交付(me, projectId, 项, 勾 === true);
    if (r.ok && r.变了) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `项目「${p?.name ?? ""}」${勾 ? "勾上" : "取消"}「${交付项们[项]}」`,
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 勾 / 取消项目「已开票」（12-15 第三批，packs/finance/lib/invoiced.ts）：能勾 = 系统管理员 + 可标已开票名单；取消 = 30 天内只有系统管理员。
 * 权限、期限、操作日志都在 勾已开票 里（日志和改项目同一个事务），这里只管登录、开关、刷新
 */
export async function 勾项目已开票(projectId: string, 勾: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 项目动作口.勾已开票(me, projectId, 勾 === true);
    if (r.ok && r.变了) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 标 / 取消项目「金额待核」（E-658 二，lib/project/amount-pending.ts）：只有系统管理员；权限、操作日志都在 切金额待核 里，这里只管登录、开关、刷新 */
export async function 切项目金额待核(projectId: string, 待核: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 切金额待核(me, projectId, 待核 === true);
    if (r.ok && r.变了) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 删除项目(projectId: string, 原因?: string) { // 原因：开关 delete-request 开着时系统管理员必填，关着不看
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 删项目(me, projectId, 原因);
    if (r.ok) {
      await recordAudit({ user: me, action: "delete", entity: "Project", entityId: projectId, summary: `删除项目「${r.name}」`, ...(r.原因 ? { detail: { 原因: r.原因 } } : {}) });
      if (r.ownerId && r.ownerId !== me.id) await 项目被删通知(me, r.ownerId, r.name ?? "", r.customerId ?? "");
      刷新项目(undefined, r.customerId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

export async function 加组员角色(name: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加角色(me, name);
    if (r.ok) {
      await recordAudit({ user: me, action: "create", entity: "ProjectRole", entityId: r.id, summary: `加了项目组员角色「${String(name).trim()}」` });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 改组员角色(id: string, patch: { name?: string; active?: boolean }) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 原 = await prisma.projectRole.findUnique({ where: { id: String(id ?? "") }, select: { name: true } });
    const r = await 改角色(me, id, patch ?? {});
    if (r.ok) {
      const 做了 = patch.active === false ? "停用" : patch.active === true ? "启用" : "改名";
      await recordAudit({
        user: me, action: "update", entity: "ProjectRole", entityId: id,
        summary: `${做了}项目组员角色「${原?.name ?? ""}」${patch.name ? ` → 「${String(patch.name).trim()}」` : ""}`,
      });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 加项目异常类别(name: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加异常类别(me, name);
    if (r.ok) {
      await recordAudit({ user: me, action: "create", entity: "ProjectExceptionCategory", entityId: r.id, summary: `加了项目异常类别「${String(name).trim()}」` });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 改项目异常类别(id: string, patch: { name?: string; active?: boolean }) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 原 = await prisma.projectExceptionCategory.findUnique({ where: { id: String(id ?? "") }, select: { name: true } });
    const r = await 改异常类别(me, id, patch ?? {});
    if (r.ok) {
      const 做了 = patch.active === false ? "停用" : patch.active === true ? "启用" : "改名";
      await recordAudit({
        user: me, action: "update", entity: "ProjectExceptionCategory", entityId: id,
        summary: `${做了}项目异常类别「${原?.name ?? ""}」${patch.name ? ` → 「${String(patch.name).trim()}」` : ""}`,
      });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 补画像撤销 / 逐项退回的入口（操作记录、项目画像那块用）：转给 dashboard/apply 的 undoProposal，
 * 和回执是同一个撤回函数、同一套权限校验（只限确认写入的本人）。动态引入：apply 那边已经引了本文件，不能静态互引
 */
export async function 撤回补画像Action(projectId: string, 号: string, 项们?: string[]) {
  const { undoProposal } = await import("@/app/(app)/dashboard/apply");
  return undoProposal({ kind: "project_profile", customerId: "", projectId: String(projectId ?? ""), 号: String(号 ?? "") }, 项们);
}

/** 企业版 MQL 人工判定：线索验证上判合格（推到线索推进）/ 不合格（退回潜客培育 + 培育跟进计划） */
export async function 判MQLAction(projectId: string, 合格: boolean, 下一步时间?: string | null, 计划内容?: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "MQL 判定只在企业版有" };
    const r = await 判MQL(me, projectId, 合格 === true, 下一步时间 ?? null, new Date(), 计划内容 ?? null);
    if (r.ok) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: 合格 ? `项目「${p?.name ?? ""}」MQL 判合格，推到 ${MQL合格去}` : `项目「${p?.name ?? ""}」MQL 判不合格，退回 ${MQL不合格去}，${下一步时间 ?? ""} 再跟进：${String(计划内容 ?? "").trim()}`,
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 线索验证（P12）五个入口共用：登录、项目模式、企业版，成了记审计（谁判了什么）、刷新列表和详情 */
async function 验证一步(projectId: string, 说法: (项目: string) => string, 做: (me: Awaited<ReturnType<typeof requireUser>>) => Promise<{ ok: true; 自动推到?: string[] } | { ok: false; error: string }>, 凭证?: unknown, 无效理由?: unknown) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "线索验证只在企业版有" };
    const r = await 做(me);
    if (r.ok) {
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } }));
      const 附 = await 凭证附件编号([凭证], { 用户: me.id, 项目: projectId });
      await recordAudit({ user: me, action: "update", entity: "EntLeadVerify", entityId: projectId, summary: 说法(p?.name ?? ""), ...(附.length || 无效理由 ? { detail: { ...(附.length ? { 凭证附件: 附 } : {}), ...(无效理由 ? { 原因: 通知文字打码(String(无效理由).trim()) } : {}) } } : {}) });
      await 验证待办通知(me, projectId);
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
      revalidatePath("/leads");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

const 短 = (v: unknown) => String(v ?? "").trim().slice(0, 100);

/** 1. 销售初判：有效 / 无效（要无效原因，交复核）/ 还需培育（同 MQL 不合格，要下一次培育日期和计划） */
export async function 线索初判Action(
  projectId: string, 判: 初判,
  附: { invalidReason?: string | null; 凭证?: string | null; verifyNote?: string | null; 下一步时间?: string | null; 计划内容?: string | null } = {},
) {
  return 验证一步(projectId, (名) => `项目「${名}」线索验证：负责人判${判}${判 === "无效" ? `，无效原因：${短(附.invalidReason)}` : ""}${附.verifyNote ? `；${短(附.verifyNote)}` : ""}`,
    (me) => 销售初判(me, projectId, 判, 附 ?? {}), 判 === "无效" && 要附件佐证(附?.invalidReason) ? 附?.凭证 : undefined);
}

/** 2. 市场复核：判有效（回销售终验）/ 判无效（线索流失） */
export async function 市场复核Action(projectId: string, 有效: boolean, reviewNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」市场复核：判${有效 ? "有效" : "无效"}${reviewNote ? `；${短(通知文字打码(String(reviewNote)))}` : ""}`,
    (me) => 市场复核(me, projectId, 有效 === true, reviewNote), undefined, 有效 === true ? undefined : reviewNote);
}

/** 3. 销售终验：接受复核（推到线索推进）/ 提交异议（要说明，交总管理终判） */
export async function 销售终验Action(projectId: string, 接受: boolean, disputeNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」销售终验：${接受 ? "接受复核" : `提交异议；${短(disputeNote)}`}`,
    (me) => 销售终验(me, projectId, 接受 === true, disputeNote));
}

/** 4. 总管理终判：判有效（回销售认领）/ 判无效（线索流失） */
export async function 总管理终判Action(projectId: string, 有效: boolean, finalNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」总管理终判：判${有效 ? "有效" : "无效"}${finalNote ? `；${短(通知文字打码(String(finalNote)))}` : ""}`,
    (me) => 总管理终判(me, projectId, 有效 === true, finalNote), undefined, 有效 === true ? undefined : finalNote);
}

/** E-1006 创建人（或兜底人）90 分钟后代判：初判 / 市场复核只给有效 / 无效，销售终验只给接受复核，总管理终判不能代判；资格全在服务端核 */
export async function 线索代判Action(projectId: string, 步: 验证钟步, 选: 代判选) {
  return 验证一步(projectId, (名) => `项目「${名}」线索验证（${步}）创建人代判：${步 === "销售终验" ? "接受复核" : 选?.有效 === true ? "有效" : "无效"}`,
    (me) => 创建人代判(me, projectId, 步, 选 ?? {}), 选?.凭证);
}

/** 总管理判有效后，销售认领继续推，或自己退回公海（算主动退回） */
export async function 销售认领Action(projectId: string, 继续: boolean, 原因?: string) {
  return 验证一步(projectId, (名) => `项目「${名}」终判有效后${继续 ? "认领继续推进" : "退回公海"}`,
    async (me) => {
      const r = await 销售认领(me, projectId, 继续 === true, typeof 原因 === "string" ? 原因 : undefined, { 放回公海 });
      if (r.ok) await 认领办结(projectId);
      return r;
    });
}

/** 撤回验证（X-77）：提交验证的人、系统管理员；线索回到提交验证前，之后能改派 */
export async function 撤回验证Action(projectId: string) {
  return 验证一步(projectId, (名) => `项目「${名}」撤回线索验证`, (me) => 撤回验证(me, projectId));
}

export async function 加项目组员(projectId: string, userId: string, roleId?: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加组员(me, projectId, userId, roleId, notify);
    if (r.ok) {
      const 邀请 = 有规矩("项目") && userId !== me.id && !r.批申请于;
      if (r.批申请于) {
        // 负责人拉申请人 = 批准入组申请：留痕、通知同批申请一样发「通过了」，不发「邀请」
        await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: projectId, summary: `批准${await 组员说法(projectId, userId)}加入` });
        const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true } }));
        await 入组申请结果通知(projectId, userId, p?.name ?? "", true, r.批申请于);
      } else {
        await recordAudit({ user: me, action: "create", entity: "ProjectMember", entityId: projectId, summary: `${邀请 ? "邀请进" : "加进"}${await 组员说法(projectId, userId)}` });
      }
      if (邀请) await 邀请通知(me, projectId, userId);
      刷新项目(projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：被邀请的人点同意 / 拒绝 */
export async function 回项目邀请(memberId: string, 同意: boolean, 理由?: string, 附言?: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "项目组邀请是企业版的功能" };
    const r = await 回邀请(me, memberId, 同意 === true, 理由, 附言);
    if (r.ok && r.projectId) {
      await 邀请办结(r.projectId, me.id);
      const { 原因, 附 } = 原因和附(同意 === true, 理由, 附言);
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: r.projectId, summary: `${同意 === true ? "同意加入" : "拒绝加入"}${await 组员说法(r.projectId, me.id)}${原因 ? `；理由：${原因}` : ""}`, ...(原因 ? { detail: { 原因 } } : 附 ? { detail: { 附言: 附 } } : {}) });
      if (原因 || 附) await 邀请被拒通知(me, memberId, 原因 || 附, !!附);
      刷新项目(r.projectId);
    }
    // 同意了：给项目页会跳去的地址（加入以后现算，跳转优化 PR-A：打开项目不经过 /projects/<id> 的重定向那段空白）
    const 去 = r.ok && r.projectId && 同意 === true ? (await 项目链接们(me, [r.projectId])).get(r.projectId) : undefined;
    if (去 && !去.startsWith("/projects/")) return { ok: true as const, 去 };
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：销售教练（含叠在别的角色上的）在看得到、不在组的项目上申请入组，项目负责人收到通知后批 */
export async function 申请入项目组(projectId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 申请入组(me, projectId);
    if (r.ok && r.负责人 && r.申请于) {
      await recordAudit({ user: me, action: "create", entity: "ProjectMember", entityId: projectId, summary: `申请加入${await 组员说法(projectId, me.id)}` });
      await 入组申请通知(me, projectId, r.负责人, r.项目名 ?? "", r.申请于);
      刷新项目(projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：项目负责人批准 / 拒绝入组申请（批准 = 进组，同被邀请同意） */
export async function 批项目入组申请(memberId: string, 同意: boolean, 理由?: string, 附言?: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!能力(能力表.项目)) return { ok: false as const, error: "入组申请是企业版的功能" };
    const r = await 批入组申请(me, memberId, 同意 === true, 理由, 附言);
    if (r.ok && r.projectId && r.申请人 && r.申请于) {
      await 入组办结(r.projectId, r.申请人);
      const { 原因, 附 } = 原因和附(同意 === true, 理由, 附言);
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: r.projectId, summary: `${同意 === true ? "批准" : "拒绝"}${await 组员说法(r.projectId, r.申请人)}加入${原因 ? `；理由：${原因}` : ""}`, ...(原因 ? { detail: { 原因 } } : 附 ? { detail: { 附言: 附 } } : {}) });
      await 入组申请结果通知(r.projectId, r.申请人, r.项目名 ?? "", 同意 === true, r.申请于, 原因 || 附);
      刷新项目(r.projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：申请人撤回自己还没处理的入组申请（P-教练-28 申请人撤回；与负责人批同时来，谁先落库谁算，见 撤回入组申请） */
export async function 撤回项目入组申请(projectId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 撤回入组申请(me, projectId);
    if (r.ok) {
      await 入组办结(projectId, me.id);
      await recordAudit({ user: me, action: "delete", entity: "ProjectMember", entityId: projectId, summary: `撤回加入${await 组员说法(projectId, me.id)}的申请` });
      刷新项目(projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

export async function 换项目组员角色(memberId: string, roleId: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const m = await prisma.projectMember.findUnique({ where: { id: String(memberId ?? "") }, select: { projectId: true, userId: true, roleId: true } });
    const r = await 换组员角色(me, memberId, roleId);
    if (r.ok && m && (roleId || null) !== m.roleId) {
      const 角色 = roleId ? (await prisma.projectRole.findUnique({ where: { id: roleId }, select: { name: true } }))?.name : null;
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: m.projectId, summary: `${await 组员说法(m.projectId, m.userId)} 角色改成「${角色 ?? "不填"}」` });
      刷新项目(m.projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 移出项目组员(memberId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const m = await prisma.projectMember.findUnique({ where: { id: String(memberId ?? "") }, select: { projectId: true, userId: true } });
    const r = await 移出组员(me, memberId);
    if (r.ok && m) {
      await recordAudit({ user: me, action: "delete", entity: "ProjectMember", entityId: m.projectId, summary: `移出${await 组员说法(m.projectId, m.userId)}` });
      刷新项目(m.projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 这次改动碰到的每一块都得能改：公海 = 持有上限，超时回收 = 节点时限（再按节点拆），节点推进 = 必填字段
 * （「后台设置谁能改」，lib/enterprise/edit-perm-table.ts；老板总能改）
 */
async function 挡组织规则(me: { id: string; role: string }, 改: 规则改动): Promise<string | null> {
  const 块: [keyof 规则改动, 设置项名, string][] = [["公海", "持有上限", "项目持有上限"], ["超时回收", "节点时限", "各进程时限"], ["节点推进", "必填字段", "进程必填字段"], ["阶段", "阶段规则", "阶段结束状态叫法和往前推权限"],
    // 客户三态接的是超时回收的班，过同一道门：这一项「可选」是空，只有系统管理员能改（M-公海-20）
    ["三态", "节点时限", "客户三态规则"]];
  // 一块都没传就不过任何门，不能当「允许」放过去（10-29 权限枚举表扫出：空改动谁都能存一次规则、留审计）
  if (!块.some(([k]) => 改?.[k] !== undefined)) return "没有要改的规则";
  for (const [k, 项, 叫法] of 块) {
    if (改?.[k] === undefined) continue;
    const 挡 = await 挡改设置(me, 项);
    if (挡) return `${叫法}${挡}`;
  }
  return null;
}

/** 节点时限再按节点拆：销售管理 / 市场管理只能动自己那几个节点，开关只有老板、总管理员（edit-perm-table.ts 时限可改节点）；挡在 算组织规则 里，按合出来的实际改动判 */
async function 算规则参(me: { id: string; role: string }, 改: 规则改动, 看到的?: 看到的规则) {
  const [org, 配置] = await Promise.all([读组织(), 读改权限()]);
  return { 改, 看到的, 范围: 能改时限的节点(org, me, 配置), 选项: { 冷新口径开: 冷项目新口径开着() } };
}

/** 企业版组织规则（持有上限等）：不是企业版改不了；谁能改见 挡组织规则，每条默认关（lib/project-core/org-rules.ts）。
 *  看到的 = 页面打开时的那几张表：交了就按格合进最新的，同一格被别人改过就整笔不存（org-rules-merge.ts）；存成多回合出来的 表 */
export async function 改组织规则(改: 规则改动, 看到的?: 看到的规则) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 存了 = await 合着存组织规则(await 算规则参(me, 改, 看到的));
    if ("error" in 存了) return { ok: false as const, error: 存了.error };
    const { 旧, 新 } = 存了;
    // 摘要写「哪项从什么变成什么」（设置开关 N9，11-23）：原来按交了哪一块拼，改阶段开关时写成「往前推权限 X，改了 N 个阶段的结束状态叫法」；
    // 三态照旧用自己那套（每个天数都带改前 → 改后，M-公海-31）。detail 照旧存改后整份，开关总览拿相邻两行比
    const 说 = 改.三态 !== undefined ? 三态改动摘要(旧.三态, 新.三态) : 组织规则改动摘要(旧, 新);
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: "orgRules", summary: 说, detail: 新 });
    // 改了时长当场按新的扫一遍（老板保存前已经看过会回收几个）
    const 收回 = 改.超时回收 !== undefined ? await 公海超时收回(me) : 0;
    revalidatePath("/settings");
    if (收回) revalidatePath("/projects");
    return { ok: true as const, 收回, ...(看到的 && { 表: 规则表of(新) }) };
  } catch (e) { return 不在了(e); }
}

/** 老板保存超时回收设置前先看：按改完的规则，现在会有几个项目回到公海 */
export async function 预览超时回收(改: 规则改动, 看到的?: 看到的规则) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 算 = await 试算组织规则(await 算规则参(me, 改, 看到的));
    if ("error" in 算) return { ok: false as const, error: 算.error };
    const { 新 } = 算;
    return { ok: true as const, 个数: 新.超时回收.开 ? await 超时预览(新) : 0, 团队: false };
  } catch (e) { return 不在了(e); }
}

/**
 * 设置 →「客户回收」改天数前先看（PR10a）：按改完的天数，现在约有几位客户的状态会变、其中几位会到期进客户公海。
 * 三态关着 = 预览 null（关着改天数不重算任何人）。谁能看同 改组织规则 的三态那一块
 */
export async function 预览客户回收(改: 规则改动) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    if (改?.三态 === undefined) return { ok: false as const, error: "没有要改的客户回收设置" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 算 = await 试算组织规则(await 算规则参(me, 改));
    if ("error" in 算) return { ok: false as const, error: 算.error };
    const { 新 } = 算;
    return { ok: true as const, 预览: await 三态改天数预览(新.三态) };
  } catch (e) { return 不在了(e); }
}

/**
 * 项目详情里一条沟通的「…」菜单（10-29）。改、删都走客户页那一套（saveFollowUp / deleteFollowUp），规矩不另写：
 * 只认挂在这个项目上的沟通；同事的客户 / 虚线下属的客户（只读客户）改不了、删不了，和客户页不摆编辑删除一致。
 * 删 = 企业版软删，进「设置 → 回收站」，30 天内系统管理员、回收站副手能恢复
 */
async function 项目上的沟通(projectId: string, followUpId: string, 本人?: { id: string; role: string }) {
  if (typeof projectId !== "string" || typeof followUpId !== "string" || !projectId || !followUpId) return { ok: false as const, error: "这条沟通的信息不完整，刷新看看" };
  const 挂 = await prisma.followUpProject.findUnique({ where: { followUpId }, select: { projectId: true } });
  if (!挂 || 挂.projectId !== projectId) return { ok: false as const, error: "这条沟通不在这个项目上了，刷新看看" };
  const f = await prisma.followUp.findUnique({ where: { id: followUpId } });
  // 只负责项目、看不到客户的人改自己记的那条（T-0808）：限定层读不到，按「本人记、挂在自己负责的项目上」再认；30 分钟过没过由 saveFollowUp 里 本人限时改挡 核，过了说过了、不说不在了（T-0821）
  if (!f && 本人) {
    const 我的 = await 看全部(() => prisma.followUp.findFirst({ where: { id: followUpId, ownerId: 本人.id, deletedAt: null } }));
    if (我的 && (await 自己负责的项目(本人, 我的.customerId, projectId))) return { ok: true as const, f: 我的 };
  }
  if (!f && 本人 && (await 看不到客户改不了(本人, followUpId))) return { ok: false as const, error: 看不到客户改不了话 };
  if (!f) return { ok: false as const, error: "这条沟通已经不在了（可能在别处删了），刷新看看" };
  const c = await prisma.customer.findUnique({ where: { id: f.customerId }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } });
  if (!c) return { ok: false as const, error: "这位客户已经不在了，刷新看看" };
  const 只读档 = await 只读客户(defaultClient, c);
  // 改（给了 本人）：自己 30 分钟内记的这条，客户对我只读（项目组员）也先放过去，saveFollowUp 里 本人限时改挡 再核（11-19）
  const 我记 = 本人 && 有规矩("项目") ? 本人 : null; if (只读档 === "全" && !(我记 && 本人限时可改of(我记, f))) return { ok: false as const, error: 我记 && (await 本人过时了(我记, f)) ? 本人改沟通过时话 : await 只读话(defaultClient) };
  if (只读档 === "加跟进") return { ok: false as const, error: "这是同事的客户：只能新加沟通，改、删已有的请找负责人" };
  return { ok: true as const, f };
}

export type 改沟通输入 = {
  type: string; method?: string | null; /** 发起主体（企业版，11-01）：没带不动 */ initiator?: string | null; content: string; occurredAt: string; 版本?: string;
  /**
   * 下一步做什么 / 下一步时间（11-19 记录人 30 分钟内改）：都没带 = 不动、不校验（人没动下一步前端就不带）。只有 下一步跟着改of 成立
   * （这个项目最近一条、负责人自己记的、记的时候写过下一步、还在 30 分钟内）才认，改了同步回项目上的下一步和这条的下一步时间；
   * 不成立（比如页面开着时组员新记了一条）只丢掉下一步、沟通照存，回一句 提示
   */
  下一步?: string | null; 下一步时间?: string | null;
};

/** 这个项目最近记的一条沟通（按写入时刻；软删的不算）。下一步跟着改of 认它；改项目沟通 在事务里读（db 传 tx） */
async function 项目最近一条沟通(projectId: string, db: Pick<Prisma.TransactionClient, "followUpProject"> = prisma): Promise<string | null> {
  const r = await 看全部(() => db.followUpProject.findFirst({ where: { projectId, followUp: { deletedAt: null } }, orderBy: { followUp: { createdAt: "desc" } }, select: { followUpId: true } }));
  return r?.followUpId ?? null;
}

/** 改项目上的一条沟通：只改沟通方式、发起主体、时间、内容，别的格子（状态、时长、提醒、联系人、与会人）原样带回去 */
export async function 改项目沟通(projectId: string, followUpId: string, input: 改沟通输入) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "在项目上改沟通是企业版的功能，请去客户页改" };
    if (!input || typeof input !== "object") return { ok: false as const, error: "沟通信息格式不正确" };
    await 视图写拦("FollowUp.update"); const 查 = await 项目上的沟通(projectId, followUpId, me); // 切换视图先说只读，不去认这条在不在（T-0821）
    if (!查.ok) return 查;
    const f = 查.f;
    // 下一步跟着改（11-19）：带了才核填得对不对（核不过整次拒，同记的时候）；能不能跟着改放进存沟通的事务里再判（低-6）
    const 带下一步 = input.下一步 !== undefined || input.下一步时间 !== undefined;
    let 新下一步: { 文字: string | null; 时间: Date | null } | null = null;
    let 资格: { 写过: boolean; 能管: boolean } | null = null;
    if (带下一步) {
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, ownerId: true, pooledAt: true, result: true, phase: true, node: true, source: true, customerId: true, nextStepText: true } }));
      if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" }; const 换 = typeof input.下一步 === "string" ? await 公海码换回(input.下一步, p.nextStepText, p.customerId) : input.下一步 ?? ""; if (换 === null) return { ok: false as const, error: 打码不能存话 };
      const 规则 = await 生效组织规则();
      // 改沟通时只看阶段（结局不看，照原样）；仅记录用的不回收时不强制（X-147 待定 6）
      const 要下一步 = 记沟通要下一步时间(规则, { ...p, result: null });
      // 和记的时候同一套校验（项目详情「记一条」：下一步做什么必填，线索 / 商机阶段开了超时回收时间也必填）
      const 好 = 规整沟通({ type: input.type, method: input.method, initiator: input.initiator, content: input.content, occurredAt: input.occurredAt, 下一步: 换 || null, 下一步时间: input.下一步时间 ?? null } as 向导跟进, { 要下一步, 要下一步文字: true });
      if ("error" in 好) return { ok: false as const, error: 好.error };
      新下一步 = { 文字: 好.nextStepText, 时间: 好.nextStepAt };
      // 组织表、操作日志在事务外读好（事务里用全局连接读，单连接时会等到事务超时）
      资格 = { 写过: await 写过下一步(f.id), 能管: 能管项目(me, p, await 权限组织()) };
    }
    /** 事务里判下来：下一步没跟着改（资格丢了）就回一句提示；改了就记下留痕的料，存上后再写日志 */
    const 下一步结果: { 丢了: boolean; 痕: 下一步痕 | null; 顶下?: 被顶的下一步 | null } = { 丢了: false, 痕: null };
    const 顺带 = async (tx: Prisma.TransactionClient) => {
      if (!新下一步 || !资格) return;
      const p = await 看全部(() => tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true, pooledAt: true, result: true } }));
      const 成 = !!p && 下一步跟着改of(me, f, { ownerId: p.ownerId, 最近一条id: await 项目最近一条沟通(projectId, tx), 能管: 资格.能管 && !p.pooledAt && !p.result, 写过下一步: 资格.写过 });
      if (!成) { 下一步结果.丢了 = true; return; }
      下一步结果.顶下 = await 改前留下同事的(tx, me, projectId, f.id, 新下一步, new Date());
      下一步结果.痕 = await 改沟通的下一步(tx, projectId, f.id, 新下一步);
    };
    const r = await 改沟通时顺带(f.id, 顺带, () => saveFollowUp({
      id: f.id, customerId: f.customerId, type: input.type, method: input.method, initiator: input.initiator, content: input.content, occurredAt: input.occurredAt,
      title: f.title, status: f.status, durationMinutes: f.duration != null ? f.duration / 60 : null,
      dueAt: scheduleValue(f.dueAt, f.dueOn), dueHasTime: f.dueHasTime ?? undefined,
      contactId: f.contactId, opportunityId: f.opportunityId, participants: f.participants,
      版本: input.版本 ?? f.updatedAt.toISOString(),
    }));
    if (!r.ok) return r;
    const 痕 = 下一步结果.痕; if (痕) await 下一步办结([projectId]);
    if (痕) await recordAudit({
      user: me, action: "update", entity: "FollowUp", entityId: f.id,
      summary: `改了沟通：项目「${痕.项目}」上的一条沟通，改了${痕.改了.join("、")}（记录人本人提交后 30 分钟内修改，项目上的下一步跟着改）`,
      detail: { 项目: 痕.项目, 改了: 痕.改了, 本人限时改: true, 原下一步: 痕.原下一步, 原下一步时间: 痕.原下一步时间, ...带出下一步(projectId, 新下一步 && { nextStepText: 新下一步.文字, nextStepAt: 新下一步.时间 }, f.id, 留记of(下一步结果.顶下)) },
    });
    const 另记 = 下一步结果.顶下?.计划; if (另记) await recordAudit({ user: me, action: "create", entity: "FollowPlan", entityId: 另记.id, summary: `改项目「${痕?.项目 ?? ""}」上的沟通时，同事写的下一步另记成跟进计划` });
    刷新项目(projectId, f.customerId);
    return { ok: true as const, ...(下一步结果.丢了 ? { 提示: 下一步没同步话 } : 另记 ? { 提示: "同事写的那件下一步已另记成跟进计划" } : {}) };
  } catch (e) { return 不在了(e); }
}

/** 改项目下一步时间 的返回。新墙钟是北京墙钟「YYYY-MM-DD HH:mm」（中间也认 T），不是带时区的时刻串 */
export type 改项目下一步时间结果 = { ok: true } | { ok: false; error: string };

type 下一步时间写出 =
  | { ok: false; error: string }
  | { ok: true; 变了: false }
  | { ok: true; 变了: true; name: string; customerId: string; 原: Date | null; 沟通: string | null };

/**
 * 待办上的时间直接改（F-062 s3a）：写项目 nextStepAt，并同步「设出这条下一步的那条沟通」的 EntFollowUpMeta.nextAt。
 * 新墙钟按北京墙钟解析（time-fields.ts 北京墙钟转时刻），不看宿主时区。没变不写、不留痕。下一步文字不动，回收日不动。
 */
export async function 改项目下一步时间(projectId: string, 新墙钟: string): Promise<改项目下一步时间结果> {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false, error: "改项目下一步时间是企业版的功能" };
    if (typeof projectId !== "string" || !projectId) return { ok: false, error: "这个项目已经不在了，刷新看看" };
    const 新 = 北京墙钟转时刻(新墙钟);
    if (!新) return { ok: false, error: "下一步时间格式不对，请选日期和时刻" };
    // 组织表在事务外读（事务里再用全局连接读，单连接会等到事务超时），同 改项目沟通
    const org = await 权限组织();
    const 写出: 下一步时间写出 = await 查完再写(async (tx) => {
      const p = await 看全部(() => tx.project.findUnique({
        where: { id: projectId },
        select: { id: true, name: true, ownerId: true, pooledAt: true, result: true, nextStepAt: true, customerId: true },
      }));
      if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
      if (p.pooledAt) return { ok: false, error: "这个项目在公海里，先领取再改" };
      if (p.result) return { ok: false, error: `这个项目已经结束（${p.result}），不能改下一步时间` };
      if (!能改项目下一步时间(me, p, org)) return { ok: false, error: 只看换话(org, me.id, "只有项目负责人能改") };
      // 没变不写。早于今天的拦截放在这之后：待办原样存回去（逾期的点开没改钟点）不算改
      if ((p.nextStepAt?.getTime() ?? null) === 新.getTime()) return { ok: true, 变了: false };
      const 新日 = 时刻转北京墙钟(新)?.slice(0, 10);
      const 今日 = beijingDay(new Date());
      if (!新日 || 新日 < 今日) return { ok: false, error: 下一步不能早于今天 };
      const 沟通 = await 设出下一步的沟通(tx, projectId, p.nextStepAt);
      if (沟通) await tx.entFollowUpMeta.update({ where: { followUpId: 沟通 }, data: { nextAt: 新 } });
      await tx.project.update({ where: { id: projectId }, data: { nextStepAt: 新 } });
      return { ok: true, 变了: true, name: p.name, customerId: p.customerId, 原: p.nextStepAt, 沟通 };
    });
    if (!写出.ok || !写出.变了) return 写出.ok ? { ok: true } : 写出;
    const 原字 = 写出.原 ? (时刻转北京墙钟(写出.原) ?? 写出.原.toISOString()) : 空值符;
    const 新字 = 时刻转北京墙钟(新) ?? 新.toISOString();
    await recordAudit({
      user: me, action: "update", entity: "Project", entityId: projectId,
      summary: `编辑项目「${写出.name}」：下一步时间 ${原字} → ${新字}`,
      detail: { 下一步时间: { 原: 写出.原?.toISOString() ?? null, 新: 新.toISOString() }, 沟通: 写出.沟通 },
    });
    await 下一步办结([projectId]);
    刷新项目(projectId, 写出.customerId);
    return { ok: true };
  } catch (e) { return 不在了(e); }
}

/** 删项目上的一条沟通：企业版软删进回收站（11-09 起不给本人撤回，找回走回收站） */
export async function 删项目沟通(projectId: string, followUpId: string) {
  try {
    await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "在项目上删沟通是企业版的功能，请去客户页删" };
    await 视图写拦("FollowUp.update"); const 查 = await 项目上的沟通(projectId, followUpId);
    if (!查.ok) return 查;
    const r = await deleteFollowUp(followUpId, 查.f.customerId);
    if (!r.ok) return r;
    刷新项目(projectId, 查.f.customerId);
    return { ok: true as const };
  } catch (e) { return 不在了(e); }
}

/** 项目页记沟通框问一次同客户上一条（E-843 状态条说「复制」，和客户页 读同客户上一条 同一份读法，见 lib/enterprise/copy-hint.ts） */
export async function 读客户上一条(customerId: string, 内容: string): Promise<{ ok: true; 复制: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (await 别线公海只读(me, customerId)) return { ok: false, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
    return await 读客户复制上一条(me, customerId, 内容);
  } catch (e) { return 不在了(e); }
}
