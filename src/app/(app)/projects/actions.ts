"use server";

/**
 * 团队版项目模式 1a 的写（2026-10-23，D-31）。开关关着时每个动作都直接拦，一行不写。
 * 规矩在 lib/project-core/nodes.ts、读写在 lib/project/db.ts、建档向导在 lib/project/wizard.ts，这里只管登录、开关、操作日志和刷新。
 */
import { 自己负责的项目 } from "@/lib/biz-core/own-project-follow";
import { 额度话 } from "@/lib/biz-core/release-cap-words";
import { 单条退回预告 } from "@/lib/enterprise/return-judge";
import { 公海码换回, 打码不能存话 } from "@/lib/biz-core/pool-mask-restore";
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
import { 规整沟通, 下一步不能早于今天, type 向导跟进 } from "@/lib/project/wizard";
import { 读客户复制上一条 } from "@/lib/enterprise/copy-hint";
import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { 带待办勾 } from "@/lib/biz-core/carry-tasks";
import { 改沟通的下一步, 设出下一步的沟通, type 下一步痕 } from "@/lib/project-core/follow-next-step-write";
import { 项目动作口 } from "@/packs/project-actions";
import { 项目口 } from "@/packs/project-steps";
import { 切金额待核 } from "@/lib/project/amount-pending";
import { 核无效原因附件, 要附件佐证, 凭证附件编号 } from "@/lib/biz-core/invalid-attach-gate";
import { 读必填数据, 有效沟通差of, 往前推不给, 能改节点, 上级只推, 直属才推, 只有负责人改进程, 改节点, 终止进程, 勾交付, 交付项们 } from "@/lib/project/db";
import { 改项目 } from "@/lib/flows/edit-project";
import type { 交付项 } from "@/lib/project/db";
import { 领取公海项目 } from "@/lib/flows/claim-pool-project";
import { 放回公海 } from "@/lib/flows/release-to-pool";

import { 删项目 } from "@/lib/flows/delete-project-flow";
import { 能管项目, 能改项目下一步时间 } from "@/lib/biz-core/project-can";

import { 负责人可推 } from "@/lib/project-core/org-rules";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 有规矩 } from "@/lib/house-rules"; import { 退放 } from "@/lib/biz-core/pool-word";
import { 只看换话 } from "@/lib/biz-core/permissions";
import { 读组织, 权限组织 } from "@/lib/biz-core/org";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 验证待办通知, 项目被删通知, 项目放回公海通知 } from "@/lib/enterprise/notice-sources";
import { 记沟通要下一步时间 } from "@/lib/project-core/timeout";
import { 项目按必填走, 节点推进管, 按必填走, 还差 as 必填还差, 必填叫法 } from "@/lib/biz-core/required";
import { 是导入项目 } from "@/lib/project-core/imported-db";
import { 字典of, 是交付 } from "@/lib/project-core/stage-dict";

import { 要写原因, 改节点问题, 本套位置, 节点序号, 是往前推, 下一步, type 位置 } from "@/lib/project-core/nodes";
import { 记必填拦截, 认入口 } from "@/lib/biz-core/required-block"; import { 计整次 } from "@/lib/biz-core/step-timing";
import { 企业版推进关, 缺本节点沟通 } from "@/lib/biz-core/stage-gates";
import { 待分配占位 } from "@/lib/biz-core/await-assign";
import type { 谁 as 验证谁 } from "@/lib/project/lead-verify";
import { 改送市场复核 } from "@/lib/project/lead-verify-terminate";
import { saveFollowUp, deleteFollowUp } from "@/actions/customer-detail-actions";
import { scheduleValue } from "@/lib/schedule-date";
import { 收原因, 项目退回缺原因 } from "@/lib/biz-core/reason-write";
import { 合无效原因 } from "@/lib/flows/end-reason";

import { 起链话 } from "@/lib/enterprise/reply-overdue";
import { 项目链接们 } from "@/lib/biz-core/project-links"; import { 名字打过码 } from "@/lib/biz-core/name-mask";
import { 下一步办结 } from "@/lib/enterprise/notice-settle";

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

/**
 * 补画像撤销 / 逐项退回的入口（操作记录、项目画像那块用）：转给 dashboard/apply 的 undoProposal，
 * 和回执是同一个撤回函数、同一套权限校验（只限确认写入的本人）。动态引入：apply 那边已经引了本文件，不能静态互引
 */
export async function 撤回补画像Action(projectId: string, 号: string, 项们?: string[]) {
  const { undoProposal } = await import("@/app/(app)/dashboard/apply");
  return undoProposal({ kind: "project_profile", customerId: "", projectId: String(projectId ?? ""), 号: String(号 ?? "") }, 项们);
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
