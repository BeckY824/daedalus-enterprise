/** 公海领取、分配、查重领取共用的几样（从 customers/pool-actions.ts 搬出，T-1798）：不带 "use server"，不是可直接调用的动作 */
import { 读冷却设置 } from "@/lib/biz-core/return-cooldown-db";
import { revalidatePath } from "next/cache";
import { 客户跨线问题 } from "@/lib/biz-core/owner-same-line";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/biz-core/org";
import { 在事务里领公海项目们, type 领项目上下文 } from "@/lib/flows/claim-pool-project";
import { 持有上限起点, 整批核上限 } from "@/lib/biz-core/holding-cap";
import { 能恢复 } from "@/lib/biz-core/permissions";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 带走并记下在事务里, 带走公海项目, type 带走的 } from "@/lib/enterprise/carry-over-db";
import { 公海规则 } from "@/lib/project-core/pool-rules";
import { 公海分配痕 } from "@/lib/biz-core/carry-tasks";
import { 换人带待办开着, type 重开的 } from "@/lib/project-core/carry-tasks";
import { 出公海删行 } from "@/lib/pool-exit-row";
import { 有规矩 } from "@/lib/house-rules";
import { 在事务里分公海项目们, type 分项目上下文 } from "@/lib/enterprise/pool-assign-projects";
import { 整批或不做, 整批超上限 } from "@/lib/project-core/db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 记接手冷却 } from "@/lib/enterprise/pool-assign-avoid";
import { 查完再写 } from "@/lib/check-then-write";
import { 交接中的客户 } from "@/lib/biz-core/handover-db";
import { Prisma } from "@/generated/prisma";
import { 零项目客户补潜客培育 } from "@/lib/biz-core/nurture";
import { 系统分配方式 } from "@/lib/biz-core/proj-fields";
import { 写项目公海捞取 } from "@/lib/biz-core/pool-way";
import { 写公海捞取, type 出公海原值 } from "@/lib/biz-core/customer-assign-way";
import { 恢复过要计数, 仍在项目公海的最晚一条, 记恢复分配, 预读恢复时段 } from "@/lib/enterprise/restore-count";
import { 进出公海重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 读客户状态, 项目的客户们, 原状态记到出公海痕 } from "@/lib/biz-core/cust-status-undo";

export function 刷新(ids: string[]) {
  revalidatePath("/customers");
  revalidatePath("/pool");
  if (ids.length === 1) revalidatePath(`/customers/${ids[0]}`);
  revalidatePath("/dashboard");
}

/** 能恢复的人（系统管理员、回收站副手）自己点「恢复」就行，不叫他去找系统管理员（T-0896） */
export const 先恢复话 = async (me: Awaited<ReturnType<typeof requireUser>>) => (能恢复(me, await 权限组织()) ? "先点「恢复」" : "要系统管理员先恢复");

/**
 * 公海客户出手（领取、分配公海共用）：一个事务里逐位出公海归 给、名下的活带过来、名下线索公海里的项目一起归他，
 * 领取时一起勾的项目行也在这个事务里领（项目），分配时一起勾的项目行也在这个事务里分（分项目）。持有上限整批核（M-公海-18，11-10 用户定）：动手前记下名下原有几个，全部写完再数，
 * 超了就抛 整批超上限、整个事务回滚，一个都不出公海（回 ok: false + 那句话）；并发的两次后到的那次整批失败（事务一个接一个跑）。
 * 能不能领只看事务里「还在公海、客户还在、没标无效」：被人先领走的、刚标了无效的跳过，不算没领成的那批。
 * 团队范围同步的顺序照旧：每位先改负责人、最后删公海那一行。
 * 补培育（企业版项目模式，调用方事务外判好 要补潜客培育）：出了公海、名下一个项目都没有的（回收站里的也算有），同一个事务里补一个潜客培育项目
 * （M-公海-14：客户公海里能零项目，出来就得带 1 个），负责人 = 给、创建人 = 操作人；在核持有上限之前建，+1 一起算进上限（M-公海-18），
 * 超了整批不出公海、也不补。补的 id 记进 记下.培育，撤销时没动过的删掉
 */
export async function 公海客户出手(
  ids: string[], 给: string, 操作人: string, kind: "claim" | "pool-assign", 带待办: boolean | undefined,
  项目?: { me: Parameters<typeof 在事务里领公海项目们>[1]; 上下文: 领项目上下文; ids: string[] },
  分项目?: { ids: string[]; 上下文: 分项目上下文 },
  补培育 = false,
  /**
   * 查重领取（F-016）用：补的潜客培育记哪种分配方式（不给按 kind 定）；然后 = 同一个事务里、核持有上限之前再做的那几样
   *（新建线索项目、记分配、写沟通），抛错整笔回滚、一个都不出公海；公海项目痕 = 带出线索公海的项目那行 pool-claim 的原因开头（不给：管理分出去的记 公海分配痕）
   */
  附?: { 补的方式?: string; 公海项目痕?: string; 超限尾?: string; 然后?: (tx: Prisma.TransactionClient, 出: { 到: 出公海原值[]; 记下: 带走的; 公海项目: string[] }) => Promise<void> },
  /** 公海页分配（分配公海）传：恢复过的客户计本月已分、查满额（E-666 七，restore-count.ts）；查重领取自己记，不传 */
  恢复计数?: { way: string; 查额: boolean }, 冷挡?: Map<string, string>,
) {
  const 规则 = await 生效组织规则();
  const 冷却 = await 读冷却设置(); await 预读恢复时段(); // 事务前读好，事务里不再走全局缓存读（E-926）；恢复分配事务里记 slot 要同步取时段，公司日历也事务前读好（restore-count.ts）
  const 线组织 = kind === "pool-assign" ? await 权限组织() : null; // 1212A-70f：组织事务外读好传进事务里的判线（公海领取不拦，只有公海分配判）
  return 整批或不做(() => 查完再写(async (tx) => {
    // 1212A-70f：判线和写入在同一个事务里（事务外那道只是提前报错）：整批不分，话由 整批或不做 回给调用方
    if (线组织) { const 跨线 = await 客户跨线问题(给, ids, tx, 线组织); if (跨线) throw new 整批超上限(跨线); }
    // 动手前记下这几位（客户行 + 项目行的客户）存的客户状态，事务末尾记到这一下的出公海留痕上，撤销时原样还回（cust-status-undo.ts）
    const 动手时 = new Date();
    const 原状态 = await 读客户状态(tx, [...ids, ...(await 项目的客户们(tx, [...(项目?.ids ?? []), ...(分项目?.ids ?? [])]))]);
    const 起 = await 持有上限起点(tx, 规则, 给);
    // 插入时项目号还空着的分配行。下面只给本事务确实补了培育的那几位按 id 补号，其余保持空
    const 待补号: { 客户: string; 出参: { 行id?: string } }[] = [];
    /*
      看全部（团队版业务员，lib/team-scope.ts）：业务员能领，是因为这位在公海里；删掉公海那一行之后、负责人改成我之前，
      他在业务员眼里「不见了」——限定着读会读不到。能不能领只看事务里还在公海，不用再限定
    */
    let 上一刻 = 0, 本批 = 0;
    const 客户部分 = await 看全部(async () => {
      const 到: 出公海原值[] = [];
      for (const id of ids) {
        const 池 = await tx.customerPool.findUnique({ where: { customerId: id }, select: { at: true } });
        if (!池) continue;
        const c = await tx.customer.findUnique({ where: { id }, select: { salesOwnerId: true, poolInvalidAt: true } });
        // 客户没了、查完到这一刻之间被标了无效（企业版统一公海）：不领
        if (!c || (有规矩("公海") && c.poolInvalidAt) || (冷挡 && (await 记接手冷却(冷挡, id, 给, 操作人, tx, 冷却)))) continue; // 接手人冷却以写库这一刻为准（T-1104）
        // 领取行和分配记录写同一时刻，一批里每位不重：撤销按它认是哪一次分配（退公海已分，T-0875）
        const 时刻 = new Date((上一刻 = Math.max(Date.now(), 上一刻 + 1)));
        // 恢复也是分配（E-666 七）：恢复过的客户，公海页分给他算本月已分、满额整批拦（和整包指定分配同一把尺）；要在删公海那一行之前判。
        // 项目号：还在项目公海的，插入时就写最晚入池那条；没有则先空着，等下面补培育后再按这行 id 补（F593）
        if (恢复计数 && 有规矩("公海") && (await 恢复过要计数(tx, id))) {
          const 项目号 = await 仍在项目公海的最晚一条(tx, id);
          const 出参: { 行id?: string } = {};
          const 满 = await 记恢复分配(
            tx,
            { 给, 操作人, 原: c.salesOwnerId || null, projectId: 项目号, way: 恢复计数.way, 查额: 恢复计数.查额, 时刻, 本批 },
            项目号 ? undefined : 出参,
          );
          if (满) throw new 整批超上限(满);
          本批++;
          if (!项目号) 待补号.push({ 客户: id, 出参 });
        }
        // 团队范围同步（2026-10-14）：先改负责人、最后删公海那一行
        if (c.salesOwnerId !== 给) await tx.customer.update({ where: { id }, data: { salesOwnerId: 给 } });
        // 客户状态原值不在这里记：事务末尾 原状态记到出公海痕 统一记（prevCustStatus 先清掉，免得留着上一次领取的）
        await tx.customerClaim.upsert({ where: { customerId: id }, update: { userId: 给, at: 时刻, prevCustStatus: null }, create: { customerId: id, userId: 给, at: 时刻 } });
        await 出公海删行(tx, id, 操作人, 时刻);
        // 出客户公海归 给：客户分配记「公海捞取」（领取、分配公海都是，customer-assign-way.ts）；盖掉的原值带回去，撤销按它还
        const 分 = await 写公海捞取(tx, id, { 操作人, 事由: kind === "pool-assign" ? "分配" : "领取", db: tx, 进公海: 池.at });
        到.push({ id, 值: c.salesOwnerId, ...(分 ? { 分: 分.原 } : {}) });
      }
      const { 数, 记下 } = await 带走并记下在事务里(tx, 到.map((x) => ({ customerId: x.id, 旧: x.值 })), 给, 操作人, kind, null,
        // 没勾带回：原负责人名下的待办、计划什么都不转给领的人（T-1217）
        换人带待办开着() && 带待办 === false ? { 留下待办计划: true } : undefined);
      // 企业版：名下放在项目公海里的项目一起归他（领客户即领项目，pool-link.ts）
      const 留数: { 留公海: number; 重开?: 重开的 } = { 留公海: 0 };
      const 公海项目 = 有规矩("公海") && 公海规则.领客户带走公海里的项目 && 到.length ? await 带走公海项目(tx, 到.map((x) => x.id), 给, 操作人, 带待办, 附?.公海项目痕 ?? (kind === "pool-assign" && 操作人 !== 给 ? 公海分配痕 : null), 冷却, undefined, 留数) : [];
      await 写项目公海捞取(tx, 公海项目, 操作人, kind === "pool-assign" ? "分配" : "领取"); // 1215A-07：带走的公海项目分配方式也记公海捞取，原值记历史
      // 公海按业务线开着：别线的公海项目留在公海，横幅按实际带走算（E-494 S8）
      if (留数.留公海) 数.留公海 = (数.留公海 ?? 0) + 留数.留公海;
      if (留数.重开) 记下.重开 = 留数.重开;
      return { 到, 数, 记下, 公海项目 };
    });
    const 项目结果 = 项目?.ids.length ? await 在事务里领公海项目们(tx, 项目.me, 项目.ids, 项目.上下文) : null;
    // 分配时一起勾的项目行（总管理公海页客户行 + 项目行一起分，11-11）：同一个事务里分，和客户合起来核
    const 分项目结果 = 分项目?.ids.length ? await 看全部(() => 在事务里分公海项目们(tx, 操作人, 给, 分项目.ids, { ...分项目.上下文, 冷却: 分项目.上下文.冷却 ?? 冷却, 上一刻 })) : null;
    // 零项目客户出公海补潜客培育（M-公海-14）：放在核上限前面，补的这个也算进持有数。
    // 名下只有已结束的历史分析回填项目的也补（11-18「领走补一个能推进的项目」，nurture.ts 算有项目）：那几个已随客户带出公海（带走公海项目）
    if (补培育 && 客户部分.到.length) {
      // 补的项目分配方式：领取记「公海捞取」，分配公海记「指定分配」（11-18 复盘第 5 类：原来不写）
      const 补了 = await 零项目客户补潜客培育(tx, 客户部分.到.map((x) => x.id), 操作人, 附?.补的方式 ?? (kind === "claim" ? 系统分配方式.公海捞取 : 系统分配方式.指定分配));
      if (补了.size) 客户部分.记下.培育 = [...补了.values()];
      // 只给确实补上培育的那几位补项目号。没补的保持空，分配照成功（找不到行不能把整笔分配回滚掉）。
      // 按分配行 id 更新；0 行时 update 抛错，整笔回滚。外层这次不在 看全部 里，补上，免得限定层把刚写的行滤掉
      if (补了.size && 待补号.length) {
        await 看全部(async () => {
          for (const 待 of 待补号) {
            const 培育 = 补了.get(待.客户);
            if (!培育) continue;
            const 行id = 待.出参.行id;
            if (!行id) throw new Error("补了培育却没有分配行号");
            await tx.entLeadAssign.update({ where: { id: 行id }, data: { projectId: 培育 } });
          }
        });
      }
    }
    // 查重领取的那几样（新建线索项目、记分配、写沟通）放在核上限前面：新建的那条也算进接手人的持有数（同补培育）
    if (附?.然后) await 看全部(() => 附.然后!(tx, 客户部分));
    // 出了公海的客户：带出线索公海的项目又在推、补了潜客培育、查重领取新建了线索，客户状态都按项目重算（B37「随领取和项目变动自然落库」，
    // cust-status-auto-db.ts 进出公海重算；带走公海项目 里已算过的再算一遍，没变的不写）
    await 进出公海重算(tx, 客户部分.到.map((x) => x.id));
    // 在里面领 / 分项目行的帮手也记过一遍（读的是客户这一半动过以后的值），这里最后记、以动手前的为准
    await 原状态记到出公海痕(tx, 原状态, 动手时);
    await 整批核上限(tx, 起, kind === "claim" ? "领" : "接", 附?.超限尾);
    return { ...客户部分, 项目结果, 分项目结果 };
  }));
}

/**
 * 企业版正在移交 / 交接中的客户（申请移交、交接要确认，X-38 → P-转-05）领不走、分不出去，整批拒：
 * 等接手人确认、拒收或发起人撤回之后再领。别人发起的也算（看全部）
 */
export async function 移交中不能领(ids: string[], 动作: "领" | "分"): Promise<string | null> {
  if (!有规矩("公海") || !ids.length) return null;
  const 中 = await 看全部(() => 交接中的客户([...new Set(ids)]));
  if (!中.size) return null;
  const b = await getBusiness();
  return `${中.size} 名${b.customer}正在移交（等审核或接手人确认），${动作 === "领" ? "不能领取" : "不能分配"}；等移交办完、驳回、拒收或撤回后再${动作 === "领" ? "领" : "分"}${中.size < new Set(ids).size ? "，整批已阻止" : ""}`;
}
