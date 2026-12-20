"use server";

/**
 * 重复咨询第一步 · 出口 C 的动作（规矩见 lib/enterprise/repeat-inquiry.ts 文件头）：市场成员查号码撞上同事名下的客户，
 * 在客户负责人名下新建一条带「老客户重复咨询」标记的线索。建档向导（新建线索 / 新建客户）、首页查重框、首页 AI 新线索卡共用这两个动作。
 *
 * 只认号码不认 id（同查重领取）：打开框、交的时候都按号码重查首条撞的那位；框打开时看到的负责人和交的时候对不上（客户刚进公海、
 * 换了负责人）= 这次作废，按最新的查重结果来。一个事务里：建线索项目（起点节点、渠道 = 这次选的、对接人、创建人 = 我、
 * 分配方式 = 指定分配、线跟负责人走、标记）、记一条算数的分配记录（P-转-30 指定也计入名额）、市场分给销售进线索验证、记这条沟通、重算客户状态；
 * 负责人的持有上限照指定分配核（M-公海-18），超了整笔不做。提交后：撞号台账这一行记「新建线索」、通知负责人、操作日志、重算客户三态。
 *
 * 客户负责人接不了指定分配（停用 / 离职、暂停或禁止参与分配、不是销售……）= 交销售（客户 E-213 第一节 2、3 问取 A，E-218 二②）：
 * 照查重领取（pool-actions.ts）先挑人：事务外按客户区域 → 电话 → 本人事业部定线、读挑人底子（repeat-inquiry.ts 交销售候选），
 * 挑接手人 挑本月已分最少的；同一个事务里按重读的数复核、核满额 / 判无效待补，线索直接建在挑中的销售名下（分配方式「自动分配」），
 * 记一条分配记录（计入本月已分）、写流转线、进线索验证，沟通、标记、对接人照上。任何时刻都不落在市场成员名下（他看不到客户名、指派不了）。
 * 是系统分，不过「分配方式谁能用」（挡分配方式）。挑不到人（规则「线索分配」关着、这条线没人、都暂停 / 禁止、都满额）= 整笔不建
 *（现有的待分配要建的人占着负责人一格，见 repeat-inquiry.ts 文件头），照 P-转-38 提醒能分配的人（没人接收尾）：撞号台账记「没人接：原因」、
 * 这条线的销售管理和系统管理员收一条通知（客户编号、渠道、沟通摘要，不带客户名；规则关着只发系统管理员），
 * 回「这条线没有能接的销售（原因），这次没建；已通知销售管理」。台账这一行同时存「未建线索」待补建记录（P-公海-15 后半：客户编号、渠道、对接人、
 * 沟通方式 / 时间 / 内容、没建原因、通知了谁、交的人和时间，不写客户名；「挂靠申请」页「重复咨询待补建」一栏补建 / 不补建，repeat-unbuilt.ts）。
 * 主路径客户负责人到持有上限（M-公海-18，事务里 写前核上限 抛出、整笔回滚）= 照挑不到人处理（用户 11-23）：同样留待补建记录、
 * 通知这条线的销售管理和系统管理员（规则关着只发系统管理员），回「负责人名下已到持有上限，这次没建；已通知销售管理」（没建，不是失败）；框打开时就到上限也先说清。
 * 客户不动（带标记的线索分配不算市场转客户，market-transfer.ts）。
 *
 * 两条路都没有选人：负责人由系统按上面写，参数里没有负责人，交了别的字段（ownerId 之类）也不认（tests/ent-repeat-inquiry.test.ts 钉着）。
 * 项目名「重复咨询-NO.客户编号」，同一位客户第 2 次起「-2」「-3」，序号读只读字段 repeatSeq（迁移 163）
 */
import { 当前时段 } from "@/lib/enterprise/assign-slot";
import { revalidatePath } from "next/cache";
import { prisma, defaultClient } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { getSetting } from "@/lib/settings";
import { 看全部, 读的我 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只读角色, 只读话of } from "@/lib/enterprise/permissions";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 认跟进方式, 分配方式叫法 } from "@/lib/enterprise/dict";
import { 规整沟通, type 规整好的沟通 } from "@/lib/project/wizard";
import { 落到渠道, 新数据渠道不行 } from "@/lib/enterprise/channel-main";
import { 可选渠道们 } from "@/lib/enterprise/channel-options";
import { 查重领取记沟通, 查重领取建线索项目, 认对接人, 落对接人, 撞上的联系人, 查重领取作废, 查重领取换人, 查重领取理由, 候选挑不到为什么, type 认好的对接人 } from "@/lib/enterprise/dedupe-claim";
import { 出口C可用, 出口C的线, 出口C作废, 出口C作废话, 负责人到上限话, 负责人到上限为什么, 负责人到上限预告话, 出口C项目名, 出口C防重分钟, 出口C已转话, 出口C已转过话, 出口C交销售已分话, 出口C没人接话, 出口C没人接预告话, 出口C没人接收件人, 出口C沉睡已换话, 出口C沉睡已触发没换话, 出口C沉睡预告话, 交销售候选, 待补建没写成话, 待补建没写成交的人话, 序号撞了, type 出口C没人接 } from "@/lib/enterprise/repeat-inquiry";
import type { 查重领取候选 } from "@/lib/enterprise/dedupe-claim";
import { 企划线索计数key, 月份, 计不计数, 挑接手人, 挑的理由, 本月已分, 配额of, 满了 } from "@/lib/enterprise/lead-assign";
import { 本月分配行, 读挑人底子, 读线部门 } from "@/lib/enterprise/assign-eta";
import { 找待用补位, 用掉补位, 待用补位行 } from "@/lib/enterprise/invalid-makeup";
import { 写流转线, 换人定线 } from "@/lib/enterprise/flow-line";
import { 算市场建给销售, 市场分配进线索验证 } from "@/lib/enterprise/market-assign-node";
import { 持有上限起点, 写前核上限, 整批或不做 } from "@/lib/project/db";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 客户状态自动, 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 分配通知 } from "@/lib/enterprise/notice-sources";
import { 号码撞上, 没建记台账, 写进现有项目带渠道, type 未建线索记录 } from "@/lib/enterprise/dupe-ledger";
import { notify } from "@/lib/enterprise/notify";
import { 待补建栏链接 } from "@/lib/enterprise/repeat-unbuilt";
import { 客户编号显示 } from "@/lib/customer-no";
import { FOLLOW_TYPE_MAP } from "@/lib/constants";
import { 重复咨询遇沉睡自动分配, 会自动分配, type 客户参 } from "@/lib/enterprise/repeat-sleep";
import { 同号标题, 同号节点 } from "@/lib/enterprise/same-number-mark";
import { 记沟通编号 } from "@/lib/project/followup-meta";
import { 通知里的客户名 } from "@/lib/enterprise/notice-mask";
import type { 验好的号 } from "@/lib/enterprise/contact-dedupe";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 客户引 } from "@/lib/enterprise/customer-title";
import { 重复咨询来源 } from "@/lib/project/system-created";
import { getBusiness } from "@/lib/business";
import type { 可选渠道 } from "@/components/ChannelPicker";
import type { 查重领取沟通 } from "./pool-actions";

/**
 * 框打开时取：负责人名字（按钮、框头）、交销售（负责人接不了，新线索按区域自动分给销售）、能选的渠道、号码有没有撞上一位联系人
 *（有就默认挂他；框里不列同事客户的资料和联系人名字）。没有选人那一格。
 * 没人接 = 交销售这一刻就挑不到人，或主路径负责人这一刻已到持有上限：框照开、顶上先说清（交了不建，渠道和沟通发给销售管理 / 系统管理员，P-转-38 / P-公海-15）
 */
export type 出口C框 =
  | { ok: true; 负责人名: string; 交销售: boolean; 渠道们: 可选渠道[]; 有撞上的联系人: boolean; 没人接?: string; 沉睡预告?: string }
  | { ok: false; error: string };

/**
 * 这次的对接人：撞上的 = 挂号码撞上的那位客户联系人（不显示他的名字、不改他的信息）；否则填新的人（名字必填、职务选填，在客户下新建一位，不设主联系人）
 */
export type 出口C对接人 = { 撞上的?: boolean; 名字?: string | null; 职务?: string | null };
/**
 * 负责人名 = 框打开时看到的那位客户负责人：交的时候客户换了负责人就作废（不认 id，同查号码不给前端客户 id 以外的东西）。
 * 它只用来核对、不是选人：新线索落给谁全由服务端定（见文件头），这里没有、也不认负责人 / 接手人参数
 */
export type 出口C新项目 = { 渠道?: string | null; 对接人?: 出口C对接人 | null; 负责人名?: string | null };
/**
 * 成功的话不带项目名、客户名（同事的客户，市场成员看不到它的名称）：只说转给了负责人跟进。
 * 没建 = 交销售挑不到人 / 主路径负责人到持有上限、照 P-转-38 记了台账（含待补建记录）发了通知（没人接收尾）：不是失败，界面清草稿、关框、用普通样式说这句，键收起（免得再点再发一遍）
 */
export type 出口C结果 = { ok: true; 提示: string; 负责人: string } | { ok: true; 没建: true; 提示: string } | { ok: false; error: string };

export async function 出口C框数据(类型: string, 值: string): Promise<出口C框> {
  const me = await requireUser();
  const 号 = 验号码(类型, 值);
  if (!号.ok) return { ok: false, error: 号.提示 };
  const org = await 权限组织();
  const r = await 出口C可用(org, me.id, 号);
  if (!r.ok) return r;
  // E-706：开关开着且客户已进沉睡待定 = 交上去不新建线索、直接把现有线索重新分配：先说清。
  // 以实际会走的分支为准：会换人时不新建线索，下面「没人接」那套（新线索挑不到人 / 到上限）用不上，只留这一条预告
  const 预告 = await 会自动分配(me.id, r.目标.客户);
  const 沉睡预告 = 预告 ? 出口C沉睡预告话 : undefined;
  // 交销售：框打开就说挑不到人（免得写完沟通才知道不建）；框照开，交了不建、把渠道和沟通发给能分配的人（交的时候照样再挑）
  let 没人接: string | undefined;
  if (预告) {
    // 不新建线索：不判没人接
  } else if (r.目标.交销售) {
    const 候 = await 交销售候选(org!, me.id, r.目标.客户.id, r.目标.负责人);
    if (!候.ok) 没人接 = 出口C没人接预告话(候.没人接.为什么, (await 出口C没人接收件人(org!, 候.没人接.线, me.id)).通知);
  } else {
    // 主路径：负责人现在就到持有上限（新线索算 1 个，同事务里 写前核上限）= 交了不建，先说清。持有数整段看全部（同事名下的项目发起人的限定读数不全）
    const 起 = await 看全部(async () => 持有上限起点(prisma, await 生效组织规则(), r.目标.负责人));
    if (起 && 起.有 + 1 > 起.上限) {
      const 线 = await 出口C的线(org!, r.目标.负责人, r.目标.客户.id, me.id);
      没人接 = 负责人到上限预告话(r.目标.负责人名, (await 出口C没人接收件人(org!, 线, me.id)).通知);
    }
  }
  const 撞上 = await 撞上的联系人(prisma, r.目标.客户.id, 号);
  return { ok: true, 负责人名: r.目标.负责人名, 交销售: r.目标.交销售, 渠道们: await 可选渠道们(), 有撞上的联系人: !!撞上, ...(没人接 ? { 没人接 } : {}), ...(沉睡预告 ? { 沉睡预告 } : {}) };
}

export async function 出口C建线索(类型: string, 值: string, 沟通: 查重领取沟通, 新项目?: 出口C新项目): Promise<出口C结果> {
  const me = await requireUser();
  const org = await 权限组织();
  if (org && 只读角色(me, org)) return { ok: false, error: 只读话of(me, org) };
  const 号 = 验号码(类型, 值);
  if (!号.ok) return { ok: false, error: 号.提示 };
  const 判 = await 出口C可用(org, me.id, 号);
  if (!判.ok) return 判;
  const { 客户, 负责人, 负责人名, 交销售 } = 判.目标;
  if (typeof 新项目?.负责人名 === "string" && 新项目.负责人名 && 新项目.负责人名 !== 负责人名) return { ok: false, error: 出口C作废话 };
  // 沟通必填（同记沟通 / 查重领取）：方式、内容、时间；下一步是负责人的格，这里不收
  if (!沟通 || typeof 沟通 !== "object") return { ok: false, error: "要写一条这次的沟通记录" };
  const 认 = await 认跟进方式({ ...沟通 });
  if ("error" in 认) return { ok: false, error: 认.error };
  const 好 = 规整沟通({ ...认, 下一步: null, 下一步时间: null }, { 要下一步: false, 叫法: "这条" });
  if ("error" in 好) return { ok: false, error: 好.error };
  // 这次的渠道必填（同查重领取：主渠道占位落成渠道、停用 / 历史渠道不认）
  const 渠道交 = typeof 新项目?.渠道 === "string" ? 新项目.渠道.trim() : "";
  if (!渠道交) return { ok: false, error: "请选这次的渠道：新建的线索记在这个渠道上" };
  const 落 = await 落到渠道(渠道交, me);
  if (!落.ok) return { ok: false, error: 落.error };
  const 不行 = 落.id ? await 新数据渠道不行(落.id) : "停用";
  if (不行) return { ok: false, error: 不行 === "停用" ? "这个渠道不存在或已停用，换一个" : 不行 };
  const 渠道 = 落.id!;
  const 渠道名 = (await prisma.channel.findUnique({ where: { id: 渠道 }, select: { name: true } }))?.name ?? 渠道交;
  // 对接人：挂号码撞上的那位，或填新的人
  let 对接人: 认好的对接人;
  if (新项目?.对接人?.撞上的) {
    const id = await 撞上的联系人(prisma, 客户.id, 号);
    if (!id) return { ok: false, error: "号码对应的联系人已经不在了，请填新的对接人" };
    对接人 = { 挂: id };
  } else {
    const r = await 认对接人(prisma, 客户.id, { 原id: null, 名字: 新项目?.对接人?.名字 ?? null, 职务: 新项目?.对接人?.职务 ?? null });
    if ("error" in r) return { ok: false, error: r.error };
    对接人 = r;
  }
  // E-706 重复咨询遇沉睡客户自动分配：开关开着且客户已进沉睡待定 = 不新建线索，把现有线索按自动分配换人，沟通记到它上面；
  // 没触发（开关关着、客户活跃、挑不到人……）= 往下走原出口 C；已触发但这次没换成（被别人先换了 / 验证中）= 也不新建（口径第 6 条），沟通记在现有线索上。
  // 渠道和新对接人（上面已按原流程认好）：换人 / 不换的分支里同样落（对接人建到客户下、渠道进留痕和撞号台账）。名额已由 分项目给 记过，这里不再记；待补建只在原流程挑不到人时记
  const 换结果 = await 沉睡换人(me, 客户, 号, 好, { id: 渠道, 名: 渠道名 }, 对接人);
  if (换结果) return 换结果;
  // 交销售：事务外先读好候选（同查重领取：方向按 客户区域 → 电话 → 我的事业部，P-转-26；客户现负责人回避）；现在就挑不到 = 整笔不建
  let 候: 查重领取候选 | null = null;
  if (交销售) {
    const 读 = await 交销售候选(org!, me.id, 客户.id, 负责人);
    if (!读.ok) return 没人接收尾(org!, me, 号, 客户, { ...读.没人接, 类: "没人接", 负责人, 负责人名 }, 渠道, 好, 对接人);
    候 = 读.候;
  }
  // 主路径：线跟负责人走；交销售：这次定的方向（判不出 = null：项目业务线按接手人的线，流转线按接手人事业部）
  const 线 = 候 ? 候.向.线 : await 出口C的线(org!, 负责人, 客户.id, me.id);
  const [way, 企划算数, 规则, 状态开, 线设] = await Promise.all([
    分配方式叫法(交销售 ? 1 : 0), getSetting<boolean>(企划线索计数key), 生效组织规则(), 客户状态自动(), 交销售 ? 读线部门() : Promise.resolve(null),
  ]);
  const 算数 = 计不计数("营销", 企划算数);
  const 月 = 候?.月 ?? 月份();

  let 项目id = "";
  // 交销售挑人（同查重领取那一圈）：跳过 = 不参与的 + 事务里核出分满的；底 = 挑人底子（同一刻有别的自动分配先写了就重读）
  const 跳过 = new Set(候?.底.不参与 ?? []);
  let 底 = 候?.底 ?? null;
  // 分配这一刻的时段（assign-slot.ts）：自动分配用挑人那份底子的，指定分配（没有底子）按此刻；事务外读好
  const 外时段 = await 当前时段();
  let 谁 = "";
  let 为什么 = "";
  let 补发 = false;
  let 重挑 = 0;
  let 撞号 = 0;
  for (;;) {
    if (候 && 底) {
      const 挑 = 挑接手人(底.排位(), 跳过, 候.查满, 底.不限额);
      if (!挑) return 没人接收尾(org!, me, 号, 客户, { 为什么: 候选挑不到为什么(候, 底), 线: 候.向.线, 类: "没人接", 负责人, 负责人名 }, 渠道, 好, 对接人);
      谁 = 挑;
      为什么 = 查重领取理由(候, 挑的理由(底.排位(), 跳过, 候.查满, 谁, 底.不限额));
    }
    // 新线索建在谁名下：主路径 = 客户负责人；交销售 = 系统挑中的销售（不经过市场成员名下）
    const 接手人 = 交销售 ? 谁 : 负责人;
    try {
      // 整段看全部：客户、联系人、项目都是同事名下的，发起人的限定读看不到（按组织看客户开着时，限定层下的 findFirst / updateMany
      // 一行都碰不到：对接人报「刚被删了」、进线索验证留了痕却没改节点、持有数也数少了）。谁能做已经在 出口C可用 判过
      const r = await 整批或不做(() => 看全部(() => prisma.$transaction(async (tx) => {
        // 事务里再核：客户还不在公海、还在这位负责人名下（打开框到交之间进了公海 / 换了人 = 作废）
        const 现 = await 看全部(() => tx.customer.findUnique({ where: { id: 客户.id }, select: { salesOwnerId: true, customerNo: true, pool: { select: { customerId: true } } } }));
        if (!现 || 现.pool || 现.salesOwnerId !== 负责人) throw new 出口C作废(出口C作废话);
        // 防重复提交：同一客户、我、10 分钟内出口 C 已经建过（两条路都算，框开着时负责人刚被暂停换了路也认）= 认那一条，不新建、不再计数。
        // 只认出口 C 自己建的：两条路的分配记录都是我点的、「从我分出去」（fromUserId = 我）；查重领取建的同标记线索记的是公海客户的原负责人，不算
        const 同标记 = await 看全部(() => tx.project.findMany({
          where: { customerId: 客户.id, creatorId: me.id, source: 重复咨询来源, deletedAt: null, createdAt: { gte: new Date(Date.now() - 出口C防重分钟 * 60_000) } },
          select: { id: true },
        }));
        const 刚建 = 同标记.length
          ? await 看全部(() => tx.entLeadAssign.findFirst({ where: { projectId: { in: 同标记.map((x) => x.id) }, fromUserId: me.id, byUserId: me.id }, orderBy: { createdAt: "desc" }, select: { projectId: true } }))
          : null;
        if (刚建?.projectId) return { 已有: 刚建.projectId };
        // 持有上限（M-公海-18）：同客户页指定给别人，新建的线索算 1 个；超了整笔回滚、照挑不到人收尾（见下）。交销售那条路照自动分配不看持有上限（A10 / A11）
        if (!交销售) await 写前核上限(tx, await 持有上限起点(tx, 规则, 负责人), 1, "分配");
        // 交销售：按事务里重读的本月分配数再挑一遍，还是他才写（同 自动分给 / 查重领取 的复核）；判无效待补、满额也在这里核
        let 补位id: string | null = null;
        if (候 && 底) {
          if (挑接手人(底.排位(undefined, await 本月分配行(候.人们, 候.月, tx), 底.用补位 ? await 待用补位行(候.人们, tx) : undefined), 跳过, 候.查满, 底.不限额) !== 谁) throw new 查重领取换人(false);
          补位id = 底.用补位 ? await 找待用补位(tx, 谁, 候.向.线) : null;
          if (!补位id && 候.查满 && !底.不限额 && 满了(await 本月已分(谁, 候.月, tx), await 配额of(谁, tx))) throw new 查重领取换人(true);
        }
        const 对接人id = await 落对接人(tx, 客户.id, 对接人, me.id);
        // 项目名第 2 次起加序：序号在 查重领取建线索项目 里按只读字段 repeatSeq 取（含回收站、已结束的），同一个事务里写
        const id = await 查重领取建线索项目(tx, {
          customerId: 客户.id, 项目名: (序) => 出口C项目名(现.customerNo, 序), 接手人, 创建人: me.id, 渠道, 对接人: 对接人id, 线, 分配方式: way,
        });
        // 流转线（32G）：主路径按这次的线写（线跟负责人走）；交销售同自动分配，按这次定的方向写，判不出按接手人事业部（flow-line-core.ts 换人后的线）
        if (交销售) await 换人定线(tx, { 项目: [id] }, { 操作人: me.id, 接手人, 自动: true, 方向: 线 }, { org: org!, 设: 线设! });
        else await 写流转线(tx, 线!, { 项目: [id] });
        // 一条分配记录：主路径 = 指定分配、交销售 = 自动分配，都计入接手人本月已分（P-转-30）；交销售用了判无效待补的 = 补发，不计数
        const 记 = await tx.entLeadAssign.create({
          data: { projectId: id, toUserId: 接手人, fromUserId: me.id, byUserId: me.id, line: 线, kind: "营销", counted: 算数 && !补位id, month: 月, way, slot: 底?.时段 ?? 外时段 },
          select: { id: true },
        });
        // 判无效补发：标这个待补用在这条分配上（同 assign-actions 分项目给）；没标上 = 换人重挑
        if (补位id && !(await 用掉补位(tx, 补位id, 记.id, id))) throw new 查重领取换人(false);
        // 市场分给销售：建好就进线索验证（M-线索-04），由接手人判
        if (算市场建给销售(org!, me.id, 接手人)) await 市场分配进线索验证(tx, [id], 接手人, me.id);
        await 查重领取记沟通(tx, me.id, id, 好, new Date(), true); // 同一事务刚建的线索项目（三态额度 PR 442：带出的首条沟通补录早日期也回满）
        await 看全部(() => 跟着项目重算(tx, 状态开, [客户.id]));
        return { 新: id, 补发: !!补位id };
      })));
      // 负责人到持有上限：整笔已回滚；照挑不到人处理（用户 11-23）：待补建记录 + 通知这条线的销售管理和系统管理员
      if (!r.ok) return 没人接收尾(org!, me, 号, 客户, { 为什么: 负责人到上限为什么, 线, 类: "到上限", 负责人, 负责人名 }, 渠道, 好, 对接人);
      if ("已有" in r.值) return { ok: true, 提示: 出口C已转过话(负责人名, 出口C防重分钟, 交销售), 负责人: 负责人名 };
      项目id = r.值.新;
      补发 = r.值.补发;
      break;
    } catch (e) {
      if (e instanceof 出口C作废 || e instanceof 查重领取作废) return { ok: false, error: e.message.replace("这次没领", "这次没建") };
      // 交销售：挑的人刚被分满了 = 顺延下一位；同一刻别的自动分配先写了 = 按最新的数重挑（同查重领取）
      if (e instanceof 查重领取换人 && 候) {
        if (e.满) { 跳过.add(谁); continue; }
        if (++重挑 > 5) return { ok: false, error: "同时分配的太多，这次没建，请稍后再试" };
        底 = await 读挑人底子(候.人们, 候.月, 候.补位);
        continue;
      }
      // 两边同时交、序号撞了唯一索引（多进程时两笔事务各读到同一个最大号）：整笔已回滚，重来一次（再来就读到对方那条，防重会认它）
      if (序号撞了(e) && ++撞号 < 3) continue;
      throw e;
    }
  }

  const b = await getBusiness();
  const 项目名 = (await 看全部(() => prisma.project.findUnique({ where: { id: 项目id }, select: { name: true } })))?.name ?? "";
  const 接手人名 = 交销售 ? (await prisma.user.findUnique({ where: { id: 谁 }, select: { name: true } }))?.name ?? 谁 : 负责人名;
  await recordAudit({
    user: me, action: "create", entity: "Project", entityId: 项目id,
    summary: 交销售
      ? `查号码撞上同事名下的${b.customer}${客户引(客户)}（负责人「${负责人名}」接不了指定分配），新建线索「${项目名}」按区域自动分配给「${接手人名}」（老客户重复咨询，${b.customer}不动），并记了一条沟通`
      : `查号码撞上同事名下的${b.customer}${客户引(客户)}，在负责人「${负责人名}」名下新建线索「${项目名}」（老客户重复咨询，指定分配），并记了一条沟通`,
    detail: {
      出口C: true, 号码类型: 号.类型, 客户: 客户.id, 负责人, 渠道, 线, 分配方式: way, counted: 算数 && !补发, month: 月, 新建对接人: "建" in 对接人,
      ...(交销售 ? { 交销售: true, 给: 谁, 方向: 候!.向, 为什么, ...(补发 ? { 判无效补发: true } : {}) } : {}),
    },
  });
  // 撞号台账：这次的结果记「新建线索」（查重时记的「拦截」那一行，10 分钟内并进去；不计入预警次数，dupe-ledger.ts）
  await 号码撞上(me.id, await 读的我(defaultClient), 号, "新建线索");
  if (交销售) {
    // 项目上也记一条（同查重领取 / assign-actions 分项目给）：项目的操作日志里看得到这次分配
    await recordAudit({
      user: me, action: "update", entity: "Project", entityId: 项目id,
      summary: `分配新线索「${项目名}」给 ${接手人名}${线 ? `（${线}）` : ""}${补发 ? "，判无效补发、不计数" : 算数 ? "" : "，不计数"}`,
      detail: { toUserId: 谁, fromUserId: me.id, line: 线, kind: "营销", counted: 算数 && !补发, month: 月, 分配方式: way, 出口C: true },
    });
    await 分配通知(me, [{ projectId: 项目id, toUserId: 谁 }], true,
      `老客户重复咨询：${me.name} 查号码撞上这位${b.customer}，原负责人接不了，按区域自动分给你这条新线索（创建人记 ${me.name}，${b.customer}负责人不变），这次的沟通记在它上面。如与原项目同一需求，线索验证时选「重复线索」`);
    // P-公海-16：客户负责人也收一条（照旧看不到这条线索：链接只到客户页，不带线索）。他就是接手人 / 发起人本人不重复发；停用 / 离职的不发
    if (负责人 !== 谁 && 负责人 !== me.id && (await prisma.user.findUnique({ where: { id: 负责人 }, select: { active: true } }))?.active) {
      await notify([负责人], {
        kind: "分配",
        title: `你的${b.customer}来了一条重复咨询：${客户编号显示(客户)}`,
        body: `这位${b.customer}来了一条重复咨询，已交给 ${接手人名} 跟进（${b.customer}负责人不变）。线索在 ${接手人名} 名下，你这边看不到它。`,
        link: `/customers/${客户.id}`,
        key: `repeat-owner:${项目id}`,
      });
    }
    await 存沟通后重算三态(客户.id);
    revalidatePath("/projects");
    revalidatePath("/leads");
    revalidatePath(`/customers/${客户.id}`);
    return { ok: true, 提示: 出口C交销售已分话(接手人名, 负责人名), 负责人: 负责人名 };
  }
  await 分配通知(me, [{ projectId: 项目id, toUserId: 负责人 }], false,
    `老客户重复咨询：${me.name} 查号码撞上你名下的这位${b.customer}，在你名下新建了这条线索（创建人记 ${me.name}），这次的沟通记在它上面。如与原项目同一需求，线索验证时选「重复线索」`);
  // 客户三态：照现状算一次动静（客户 11-22 拍板 3），关着不查库
  await 存沟通后重算三态(客户.id);
  revalidatePath("/projects");
  revalidatePath("/leads");
  revalidatePath(`/customers/${客户.id}`);
  return { ok: true, 提示: 出口C已转话(负责人名), 负责人: 负责人名 };
}

/**
 * E-706：出口 C 遇沉睡客户自动分配。回 null = 没触发（原流程接着走）；回结果 = 这次交的事办完了（不新建线索）：
 *  - 换了人：沟通记在换人后的项目上，通知新负责人；
 *  - 已触发但这次没换成（被别人先换了 / 验证中，口径第 6 条「客户已触发时不再新建」）：不建线索，沟通照同号留痕写在这条项目上（项目当前负责人那条），通知他，回「没建」并说记到了谁名下。
 *    挑不到人那一支不在这里（口径第 4 条：照旧走原流程 + 通知销售管理、系统管理员）。
 * 沟通记成「同号再次录入」系统留痕（记录人仍是市场成员，不算有效沟通、不拨三态钟，与同号再次录入第 1 阶段一致）；
 * 市场同事填的渠道写进留痕内容和撞号台账，填的新对接人照原流程建到客户下（对接人名下的联系人不挂项目、不改项目对接人）；
 * 10 分钟内同人重复交（两个标签页 / 连点）认前一次，不再换也不落到新建线索
 */
async function 沉睡换人(
  me: { id: string; name: string }, 客户: 客户参, 号: 验好的号, 好: 规整好的沟通,
  渠道: { id: string; 名: string }, 对接人: 认好的对接人,
): Promise<出口C结果 | null> {
  const 刚记过 = await 看全部(() =>
    prisma.followUp.findFirst({
      where: { customerId: 客户.id, ownerId: me.id, title: { startsWith: 同号标题 }, content: { contains: "入口：出口C" }, createdAt: { gte: new Date(Date.now() - 出口C防重分钟 * 60_000) }, deletedAt: null },
      select: { id: true },
    }),
  );
  if (刚记过) return { ok: true, 没建: true, 提示: "这次已经提交过：客户已按规则重新分配，沟通已记上，不会再新建线索" };
  const 换 = await 重复咨询遇沉睡自动分配({ 我: { id: me.id, name: me.name }, 客户, 入口: "出口C" });
  const 项目 = 换.换了 ? 换.项目 : 换.已触发?.项目;
  if (!项目) return null;
  // 记在谁名下：换了 = 新负责人；没换成 = 项目现在的负责人（刚读，别人可能刚换过）
  let 负责: { id: string; 名: string };
  if (换.换了) 负责 = 换.新;
  else {
    const 现 = await 看全部(() => prisma.project.findUnique({ where: { id: 项目.id }, select: { ownerId: true } }));
    const id = 现?.ownerId ?? 项目.ownerId;
    负责 = { id, 名: (await 看全部(() => prisma.user.findUnique({ where: { id }, select: { name: true } })))?.name ?? 项目.负责人名 };
  }
  const 话 = 换.换了 ? 出口C沉睡已换话(换.原.名, 换.新.名) : 出口C沉睡已触发没换话(负责.名);
  try {
    const 方式 = 好.method || FOLLOW_TYPE_MAP[好.type]?.label || 好.type;
    const 新人行 = "建" in 对接人 ? `\n新对接人：${对接人.建.name}${对接人.建.position ? `（${对接人.建.position}）` : ""}` : "";
    const 内容 = `${同号标题}：${me.name} 录入（${号.类型} ${号.值}，入口：出口C，渠道：${渠道.名}）${新人行}\n沟通（${方式}）：${好.content}`;
    const now = new Date();
    const 跟进 = await 看全部(() => prisma.$transaction(async (tx) => {
      // 新对接人照原流程建到客户下（选原有的联系人 = 只核还在，不改他）
      await 落对接人(tx, 客户.id, 对接人, me.id);
      const f = await tx.followUp.create({
        data: { type: 好.type, method: 好.method, initiator: 好.initiator, title: 同号标题, content: 内容, status: "已完成", occurredAt: 好.occurredAt, customerId: 客户.id, ownerId: me.id },
        select: { id: true },
      });
      await tx.followUpProject.create({ data: { followUpId: f.id, projectId: 项目.id, node: 同号节点 } });
      await 记沟通编号(tx, f.id, 项目.id, null, now);
      return f;
    }));
    await notify([负责.id].filter((u) => u !== me.id), {
      kind: "撞号",
      title: 换.换了 ? `重复咨询已记在你接手的线索上：${通知里的客户名(客户)}` : `重复咨询已记在你名下的线索上：${通知里的客户名(客户)}`,
      body: 换.换了
        ? `${me.name} 查号码撞上这位客户（入口：出口C），客户已进入沉睡待定，线索「${项目.name}」已按规则分给你，这次的沟通已写进它的沟通记录，打开去沟通记录看`
        : `${me.name} 查号码撞上这位客户（入口：出口C），客户已进入沉睡待定，线索「${项目.name}」近期刚按规则分过一次、这次没有再换，没有新建线索；这次的沟通已写进它的沟通记录，打开去沟通记录看`,
      link: `/projects/${encodeURIComponent(项目.id)}`,
      key: `repeat-sleep-c:${跟进.id}`,
    });
  } catch (e) {
    console.error("[出口C] 沉睡分支沟通没写成", e);
    if (!换.换了) return { ok: false, error: "这次的沟通没记上，请稍后再交一次（客户已进沉睡待定，不会新建线索）" };
    // 线索已经换了人，沟通没写上：不能回失败（再交会落到新建线索），把话说清让交的人留好内容
    await 号码撞上(me.id, await 读的我(defaultClient), 号, 写进现有项目带渠道(渠道.名));
    return { ok: true, 没建: true, 提示: `${话}。但这次的沟通没写成，请留好内容，找 ${换.新.名} 或销售管理补记` };
  }
  await 号码撞上(me.id, await 读的我(defaultClient), 号, 写进现有项目带渠道(渠道.名));
  revalidatePath("/projects");
  revalidatePath("/leads");
  revalidatePath(`/customers/${客户.id}`);
  return { ok: true, 没建: true, 提示: 话 };
}

/**
 * 整笔没建的收尾（P-转-38 提醒能分配的人，机制总表 P-转-38 / P-公海-15）：交销售挑不到人（类 没人接），或主路径客户负责人到持有上限（类 到上限，用户 11-23 定照挑不到人处理）。
 * 撞号台账这一行记「没人接：原因」（查号码时记的「拦截」那一行 10 分钟内并进去，不计入预警次数），同一次写入存「未建线索」待补建记录
 *（没建记台账：客户编号、渠道、对接人、沟通方式 / 时间 / 内容、没建原因、通知了谁、交的人和时间，不写客户名；补建 / 不补建见 repeat-unbuilt.ts；
 * 同一人 10 分钟内再交 = 追加在同一行，不盖掉前一次）。待补建没写成（库出错）= 不悄悄丢：记一条操作日志（整份记录在 detail 里）、
 * 通知不说「已留在撞号台账」、改说「待补建记录没写成，请按本通知内容手动建」并带沟通全文，回给交的人的话也说一声；
 * 这条线的销售管理和系统管理员各收一条站内通知（飞书照通知开关推；规则「线索分配」关着只发系统管理员，发起人自己不收，出口C没人接收件人），
 * 带客户编号、这次的渠道、沟通摘要，不带客户名（收件人不一定看得到这位客户）、不带号码（notify 兜底打码）。从不写项目、分配、沟通。
 * 回 { ok: true, 没建: true }：这一笔该做的（记台账、发通知）都做了，界面不当失败
 */
async function 没人接收尾(
  org: 组织, me: { id: string; name: string }, 号: 验好的号, 客户: { id: string; customerNo: number | null },
  没: 出口C没人接 & { 类: 未建线索记录["类"]; 负责人: string; 负责人名: string }, 渠道: string, 好: 规整好的沟通, 对接人: 认好的对接人,
): Promise<出口C结果> {
  const 到上限 = 没.类 === "到上限";
  const { 人们, 通知, 开着 } = await 出口C没人接收件人(org, 没.线, me.id);
  const 编号 = 客户编号显示(客户);
  const 渠道名 = (await prisma.channel.findUnique({ where: { id: 渠道 }, select: { name: true } }))?.name ?? "—";
  const 摘要 = 好.content.replace(/\s+/g, " ").trim();
  const 方式 = 好.method || FOLLOW_TYPE_MAP[好.type]?.label || 好.type;
  const 交的时间 = new Date(Date.now());
  // 待补建记录（P-公海-15 后半）：先记（和撞号台账那一行同一次写入），通知发不出去也留得下来
  const 收件人名 = new Map((人们.length ? await prisma.user.findMany({ where: { id: { in: 人们 } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const 记录: 未建线索记录 = {
    状态: "待补建", 类: 没.类, 客户编号: 编号, 渠道: { id: 渠道, 名: 渠道名 },
    对接人: "挂" in 对接人 ? { 撞上的联系人: 对接人.挂 } : { 新建: { 名字: 对接人.建.name, 职务: 对接人.建.position } },
    沟通: { 方式: 好.method || FOLLOW_TYPE_MAP[好.type]?.label || null, 类型: 好.type, 发起方: 好.initiator, 时间: 好.occurredAt.toISOString(), 内容: 好.content },
    没建原因: 没.为什么, 线: 没.线, 客户负责人: { id: 没.负责人, 名: 没.负责人名 },
    通知了: { 类别: 通知, 人: 人们.map((id) => ({ id, 名: 收件人名.get(id) ?? id })) },
    交的人: { id: me.id, 名: me.name }, 交的时间: 交的时间.toISOString(),
  };
  const 记上 = !!(await 没建记台账(me.id, await 读的我(defaultClient), 号, 客户.id, 没.负责人, 记录));
  if (!记上) {
    // 没写成（dupe-ledger 已记服务端错误日志）：操作日志里留一份整的，补建时照它
    await recordAudit({
      user: me, action: "unbuilt_failed", entity: "Customer", entityId: 客户.id,
      summary: `出口 C 没建（${到上限 ? "负责人到持有上限" : "没人接"}）：客户 ${编号} 的待补建记录没写成，${人们.length ? `已在通知里请${通知}按通知内容手动建` : "也没有能通知的人"}`,
      detail: { 出口C: true, 客户: 客户.id, 待补建: 记录 },
    });
  }
  // 待补建没写成：通知里带沟通全文（不截 120 字），按通知就能手动建
  const 沟通句 = `渠道：${渠道名}；沟通（${方式}）：${记上 && 摘要.length > 120 ? `${摘要.slice(0, 120)}…` : 摘要}。`;
  const 留痕句 = 记上 ? "已留在撞号台账（待补建）。" : 待补建没写成话;
  // key 按 客户 + 发起人 + 10 分钟一格（同撞号台账 10 分钟并一行）：同一人隔一两分钟再交一次，不再重复提醒（默认键只挡同一分钟）。
  // 待补建没写成的那次不并：通知是唯一留下来的，照发（key 带这一刻）
  if (人们.length) await notify(人们, {
    kind: "待分配",
    key: `repeat-no-taker:${客户.id}:${me.id}:${记上 ? Math.floor(交的时间.getTime() / 600_000) : `没写成:${交的时间.getTime()}`}`,
    title: 到上限 ? `老客户重复咨询没建（负责人到持有上限）：${编号}` : `老客户重复咨询没人接：${编号}`,
    body: 到上限
      ? `${me.name} 查号码撞上客户 ${编号}，想在客户负责人 ${没.负责人名} 名下新建一条线索，但他名下线索 / 商机阶段的项目已到持有上限，这次没建。`
        + `${沟通句}${留痕句}请调整持有上限、让 ${没.负责人名} 推进或放回一些项目，或找 ${me.name} 另行安排`
      : `${me.name} 查号码撞上客户 ${编号}（客户负责人接不了新线索），想新建一条交销售的线索，但${没.线 ? `${没.线}线` : "这条线"}没有能接的销售（${没.为什么}），这次没建。`
        + `${沟通句}${留痕句}${开着 ? `请调配额、恢复参与分配，或找 ${me.name} 另行安排` : "请在组织规则里打开线索分配，或手动处理"}`,
    // 记上了：点进来就是「挂靠申请」页「重复咨询待补建」那一栏（能补建 / 不补建）；没写成：栏里没有这条，不给链接
    link: 记上 ? 待补建栏链接 : null,
  });
  // 不是失败：台账记了、通知发了（同一人 10 分钟内再交按 key 不再记，照样算通知到了）；收件人去掉发起人自己后一个不剩 = 「请找销售管理」
  const 话 = 到上限 ? 负责人到上限话(没.负责人名, 通知) : 出口C没人接话(没.为什么, 通知);
  return { ok: true, 没建: true, 提示: 记上 ? 话 : `${话}${待补建没写成交的人话(人们.length > 0)}` };
}
