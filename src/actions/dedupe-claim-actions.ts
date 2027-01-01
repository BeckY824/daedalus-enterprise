"use server";

/** 市场成员经号码查重领公海客户的三个页面入口（从 customers/pool-actions.ts 搬出，T-1798） */
import { 来访口 } from "@/packs/channel-visit-steps";
import { 无效拒话 } from "@/lib/enterprise/pool-invalid-why";
import { 内容是复制上一条 } from "@/lib/enterprise/meaningless-dup";
import { 复制读法限频 } from "@/lib/enterprise/copy-hint";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/biz-core/org";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { recordAudit } from "@/lib/audit";
import { 钉住老签约 } from "@/lib/contract-owner";
import { type 带走的 } from "@/lib/enterprise/carry-over-db";
import { 原负责人不能领回提示 } from "@/lib/project-core/pool-rules";
import { 无效的 } from "@/lib/enterprise/pool-invalid";
import { 带待办勾, 跟着客户痕 } from "@/lib/biz-core/carry-tasks";
import { 有规矩 } from "@/lib/house-rules";
import { 分配方式叫法 } from "@/lib/biz-core/dict";
import { Prisma } from "@/generated/prisma";
import { 要补潜客培育 } from "@/lib/biz-core/nurture";
import { 改项目分配方式 } from "@/lib/biz-core/pool-way";
import { 项目变了 } from "@/lib/biz-core/assign-write";
import { 名字钥匙, 查重领取找公海客户 } from "@/lib/enterprise/dedupe-claim-find";
import { 认跟进方式 } from "@/lib/biz-core/dict";
import { 规整沟通 } from "@/lib/project/wizard";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 恢复过要计数 } from "@/lib/enterprise/restore-count";
import { 挑的理由, 本月已分, 配额of, 满了 } from "@/lib/biz-core/lead-assign";
import { 读挑人底子, 指定满额问题 } from "@/lib/enterprise/assign-eta";
import { 找待用补位, 用掉补位 } from "@/lib/biz-core/invalid-makeup";
import { 分配通知 } from "@/lib/enterprise/notice-sources";
import { 挡缺手机号 } from "@/lib/biz-core/wa-need-phone";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 签首条附件票 } from "@/lib/enterprise/first-follow-ticket";
import { 能查重领取, 不是市场成员查重领取话, 查重领取作废, 查重领取换人, 最近的在推项目, 查重领取候选们, 查重领取挑, 查重领取复核, 查重领取写照记, 查重领取理由, 候选挑不到为什么, 挑不到话, 查重领取记沟通, 查重领取口径, 撞上的联系人, 查重领取建线索项目, 认对接人, 落对接人, 发起人领不回, type 认好的对接人, type 录的对接人 } from "@/lib/enterprise/dedupe-claim";
import { 记成进程话 } from "@/lib/biz-core/follow-contact-gate-words";
import { 可选渠道们 } from "@/lib/enterprise/channel-options";
import { 落到渠道, 新数据渠道不行 } from "@/lib/enterprise/channel-main";
import { 算市场建给销售, 市场分配进线索验证 } from "@/lib/biz-core/market-assign-node";
import type { 可选渠道 } from "@/lib/biz-core/channel-main-core";
import { 客户显名, 客户引, 全称或显名 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import { 自动分配写时能用, 自动分配能用 } from "@/lib/biz-core/auto-assign-on";
import { 查重领取回避, 查重领取方式问题, 指定领候选, 指定领问题, 指定领超了话, 指定的人还能接, 没指定成话, 请选接手人话, 规则没开话, 自动分配刚打开话, type 指定领框 } from "@/lib/enterprise/dedupe-claim-designate";
import { 挑人理由话 } from "@/lib/biz-core/paid-assign";
import type { 查重领取沟通, 查重领取附件票 } from "@/lib/enterprise/dedupe-claim-talk";
import { 刷新, 先恢复话, 公海客户出手, 移交中不能领 } from "@/lib/flows/pool-claim-core";

/**
 * 新建线索项目那条路要的（查重领取口径.新建线索项目）：这次的渠道（必填，不默认带客户来源；新建线索那套主 / 子渠道，主渠道占位 id 也认）、
 * 这次的对接人（必填：选客户原有的联系人就挂他、不改他；选「新的人」填名字新建，见 dedupe-claim.ts 认对接人）
 */
export type 查重领取新项目 = { 渠道?: string | null; 对接人?: 录的对接人 | null };
export type 查重领取结果 =
  | { ok: true; 提示: string; 接手人: string; 项目: string; 为什么: string; 首条附件票?: 查重领取附件票; 记成进程?: true }
  | { ok: false; error: string };

/** 自动分配挑人的事务复核最多重挑几次（同 自动分给） */
const 查重领取最多重挑 = 5;

/** 查重领取框打开时取：用不用填渠道 / 对接人（看两条路的开关）、能选的渠道、这位客户的联系人、默认对接人。服务端照样重查号码，没撞上公海 = error */
export type 查重领取框 =
  | { ok: true; 新建线索项目: boolean; 客户名: string; 渠道们: 可选渠道[]; 联系人们: 框里的联系人[]; 默认对接人: string | null; /** 自动分配关着（T-0811）：要选人，能选的在这里 */ 指定?: 指定领框 }
  | { ok: false; error: string };

export type 框里的联系人 = { id: string; name: string; position: string | null };

/**
 * 查重领取框数据 / 查重领取复制上一条 共用的「校验 + 挑客户」（E-843：状态条停顿后问一次，不整套重跑框数据）：
 * 企业版项目模式、市场成员、号码验过、首条撞的在公海、原负责人领得回、自动分配用得了、没在移交中、没标无效；挑出来的那位客户随结果给
 */
async function 查重领取校验挑客户(类型: string, 值: string, me: Awaited<ReturnType<typeof requireUser>>, 客户id?: string | null) {
  if (!有规矩("公海") || (await getBusiness()).projectMode !== true) return { ok: false as const, error: "查重领取只在企业版项目模式里有" };
  if (!能查重领取(await 权限组织(), me.id)) return { ok: false as const, error: 不是市场成员查重领取话 };
  const 找 = await 查重领取找公海客户(类型, 值, 客户id, me);
  if (!找.ok) return 找;
  const { 挑, 号 } = 找;
  if (await 发起人领不回(prisma, 挑, me.id)) return { ok: false as const, error: 原负责人不能领回提示 };
  // 打开框就说清领不了的（交的时候 查重领取 照样再判）：分配方式用不了、移交中、标了无效
  const 不行 = (await 查重领取方式问题(me, !自动分配能用())) ?? (await 移交中不能领([挑.id], "领"));
  if (不行) return { ok: false as const, error: 不行 };
  if ((await 无效的([挑.id])).size) return { ok: false as const, error: await 无效拒话("领取", 挑.id, await 先恢复话(me)) };
  return { ok: true as const, 挑, 号 };
}

export async function 查重领取框数据(类型: string, 值: string, 客户id?: string | null): Promise<查重领取框> {
  const me = await requireUser();
  const 验 = await 查重领取校验挑客户(类型, 值, me, 客户id);
  if (!验.ok) return 验;
  const { 挑, 号 } = 验;
  const org = 自动分配能用() ? null : await 权限组织();
  const 指定 = org ? { 指定: await 指定领候选(org, me, 挑.id, 查重领取口径.新建线索项目) } : {};
  if (!查重领取口径.新建线索项目) return { ok: true, ...指定, 新建线索项目: false, 客户名: 公海名打码(客户显名(挑), true), 渠道们: [], 联系人们: [], 默认对接人: null };
  const 联系人们 = (await 看全部(() => prisma.contact.findMany({ where: { customerId: 挑.id, deletedAt: null }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true, name: true, position: true } }))).map((x) => ({ ...x, name: 公海文字打码(x.name, true) }));
  return { ok: true, ...指定, 新建线索项目: true, 客户名: 公海名打码(客户显名(挑), true), 渠道们: await 可选渠道们(), 联系人们, 默认对接人: 号 ? await 撞上的联系人(prisma, 挑.id, 号) : null };
}

/**
 * 查重领取框的状态条问「这句和那位客户的上一条一字不差吗」（E-843，状态条与固化同一句）：权限同 查重领取框数据（市场成员、号码撞上公海客户、领得了），
 * 只回布尔、不回上一条原文（原文不给还没领到的人）；口径同保存时 记重复标记（meaningless-dup.ts 内容是复制上一条）
 */
export async function 查重领取复制上一条(类型: string, 值: string, 内容: string, 客户id?: string | null): Promise<{ ok: true; 复制: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  const 限 = 复制读法限频(me.id);
  if (限) return { ok: false, error: 限 };
  if (typeof 内容 !== "string") return { ok: false, error: "没有要比的内容" };
  const 验 = await 查重领取校验挑客户(类型, 值, me, 客户id);
  if (!验.ok) return 验;
  // 保存（dedupe-claim.ts 查重领取记沟通）整段包在 看全部 里写标记，读法同范围，不然公海客户的上一条在限定层看不到、提示和固化会分叉
  return { ok: true, 复制: await 看全部(() => 内容是复制上一条(prisma, { customerId: 验.挑.id, ownerId: me.id, 内容: 内容.slice(0, 20000) })) };
}

/**
 * 市场成员经号码查重领公海客户（员工反馈 F-016；客户 11-19：「可以进行该公海项目/客户的领取，但领取时……1.必须写沟通记录；2.只能自动分配」）。
 * 只认号码不认 id（同 从回收站捞回）：服务端重查一遍，首条撞的那位还在客户公海里才领；客户id 是界面看到的那位，交了就要对得上，对不上按最新结论说。
 * 一个事务里：客户整体出公海直接给自动挑中的销售（不落在市场成员名下，照 P-公海-11 客户在公海 / 市场手里整体给销售）、名下公海项目一起带走；
 * 沟通挂哪条项目分两条路（lib/enterprise/dedupe-claim.ts 查重领取口径，见那边文件头）：
 *   - 新建线索项目（现行，用户 11-19）：另建一条线索项目（这次的渠道、对接人），沟通记在它上面，市场分给销售进线索验证；不补潜客培育
 *   - 只领旧项目：最近进公海的那条公海项目；没有就补潜客培育那条；都没有取名下最近建的在推项目
 * 那条项目分配方式记「自动分配」、记一行分配记录、挂上那条沟通（P-沟通-03）。计不计本月已分照 assign-actions（P-转-29）：
 * 新建的线索项目、补的潜客培育算；从线索公海里带出来的旧项目不算（counted && !pooledAt）。客户的渠道、联系人不改。
 * 分配方式照「谁能用」（dict.ts 挡分配方式）：自动分配停用了、没给市场角色用，按现有的话拦。
 * 挑不到人（没人参与、方向对不上、都满额、都超持有上限）：不领、什么都不写，回原因（P-转-38 的说法）。
 * 原负责人回避（P-公海-04）：用户 11-19「仅对创建人豁免，对其他人有效」——发起人是原负责人且不是客户创建人照旧拦；
 * 自动分配不挑原负责人，除非他是客户创建人（dedupe-claim.ts 要回避）。
 * 事务提交后：通知接手人（P-转-17，不走接手人确认）、操作日志一条、重算客户三态。
 * 自动分配关着（付费开关，T-0811）：改成「领取并指定分配」，指定给 必填，核人见 dedupe-claim-designate.ts；开着时交了 指定给 一律拒（不能借它绕过轮流）。
 * 要传附件（F-054）：框里挑了截图 / 录音才交 true，领成了签一张附件票（见 查重领取附件票）随结果回去
 */
export async function 查重领取(类型: string, 值: string, 沟通: 查重领取沟通, 客户id?: string | null, 新项目?: 查重领取新项目, 要传附件?: boolean, 指定给?: string | null): Promise<查重领取结果> {
  const me = await requireUser();
  const b = await getBusiness();
  if (!有规矩("公海") || b.projectMode !== true) return { ok: false, error: "查重领取只在企业版项目模式里有" };
  const org = await 权限组织();
  if (!org || !能查重领取(org, me.id)) return { ok: false, error: 不是市场成员查重领取话 };
  if (!(await 规则开着("线索分配"))) return { ok: false, error: 自动分配能用() ? 挑不到话("规则「线索分配」没开，查重领取只能自动分配") : 规则没开话 };
  // 沟通先验（必填同记沟通）：没写的整笔不做
  if (!沟通 || typeof 沟通 !== "object") return { ok: false, error: "领取时必须写一条沟通记录" };
  const 认 = await 认跟进方式({ ...沟通 });
  if ("error" in 认) return { ok: false, error: 认.error };
  const 好 = 规整沟通({ ...认, 下一步: null, 下一步时间: null }, { 要下一步: false, 叫法: "这条" });
  if ("error" in 好) return { ok: false, error: 好.error };
  const 新建 = 查重领取口径.新建线索项目;
  // 新建线索项目那条路：这次的渠道必填（主渠道占位落成渠道、停用 / 历史渠道不认，同建档向导）
  const 渠道交 = 新建 && typeof 新项目?.渠道 === "string" ? 新项目.渠道.trim() : "";
  if (新建 && !渠道交) return { ok: false, error: "请选这次的渠道：新建的线索项目记在这个渠道上" };
  // 服务端重查：号码确实撞上这位公海客户（首条撞的、还在客户公海）；名字钥匙则是同名客户们里有这位、在公海、不是别线的
  const 找 = await 查重领取找公海客户(类型, 值, 客户id, me);
  if (!找.ok) return { ok: false, error: 找.error };
  const { 挑, 钥匙 } = 找;
  const cid = 挑.id;
  // 发起人是原负责人（和向导「原负责人是我」同一个判断）、又不是客户创建人：领不回
  if (await 发起人领不回(prisma, 挑, me.id)) return { ok: false, error: 原负责人不能领回提示 };
  // 自动分配关着才指定（交了人才算；读库不看缓存）。这一项要还启用、这个人的角色能用（同建档向导 定分配方式）
  const 指定 = typeof 指定给 === "string" && 指定给 ? 指定给 : null;
  if (指定 && (await 自动分配写时能用(prisma))) return { ok: false, error: 自动分配刚打开话 };
  if (!指定 && !自动分配能用()) return { ok: false, error: 请选接手人话 };
  const 不行 = (await 查重领取方式问题(me, !!指定)) ?? (await 移交中不能领([cid], "领"));
  if (不行) return { ok: false, error: 不行 };
  if ((await 无效的([cid])).size) return { ok: false, error: await 无效拒话("领取", cid, await 先恢复话(me)) };
  // 对接人以这次录的为准：同名挂原人（不改原信息）、不同名在客户下新建（事务里建，挑不到人一起回滚）
  let 对接人: 认好的对接人 | null = null;
  if (新建) {
    const 认 = await 认对接人(prisma, cid, 新项目?.对接人);
    if ("error" in 认) return { ok: false, error: 认.error };
    对接人 = 认;
  }
  let 渠道 = "";
  if (新建) {
    const 落 = await 落到渠道(渠道交, me);
    if (!落.ok) return { ok: false, error: 落.error };
    const 不行 = 落.id ? await 新数据渠道不行(落.id) : "停用";
    if (不行) return { ok: false, error: 不行 === "停用" ? "这个渠道不存在或已停用，换一个" : 不行 };
    渠道 = 落.id!;
  }
  // 原负责人回避、放回冷却：自动挑人跳过，指定也不能选
  const { 原负责人, 目标, 回避 } = await 查重领取回避(cid, 新建);
  // 分配方向看客户地址 → 项目所在地（只领旧项目那条路看那条公海项目）→ 客户的号 → 我的事业部
  // 判无效待补（invalid-makeup.ts）：只在这次算本月已分时用（新建线索项目、或没有公海项目可挂；同下面 查满）
  const 候 = await 查重领取候选们(org, me.id, cid, 新建 ? null : (目标?.id ?? null), 回避, !指定 && (新建 || !目标)); // 指定不用待补（同平时指定分配）
  const 要号 = await 规则开着("WhatsApp要手机号"); const 人不行 = 指定 ? await 指定领问题(org, me, 指定, cid, 候.向.线, 回避) : null;
  if (人不行) return { ok: false, error: 人不行 };
  const way = await 分配方式叫法(指定 ? 0 : 1);
  // 计不计本月已分：只领旧项目那条路挂的是线索公海里带出来的那条 = 不计（同 assign-actions 这条算数 = counted && !p.pooledAt），也就不卡满额
  const 恢复过 = await 恢复过要计数(prisma, cid);
  const 查满 = 候.查满 && (新建 || !目标 || 恢复过);
  const 跳过 = new Set(候.底.不参与);
  let 底 = 候.底;
  let 重挑 = 0;
  let 超上限 = false;
  let 带出 = 0;
  await 钉住老签约();
  for (;;) {
    const 谁 = 指定 ?? (await 查重领取挑(候, 底, 跳过, 查满)).谁;
    if (!谁) {
      // 超持有上限的那句（整批超上限）带着别的销售名下的数和上限，不给市场成员看：只说原因
      if (超上限) return { ok: false, error: 挑不到话("能接的销售名下客户都到持有上限了") };
      return { ok: false, error: 挑不到话(候选挑不到为什么(候, 底)) };
    }
    const 为什么 = 查重领取理由(候, 指定 ? `${me.name} 指定` : 挑人理由话(挑的理由(底.排位(), 跳过, 查满, 谁, 底.不限额)));
    let 项目id = "";
    let 沟通id = "";
    let 算数 = false;
    try {
      const r = await 公海客户出手([cid], 谁, me.id, "pool-assign", 带待办勾(undefined), undefined, undefined, !新建 && 要补潜客培育(有规矩("公海"), b.projectMode), {
        补的方式: way,
        // 查重领取带出线索公海的旧项目算跟着客户带过去的（超时未跟进自动转不起算，总控 11-20 定）
        公海项目痕: 跟着客户痕,
        然后: async (tx, 出) => {
          // 付费开关以写入这一刻为准（T-0577），整笔回滚：关着只能指定，开着只能自动
          if ((await 自动分配写时能用(tx)) === !!指定) throw new 查重领取作废(指定 ? 自动分配刚打开话 : 请选接手人话);
          if (指定) await 指定的人还能接(tx, 指定);
          // 没出来：事务里读到刚被标了无效（公海客户出手 跳过）或刚被别人领走；回滚后按哪种说（下面 catch）
          if (出.到.length !== 1) throw new 查重领取作废("这位客户刚被别人领走了，这次没领");
          // 事务里按重读的本月分配数再挑一遍：还是他才写（同 自动分给 的复核）
          const 要记 = 指定 ? {} : await 查重领取复核(tx, 候, 底, 跳过, 查满, 谁);
          // 判无效补发（invalid-makeup.ts，用户 11-20）：他有方向对得上的待补 = 补发，不算本月已分、不查满额
          const 补位id = 底.用补位 ? await 找待用补位(tx, 谁, 候.向.线) : null;
          if (!补位id && 查满 && !底.不限额 && 满了(await 本月已分(谁, 候.月, tx), await 配额of(谁, tx))) throw new 查重领取换人(true);
          const 挂0 = 新建
            ? { id: await 新建这条(tx, { cid, 客户名: 全称或显名(挑), 谁, me: me.id, 渠道, 对接人: 对接人!, 线: 候.向.线, way, org }), 公海: false }
            : await 领旧的这条(tx, { cid, 谁, me: me.id, 目标, 出, way });
          // 无效客户恢复后领的：恢复也是分配，旧项目那条路也计本月已分（E-666 七；公海行出手时已删，按领取前读到的结论）
          const 挂 = 挂0.公海 && 恢复过 ? { ...挂0, 公海: false } : 挂0;
          项目id = 挂.id; const 缺号 = await 挡缺手机号({ 沟通: 好, 记录人: me.id, projectId: 项目id }, { tx, org, 开: 要号 }); if (缺号) throw new 查重领取作废(缺号.error, 缺号); // 项目落到接手人名下后按 TA 的线判，拦下整笔回滚
          算数 = 候.查满 && !挂.公海 && !补位id;
          带出 = 出.公海项目.filter((x) => x !== 项目id).length;
          const 记 = await tx.entLeadAssign.create({
            data: { projectId: 项目id, toUserId: 谁, fromUserId: 原负责人, byUserId: me.id, line: 候.向.线, kind: "营销", counted: 算数, month: 候.月, way, slot: 底.时段 },
            select: { id: true },
          });
          if (算数) await 查重领取写照记(tx, 要记, 候.月, 记.id); // 停接的人轮到了照记（T-1814）；不算数的不动轮次、不写
          // 判无效补发：标这个待补用在这条分配上（同 assign-actions 分项目给）；没标上（按说不会）= 抛换人：整笔回滚、按最新的数重挑
          if (补位id && !挂.公海 && !(await 用掉补位(tx, 补位id, 记.id, 项目id))) throw new 查重领取换人(false);
          // 新建线索项目那条路：沟通是建项目带出的首条（M-公海-54）；领旧项目的不是
          沟通id = await 查重领取记沟通(tx, me.id, 项目id, 好, new Date(), 新建);
          if (新建) await 来访口.记来访(tx, { customerId: cid, 渠道, at: new Date(), byUserId: me.id, entry: "查重领取", state: "公海", projectId: 项目id, followUpId: 沟通id || null }); // T-1629
        },
      });
      // 挑中的这位超了持有上限（M-公海-18）：整笔回滚，顺延下一位
      if (!r.ok && 指定) return { ok: false, error: await 指定领超了话(谁, cid) }; // 指定的不顺延给别人
      if (!r.ok) { 超上限 = true; 跳过.add(谁); continue; }
    } catch (e) {
      if (e instanceof 查重领取换人) {
        if (指定) return { ok: false, error: 没指定成话((await 指定满额问题(指定)) ?? "他本月的分配名额已满") };
        if (e.满) { 跳过.add(谁); continue; }
        if (++重挑 > 查重领取最多重挑) return { ok: false, error: "同时分配的太多，这次没领，请稍后再试" };
        底 = await 读挑人底子(候.人们, 候.月, 候.补位);
        continue;
      }
      if (e instanceof 查重领取作废) return e.缺号 ?? { ok: false, error: (await 无效的([cid])).size ? await 无效拒话("领取", cid, await 先恢复话(me)) : e.message };
      throw e;
    }
    const 人 = await prisma.user.findUnique({ where: { id: 谁 }, select: { name: true } });
    const 接手人 = 人?.name ?? 谁;
    const 项目名 = (await 看全部(() => prisma.project.findUnique({ where: { id: 项目id }, select: { name: true } })))?.name ?? "";
    await recordAudit({
      user: me, action: "claim", entity: "Customer", entityId: cid,
      summary: `经${名字钥匙(类型) ? "同名" : "号码"}查重从公海领取${b.customer}${客户引(挑)}（${新建 ? "新建线索项目" : "项目"}「${项目名}」），${指定 ? "指定" : "自动"}分配给「${接手人}」，并记了一条${沟通id ? "沟通" : "项目进程"}`,
      detail: { 查重领取: true, 新建线索项目: 新建, 号码类型: 钥匙, 项目: 项目id, 给: 谁, 原负责人, 分配方式: way, 为什么, ...(新建 ? { 渠道, 对接人: 新项目?.对接人?.名字 ?? null, 新建对接人: !!对接人 && "建" in 对接人 } : {}) },
    });
    // 项目上也记一条（同 assign-actions 分项目给）：项目的操作日志里看得到这次分配
    await recordAudit({
      user: me, action: "update", entity: "Project", entityId: 项目id,
      summary: `分配新线索「${项目名}」给 ${接手人}${候.向.线 ? `（${候.向.线}）` : ""}${算数 ? "" : "，不计数"}`,
      detail: { toUserId: 谁, fromUserId: 原负责人, line: 候.向.线, kind: "营销", counted: 算数, month: 候.月, 分配方式: way, 查重领取: true },
    });
    await 分配通知(me, [{ projectId: 项目id, toUserId: 谁 }], !指定,
      `${me.name} 查号码撞上公海里的这位${b.customer}，领取时记了一条${沟通id ? "沟通" : "项目进程"}，${b.customer}连项目一起给你${带出 ? `；名下还有 ${带出} 条从公海带出来的旧项目` : ""}`);
    await 存沟通后重算三态(cid);
    刷新([cid]);
    revalidatePath("/projects");
    revalidatePath("/leads");
    const 附件票 = 要传附件 === true && 沟通id ? { followUpId: 沟通id, 票: await 签首条附件票(me.id, 沟通id) } : null;
    return { ok: true, 提示: `已领取并${指定 ? "指定" : "自动"}分配给 ${接手人}，${沟通id ? `沟通已记在${新建 ? "新建的线索项目" : "项目"}「${项目名}」上` : `项目「${项目名}」：${记成进程话(要传附件)}`}`, 接手人, 项目: 项目名, 为什么, ...(附件票 ? { 首条附件票: 附件票 } : {}), ...(沟通id ? {} : { 记成进程: true }) };
  }
}

/** 新建线索项目那条路（事务里）：建在接手人名下，市场分给销售进线索验证（同新线索自动分配，market-assign-node.ts） */
async function 新建这条(
  tx: Prisma.TransactionClient,
  a: { cid: string; 客户名: string; 谁: string; me: string; 渠道: string; 对接人: 认好的对接人; 线: "内贸" | "外贸" | null; way: string; org: NonNullable<Awaited<ReturnType<typeof 权限组织>>> },
): Promise<string> {
  const 对接人 = await 落对接人(tx, a.cid, a.对接人, a.me);
  const id = await 查重领取建线索项目(tx, { customerId: a.cid, 项目名: a.客户名, 接手人: a.谁, 创建人: a.me, 渠道: a.渠道, 对接人, 线: a.线, 分配方式: a.way });
  if (算市场建给销售(a.org, a.me, a.谁)) await 市场分配进线索验证(tx, [id], a.谁, a.me);
  return id;
}

/** 只领旧项目那条路（事务里）：最近进公海的那条要真随客户带出来了；没有公海项目 = 补的潜客培育；再没有 = 名下最近建的在推项目。分配方式改成自动分配 */
async function 领旧的这条(
  tx: Prisma.TransactionClient,
  a: { cid: string; 谁: string; me: string; 目标: { id: string } | null; 出: { 记下: 带走的; 公海项目: string[] }; way: string },
): Promise<{ id: string; 公海: boolean }> {
  const id = a.目标
    ? (a.出.公海项目.includes(a.目标.id) ? a.目标.id : "")
    : a.出.记下.培育?.[0] ?? (await 最近的在推项目(tx, a.cid, a.谁)) ?? "";
  if (!id) throw new 查重领取作废(a.目标 ? "要领的那条公海项目刚被人动过，这次没领" : "这位客户名下没有能挂沟通的在推项目，这次没领");
  await 改项目分配方式(tx, a.me, id, a.way, "领取"); // 1215A-07：按查重领取的口径记「自动分配」（F-016，不改）；前面随客户写成「公海捞取」的，这次覆盖也记一条历史
  await 项目变了(tx, [a.cid]); // 1213A-B4：客户分配方式跟项目走
  // 公海 = 从线索公海里带出来的那条：不计本月已分
  return { id, 公海: !!a.目标 };
}
