"use server";

/**
 * 客户页「新建项目」（企业版项目模式，2026-10-29，定稿 P5 待定 16）：给这位已有的客户再建一个项目，客户自动带上。
 * 建档向导（projects/new）是「客户 + 联系人 + 项目 + 首条沟通」一笔新建，不认已有客户；这里只建后两样，规矩照向导：
 *   项目那几格、首条沟通 —— lib/project/wizard.ts 的 规整项目 / 规整沟通（同一份）
 *   跟进节点 —— 和向导企业版那段同一套（线索阶段的节点，新建只能落在线索验证及之前，11-05）
 *   负责人在职、指派给别人算持有上限、开了超时回收必填下一步时间 —— 同 建档向导
 *   落库 —— 项目、第一行节点变更、首条沟通挂项目、沟通编号、沟通标记、客户最近跟进只往后挪（同 lib/project/from-lead.ts）
 * 分配方式（11-01 会议 §3「新增项目时新增字段分配方式」）：和向导同一套（lib/project/after-create-assign.ts）。
 *   指定分配 = 负责人是选的那位；其余先建在我名下，建好按分配方式走（自动分配没分出去 = 留在新线索待分配；暂不分配 = 记在我名下、潜客培育自己跟进，不标待分配，P-转-03）。
 *   没传（老调用）= 和原来一样：负责人直接选，不记分配方式、建好不再动。
 *   客户负责人一般不动（P-转-03）；市场名下的客户首次分给销售算转客户（X-18），指定、自动、老弹窗同一条（lib/enterprise/market-transfer.ts）
 * 业务线（A1，11-01 16:1x）：内贸 / 外贸 / 暂不分配三选一，带了分配方式（企业版新弹窗）就必填；没传分配方式的老调用不要求
 * 项目所在地（11-02）：选填，四格 + 详细地址，规整同编辑项目；弹窗按所在地给业务线建议，人确认（提交即确认），服务端不按地址改线
 */
import { 认记号, 只办一次, 占号办, 事务里记, 记回执, type 记号, type 记下的, type 改过了 } from "@/lib/enterprise/submit-once";
import { 领取顺带 } from "@/lib/enterprise/claim-carry"; import { 领取 } from "../pool-actions"; import { 记项目沟通Action } from "../../projects/actions";
import { 查重领取记沟通, 最近的在推项目, 接着存核记 } from "@/lib/enterprise/dedupe-claim"; import { 名字打码还原 } from "@/lib/name-phone"; import { maskPhone } from "@/lib/utils"; import { 公海打码号 } from "@/lib/pool-phone-mask";
import { 首条沟通闸 } from "@/lib/enterprise/follow-contact-gate"; import { 记成进程话, type 缺联系人 } from "@/lib/enterprise/follow-contact-gate-words"; import { 建时记进程 } from "@/lib/project-core/process-note";
import { 新建跨线问题, 新建别线问题, 定时建前问题 } from "@/lib/enterprise/owner-same-line-new"; import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 判后售, 后售客户们, 显示节点名 } from "@/lib/project-core/after-sale";
import { 可记沟通项目们, 沟通都不能记话 } from "@/lib/project/follow-needs-project";
import { 要确认一键话 } from "@/lib/project-core/follow-needs-project-text";
import { 记沟通要下一步时间 } from "@/lib/project-core/timeout";
import { 签首条附件票 } from "@/lib/enterprise/first-follow-ticket";
import { revalidatePath } from "next/cache";
import { prisma, defaultClient } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 不能当负责人 } from "@/lib/owners";
import { 自建不接收问题, 过渡建 } from "@/lib/enterprise/receive-create";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 同事的客户, 只读话, 看全部, 教练可建项目, 在教练建事务里, type 教练建事务状态 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 起链话 } from "@/lib/enterprise/reply-overdue";
import { 只是限时句 } from "@/lib/enterprise/claim-prompt-text";
import { 权限组织 } from "@/lib/enterprise/org";
import { 公海客户先领取话 } from "@/lib/project-core/pool-rules";
import { 没设业务角色, 只读角色, 只读话of, 只看的人, 只看某人话 } from "@/lib/enterprise/permissions";
import { 认跟进方式 } from "@/lib/enterprise/dict";
import { 规整项目, 规整沟通, 项目来源默认, type 向导项目, type 向导跟进 } from "@/lib/project/wizard";
import { 项目名上限 } from "@/lib/project-core/wizard";
import { 新数据渠道不行 } from "@/lib/enterprise/channel-main";
import { 企业版字典, 第一个节点 } from "@/lib/project-core/nodes";
import { 记沟通标记 } from "@/lib/project-core/stage-gates";
import { 带出下一步 } from "@/lib/enterprise/follow-next-step";
import { 记沟通编号 } from "@/lib/project-core/followup-meta";
import { 新项目默认值 } from "@/lib/project-core/proj-fields";
import { 项目变了 } from "@/lib/enterprise/assign-write";
import { 新项目所在地 } from "@/lib/project/profile-rules";
import { 持有上限起点, 写前核上限 } from "@/lib/project/db";
import { 整批或不做, 整批超上限 } from "@/lib/project-core/db";
import { 客户跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 会分出去, 标签相反话 } from "@/lib/enterprise/owner-same-line-core";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 客户存了推项目 } from "@/lib/project/auto-advance";
import { 客户状态自动, 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 新项目起点 } from "@/lib/project/first-node-db";
import { 记卡记号, 记分配完, 带分配 } from "@/lib/enterprise/ai-card-once";
import { 定分配方式, 建好再分, 认新建定时 } from "@/lib/project/after-create-assign";
import { 新建指定方向挡 } from "@/lib/enterprise/assign-direction-pick";
import { 指定问题, 指定满额问题 } from "@/lib/enterprise/assign-eta";
import { 项目分给你通知, 同事待分配随客户通知, type 留下的活 } from "@/lib/enterprise/notice-sources";
import { 记新建指定分配 } from "@/lib/enterprise/direct-assign";
import { 算市场转客户, 转客户给销售 } from "@/lib/enterprise/market-transfer";
import { 算市场建给销售, 市场分配进线索验证 } from "@/lib/enterprise/market-assign-node";
import { 数进手的持有项目 } from "@/lib/enterprise/carry-over-db"; import { 按客户打过码 } from "@/lib/enterprise/name-mask";
import type { 转走项目预览 } from "@/lib/carry-over";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 认业务线, 业务线不认得, 业务线必填, 项目业务线, type 项目线 } from "@/lib/enterprise/assign-line";
import { 按区域分配of, 默认分配方向, 认分配方向, type 分配方向 } from "@/lib/enterprise/customer-region";
import { 客户号们, 本人线of } from "@/lib/enterprise/assign-direction-db";
import type { 线 } from "@/lib/enterprise/lead-assign"; import { 挡缺手机号 } from "@/lib/enterprise/wa-need-phone";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 首条未计入 } from "@/lib/enterprise/tri-state-detail";
import { 规整附件摘要, 沟通无意义挡 } from "@/lib/enterprise/meaningless-follow"; import { 写了下一步标记 } from "@/lib/enterprise/follow-edited";
import type { 沟通附件 } from "@/lib/enterprise/tri-state-quota";
import { 要待确认, 记待确认, 申请收尾 } from "@/lib/enterprise/share-confirm";
import { 规整指定回复 } from "@/lib/project-core/time-fields";
import { 客户引, 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 新建后定线 } from "@/lib/enterprise/flow-line";
import { 清历史隐藏标记 } from "@/lib/enterprise/history-hide";
import { 记重复标记 } from "@/lib/enterprise/meaningless-dup";
import { 市场判定闸, 落市场判定, 市场判定终止, 终止免下一步 } from "@/lib/enterprise/market-judge-entry";
import { 合成建档提示, 判不合格 } from "@/lib/enterprise/market-judge-core";
import { 取新项目分配数据, 取建项目带走的项目, 教练建只自己话, type 新项目分配数据 as 分配数据 } from "@/lib/project/customer-new-data";
import { 一键不行话, 查能一键建培育, 一键分配方式, type 能一键 } from "@/lib/project/quick-project-check";
import { 认节点和回复, 有同名项目, 查同名项目, type 同名项目信息 } from "@/lib/project/create-checks";
import { 领前打码 } from "@/lib/project/claim-mask"; import { 项目模式没开提示 } from "@/lib/business-tab-name";
export type { 能一键 };
export type 新项目分配数据 = 分配数据;

export type 给客户建项目输入 = {
  customerId: string;
  项目: 向导项目;
  跟进: 向导跟进;
  /** 项目挂哪位联系人；不给 = 这位客户的主要联系人（没有就不挂） */
  联系人Id?: string | null;
  /** 首条那句话记成项目进程（几位联系人时人点的；客户没联系人服务端自己定） */
  记进程?: boolean;
  /** 弹窗里给首条沟通挑了截图 / 附件（11-18）：交了 true 才回附件票，同 建档向导 */
  要传附件?: boolean;
  /** 首条沟通挑的附件类型（附件建好后才传）：不算有效沟通的判断要带上 */ 附件摘要?: 沟通附件;
  /** 已取消（T-0760）：旧页面可能还会交，不认，照建普通项目 */
  仅记录用?: boolean;
  /** T-1214：给了这一格（true / false）= 要查同名：这位客户名下有同名、还没结束的项目，false 先拦下提示，true = 看过提示了照建。没给（AI 卡、一键）不查 */
  照建?: boolean;
  /** T-1214 提交号：表单打开时生成；同一号再来认回上次，不重建（lib/enterprise/submit-once.ts） */
  提交号?: string;
};

export type 领取并保存输入 = Omit<给客户建项目输入, "项目" | "仅记录用" | "提交号"> & {
  提交号: string;
  /** 不给 = 没开项目：照旧补潜客培育，沟通和下一步记到它上面 */
  项目?: 向导项目;
  带待办?: boolean;
};
export type 领取并保存结果 =
  | { ok: true; customerId: string; 客户名: string; projectId: string; followUpId: string | null; 附件票?: { followUpId: string; 票: string }; 提示?: string; 沟通限时?: string; 待确认?: boolean; 转走?: boolean; 看不到客户了?: boolean; 未计入?: string; AI复核中?: true; 已认回?: true }
  | { ok: false; error: string; 缺联系人?: 缺联系人; 同名项目?: true; 同名?: 同名项目信息; 已建好?: { projectId: string; customerId?: string } };

type 结果 = { ok: true; projectId: string; followUpId?: string | null; 已认回?: true; 提示?: string; 待确认?: boolean; 转走?: boolean; 看不到客户了?: boolean; 附件票?: { followUpId: string; 票: string }; 未计入?: string; AI复核中?: true } | { ok: false; error: string; 缺联系人?: 缺联系人; 同名项目?: true; /** 撞上的那个项目：回包丢了再点时认是不是自己刚建的（年龄用服务端时钟算，不比两边的钟） */ 同名?: 同名项目信息; /** 同一提交号、内容改过：上次建好的那个 */ 已建好?: { projectId: string; customerId?: string } };

/** 客户页「新增项目」弹窗打开时取：能用的分配方式、按业务角色的默认值、是不是销售（A6 / A9），业务线默认带客户的（A1）。看不到的客户 / 没开 = null */
export async function 新项目分配数据(customerId: string): Promise<新项目分配数据 | null> {
  return 取新项目分配数据(customerId);
}

/** 客户页新建项目之前列出会一起转走的项目（口径见 lib/project/customer-new-data.ts） */
export async function 建项目带走的项目(customerId: string, 项目: Parameters<typeof 取建项目带走的项目>[1]): Promise<转走项目预览> {
  return 取建项目带走的项目(customerId, 项目);
}

/** 指派给别人超了持有上限：「超了上限，」后面那半句 */
const 建项目超上限尾 = "项目没有建；先推进或退回一些，或者换一位负责人";

export async function 给客户建项目(输入: 给客户建项目输入): Promise<结果> {
  if (!输入?.提交号) return 建给客户(输入);
  const me = await requireUser();
  const 记号 = 认记号(me.id, 输入.提交号, 要比的("建项目", 输入));
  return 只办一次<结果>(记号, (上) => 认回(me.id, 上, 输入.要传附件), () => 建给客户(输入, false, undefined, 记号));
}

/** 提交号比内容：看过同名提示、挑没挑附件票不算改了内容 */
const 要比的 = (哪条: string, { 提交号: _号, 照建: _照, 要传附件: _传, ...内容 }: Partial<给客户建项目输入> & { 带待办?: boolean }) => ({ 哪条, ...内容 });

async function 认回(meId: string, 上: 记下的, 要传附件?: boolean): Promise<结果> {
  const 票 = 要传附件 === true && 上.followUpId ? { followUpId: 上.followUpId, 票: await 签首条附件票(meId, 上.followUpId) } : null;
  return { ...(上.回执 as { 转走?: true; 看不到客户了?: true } | undefined), ok: true, projectId: 上.projectId!, followUpId: 上.followUpId ?? null, 已认回: true, ...(票 ? { 附件票: 票 } : {}) };
}

class 没领到 extends Error {}
const 没领到话 = "这位客户刚被别人领走了，没领到";

/**
 * T-1214 公海「领取并保存」：领取、建项目（或补的潜客培育）、首条沟通、下一步放进一个事务，任一步不成整笔回滚、客户仍在公海。
 * 领取的拦法和原话照 领取 本身（先预检一遍，再在它的事务里写）。什么都没填的只领取仍走 领取。
 */
export async function 领取并保存(输入: 领取并保存输入): Promise<领取并保存结果> {
  const me = await requireUser();
  if (!有规矩("项目") || (await getBusiness()).projectMode !== true) return { ok: false, error: 项目模式没开提示 };
  if (!输入 || typeof 输入 !== "object" || typeof 输入.customerId !== "string" || !输入.跟进) return { ok: false, error: "项目信息不完整，关掉重新填一次" };
  const customerId = 输入.customerId;
  const 记号 = 认记号(me.id, 输入.提交号, 要比的("领取", 输入));
  if (!记号) return { ok: false, error: "页面是旧的，刷新后再提交" };
  const 名 = async () => {
    const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: 显名列 }));
    return c ? 全称或显名(c) : "";
  };
  const 齐 = async (r: 结果, 限时?: string): Promise<领取并保存结果> =>
    r.ok ? { ...r, followUpId: r.followUpId ?? null, customerId, 客户名: await 名(), ...(限时 ? { 沟通限时: 限时 } : {}) } : r;
  return 只办一次<领取并保存结果>(记号, async (上) => 齐(await 认回(me.id, 上, 输入.要传附件)), async () => {
    try {
      // 客户已经在自己名下（上次领成了、回包丢了，改过内容换号再存）：不再领，接着存；放在领取预检前，免得被暂停自领之类拦住
      const 已归我 = !!(await 看全部(() => prisma.customer.findFirst({ where: { id: customerId, salesOwnerId: me.id, pool: null }, select: { id: true } })));
      if (已归我 && 输入.项目) return 齐(await 建给客户({ ...输入, 项目: 输入.项目, 提交号: undefined }, false, undefined, 记号));
      const 预 = 已归我 ? null : await 领取顺带.run({ 预检: true }, () => 领取([customerId], 输入.带待办));
      if (预 && !预.ok) return { ok: false, error: 预.error };
      let 限时: string | undefined;
      /** 在领取那个事务里跑 写；领取拒了 / 超上限回那句话 */
      const 领着写 = async <T,>(写: (tx: Prisma.TransactionClient, 培育?: string) => Promise<T>, 不补培育?: true): Promise<{ ok: true; 值: T } | { ok: false; 超: string }> => {
        let 出值: { 值: T } | undefined;
        if (已归我) return { ok: true, 值: await prisma.$transaction((tx) => 写(tx)) };
        try {
          // 建项目那条：新建的和客户带着的公海项目合起来核持有上限，超了要说清为什么是这个数
          const 超限尾 = 不补培育 ? "客户带着的公海项目和这次新建的项目一起算，所以客户没领、项目没建；先推进或退回一些再领" : undefined;
          const l = await 领取顺带.run({ 不补培育, 超限尾, 然后: async (tx, 出) => {
            if (出.到.length !== 1) throw new 没领到(没领到话);
            出值 = { 值: await 写(tx, 出.记下.培育?.[0]) };
          } }, () => 领取([customerId], 输入.带待办));
          if (!l.ok) return { ok: false, 超: l.error };
          限时 = l.沟通限时;
        } catch (e) {
          if (e instanceof 没领到) return { ok: false, 超: e.message };
          throw e;
        }
        return 出值 ? { ok: true, 值: 出值.值 } : { ok: false, 超: 没领到话 };
      };
      if (输入.项目) return 齐(await 建给客户({ ...输入, 项目: 输入.项目, 提交号: undefined }, false, (写) => 领着写((tx) => 写(tx), true), 记号), 限时);

      // 没开项目：记到补的潜客培育上（客户原来就有项目的，记到带出来的最近那个在推项目）
      const 认 = await 认跟进方式(输入.跟进);
      if ("error" in 认) return { ok: false, error: 认.error };
      const 要下一步 = 记沟通要下一步时间(await 生效组织规则(), { phase: "线索", node: 企业版字典.节点们.线索[0], result: null, source: null });
      const 跟进 = 规整沟通(认, { 要下一步, 叫法: "首条", 要下一步文字: 要下一步 });
      if ("error" in 跟进) return { ok: false, error: 跟进.error };
      // 无意义沟通不能保存（F-052）：同 记项目沟通Action
      const 无意义 = await 沟通无意义挡(跟进.content, 认.type, { 标题: 认.额外?.title ?? null, 附件: 规整附件摘要(输入.附件摘要) });
      if (无意义) return { ok: false, error: 无意义 };
      const 缺号 = await 挡缺手机号({ 沟通: 跟进, 记录人: me.id, customerId, 新项目: { bizLine: null, ownerId: me.id } });
      if (缺号) return 缺号;
      const 首联 = await 首条沟通闸(customerId, 跟进.type, { 联系人Id: 输入.联系人Id ?? undefined, 记进程: 输入.记进程 });
      if (首联 && !首联.ok) return 领前打码(首联);
      const 记进程 = !!首联?.记进程, 记不了 = await 接着存核记(已归我 ? me : null);
      const 记 = await 领着写(async (tx, 培育) => {
        const projectId = 培育 ?? (await 最近的在推项目(tx, customerId, me.id));
        if (!projectId) throw new 没领到(`这位客户名下没有能挂沟通的在推项目${已归我 ? "" : "，这次没领"}`); const 拒 = await 记不了(tx, projectId); if (拒) throw new 没领到(拒);
        let followUpId: string | null = null;
        if (记进程) {
          const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { node: true } });
          await 建时记进程(tx, { projectId, node: p.node, ownerId: me.id, content: 跟进.content, occurredAt: 跟进.occurredAt });
        } else followUpId = (await 查重领取记沟通(tx, me.id, projectId, 跟进, new Date(), !!培育, 首联?.contactId)) || null;
        if (跟进.nextStepAt || 跟进.nextStepText) await tx.project.update({ where: { id: projectId }, data: { nextStepAt: 跟进.nextStepAt ?? null, nextStepText: 跟进.nextStepText ?? null } });
        await 事务里记(tx, 记号, { customerId, projectId, followUpId });
        const 项 = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, phase: true } });
        return { projectId, followUpId, 项 };
      });
      if (!记.ok) return { ok: false, error: 记.超 };
      const { projectId, followUpId, 项 } = 记.值;
      // 写法照 记项目沟通Action：带出下一步，删这条沟通时项目上的下一步才认得回来
      await recordAudit({
        user: me, action: "create", entity: followUpId ? "FollowUp" : "Project", entityId: followUpId ?? projectId,
        summary: `在项目「${项.name}」上记了一条${记进程 ? "项目进程" : "沟通"}（${项.phase}阶段）`,
        ...(跟进.nextStepAt || 跟进.nextStepText ? { detail: { ...写了下一步标记, ...带出下一步(projectId, 跟进, followUpId ?? undefined) } } : {}),
      });
      await 存沟通后重算三态(customerId);
      revalidatePath("/projects");
      revalidatePath(`/projects/${projectId}`);
      const 附件票 = 输入.要传附件 === true && followUpId ? { followUpId, 票: await 签首条附件票(me.id, followUpId) } : null;
      return 齐({ ok: true, projectId, followUpId, ...(记进程 ? { 提示: 记成进程话(输入.要传附件) } : {}), ...(附件票 ? { 附件票 } : {}), ...(followUpId ? await 首条未计入(followUpId, 规整附件摘要(输入.附件摘要)) : {}) }, 限时);
    } catch (e) {
      if (e instanceof 没领到) return { ok: false, error: e.message };
      return 不在了(e);
    }
  });
}

/** 「只记到现有项目」带提交号的那一条：写入照 记项目沟通Action，同一号不记第二条 */
export async function 记项目沟通一次(提交号: string, ...参: Parameters<typeof 记项目沟通Action>): Promise<Awaited<ReturnType<typeof 记项目沟通Action>> | 改过了> {
  const me = await requireUser();
  const [projectId, input, 卡点, 附件摘要] = 参;
  // 下一步版（T-1472）不算内容：重试时版可能已经变了，还是同一条
  const { 下一步版: _版, ...内容 } = input;
  const 记号 = 认记号(me.id, 提交号, { 哪条: "记现有", projectId, input: 内容, 卡点, 附件摘要 });
  if (!记号) return 记项目沟通Action(...参);
  return 占号办(记号, projectId, () => 记项目沟通Action(...参));
}

/** 写入时发现客户已经有在推项目了（一键建培育那条路）：整笔回滚，由 一键建培育项目 改用已有的那个 */
class 已有在推项目 extends Error {}

/**
 * 给已有客户建项目的唯一收口（向导 = 给客户建项目，一键 = 一键建培育项目）。不导出：浏览器只能走那两个。
 * 一键（T-0763）只有三处不同：不带首条沟通（人马上接着记）、事务里先核「现在仍没有在推项目」、一键不行话 那几种人不走一键。
 * 持有上限同向导：自己建不拦，只拦指派给别人（M-公海-18）
 */
async function 建给客户(
  输入: 给客户建项目输入, 一键 = false,
  /** 领取并保存：给了 = 这位客户这一笔里归我，写的那一段放进领取的事务（拦法按归我以后判，领取自己的拦法在它那边） */
  领?: <T>(写: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<{ ok: true; 值: T } | { ok: false; 超: string }>,
  记号?: 记号 | null,
): Promise<结果 & { 已有?: true }> {
  try {
    const me = await requireUser();
    if (!有规矩("项目") || (await getBusiness()).projectMode !== true) return { ok: false, error: 项目模式没开提示 };
    if (!输入 || typeof 输入 !== "object" || typeof 输入.customerId !== "string" || !输入.项目 || !输入.跟进) {
      return { ok: false, error: "项目信息不完整，关掉重新填一次" };
    }
    const customerId = 输入.customerId;
    // 限定层：看不到的客户查不到；同事的 / 虚线下属的客户只读，不给建
    const 客户 = await prisma.customer.findUnique({ where: { id: customerId }, select: { ...显名列, channelId: true } });
    if (!客户) return { ok: false, error: "这位客户已经不在了（或你看不到），刷新看看" };
    // 兼教练已加入该客户项目组的，建项目按项目组员放行（P-教练-26）
    const 同事的 = !领 && (await 同事的客户(defaultClient, customerId));
    const 教练建 = 同事的 && (await 教练可建项目(defaultClient, customerId));
    if (同事的 && !教练建) return { ok: false, error: await 只读话(defaultClient) };
    // 11-05：公海里的客户不能直接建项目，先领取（建了项目客户还挂在公海、负责人还是空，见 V3.5.1 P-公海-08）
    if (!领 && (await prisma.customerPool.findUnique({ where: { customerId }, select: { customerId: true } }))) return { ok: false, error: 公海客户先领取话 };

    // 11-02：只认业务角色。没设的、管理员（只读）不给建
    const org = await 权限组织();
    if (!org || 没设业务角色(org, me.id)) return { ok: false, error: "你还没有业务角色，不能改数据，请找总管理设置" };
    if (只读角色(me, org)) return { ok: false, error: 只读话of(me, org) };
    if (只看的人(org, me.id)) return { ok: false, error: 只看某人话 }; // T-0929：不能建，也不能借指定负责人把客户转走
    // 兼教练放行的这一件（同事的客户下建项目）：负责人只许本人，分配方式只许「个人自持」「暂不分配」。
    // 客户在市场手里时指定 / 自动分配会触发转客户（X-18），把同事的客户连名下项目一起转走；公海、定时、指定别人同理不给
    const 不走一键 = 一键 ? await 一键不行话(me, org) : null;
    if (不走一键) return { ok: false, error: 不走一键 };
    if (教练建) {
      const 方式 = 输入.项目.分配方式;
      const 只自己 = (方式 === undefined || 方式 === null || 方式 === 3 || 方式 === 4) && (!输入.项目.ownerId || 输入.项目.ownerId === me.id) && !输入.项目.定时分配;
      if (!只自己) return { ok: false, error: 教练建只自己话 };
    }
    const 分配 = 输入.项目.分配方式 === undefined || 输入.项目.分配方式 === null ? null : await 定分配方式(me, 输入.项目);
    if (分配 && "error" in 分配) return { ok: false, error: 分配.error };
    let 指定分配名 = 分配?.i === 0 ? 分配.名 : null;
    // 没带分配方式、负责人又不是自己 = 指定给别人：照「指定分配」查能不能用
    if (!分配 && 输入.项目.ownerId && 输入.项目.ownerId !== me.id) {
      const 指定 = await 定分配方式(me, { 分配方式: 0, ownerId: 输入.项目.ownerId });
      if ("error" in 指定) return { ok: false, error: 指定.error };
      指定分配名 = 指定.名;
    }
    // 指定分配时间（11-17 PR3）：选了「指定时间」= 先建在我名下待分配（定时），到点再分
    const 定时 = 分配 ? 认新建定时(分配, 输入.项目.定时分配, 输入.项目.ownerId) : null;
    if (定时 && "error" in 定时) return { ok: false, error: 定时.error };
    if (定时?.接手人) {
      const 接 = await prisma.user.findUnique({ where: { id: 定时.接手人 }, select: { active: true } });
      if (!接?.active) return { ok: false, error: "项目负责人不存在或已停用，请选一位在职成员" };
      const 问题 = (await 不能当负责人(定时.接手人)) ?? (await 指定问题(org, 定时.接手人));
      if (问题) return { ok: false, error: 问题 };
      指定分配名 = null;
    }
    // 指定分配以外（和定时的指定分配）：先建在我名下，建好再按分配方式走
    const 项目输入 = !分配 || (分配.i === 0 && !定时) ? 输入.项目 : { ...输入.项目, ownerId: me.id };
    if (!项目输入.ownerId) return { ok: false, error: "请选项目负责人" };
    // 公海里打过码的名字被表单填成项目名：换回真名
    const 项目 = 规整项目({ ...项目输入, name: typeof 项目输入.name === "string" ? 名字打码还原(项目输入.name, 全称或显名(客户), [maskPhone, 公海打码号]) : 项目输入.name }, me.id);
    if ("error" in 项目) return { ok: false, error: 项目.error };
    // 项目来源（P-删-03「新建项目默认带客户的来源，建时可选、建完锁」，审核 11-18 P1-1）：另选了就用选的（得是还启用着、不是历史渠道的，同建档向导），
    // 没选跟客户来源
    const 项目来源 = 项目来源默认(输入.项目.channelId, 客户.channelId);
    if (项目来源 && 项目来源 !== 客户.channelId) {
      const 不行 = await 新数据渠道不行(项目来源);
      if (不行) return { ok: false, error: 不行 === "停用" ? "项目来源这个渠道不存在或已停用，换一个" : 不行 };
    }
    // 项目所在地（11-02，选填）：和编辑项目同一套规整；没填五格都是 null
    const 地 = 新项目所在地(输入.项目.所在地);
    if (!地.ok) return { ok: false, error: 地.error };
    // 指定回复时间（11-17，选填）：和建档向导同一份规整（lib/project-core/time-fields.ts）
    const 回复 = 规整指定回复(输入.项目.指定回复开始, 输入.项目.指定回复结束);
    if (!回复.ok) return { ok: false, error: 回复.error };
    // 业务线：企业版新弹窗（带了分配方式）必填三选一。
    // 市场成员（按岗位）选自动分配（P-转-26，用户 11-17）：不用选、交了也不认，按客户区域定（客户地址空看项目所在地）；都空 = 项目不记线，自动分配两条线都算
    let 业务线: 项目线 | null | undefined;
    /** 市场成员自动分配的分配方向（11-18）：算一次，记业务线、建好再分 都用这一个（审核 11-18 P2-4）；手动改的另存 assignDir（P0-1） */
    let 建档方向: 分配方向 | undefined;
    let 手选方向: 线 | undefined;
    if (分配?.i === 1 && 按区域分配of(org, me.id)) {
      // 分配方向（11-18）：弹窗里改过按改的（只认内贸 / 外贸）；没改按 客户区域 → 项目所在地 → 客户的号 → 本人事业部
      const 向 = 认分配方向(输入.项目.分配方向);
      if (!向.ok) return { ok: false, error: 向.error };
      手选方向 = 向.线;
      const 址 = await prisma.customer.findUnique({ where: { id: customerId }, select: { addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, bizLine: true } });
      if (向.线 && (址?.bizLine === "内贸" || 址?.bizLine === "外贸") && 址.bizLine !== 向.线) return { ok: false, error: 标签相反话(址.bizLine) }; // 1212A-70i：手选方向和客户标的线相反 = 拒
      建档方向 = 向.线 ? { 线: 向.线, 来源: "手动" } : 默认分配方向({ 客户: 址, 项目: 地.值, 号们: await 客户号们(customerId), 本人线: await 本人线of(org, me.id), 标签线: 址?.bizLine });
      业务线 = 建档方向.线;
    } else {
      业务线 = 认业务线(输入.项目.业务线);
      if (业务线 === undefined) return { ok: false, error: 业务线不认得 };
      if (分配 && !业务线) return { ok: false, error: 业务线必填 };
    }
    const 规则 = await 生效组织规则();
    const 认 = 一键 ? null : await 认跟进方式(输入.跟进);
    if (认 && "error" in 认) return { ok: false, error: 认.error };
    const 落 = 认节点和回复(输入.跟进);
    if ("error" in 落) return { ok: false, error: 落.error };
    // 首条沟通的下一步（时间 + 计划）：开了超时回收要填（timeout.ts 记沟通要下一步时间）
    const 要下一步 = 记沟通要下一步时间(规则, { phase: "线索", node: 落.节点, result: null, source: null }) && !(await 终止免下一步(me, 输入.项目.市场判定));
    const 跟进 = 认 && 规整沟通(认, { 要下一步, 叫法: "首条", 要下一步文字: 要下一步 });
    if (跟进 && "error" in 跟进) return { ok: false, error: 跟进.error };
    const 缺号 = await 挡缺手机号({ 沟通: 跟进, 记录人: me.id, customerId, 新项目: { bizLine: 业务线, ownerId: 项目.ownerId } }); if (缺号) return 缺号; // 市场判定（E-951）：给已有客户建项目也是建一条新线索（线索阶段项目 + 首条沟通），开关开着、操作人是市场成员时同样要选好去向（合格 / 不合格按去向推出）
    const 市场判 = await 市场判定闸(me, 输入.项目.市场判定, { 分配方式: 分配?.i ?? -1, 下一步已填: !!跟进?.nextStepText, 指定给自己: 输入.项目.分配方式 === 0 && 分配?.i === 3 });
    if (!市场判.ok) return { ok: false, error: 市场判.error };

    const 负责人 = await prisma.user.findUnique({ where: { id: 项目.ownerId }, select: { name: true, active: true } });
    if (!负责人?.active) return { ok: false, error: "项目负责人不存在或已停用，请选一位在职成员" };
    const 不行 = (await 不能当负责人(项目.ownerId)) ?? (分配 && 过渡建(分配.i, 定时) ? null : await 自建不接收问题(me.id, 项目.ownerId));
    if (不行) return { ok: false, error: 不行 };
    // 指定给别人，客户在市场手里、接手的是销售：算转客户（X-18，和自动分配同一条）
    const 指定给别人 = 指定分配名 !== null && 项目.ownerId !== me.id;
    // 直接指定给别人：和建档向导、新线索列表同一条（11-18 第 8 题 B，审核追加）——只给参与状态正常的销售 / 销售管理
    if (指定给别人) {
      const 问题 = (await 指定问题(org, 项目.ownerId)) ?? (await 指定满额问题(项目.ownerId));
      if (问题) return { ok: false, error: 问题 };
    }
    // 1212A-70（E-1246-回）：销售、销售管理、条线总管理不能在别人的客户下新建别线的项目；客户归我（存量跨线）、项目线跟客户线一样的照常建
    if (org) {
      const 现 = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true, bizLine: true, pool: { select: { customerId: true } } } }));
      const 客 = 领 && 现 ? { ...现, salesOwnerId: me.id, pool: null } : 现;
      const 别线 = await 新建别线问题(me.id, 业务线, "项目", { 客户线: 客?.salesOwnerId === me.id ? 客.bizLine : null, 分出去: 会分出去({ 分配方式: 分配?.i, 负责人: 定时?.接手人 ?? 项目.ownerId, 我: me.id }) }); // 市场成员分得出去的放行（E-1535）
      if (别线) return { ok: false, error: 别线 };
      const 到点不行 = await 定时建前问题(定时, 客, 业务线); // T-0784：到点一定分不出去的，建前就拒
      if (到点不行) return { ok: false, error: 到点不行 };
    }
    // 市场成员指定分配先定方向（P-转-26，11-20）：直接指定的负责人、「指定时间」到点的接手人都要在所选方向（业务线内贸 / 外贸）能挑的人里
    const 指定的人 = 定时?.接手人 ?? (指定给别人 ? 项目.ownerId : null);
    if (指定的人) {
      const 方向不符 = await 新建指定方向挡(me, org, 指定的人, 业务线);
      if (方向不符) return { ok: false, error: 方向不符 };
      const 跨线 = await 新建跨线问题(me.id, 指定的人, 业务线); // 1212A-70：新建时指定给别人，按所选业务线判
      if (跨线) return { ok: false, error: 跨线 };
    }
    const 读客户 = (db: Parameters<typeof 转客户给销售>[0]) => 看全部(() => db.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } }));
    const 市场转客户 = !领 && 指定给别人 && 算市场转客户(org, await 读客户(prisma), 项目.ownerId);

    const 选的 = 输入.联系人Id
      ? await prisma.contact.findFirst({ where: { id: String(输入.联系人Id), OR: [{ customerId }, { customerLinks: { some: { customerId } } }], deletedAt: null }, select: { id: true } })
      : await prisma.contact.findFirst({ where: { customerId, isPrimary: true }, select: { id: true } });
    if (输入.联系人Id && !选的) return { ok: false, error: "选的联系人已经不在这位客户名下了，刷新后再选" };
    // 沟通须有联系人（T-0727）：项目照建，只定首条那句话算沟通还是项目进程；几位联系人认不出来的让人当场点
    const 首联 = 跟进 ? await 首条沟通闸(customerId, 跟进.type, { 联系人Id: 输入.联系人Id ? 选的?.id : undefined, 记进程: 输入.记进程 }) : null;
    if (首联 && !首联.ok) return 领 ? 领前打码(首联) : 首联;
    const 记进程 = !!首联?.记进程;
    const 联系人 = 首联?.contactId ? { id: 首联.contactId } : 选的;

    // 共享确认（1213A-H10）：自建项目、客户是别人负责的 → 项目和首条沟通先藏起来待客户负责人确认（开关关着 / 不触发 = 待.待 为 false，下面逐字照旧）
    const 待 = 领 ? { 待: false as const } : await 要待确认({ 我: me.id, 项目负责人: 项目.ownerId, 客户id: customerId, 分配方式: 分配?.i, 定时: !!定时, 指定给别人 });
    // 待确认的项目先藏着，记不了沟通；反复点还会申请好几次：一键不走，让人从「新建项目」申请
    if (一键 && 待.待) return { ok: false, error: 要确认一键话 };
    const 状态开 = await 客户状态自动();
    // 算转客户的：换负责人之前钉住老签约（事务外，它用全局连接）
    if (市场转客户) await 钉住老签约();
    // 持有上限（M-公海-18）：指派给别人时核，和建在同一个事务里（11-11），超了整笔回滚、项目没建
    // 兼教练放行的这一件：建项目连带的首条沟通、最近跟进落在这位同事的客户上，数据层按「同事客户下只放项目」会拦，
    // 所以只放开这两步（followUp.create、customer.updateMany），别的写（联系人、待办、附件、别的项目）照拦；放开前事务内再核一次他仍是这位客户项目组的 JOINED 成员
    const 放 = <T,>(f: () => Promise<T>): Promise<T> => (教练建 ? 看全部(f) : f());
    // 兼教练这一条路径：事务里挂「教练建项目这笔」标记，数据层按它再卡一道——只许改这一个新项目、这位客户的最近跟进 / 客户状态，别的项目、联系人、待办、客户其他字段一律拒（team-scope.ts 核教练建事务的写）
    const 教练状态: 教练建事务状态 = { 客户: customerId };
    const 写 = (tx: Prisma.TransactionClient) => 在教练建事务里(教练建, 教练状态, async () => {
      // 一键：写入这一刻再核一遍（连点、两人同时点，后到的看得到先到的；含同事负责、我看不到的）
      if (一键 && (await 看全部(() => tx.project.count({ where: { customerId, result: null, ...项目不在公海, deletedAt: null } })))) throw new 已有在推项目();
      // 事务里再判一次；转走后我可能就看不到这位客户了，这一段放开范围（同 分项目给）
      const 现客户 = 指定给别人 ? await 读客户(tx) : null;
      const 转这位 = !!现客户 && 算市场转客户(org, 现客户, 项目.ownerId);
      // 1212A-70i：判出要把客户一起转过去，客户的线也要和接手人同线（判线和写入在同一事务；不过 = 整笔不建）。
      // 客户没标线又在市场手里的，按这次项目的线判，不按市场负责人的线推
      if (转这位) {
        const 跨线 = await 客户跨线问题(项目.ownerId, [customerId], tx, org, undefined, 业务线 === "内贸" || 业务线 === "外贸" ? 业务线 : null);
        if (跨线) throw new 整批超上限(跨线);
      }
      if (项目.ownerId !== me.id) {
        // 新建的是线索阶段，算 1 个；市场转客户时客户上同事待分配的项目随客户一起进手，照接待分配一起数。
        // 市场自己的项目跟着客户走不算（同接待分配），所以写之前数、只数这两样（写前核上限）
        const 起 = await 持有上限起点(tx, 规则, 项目.ownerId);
        const 另进 = 起 && 转这位 ? await 数进手的持有项目([customerId], 项目.ownerId, { 同事待分配: true }, tx) : 0;
        await 写前核上限(tx, 起, 1 + 另进, "分配", 建项目超上限尾);
      }
      // 隐藏潜客培育开着且分配方式是暂不分配：落线索验证（first-node-db.ts，M-节点-12 ①）
      const 起点节点 = (await 新项目起点(分配?.名 ?? 指定分配名, { 原节点: 落.节点, db: tx })).node;
      if (教练建) {
        // 落库前在事务里再核一次（建项目那一笔之前）：中途退组 / 客户删了 / 进了公海 = 整笔回滚（项目和首条沟通都不落）
        const 仍在组 = await 看全部(async () => (await tx.projectMember.count({ where: { userId: me.id, inviteStatus: "JOINED", project: { customerId, deletedAt: null } } })) > 0
          && !!(await tx.customer.findUnique({ where: { id: customerId }, select: { id: true } })) && !(await tx.customerPool.findUnique({ where: { customerId }, select: { customerId: true } })));
        if (!仍在组) throw Object.assign(new Error("你已不在这位客户的项目组里（或客户已删除 / 进了公海），项目没有建；刷新看看"), { code: "CRM_READONLY" });
      }
      if (输入.照建 === false) {
        const 撞名 = await 查同名项目(tx, me.id, customerId, 项目.name, !!领);
        if (撞名) throw 撞名;
      }
      const p = await tx.project.create({
        data: {
          ...项目, ...(业务线 ? { bizLine: 业务线 } : {}), ...(手选方向 ? { assignDir: 手选方向 } : {}), ...地.值, ...回复.值, customerId, contactId: 联系人?.id ?? null, creatorId: me.id, phase: "线索", node: 起点节点, ...(待.待 ? { deletedAt: 待.申请于 } : {}),
          nextStepAt: 跟进?.nextStepAt ?? null, nextStepText: 跟进?.nextStepText ?? null,
          // 分配方式：选了的那一项；没选、指定给别人的记「指定分配」。项目来源：另选的，没选带客户来源（P-删-03 建时可选，审核 11-18 P1-1）
          ...新项目默认值(true, { 分配方式: 分配?.名 ?? 指定分配名, 项目来源 }),
        },
      });
      教练状态.项目 = p.id;
      await tx.projectNodeLog.create({ data: { projectId: p.id, userId: me.id, toPhase: "线索", toNode: 起点节点 } });
      await 项目变了(tx, [customerId]); // 1213A-B4：客户分配方式跟项目走
      await 落市场判定(tx, 市场判.判, { projectId: p.id, userId: me.id, at: new Date() });
      // 没有对接联系人：记成项目进程，客户最近跟进时间不动
      if (跟进 && 记进程) {
        await 放(() => 建时记进程(tx, { projectId: p.id, node: 起点节点, ownerId: me.id, content: 跟进.content, occurredAt: 跟进.occurredAt }));
        if (待.待) await 记待确认(tx, { projectId: p.id, followUpId: null, customerId, creatorId: me.id, contactId: 联系人?.id ?? null, 申请于: 待.申请于, 终止原因: 市场判.判?.原因 ?? null });
      }
      const f = !跟进 || 记进程 ? null : await 放(() => tx.followUp.create({
        data: { type: 跟进.type, method: 跟进.method, initiator: 跟进.initiator, content: 跟进.content, occurredAt: 跟进.occurredAt, title: "", status: "已完成", customerId, contactId: 联系人?.id ?? null, ownerId: me.id, ...(待.待 ? { deletedAt: 待.申请于 } : {}) },
      }));
      if (跟进 && f) {
        // 二期（P-沟通-16 ③）：重复标记 + 无效标记都记（不属于 E-562 待定的那 4 个入口）
        await 记重复标记(tx, f.id);
        // 建项目带出的首条沟通（M-公海-54：建项目 + 首条沟通合计 1 次，补录早日期也回满额度，tri-state-quota.ts 额度沟通日of）
        await tx.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: 起点节点, withProjectCreate: true } });
        await 记沟通编号(tx, f.id, p.id, 跟进.nextStepAt);
        await 记沟通标记(tx, f.id, p.id, "线索", false);
        // 这位可能有更晚的跟进：只往后挪，不往回改
        if (待.待) await 记待确认(tx, { projectId: p.id, followUpId: f.id, customerId, creatorId: me.id, contactId: 联系人?.id ?? null, 申请于: 待.申请于, 终止原因: 市场判.判?.原因 ?? null });
        else await 放(() => tx.customer.updateMany({
          where: { id: customerId, OR: [{ lastFollowAt: null }, { lastFollowAt: { lt: 跟进.occurredAt } }] },
          data: { lastFollowAt: 跟进.occurredAt },
        }));
      }
      // 补填旧日期的首条沟通不推进 lastFollowAt，也要清。兼教练在同事的客户下建：不动同事的项目——这位客户不在公海（上面已拦），历史隐藏标记只在公海页起作用，
      // 新建的这一个项目本来就没有标记，所以这条路径不清（同事项目上的标记留给公海 / 领取那几条原有入口清）
      // 待确认期间不清（藏着的项目没算进最近跟进；同意那一笔会清）
      if (!教练建 && !待.待) await 清历史隐藏标记(tx, customerId);
      const 转 = 现客户 && 转这位
        ? await 看全部(() => 转客户给销售(tx, customerId, 现客户.salesOwnerId, 项目.ownerId, me.id, 指定分配名!))
        : undefined;
      const 留下: 留下的活 | undefined = 转?.留下;
      // 市场指定给销售：刚建的项目选在潜客培育的进线索验证（审核 11-18，market-assign-node.ts）。
      if (指定给别人 && 算市场建给销售(org, me.id, 项目.ownerId)) await 市场分配进线索验证(tx, [p.id], 项目.ownerId, me.id);
      // 企业版客户状态跟着项目算：多了一个项目（没项目的客户从空变潜在）
      await 看全部(() => 跟着项目重算(tx, 状态开, [customerId]));
      if (记号) await 事务里记(tx, 记号, { customerId, projectId: p.id, followUpId: f?.id ?? null });
      await 记卡记号(tx, me.id, { 记录: p.id, 客户: customerId, 项目: p.id, 种类: "项目", ...(待.待 ? {} : 带分配(分配, 项目.name, 业务线, 定时, 建档方向)) }); // T-1361：AI 建客户卡「记到这位客户上」
      return { projectId: p.id, followUpId: f?.id ?? null, 留下, 同事待分配: 转?.同事待分配 ?? [] };
    });
    const 建 = 领 ? await 领(写) : await 整批或不做(() => prisma.$transaction(写));
    if (!建.ok) return { ok: false, error: 建.超 };
    const { projectId, followUpId, 留下, 同事待分配 } = 建.值;
    // 待确认：只记「申请」日志、通知客户负责人，下面建好再分 / 通知 / 起链等都等同意后才有；返回的话让建的人知道要等确认
    if (待.待 && 跟进) {
      // 首条沟通的截图 / 附件：待确认期间也签票（凭票认首条沟通 认得这条藏着的沟通），建的人当场传上去；同意后跟着首条沟通一起出现
      const 待票 = 输入.要传附件 === true && followUpId ? { followUpId, 票: await 签首条附件票(me.id, followUpId) } : null;
      return { ok: true, projectId, 提示: [记进程 ? 记成进程话(输入.要传附件) : null, await 申请收尾(me, { projectId, 项目名: 项目.name, customerId, 客户负责人: 待.客户负责人, 申请于: 待.申请于, 下一步: 跟进 })].filter(Boolean).join("；"), 待确认: true, ...(待票 ? { 附件票: 待票 } : {}) };
    }

    await recordAudit({
      user: me, action: "create", entity: "Project", entityId: projectId,
      summary: `客户页${一键 ? "一键" : ""}新建${一键 ? "培育" : ""}项目「${项目.name}」（客户${客户引(客户)}，负责人 ${负责人.name}${分配 ? `，分配方式「${分配.名}」` : ""}）${一键 ? "" : 记进程 ? "，首句记为项目进程" : "，连同首条沟通"}`,
      detail: { 项目: 项目.name, 客户: 全称或显名(客户), 负责人: 负责人.name, 金额: 项目.amount, 币种: 项目.currency, 节点: 落.节点, ...(分配 ? { 分配方式: 分配.名 } : {}), ...(分配?.i === 3 && 输入.项目.分配方式 === 0 ? { 原选: "指定分配（负责人是自己，按 P-转-32 记暂不分配）" } : {}), ...(留下 ? { 客户转给: 负责人.name } : {}), ...(跟进 ? 带出下一步(projectId, 跟进) : {}) },
    });
    // 转走了：这位客户我可能已经看不到了，放开范围，不然推进被拦、静默跳过（同 建档向导）
    if (留下) await 看全部(() => 客户存了推项目(me, customerId, { 新建的: projectId }));
    else await 客户存了推项目(me, customerId, { 新建的: projectId });
    // 客户三态：建项目带了首条跟进，马上重算这位的钟（关着不查库，出错不影响建项目）
    await 存沟通后重算三态(customerId);
    revalidatePath("/projects");
    revalidatePath(`/projects/${projectId}`);
    revalidatePath(`/customers/${customerId}`);
    // 流转线（32G）：新增按建的人所在事业部写下（自动分配那一刻再按方向写），要在 建好再分 之前
    await 新建后定线(projectId, me.id);
    const 分了 = 分配 ? await 建好再分(me, 分配, projectId, 项目.name, 业务线, 定时, 建档方向) : null;
    if (分配) await 记分配完(me.id);
    // 自动 / 公海 / 暂不分配 建好再分 自己管（返回对象）；指定别人走这里，自己留着函数里不发
    if (!分了) await 项目分给你通知(me, 项目.ownerId, projectId, 项目.name, customerId, 留下);
    // 市场成员新建项目当场指定给销售 = 指定分配，记进分配数（11-18，direct-assign.ts）；建好再分 那几种走分配线索自己记
    if (!分了 && 项目.ownerId !== me.id) await 记新建指定分配(me, projectId);
    if (同事待分配.length) await 同事待分配随客户通知(me.id, 项目.ownerId, 同事待分配);
    // 市场判定判不合格选终止：建好后走现有终止进程；没成功把话带回去，项目和判定已记
    const 终止话 = await 市场判定终止(me, 市场判.判, projectId);
    const 去向0 = { ...(分了 ?? {}), ...(留下 ? { 提示: `已指派给 ${负责人.name}`, 转走: true } : {}) };
    const 去向 = 终止话 || (市场判.判?.结论 === 判不合格 && 市场判.判.去向 === "终止") ? { ...去向0, 提示: 合成建档提示(市场判.判, 终止话, (去向0 as { 提示?: string }).提示) } : 去向0;
    // 分走之后这位客户我可能看不到了（市场转给销售）：弹窗据此离开客户页，留着刷新就是 404
    const 还看得到 = !去向.转走 || !!(await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }));
    // 回包丢了再点：认回时把转走了带回去，页面别给打不开的客户链接
    if (记号 && 去向.转走) await 记回执(记号, { 转走: true, ...(还看得到 ? {} : { 看不到客户了: true }) });
    // 首条沟通的截图 / 附件（11-18）：同 建档向导，建好这一刻签票给录入人
    const 附件票 = 输入.要传附件 === true && followUpId ? { followUpId, 票: await 签首条附件票(me.id, followUpId) } : null;
    // 建项目成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：自建的链按首条 30 / 60 / 90；指定给别人 / 自动分配走了的不写
    const 起话 = 有规矩("项目") && !去向.转走 ? await 起链话([projectId]) : null;
    const 提示们 = 起话 || 记进程 ? { 提示: [记进程 ? 记成进程话(输入.要传附件) : null, 去向.提示, 起话].filter(Boolean).join("；") } : {};
    return { ok: true, projectId, followUpId, ...去向, ...提示们, ...(还看得到 ? {} : { 看不到客户了: true }), ...(附件票 ? { 附件票 } : {}), ...(followUpId ? await 首条未计入(followUpId, 规整附件摘要(输入.附件摘要)) : {}) };
  } catch (e) {
    if (e instanceof 有同名项目) return { ok: false, error: e.message, 同名项目: true, 同名: e.同名 };
    if (e instanceof 已有在推项目) return { ok: false, error: 沟通都不能记话, 已有: true };
    return 不在了(e);
  }
}

/** 记沟通那几处摆不摆「建一个培育项目」（口径见 lib/project/quick-project-check.ts） */
export async function 能一键建培育(customerId: string): Promise<能一键> {
  return 查能一键建培育(customerId);
}

/** 项目们 = 建好（或已有）、我能记沟通的在推项目；进程 = 新项目那格显示的名字（客户成交过写后售培育，库里仍是潜客培育）；提示 = 限时那句「请在 X 前记录一条有效沟通」（和向导同一处算，E-577） */
export type 一键建结果 = { ok: true; projectId: string; 项目们: { id: string; name: string }[]; 进程: string; 提示?: string; 已有?: true } | { ok: false; error: string };

/**
 * 一键建普通培育项目（T-0763，Even E-1511 / E-1512）：客户名下没有在推项目、记不了沟通时，人点一下建一个，接着记。
 * 项目名用客户名、业务线跟客户标签（没标按负责人的线），同 补潜客培育；其余全走 建给客户。已经有在推项目了就不建，有我能记的直接用它
 */
export async function 一键建培育项目(customerId: string): Promise<一键建结果> {
  try {
    const me = await requireUser();
    const 客户 = typeof customerId === "string" && customerId ? await prisma.customer.findUnique({ where: { id: customerId }, select: { ...显名列, bizLine: true } }) : null;
    if (!客户) return { ok: false, error: "这位客户已经不在了（或你看不到），刷新看看" };
    const 我线 = (await prisma.entMember.findUnique({ where: { userId: me.id }, select: { line: true } }))?.line ?? null;
    const 业务线 = 客户.bizLine === "内贸" || 客户.bizLine === "外贸" ? 客户.bizLine : 项目业务线({ ownerId: me.id }, new Map([[me.id, { line: 我线 }]]));
    const r = await 建给客户({
      customerId,
      项目: { name: 全称或显名(客户).trim().slice(0, 项目名上限) || 第一个节点.node, ownerId: me.id, 业务线, 分配方式: await 一键分配方式(me) },
      跟进: { 节点: 第一个节点.node } as 向导跟进,
    }, true);
    if (!r.ok && !r.已有) return { ok: false, error: r.error };
    const 们 = (await 可记沟通项目们(me, customerId)).可记;
    const 用 = r.ok ? 们.find((p) => p.id === r.projectId) : 们[0];
    if (!用) return { ok: false, error: r.ok ? "项目已建好，刷新后再记沟通" : 沟通都不能记话 };
    const p = await prisma.project.findUnique({ where: { id: 用.id }, select: { phase: true, node: true, result: true, createdAt: true } });
    // 向导的提示还会带「暂不分配」之类说明，这里只要限时那句
    const 限时 = r.ok ? (r.提示 ?? "").split("；").filter(只是限时句).join("；") : "";
    const 后售 = !!p && 判后售(p, (await 后售客户们([customerId])).get(customerId));
    return { ok: true, projectId: 用.id, 项目们: await 按客户打过码(们.map((x) => ({ id: x.id, name: x.name })), customerId), 进程: 显示节点名(p?.node ?? 第一个节点.node, 后售), ...(限时 ? { 提示: 限时 } : {}), ...(r.ok ? {} : { 已有: true as const }) };
  } catch (e) {
    return 不在了(e);
  }
}
