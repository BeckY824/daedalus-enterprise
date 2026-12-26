"use server";

/**
 * 公海的动作（2026-10-03，0.46.15 第 6 块）：放进公海、领取、老板分配（2026-10-20）、撤销（每个动作的提示条上都有）。
 * 规矩在 lib/pool.ts、自动掉公海在 lib/pool-db.ts。
 */
import { 客户冷却问题, 读冷却设置 } from "@/lib/enterprise/return-cooldown-db";
import { 内容是复制上一条 } from "@/lib/enterprise/meaningless-dup"; import { 复制读法限频 } from "@/lib/enterprise/copy-hint";
import { revalidatePath } from "next/cache";
import { prisma, defaultClient } from "@/lib/prisma";
import { 公海分不给 } from "@/lib/owners";
import { 客户分出后只能销售, 项目分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import { 客户跨线问题, 项目跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 公海自领问题 } from "@/lib/enterprise/recycle-cap";
import { 看全部, 虚线只读挡 } from "@/lib/team-scope";
import { 申请们的客户ids } from "@/lib/enterprise/release-cap-targets"; import { 归谁of } from "@/lib/enterprise/release-cap-words";
import { 权限组织 } from "@/lib/enterprise/org";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 放回公海 } from "@/lib/project/db";
import { notify } from "@/lib/enterprise/notify";
import { 能管公海, 能恢复, 能放回客户公海, 只读角色, 只读话of, 没设业务角色, 没业务角色不能领话, 能领公海, 不能领公海话 } from "@/lib/enterprise/permissions";
import { requireUser } from "@/lib/auth"; import { getBusiness } from "@/lib/business";
import { recordAudit } from "@/lib/audit";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 带走并记下在事务里, 还带过来的活, 还项目, 带走公海项目, type 带走的 } from "@/lib/carry-over-db";
import { 记换负责人, 是我刚换的, 撤销时限毫秒, 公海前负责人, 公海客户放回人们, 删被撤的换负责人记录, 还原进公海前负责人 } from "@/lib/owner-log-db";
import type { 公海结果 as 公海动作结果 } from "@/lib/enterprise/pool-result";
import { 拦原负责人, 原负责人不能领回提示, 公海规则, 无效跳过话 } from "@/lib/enterprise/pool-rules";
import { 客户名下在推项目进公海, 客户进公海清负责人 } from "@/lib/enterprise/pool-link";
import { 进公海前复核, 变动话, 都变了话, 离开原主了, type 变动 } from "@/lib/enterprise/pool-recheck";
import { 带待办勾, 跟着客户痕, 公海分配痕 } from "@/lib/project/carry-tasks";
import { 撤回项目公海, 撤不了标记 } from "@/lib/enterprise/pool-undo";
import { 企业版 } from "@/lib/enterprise/switch"; import { 退放 } from "@/lib/enterprise/pool-word";
import { 还原收着的录音 } from "@/lib/enterprise/coach-rec-restore"; import { 起链话 } from "@/lib/enterprise/reply-overdue";
import { 记退回计数 } from "@/lib/enterprise/pool-returns";
import { 进公海挂靠通知 } from "@/lib/enterprise/attach-approval";
import { 可选项, 分配方式叫法, 我能用的分配方式, 挡分配方式 } from "@/lib/enterprise/dict";
import { 标导入未沟通放回 } from "@/lib/project/import-history-db";
import { 记放回留痕 } from "@/lib/enterprise/pool-release-trace";
import { 回收原因前缀 } from "@/lib/project/timeout";
import { 要选退回原因提示, 有订单不能放提示, 交接中不能放提示, 放进公海一次最多 } from "@/lib/enterprise/unified-pool";
import { 收原因, 收手写, 请归原因, 登客户退回, 带手写标, 申请原因种, type 已审原因 } from "@/lib/enterprise/reason-write";
import { 公海分配通知, 客户放回公海通知, 项目放回公海通知, 客户撤销放回通知, 同事待分配随客户通知 } from "@/lib/enterprise/notice-sources"; import { 超时录音收起通知, 人退回录音通知, 并成一条录音通知 } from "@/lib/enterprise/coach-rec-notice";
import { 改小公海分给你通知 } from "@/lib/enterprise/notice-recall";
import { 负责人被改过, 培育项目动过, 撤销公海话 } from "@/lib/enterprise/pool-undo-words";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 在事务里分公海项目们, type 分项目上下文, type 分项目们结果 } from "@/lib/enterprise/pool-assign-projects";
import { 能进公海的阶段, 持有上限起点, 整批核上限, 整批或不做, 整批超上限, 领公海项目准备, 领取公海项目们, 在事务里领公海项目们, type 领项目上下文 } from "@/lib/project/db";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 名下挂着移交 } from "@/lib/enterprise/transfer-recheck";
import { 公海按线拦, 公海领取按线拦 } from "@/lib/enterprise/pool-line-guard";
import { 回避的公海项目, 回避的公海客户, 回避分客户话, 对随带, 分配冷却, 记接手冷却, 接手冷却话, 领回避话们, 领回避回执 } from "@/lib/enterprise/pool-assign-avoid";
import { 还原清掉的组员 } from "@/lib/project/pool-owner";
import { 换负责人待办 } from "@/lib/project/carry-tasks";
import { 占额度们, 通知待审批, 作废已放回, 算放回额度, type 放回额度, 记管理员放回, 驳回后重新计时, 能批, 抢定, 通知申请人批准, 通知驳回, 通知没放成, 每日上限, 客户不在名下说明, 离开名下说明, 离开原主说明, 提交时负责人, 审批页, type 拆分结果 } from "@/lib/enterprise/release-cap";
import { 查完再写, 连着出错 } from "@/lib/check-then-write";
import { 分段查 } from "@/lib/sql-chunk";
import { 看不到但在公海 } from "@/lib/enterprise/pool-mine-gone";
import { 有同事在推的客户, 同事在推不能放公海话, 同事在推项目说法, 订单项目说法 } from "@/lib/enterprise/colleague-projects";
import { 交接中的客户 } from "@/lib/enterprise/handover-db";
import { 客户验证中不能放公海 } from "@/lib/project/lead-verify-guard";
import { Prisma } from "@/generated/prisma";
import { 重复咨询转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 系统操作人 } from "@/lib/enterprise/scheduled-assign";
import { 客户退回前查联系方式, 退回号码种类表, 退回微信撞号, 退回写回微信, 记退回写回, type 微信写回痕 } from "@/lib/enterprise/return-contact-check";
import { 还负责人 } from "@/lib/project/owner-write";
import { 要补潜客培育, 零项目客户补潜客培育, 撤回补的潜客培育, 培育有低价话 } from "@/lib/project/nurture";
import { 系统分配方式 } from "@/lib/project/proj-fields";
import { 写项目公海捞取, 改项目分配方式 } from "@/lib/enterprise/pool-way";
import { 写公海捞取, 还公海捞取前的客户分配, type 出公海原值 } from "@/lib/enterprise/customer-assign-way";
import { 项目变了 } from "@/lib/enterprise/assign-write";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 全公司查号, 首条撞的 } from "@/lib/enterprise/contact-dedupe";
import { 名字钥匙, 查重领取找公海客户 } from "@/lib/enterprise/dedupe-claim-find";
import { 认跟进方式 } from "@/lib/enterprise/dict";
import { 规整沟通 } from "@/lib/project/wizard";
import { 规则开着 } from "@/lib/enterprise/rules";
import { 备退回判断, 记退回判断, 撤退回判断, 申请带的判断, 退回线索判断预告, type 退回判断预告, type 退回判断来源, type 退回判断 } from "@/lib/enterprise/return-judge";
import { 恢复过要计数, 仍在项目公海的最晚一条, 记恢复分配, 退公海已分, 重建公海时刻, 预读恢复时段 } from "@/lib/enterprise/restore-count";
import { 挑接手人, 挑的理由, 本月已分, 配额of, 满了 } from "@/lib/enterprise/lead-assign";
import { 本月分配行, 读挑人底子, 不设配额开着, 指定满额问题 } from "@/lib/enterprise/assign-eta";
import { 找待用补位, 用掉补位, 待用补位行 } from "@/lib/enterprise/invalid-makeup";
import { 分配通知 } from "@/lib/enterprise/notice-sources"; import { 挡缺手机号 } from "@/lib/enterprise/wa-need-phone";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 签首条附件票 } from "@/lib/enterprise/first-follow-ticket";
import { 进出公海重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 读客户状态, 项目的客户们, 原状态记到出公海痕, 存原状态, 读原状态, 写回出公海前状态, 写回进公海前状态 } from "@/lib/enterprise/cust-status-undo";
import {
  能查重领取, 不是市场成员查重领取话, 没撞上公海话, 查重领取作废, 查重领取换人, 最近的在推项目,
  查重领取候选们, 查重领取理由, 候选挑不到为什么, 挑不到话, 查重领取记沟通, 查重领取口径, 撞上的联系人, 查重领取建线索项目, 认对接人, 落对接人, 发起人领不回, type 认好的对接人, type 录的对接人,
} from "@/lib/enterprise/dedupe-claim"; import { 记成进程话 } from "@/lib/enterprise/follow-contact-gate-words";
import { 可选渠道们 } from "@/lib/enterprise/channel-options";
import { 落到渠道, 新数据渠道不行 } from "@/lib/enterprise/channel-main";
import { 算市场建给销售, 市场分配进线索验证 } from "@/lib/enterprise/market-assign-node";
import type { 可选渠道 } from "@/components/ChannelPicker";

import { 客户显名, 客户引, 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 号码型名打码, 公海名打码 } from "@/lib/pool-phone-mask"; import { 公海文字打码 } from "@/lib/enterprise/phone-mask";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 自动分配写时能用, 自动分配能用 } from "@/lib/enterprise/auto-assign-on";
import { 查重领取回避, 查重领取方式问题, 指定领候选, 指定领问题, 指定领超了话, 指定的人还能接, 没指定成话, 请选接手人话, 规则没开话, 自动分配刚打开话, type 指定领框 } from "@/lib/enterprise/dedupe-claim-designate";
import { 挑人理由话 } from "@/lib/enterprise/paid-assign"; import { 退回预告录音数 } from "@/lib/enterprise/coach-rec-count";
import { 放回办结 } from "@/lib/enterprise/notice-settle";
export type 公海结果 = 公海动作结果;

function 刷新(ids: string[]) {
  revalidatePath("/customers");
  revalidatePath("/pool");
  if (ids.length === 1) revalidatePath(`/customers/${ids[0]}`);
  revalidatePath("/dashboard");
}

/** 企业版统一公海（P7，迁移 080）：退回计数，分段裸 SQL 见 lib/enterprise/pool-returns.ts */
async function 记退回(ids: string[], 加: 1 | -1) {
  if (!企业版() || !ids.length) return;
  await 记退回计数(ids, 加);
}

/** 企业版统一公海（P7，迁移 079）：这几位里标了无效的（还在公海里的）。标了无效的不能领、不能分 */
async function 无效的(ids: string[]): Promise<Set<string>> {
  if (!企业版() || !ids.length) return new Set();
  // 带否定条件 Prisma 不会自己拆批，过 999 个参数报 P2029（11-03 B2-3）：500 个一批查
  const 无效 = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    const 这批 = ids.slice(i, i + 500);
    for (const c of await 看全部(() => prisma.customer.findMany({ where: { id: { in: 这批 }, pool: { isNot: null }, poolInvalidAt: { not: null } }, select: { id: true } }))) 无效.add(c.id);
  }
  return 无效;
}
/** 部分跳过时回执里那一句：无效 = 这批里标了无效、没动的几位，逐个列客户名（按传进来的顺序，超过 10 个写「等 n 个」） */
async function 无效回执(无效: Set<string>, ids: string[], 动作: "分" | "领") {
  if (!无效.size) return {};
  const 名 = new Map<string, string>();
  const 要 = [...无效];
  for (let i = 0; i < 要.length; i += 500) {
    for (const c of await 看全部(() => prisma.customer.findMany({ where: { id: { in: 要.slice(i, i + 500) } }, select: 显名列 }))) 名.set(c.id, 号码型名打码(客户显名(c))); // 这批都是公海里标了无效的；和公海列表同一个叫法，整串是号码的打码
  }
  const 序 = [...new Set(ids)].filter((x) => 无效.has(x)).map((x) => 名.get(x) ?? "（已删除）");
  return { 无效: 无效.size, 无效说明: 无效跳过话(序, 动作) };
}
/** 能恢复的人（系统管理员、回收站副手）自己点「恢复」就行，不叫他去找系统管理员（T-0896） */
const 先恢复话 = async (me: Awaited<ReturnType<typeof requireUser>>) => (能恢复(me, await 权限组织()) ? "先点「恢复」" : "要系统管理员先恢复");

/** 客户放回公海时能选的退回原因（企业版字典「回收原因」，停用的不出）；别的版本 = 空，不问 */
export async function 退回原因选项(): Promise<string[]> {
  await requireUser();
  return 可选项("recycle");
}

/**
 * 放进公海：能转让这位客户的才能放（permissions.ts 能放回客户公海，P-公海-02；别人的客户你放不进去——那等于替同事把人扔了）。可批量，
 * 放不了的那几位跳过并说一声。企业版负责人清空、原负责人记历史（M-公海-03，pool-link.ts 客户进公海清负责人）；
 * 别的版本原负责人不动，领的人来了才换。
 * 企业版要选退回原因（字典「回收原因」，字典里一项都没启用时不拦），存成「回收原因：X」，统一公海「入池原因」列读它（M-公海-09）；
 * 别的版本不问，照旧记「手动」
 * 企业版 P-公海-06（11-05）：客户负责人自己负责、还没结束的项目一起进项目公海（同项目放回公海：清负责人、记 pool-release、关待办）；
 * 名下有同事负责、还没结束的项目的，整位拦住（M-公海-02 例外二）。线索判断（T-0853，规则「退回前判断」开着才看）：这批有线索一起进公海就必须带，一批一个
 */
export async function 放进公海(ids: string[], 原因?: unknown, 线索判断?: unknown): Promise<公海结果> {
  // E-503：一次人手批量操作 = 一轮，同一人收到的不同类型飞书合成 1 条、每类一行（站内照旧逐条）
  return 在一轮里(async () => 放进公海核心(await requireUser(), ids, 原因, false, { 值: 线索判断 }));
}

/** 有权限退的这几位里，哪些因为什么退不了（只查）。真退和退回框的线索判断预告共用，免得框里数的线索和真退时要不要判断对不上 */
async function 退回拦截<T extends { id: string; salesOwnerId: string }>(有权限: T[]) {
  const 查 = 企业版() && 有权限.length > 0;
  // 名下有没结束的订单阶段项目的不能放（11-03 完成度 B1-4，同项目放回公海「订单阶段的项目不能放回公海」）。不按谁在看限定：别人负责的订单项目也算
  const 订单们 = !查 ? [] : await 看全部(() => prisma.project.findMany({ where: { customerId: { in: 有权限.map((c) => c.id) }, pooledAt: null, result: null, phase: { notIn: [...能进公海的阶段] } }, select: { customerId: true, name: true, ownerId: true }, orderBy: { createdAt: "asc" } }));
  const 有订单 = new Set(订单们.map((p) => p.customerId));
  // 正在转让交接中的不能放（11-03 完成度 C3-2）：放了接手人确认后客户归他、公海那行还在，他看不到也领不到。别人发起的交接也算
  const 交接中 = 查 ? await 看全部(() => 交接中的客户(有权限.map((c) => c.id))) : new Set<string>();
  // P-公海-06 / M-公海-02 例外二：名下有同事负责、还没结束的项目的不能放（同事的项目不跟着进公海，客户进了他就跟不了）
  const 同事在推 = 查 ? await 有同事在推的客户(prisma, 有权限) : new Set<string>();
  // M-公海-15（11-05 用户）：客户电话、联系人、项目联系人的号码要有、而且全对才能放（谁放都一样）
  const 号码错 = 查 ? await 看全部(async () => 客户退回前查联系方式(prisma, 有权限.map((c) => c.id), await 退回号码种类表())) : new Map<string, string>();
  const 验证中 = 查 ? await 客户验证中不能放公海(prisma, 有权限.map((c) => c.id)) : new Map<string, string>(); // X-77「推进和放公海都拦」（审核 11-18 P0）：放了验证状态被清、市场复核这一步就没了
  // T-1042：放在最后，别的原因退不了的不参加这批互相比
  const 拦着 = (id: string) => [有订单, 交接中, 同事在推, 号码错, 验证中].some((x) => x.has(id));
  if (查) for (const [id, 话] of await 退回微信撞号(prisma, 有权限.map((c) => c.id).filter((id) => !拦着(id)))) 号码错.set(id, 话);
  return { 订单们, 有订单, 交接中, 同事在推, 号码错, 验证中, 能放: 有权限.filter((c) => !拦着(c.id)) };
}

/** 放进公海的实际工作（不导出：导出的 server action 谁都能调、me 不能由前端传）。跳过限额 = 批准后照申请人再放，不再占当日额度（E-612）；应归 = 提交申请时的负责人，现在不是他就不放（T-0945） */
async function 放进公海核心(me: Awaited<ReturnType<typeof requireUser>>, ids: string[], 原因: unknown, 跳过限额: boolean, 带判: 退回判断来源, 应归: string | null = null, 已审?: 已审原因): Promise<公海结果> {
  const 企 = 企业版();
  const b = await getBusiness();
  if (!ids.length) return { ok: true, updated: 0, unchanged: 0, 没权限: 0 };
  // 界面一次勾 ≤100，后面 phase notIn 等句子连 id 一起绑，超过变量上限（P2029）；多的分批放
  if (ids.length > 放进公海一次最多) return { ok: false, error: `一次最多退回公海 ${放进公海一次最多} 位，请分批操作（这次选了 ${ids.length} 位）` };
  const 虚线 = await 虚线只读挡(defaultClient, ids);
  if (虚线) return { ok: false, error: 虚线 };
  const 这些 = await prisma.customer.findMany({ where: { id: { in: ids } }, select: { ...显名列, salesOwnerId: true, pool: { select: { customerId: true } } } });
  if (应归 && 这些.some((c) => !c.pool && c.salesOwnerId !== 应归)) return { ok: false, error: 客户不在名下说明 };
  const 已在 = 这些.filter((c) => c.pool);
  const 组织 = await 权限组织();
  // P-公海-02：能放回 = 能转让（负责人本人、实线直属上级、条线总管理、系统管理员），逐位判；按钮同一处判（P-公海-05）
  const 有权限 = 这些.filter((c) => 能放回客户公海(me, { salesOwnerId: c.salesOwnerId, 在公海: !!c.pool }, 组织));
  const { 订单们, 有订单, 交接中, 同事在推, 号码错, 验证中, 能放 } = await 退回拦截(有权限);
  const 订单人名 = new Map((订单们.length ? await 分段查([...new Set(订单们.map((p) => p.ownerId).filter(Boolean))], (段) => 看全部(() => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))) : []).map((u) => [u.id, u.name] as const));
  const 订单项目 = 订单项目说法(订单们, me.id, 订单人名);
  // 同事的项目平时看不到，被拦时写项目名和负责人（E-1016，Even 12-08 选 A；原来 P-看-12 例外只说个数），按选的先后列
  const 被同事拦 = 有权限.filter((c) => 同事在推.has(c.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  // 别的照放时提示条只说「N 位…没放」，那就带上客户名
  // 客户名称选填（11-19）：说法里叫显名（简称 → 全称 → 客户编号），不出「」
  const 同事项目 = 被同事拦.length ? await 同事在推项目说法(prisma, 被同事拦.map((c) => ({ ...c, name: 客户显名(c) })), 被同事拦.length > 1 || 能放.length > 0) : "";
  const 没权限 = 这些.length - 已在.length - 有权限.length;
  /** 报错里叫哪位（11-19 客户名称选填：没全称按简称 → 客户编号叫，不出「」） */
  const 叫 = (c: (typeof 有权限)[number] | undefined) => (c ? 客户显名(c) : "");
  if (!能放.length) {
    if (有订单.size) return { ok: false, error: 有订单不能放提示(b.customer, 订单项目) };
    if (验证中.size) {
      const [id, 话] = [...验证中][0];
      return { ok: false, error: 有权限.length > 1 ? 话.replace("这位客户", `「${叫(有权限.find((c) => c.id === id))}」`) : 话 };
    }
    if (交接中.size) return { ok: false, error: 交接中不能放提示(b.customer) };
    if (同事在推.size) return { ok: false, error: 同事在推不能放公海话(被同事拦.map((c) => 客户显名(c)), b.customer, 同事项目) };
    if (号码错.size) {
      const [id, 话] = [...号码错][0];
      const 名 = 有权限.length > 1 ? `「${叫(有权限.find((c) => c.id === id))}」` : "";
      return { ok: false, error: `${名}${话}` };
    }
    return 没权限 ? { ok: false, error: `只有负责人、直属上级或总管理能把${b.customer}退回公海` } : { ok: true, updated: 0, unchanged: 已在.length + (企 ? await 看不到但在公海(me.id, ids, 这些) : 0), 没权限: 0 };
  }
  // 能放了才问原因：放不了的那句（虚线、没权限、已在公海）照旧先说
  const 选 = await 收原因("recycle", "客户退公海", 原因, 已审);
  if (!选.ok) return 选;
  if (企 && !选.值 && ((!已审 && 收手写()) || (await 可选项("recycle")).length)) return { ok: false, error: 要选退回原因提示 };
  const reason = 选.值 ? `${回收原因前缀}${选.值}` : "手动";
  const 判断闸 = await 备退回判断(带判); // T-0853：设置在事务外读好，有没有线索在事务里数
  let 判断: 退回判断 | null = null;
  // 负责人要清空，也算一次换负责人：先钉住老签约「签约那一刻是谁的」（事务外，同领取）
  if (企) await 钉住老签约();
  // E-612：单人单日放回公海超 20 条，第 21 条起挂待直属上级审批（占额度、挂起和放回同一笔事务；挂起的线索仍在他名下、什么都没动）
  let 拆: Extract<拆分结果, { ok: true }> | null = null;
  let 额错: string | null = null;
  const 额度上限 = !跳过限额 ? await 每日上限() : 0; // 事务里不再另走连接读设置（非企业版时 占额度们 自己放行，不看这个数）
  // T-0902：负责人和拦截都是事务外读的，写之前在同一笔事务里再核一遍，对不上的整位不动（不占额度、不挂审批）
  let 变了 = new Map<string, 变动>();
  let 写回痕: 微信写回痕[] = [];
  let 归类号: string[] = [];
  const 公海项目 = 企
    ? await 查完再写(async (tx) => {
        拆 = null;
        额错 = null;
        判断 = null;
        写回痕 = [];
        变了 = await 进公海前复核(tx, 能放);
        const 没变 = 能放.filter((c) => !变了.has(c.id));
        if (!没变.length) return [];
        const 撞号 = [...(await 退回微信撞号(tx, 没变.map((c) => c.id))).values()][0]; // 拦截之后才撞上的
        if (撞号) { 额错 = 撞号; return []; }
        const 核 = await 判断闸(tx, 没变);
        if (!核.ok) { 额错 = 核.error; return []; }
        const 额 = 跳过限额 ? null : await 占额度们(tx, me, 组织, "customer", 没变.map((c) => c.id), { reason: 选.值 ?? null, 上限: 额度上限, opts: 带手写标(核.存, !!选.手写) });
        if (额 && !额.ok) { 额错 = 额.error; return []; }
        if (额 && 额.ok) 拆 = 额;
        const 直 = new Set(额 && 额.ok ? 额.直接 : 没变.map((c) => c.id));
        const 放 = 没变.filter((c) => 直.has(c.id));
        写回痕 = await 退回写回微信(tx, 放.map((c) => c.id));
        判断 = 放.some((c) => 核.线索?.has(c.id)) ? 核.判断 : null; // 有线索的那几位都挂了审批，这次直接放的就没有判断
        const 自 = new Date();
        const 项目 = 放.length ? await 放进公海连项目(tx, 放, me.id, reason, 判断) : [];
        归类号 = 选.手写 ? await 登客户退回(tx, 放.map((c) => c.id), 项目, 自, 选.值!, me.id) : []; // T-1086
        return 项目;
      })
    : (await prisma.customerPool.createMany({ data: 能放.map((c) => ({ customerId: c.id, userId: me.id, reason })) }), []);
  if (额错) return { ok: false, error: 额错 };
  请归原因(归类号);
  await 记退回写回(me, 写回痕);
  if (变了.size === 能放.length) {
    // 批准后照申请人放的：已经不归他了，说法和「点批准之前就转走了」同一句（release-cap.ts 认它不重新计时）
    return { ok: false, error: 跳过限额 && [...变了.values()].every(离开原主了) ? 客户不在名下说明 : 都变了话([...变了.values()], b.customer, 跳过限额) };
  }
  const 挂起 = (拆 as Extract<拆分结果, { ok: true }> | null)?.挂起 ?? [];
  const 已挂着 = (拆 as Extract<拆分结果, { ok: true }> | null)?.已挂着 ?? [], 挂归 = (们: string[]) => 归谁of(能放.filter((c) => 们.includes(c.id)).map((c) => c.salesOwnerId), me.id); // T-0965：上级代退的不说「你名下」
  const 直接集 = new Set(拆 ? (拆 as Extract<拆分结果, { ok: true }>).直接 : 能放.map((c) => c.id));
  const 放了的 = 能放.filter((c) => 直接集.has(c.id) && !变了.has(c.id));
  if (挂起.length && 拆) {
    const 行 = await prisma.entReleaseCap.findFirst({ where: { userId: me.id, kind: "customer", targetId: { in: 挂起 }, status: "待审批" }, orderBy: { createdAt: "desc" }, select: { id: true } });
    await 通知待审批(me.name, (拆 as Extract<拆分结果, { ok: true }>).审批人 ?? { 收: [] }, 挂起.length, 行?.id ?? 挂起[0], 挂归(挂起));
  }
  const 待审批数 = 挂起.length + 已挂着.length, 待审批归 = 挂归([...挂起, ...已挂着]);
  if (!放了的.length) {
    刷新(ids);
    return { ok: true, updated: 0, unchanged: 已在.length, 没权限, 待审批: 待审批数, ...(待审批归 === "你" ? {} : { 待审批归 }), 放了: [], ...(变了.size ? { 刚变了: 变了.size } : {}) };
  }
  if (!跳过限额) await 记管理员放回(me, 组织, "customer", 放了的.map((x) => x.id)); // E-615：系统管理员不受限但留痕
  忘掉企业版范围(); // 原负责人回避名单变了，这一下就要看不到（范围缓存 10 秒）
  // 进公海关掉的挂靠申请：事务提交了再通知申请人（P-挂靠-01 / 02）
  if (企) await 进公海挂靠通知(放了的.map((c) => c.id));
  await 记退回(放了的.map((c) => c.id), 1);
  // P-公海-03：别人放的，告诉原负责人一声（自己放自己的不发）
  await 客户放回公海通知(me, 放了的, 选.值, 公海项目);
  await 人退回录音通知(me.id, 公海项目); // T-1173
  // E-628 四 / E-615 一：管理员（上级、总管理、系统管理员）代放回留痕、2 分钟内放回打标记；只标不拦。客户和跟着进公海的项目各记一行
  // 查项目日志那句也在 catch 里：出错不影响已提交的放回、界面不报错
  const 留 = await (async () => {
    const 项目们 = 公海项目.length
      ? await 看全部(() => prisma.projectNodeLog.findMany({ where: { projectId: { in: 公海项目 }, kind: "pool-release", userId: me.id, at: { gte: new Date(Date.now() - 60_000) } }, select: { projectId: true, fromOwnerId: true, project: { select: { customerId: true } } } }))
      : [];
    return 记放回留痕(me, [
      ...放了的.map((c) => ({ 类: "Customer" as const, id: c.id, 客户id: c.id, 原负责人: c.salesOwnerId || null })),
      ...项目们.map((l) => ({ 类: "Project" as const, id: l.projectId, 客户id: l.project.customerId, 原负责人: l.fromOwnerId })),
    ], 选.值 ?? null);
  })().catch(() => ({ 代放回: [] as string[], 代放回客户: 0, 代放回项目: 0 }));
  const 代说 = [留.代放回客户 ? `${b.customer} ${留.代放回客户} 条` : "", 留.代放回项目 ? `项目 ${留.代放回项目} 条` : ""].filter(Boolean).join("、");
  await recordAudit({
    user: me, action: "pool", entity: "Customer", entityId: 放了的.length === 1 ? 放了的[0].id : null, targets: { ids: 放了的.map((c) => c.id) },
    summary: `把 ${放了的.length} 名${b.customer}放进公海${代说 ? `（其中 ${代说} 是代${退放()}，原负责人不是操作人）` : ""}`,
    detail: { ids: 放了的.map((c) => c.id), ...(选.值 ? { 原因: 选.值 } : {}), ...(判断 ? { 线索判断: 判断 } : {}), ...(留.代放回.length ? { 代放回: 留.代放回 } : {}) },
  });
  刷新(ids);
  return {
    ok: true, updated: 放了的.length, unchanged: 已在.length, 没权限, 放了: 放了的.map((c) => c.id),
    ...(有订单.size ? { 有订单: 有订单.size, 订单项目 } : {}), ...(交接中.size ? { 交接中: 交接中.size } : {}), ...(同事在推.size ? { 同事在推: 同事在推.size, 同事项目 } : {}),
    ...(号码错.size ? { 联系方式不全: 号码错.size } : {}),
    ...(验证中.size ? { 验证中: 验证中.size } : {}),
    ...(变了.size ? { 刚变了: 变了.size } : {}),
    ...(公海项目.length ? { 公海项目 } : {}),
    ...(待审批数 ? { 待审批: 待审批数, ...(待审批归 === "你" ? {} : { 待审批归 }) } : {}),
  };
}

/**
 * 重复咨询沉睡支（E-850 v1）：沉睡 / 即将回收的客户被同号再次咨询触发，系统当场放回公海，原因固定「项目沉睡期重复咨询触发自动收回」。
 * 不是给浏览器的 action，带服务端令牌（同 重复咨询转出）。系统身份放回，不占放回日额度、不过「能不能放」的人的判定；
 * 但硬拦照旧：订单阶段在推项目、交接中、线索验证中——拦下 = 没收回（回 拦），调用方退回走活跃支。
 * 客户负责人进公海清空、原负责人记历史（公海按回避规则不再挑他）。回 项目 = 跟着进线索公海的项目 id
 */
export async function 重复咨询收回公海(令牌: unknown, customerId: string, 原因: string): Promise<{ ok: true; 项目: string[]; 原负责人: string } | { ok: false; error: string; 拦?: true }> {
  if (令牌 !== 重复咨询转令牌) return { ok: false, error: "不对外：只给重复咨询自动分配用" };
  if (!企业版()) return { ok: false, error: "没开企业版" };
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } }));
  if (!c) return { ok: false, error: "客户不在了" };
  if (c.pool) return { ok: false, error: "客户已经在公海", 拦: true };
  const 在推们 = await 看全部(() => prisma.project.findMany({ where: { customerId, pooledAt: null, result: null, deletedAt: null }, select: { phase: true }, take: 200 }));
  if (在推们.some((x) => !(能进公海的阶段 as readonly string[]).includes(x.phase))) return { ok: false, error: "名下有订单阶段的项目，不能收回公海", 拦: true };
  if ((await 看全部(() => 交接中的客户([customerId]))).size) return { ok: false, error: "客户正在移交，不能收回公海", 拦: true };
  if ((await 看全部(() => 客户验证中不能放公海(prisma, [customerId]))).size) return { ok: false, error: "名下有线索在验证中，不能收回公海", 拦: true };
  // 同事（负责人不是客户负责人）名下有在推项目：同手动放回，不能连同事的项目一起收进公海，拦下 = 退回活跃支
  if ((await 看全部(() => 有同事在推的客户(prisma, [{ id: c.id, salesOwnerId: c.salesOwnerId }]))).size) return { ok: false, error: "名下有同事在推的项目，不能收回公海", 拦: true };
  await 钉住老签约();
  const 这位 = [{ id: c.id, salesOwnerId: c.salesOwnerId }], 现在 = new Date();
  // T-0902：上面都是事务外读的，写之前再核；读完到写之间变了就不收，退回活跃支
  const 收 = await 查完再写(async (tx): Promise<{ 变: 变动 } | { 项目: string[] }> => {
    const 变 = (await 进公海前复核(tx, 这位)).get(c.id);
    return 变 ? { 变 } : { 项目: await 放进公海连项目(tx, 这位, 系统操作人.id, 原因, null, 现在) };
  });
  if ("变" in 收) return { ok: false, error: `客户${变动话[收.变]}，不能收回公海`, 拦: true };
  const 项目 = 收.项目;
  忘掉企业版范围();
  await 进公海挂靠通知([c.id]); for (const id of 项目) await 超时录音收起通知(id, 现在, "收回了公海"); // T-0889：没人点过确认，马上告诉录音的人
  // 系统收回不记客户退回次数（poolReturns 只数人主动放回，公海里「第几次」「累计」的分类靠它）
  await recordAudit({ user: 系统操作人, action: "pool", entity: "Customer", entityId: c.id, summary: `重复咨询触发自动收回公海：${原因}`, detail: { 原因, 原负责人: c.salesOwnerId, 项目 } });
  return { ok: true, 项目, 原负责人: c.salesOwnerId };
}

/**
 * 企业版放进公海（P-公海-06）：客户进客户公海，客户负责人自己负责、还没结束的线索 / 商机项目一起进线索公海（pool-link.ts 客户名下在推项目进公海），
 * 客户负责人清空、原负责人记历史（M-公海-03），返回这些项目 id（撤销用）。同事的、订单阶段的上面已经整位拦掉；退回次数客户这边 +1（记退回），项目不再另加
 */
async function 放进公海连项目(tx: Prisma.TransactionClient, 们: { id: string; salesOwnerId: string }[], 操作人: string, reason: string, 判断: 退回判断 | null = null, 现在 = new Date()): Promise<string[]> {
  return 看全部(async () => {
    // 进公海前存的客户状态记在客户公海这一行（项目进了公海会重算它），撤销放进时从这里读、原样还回（cust-status-undo.ts）。
    // 公海那一行和每行 pool-release 同一个时刻：撤销时按它认「这一下跟着进公海的项目还回来没有」
    const 原 = await 读客户状态(tx, 们.map((c) => c.id));
    await tx.customerPool.createMany({ data: 们.map((c) => ({ customerId: c.id, userId: 操作人, reason, at: 现在, ...(原.has(c.id) ? { prevCustStatus: 存原状态(原.get(c.id)) } : {}) })) });
    // 先项目后清负责人：项目那边靠客户原来的负责人认「他自己负责的」
    const 项目 = await 客户名下在推项目进公海(tx, 们, 操作人, reason === "手动" ? null : reason, 现在);
    // E-604 三：导入的线索、原负责人没记过有效沟通就手动放回 → 公海里带小标
    await 标导入未沟通放回(tx, 项目, 现在);
    if (判断) await 记退回判断(tx, 项目, 判断, 操作人, 现在);
    await 客户进公海清负责人(tx, 们, 操作人);
    return 项目;
  });
}

/**
 * 撤销放进公海时把跟着进项目公海的项目还给原负责人（P-公海-06）：只认最近一条是我在撤销时限内放的 pool-release、项目还在公海里的；
 * 关掉的待办重新打开给他，进公海时清掉的组员按快照还回去（X-72），那行 pool-release 删掉——只是撤回，不算放回过一次
 */
async function 撤回连带项目(tx: Prisma.TransactionClient, 客户们: string[], 项目们: unknown[], 操作人: string): Promise<void> {
  const ids = 项目们.filter((x): x is string => typeof x === "string");
  if (!ids.length || !客户们.length) return;
  await 看全部(async () => {
    const 们 = await 分段查(ids, (项段) => 分段查(客户们, (客段) => tx.project.findMany({ where: { id: { in: 项段 }, customerId: { in: 客段 }, pooledAt: { not: null } }, select: { id: true, customerId: true, name: true, pooledAt: true } }))); // 同句 in + not null，任一边过千 P2029：项目、客户各 500 一段（T-0432）
    const 还了 = new Set<string>();
    for (const p of 们) {
      const 痕 = await tx.projectNodeLog.findFirst({ where: { projectId: p.id }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, kind: true, userId: true, fromOwnerId: true, at: true } });
      if (!痕 || 痕.kind !== "pool-release" || 痕.userId !== 操作人 || !痕.fromOwnerId) continue;
      if (痕.at.getTime() < Date.now() - 撤销时限毫秒) continue;
      await 换负责人待办(tx, p, null, 痕.fromOwnerId, true);
      await tx.project.update({ where: { id: p.id }, data: { ...还负责人(痕.fromOwnerId), pooledAt: null } });
      await 还原清掉的组员(tx, p.id, 痕.at, 痕.fromOwnerId);
      await tx.projectNodeLog.delete({ where: { id: 痕.id } });
      await 撤退回判断(tx, p.id, 操作人, 痕.at);
      还了.add(p.customerId);
    }
    // 还给原负责人 = 出了公海又在推：客户状态重算（cust-status-auto-db.ts 进出公海重算）
    await 进出公海重算(tx, 还了);
  });
}

/**
 * 领取：从公海里拿出来，负责人换成我，原负责人在他身上没做完的活跟着过来（和批量分配同一条规矩）。
 * 只领还在公海里的。**在事务里逐位删公海那一行、删到了才算我领到**：两个人同时点，后到的那位删到 0 行，
 * 这一位算「已被领走」——原来查和删分在事务两边，两边都报「已领取」，负责人归后到的、活却被先到的带走了（复查）。
 * 领的时间记进 CustomerClaim：自动掉公海从它算起，领走当天没跟进，第二天不会又被扫回去。
 * 带待办（企业版 C-06，公海页页头的勾，没传按默认勾）：跟着带过来的公海项目，进公海时关掉的那批待办重新打开给我
 */
export async function 领取(ids: string[], 带待办?: boolean, 项目ids: string[] = []): Promise<公海结果> {
  const 企 = 企业版();
  const me = await requireUser();
  // E-926 第 2 题：回收次数已满时，设置里关了「暂停期间能自己去公海领」的，本人领取也停
  const 自领停 = await 公海自领问题(me.id);
  if (自领停) return { ok: false, error: 自领停 };
  const b = await getBusiness();
  const 项目们 = Array.isArray(项目ids) ? [...new Set(项目ids.filter((x): x is string => typeof x === "string" && !!x))] : [];
  // 只勾了项目行：同 领取公海项目们（一个事务、整批核持有上限）
  if (!ids.length && 项目们.length) {
    const r = await 领取公海项目们(me, 项目们, 带待办勾(带待办));
    if (!r.ok) return r;
    await 记项目领取(me, r.领到);
    const 话 = 企 ? await 起链话(r.领到) : null;
    return { ok: true, updated: 0, unchanged: 0, 没权限: 0, 项目: { 领到: r.领到, 没领到: r.没领到 }, ...(话 ? { 沟通限时: 话 } : {}) };
  }
  if (!ids.length) return { ok: true, updated: 0, unchanged: 0, 没权限: 0 };
  // 管理员只读（11-02）：公海看得到、领不走。下面的事务包着 看全部，team-scope 拦不到
  if (企 && 只读角色(me, await 权限组织())) return { ok: false, error: 只读话of(me, await 权限组织()) };
  // 没设业务角色的不能领（11-03 用户定）：权限只认业务角色，账号 ADMIN / MANAGER 不算。别人分给他（分配公海）不走这里
  if (企 && 没设业务角色(await 权限组织(), me.id)) return { ok: false, error: 没业务角色不能领话 };
  // 角色不领公海的（市管、渠运、项目组员、只看某人的，V3.5.1）
  if (企 && !能领公海(me, await 权限组织())) return { ok: false, error: 不能领公海话 };
  // 公海按业务线开着：只能领本线的（P-公海-21；关着不拦）。项目行另在 领公海项目准备 里拦
  const 别线领 = await 公海领取按线拦(prisma, me, await 权限组织(), { 客户: ids });
  if (别线领) return { ok: false, error: 别线领 };
  // T-0226：领出来就是已分出，领的人不是销售（条线总管理）不能当负责人
  const 领非销售 = await 客户分出后只能销售(me.id, ids, prisma, undefined, true);
  if (领非销售) return { ok: false, error: 领非销售 };
  // 正在移交 / 交接中的不能领（X-38 → P-转-05）：自动回收可能把等确认的客户放进公海，领走了接手人确认时就落空
  const 移交中 = await 移交中不能领(ids, "领");
  if (移交中) return { ok: false, error: 移交中 };
  // 企业版「非原负责人均可领取」（pool-rules.ts，10-26 定稿）：不让原负责人自己领回。
  // E-417 包 2 起认 poolPrevOwnerId 两列（放进公海时写的最近一次放进公海的人；曾经负责过、后来转走的不拦）：
  // 只认客户列是我的拦；名下公海项目、项目列是我的不拦（领客户优先于回避，名下公海项目照 carry-over 一起带走，M-公海-05 / X-36）
  const 不能领 = new Set<string>();
  if (拦原负责人()) {
    for (const cid of (await 公海客户放回人们(prisma, [me.id], ids)).keys()) 不能领.add(cid);
  }
  // 企业版：标了无效的不能领（统一公海 P7），和原负责人领不回一样算「没权限」那几位
  const 无效 = await 无效的(ids);
  const 原负责人的 = 不能领.size, 回避话 = await 领回避话们([...不能领].filter((x) => !无效.has(x)), me.id); // T-1085：放回过的那几位各自那一句带回页面
  for (const id of 无效) 不能领.add(id);
  if (不能领.size && 不能领.size === new Set(ids).size) return { ok: false, error: 原负责人的 ? 原负责人不能领回提示 : 无效.size === 不能领.size && 无效.size > 1 ? `${((await 无效回执(无效, ids, "领")).无效说明 ?? "")}；${await 先恢复话(me)}` : `标了无效的客户不能领取，${await 先恢复话(me)}` };
  // E-926 二：领取也挡公海转回冷却（P-公海-04 只认最近一次放进公海的人，A 收回→B 领→B 放回→A 就领得回；冷却按名单挡）。
  // 本人领不算上级（经上级 = false，不然公海客户没有现负责人会被当成上级放行）；回避开关关了冷却照挡（冷却自己有开关）；先回收暂停（上面自领停）、再冷却
  let 冷却话: string | null = null;
  {
    const 待核 = [...new Set(ids)].filter((x) => !不能领.has(x));
    if (待核.length && (await 客户冷却问题(待核, me.id, me.id, undefined, false))) {
      for (const cid of 待核) {
        const 话 = await 客户冷却问题([cid], me.id, me.id, undefined, false);
        if (话) { 不能领.add(cid); 冷却话 ??= 话; 回避话[cid] = 话; }
      }
    }
  }
  if (冷却话 && 不能领.size === new Set(ids).size && !项目们.length) return { ok: false, error: 冷却话 };
  // 一起勾的项目行：事务外先备好（进门、钉老签约）；进不了门的整批项目各记一句，客户照领
  const 项目备 = 项目们.length ? await 领公海项目准备(me, 项目们, 带待办勾(带待办)) : null;
  // 换负责人之前先把老签约「签约那一刻是谁的」钉住（排查 X1，和批量分配一样）
  await 钉住老签约();
  const r = await 公海客户出手([...new Set(ids)].filter((x) => !不能领.has(x)), me.id, me.id, "claim", 带待办勾(带待办),
    项目备?.ok ? { me, 上下文: 项目备.上下文, ids: 项目们 } : undefined, undefined, 要补潜客培育(企, b.projectMode));
  if (!r.ok) return { ok: false, error: r.超 };
  const { 到: 领到, 数: 带走, 记下: 带过来, 公海项目, 项目结果 } = r.值;
  const 项目 = 项目们.length
    ? 项目备?.ok ? { 领到: 项目结果?.领到 ?? [], 没领到: 项目结果?.没领到 ?? [] } : { 领到: [], 没领到: 项目们.map((id) => ({ id, 原因: (项目备 as { error: string }).error })) }
    : undefined;
  if (项目结果?.同事待分配.length) await 同事待分配随客户通知(me.id, me.id, 项目结果.同事待分配);
  await 记项目领取(me, 项目结果?.领到 ?? []);
  // 领取成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：随客户带过来的、一起勾的线索项目，各按自己的钟点（同一刻领的钟点一样，合成一句）
  const 话 = 企 ? await 起链话([...公海项目, ...(项目结果?.领到 ?? []), ...(带过来.培育 ?? [])]) : null;
  const 限时 = 话 ? { 沟通限时: 话 } : {};
  if (!领到.length) {
    if (项目?.领到.length) 刷新(ids);
    return { ok: true, updated: 0, unchanged: ids.length - 不能领.size, 没权限: 不能领.size, ...领回避回执(回避话), ...(await 无效回执(无效, ids, "领")), ...(项目 ? { 项目 } : {}), ...限时 };
  }
  if (公海项目.length) 带走.项目 = (带走.项目 ?? 0) + 公海项目.length;
  await recordAudit({
    user: me, action: "claim", entity: "Customer", entityId: 领到.length === 1 ? 领到[0].id : null, targets: { ids: 领到.map((x) => x.id) },
    summary: `从公海领取 ${领到.length} 名${b.customer}`,
    detail: { ids: 领到.map((x) => x.id), 原负责人: 领到.map((x) => ({ id: x.id, salesOwnerId: x.值 })) },
  });
  刷新(ids);
  return { ok: true, updated: 领到.length, unchanged: ids.length - 领到.length - 不能领.size, 没权限: 不能领.size, ...领回避回执(回避话), ...(await 无效回执(无效, ids, "领")), 带走, 原负责人: 领到, 带过来, 公海项目, ...(项目 ? { 项目 } : {}), ...限时 };
}

/** 一起领到的项目行：操作日志一条、刷新项目页（单个领 领取项目 那边按个记，这里一批一条） */
async function 记项目领取(me: { id: string; name: string }, 领到: string[]): Promise<void> {
  if (!领到.length) return;
  const 名 = 领到.length === 1 ? (await prisma.project.findUnique({ where: { id: 领到[0] }, select: { name: true } }))?.name ?? "" : "";
  await recordAudit({
    user: me, action: "update", entity: "Project", entityId: 领到.length === 1 ? 领到[0] : null, targets: { ids: 领到, 含所属客户: true },
    summary: 领到.length === 1 ? `从线索公海领取项目「${名}」` : `从线索公海领取 ${领到.length} 个项目`, ...(领到.length > 1 ? { detail: { ids: 领到 } } : {}),
  });
  revalidatePath("/projects");
  revalidatePath("/pool");
  revalidatePath("/dashboard");
}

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
async function 公海客户出手(
  ids: string[], 给: string, 操作人: string, kind: "claim" | "pool-assign", 带待办: boolean | undefined,
  项目?: { me: Parameters<typeof 在事务里领公海项目们>[1]; 上下文: 领项目上下文; ids: string[] },
  分项目?: { ids: string[]; 上下文: 分项目上下文 },
  补培育 = false,
  /**
   * 查重领取（F-016）用：补的潜客培育记哪种分配方式（不给按 kind 定）；然后 = 同一个事务里、核持有上限之前再做的那几样
   *（新建线索项目、记分配、写沟通），抛错整笔回滚、一个都不出公海；公海项目痕 = 带出线索公海的项目那行 pool-claim 的原因开头（不给：管理分出去的记 公海分配痕）
   */
  附?: { 补的方式?: string; 公海项目痕?: string; 然后?: (tx: Prisma.TransactionClient, 出: { 到: 出公海原值[]; 记下: 带走的; 公海项目: string[] }) => Promise<void> },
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
        if (!c || (企业版() && c.poolInvalidAt) || (冷挡 && (await 记接手冷却(冷挡, id, 给, 操作人, tx, 冷却)))) continue; // 接手人冷却以写库这一刻为准（T-1104）
        // 领取行和分配记录写同一时刻，一批里每位不重：撤销按它认是哪一次分配（退公海已分，T-0875）
        const 时刻 = new Date((上一刻 = Math.max(Date.now(), 上一刻 + 1)));
        // 恢复也是分配（E-666 七）：恢复过的客户，公海页分给他算本月已分、满额整批拦（和整包指定分配同一把尺）；要在删公海那一行之前判。
        // 项目号：还在项目公海的，插入时就写最晚入池那条；没有则先空着，等下面补培育后再按这行 id 补（F593）
        if (恢复计数 && 企业版() && (await 恢复过要计数(tx, id))) {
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
        await tx.customerPool.deleteMany({ where: { customerId: id } });
        // 出客户公海归 给：客户分配记「公海捞取」（领取、分配公海都是，customer-assign-way.ts）；盖掉的原值带回去，撤销按它还
        const 分 = await 写公海捞取(tx, id, { 操作人, 事由: kind === "pool-assign" ? "分配" : "领取", db: tx, 进公海: 池.at });
        到.push({ id, 值: c.salesOwnerId, ...(分 ? { 分: 分.原 } : {}) });
      }
      const { 数, 记下 } = await 带走并记下在事务里(tx, 到.map((x) => ({ customerId: x.id, 旧: x.值 })), 给, 操作人, kind);
      // 企业版：名下放在项目公海里的项目一起归他（领客户即领项目，pool-link.ts）
      const 留数 = { 留公海: 0 };
      const 公海项目 = 企业版() && 公海规则.领客户带走公海里的项目 && 到.length ? await 带走公海项目(tx, 到.map((x) => x.id), 给, 操作人, 带待办, 附?.公海项目痕 ?? (kind === "pool-assign" && 操作人 !== 给 ? 公海分配痕 : null), 冷却, undefined, 留数) : [];
      await 写项目公海捞取(tx, 公海项目, 操作人, kind === "pool-assign" ? "分配" : "领取"); // 1215A-07：带走的公海项目分配方式也记公海捞取，原值记历史
      // 公海按业务线开着：别线的公海项目留在公海，横幅按实际带走算（E-494 S8）
      if (留数.留公海) 数.留公海 = (数.留公海 ?? 0) + 留数.留公海;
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
    await 整批核上限(tx, 起, kind === "claim" ? "领" : "接");
    return { ...客户部分, 项目结果, 分项目结果 };
  }));
}

/**
 * 企业版正在移交 / 交接中的客户（申请移交、交接要确认，X-38 → P-转-05）领不走、分不出去，整批拒：
 * 等接手人确认、拒收或发起人撤回之后再领。别人发起的也算（看全部）
 */
async function 移交中不能领(ids: string[], 动作: "领" | "分"): Promise<string | null> {
  if (!企业版() || !ids.length) return null;
  const 中 = await 看全部(() => 交接中的客户([...new Set(ids)]));
  if (!中.size) return null;
  const b = await getBusiness();
  return `${中.size} 名${b.customer}正在移交（等接手人确认），${动作 === "领" ? "不能领取" : "不能分配"}；等对方确认、拒收或撤回后再${动作 === "领" ? "领" : "分"}${中.size < new Set(ids).size ? "，整批已阻止" : ""}`;
}

/**
 * 老板把公海里的客户直接分给一位业务员（2026-10-20，客户需求：原来公海里的只能业务员自己领）。
 * 规矩和领取一模一样，只是「领的人」换成选中的那位：钉住老签约、原负责人没做完的活跟着过去、记领取时间（自动掉公海从它算起）、
 * 能撤销、记操作日志。同步顺序也照领取：先改负责人、最后删公海那一行（删到 0 行 = 已经被人领走，这一位跳过）。
 * 只给老板和业务主管（2026-10-20）；只分给在职成员。带待办同 领取（C-06）。
 * 项目ids：公海页同时勾了的项目行（11-11，M-公海-18）：和客户行同一个事务分（在事务里分公海项目们）、合起来核持有上限，
 * 超了客户、项目一个都不分；客户行整批被拦（移交中、全是无效）时项目行也不分。结果的 项目 = 分到 / 没分到（字段名同领取）、整包（撤销用）
 */
export async function 分配公海(ids: string[], userId: string, 带待办?: boolean, 项目ids: string[] = []): Promise<公海结果> {
  // E-503：一次人手批量操作 = 一轮，同一人收到的不同类型飞书合成 1 条、每类一行（站内照旧逐条）
  return 在一轮里(() => 分配公海内(ids, userId, 带待办, 项目ids));
}
async function 分配公海内(ids: string[], userId: string, 带待办?: boolean, 项目ids: string[] = []): Promise<公海结果> {
  const me = await requireUser();
  const b = await getBusiness();
  const org = await 权限组织();
  if (!能管公海(me, org)) return { ok: false, error: `只有总管理和销售管理能把公海里的${b.customer}分给同事` };
  const 项目们 = Array.isArray(项目ids) ? [...new Set(项目ids.filter((x): x is string => typeof x === "string" && !!x))].slice(0, 500) : [];
  // 项目行只在企业版项目模式的统一公海里有（同 分配公海项目）
  if (项目们.length && !(企业版() && b.projectMode === true)) return { ok: false, error: "统一公海只在企业版项目模式里有" };
  const 给 = await prisma.user.findFirst({ where: { id: String(userId ?? ""), active: true }, select: { id: true, name: true } });
  if (!给) return { ok: false, error: "这位同事不在了或已停用，换一位" };
  // 只分给能当负责人的，不限业务线（P-转-08）；操作人只能动本线的另在下面拦（P-公海-07）
  const 不行 = await 公海分不给(me, 给.id);
  if (不行) return { ok: false, error: 不行 };
  // T-0226：公海里的客户 / 项目一分出去就是已分出，负责人只能是销售
  const 非销售 = (await 客户分出后只能销售(给.id, ids, prisma, undefined, true)) ?? (await 项目分出后只能销售(给.id, 项目们, prisma, undefined, true));
  if (非销售) return { ok: false, error: 非销售 };
  if (!ids.length && !项目们.length) return { ok: true, updated: 0, unchanged: 0, 没权限: 0 };
  // 销管、条线总管理只能分本业务线的（P-公海-07）：混了别线的整批不分
  const 别线 = await 公海按线拦(prisma, me, org, { 客户: ids, 项目: 项目们 }, "分配");
  if (别线) return { ok: false, error: 别线 };
  // 企业版：标了无效的分不出去（统一公海 P7），算「没权限」那几位
  const 无效 = await 无效的(ids);
  // T-1063：操作人自己放回公海的不分，其余照分。又标了无效的只算在无效里，回执两个数不重
  const 回避 = await 回避的公海客户(me, ids);
  for (const x of 无效) 回避.delete(x);
  const 挡 = await 回避的公海项目(me, 项目们);
  const 可 = ids.filter((x) => !无效.has(x) && !回避.has(x)), 冷 = await 分配冷却(me, 可, 给.id); // E-926 二冷却：接手人放回过的只跳过那几位（T-1104）；项目行在 在事务里分公海项目们 里逐个挡
  if (冷.error !== undefined) return { ok: false, error: 冷.error };
  const 剩 = 可.filter((x) => !冷.挡?.has(x)); // 本来就不分的先剔掉，下面移交中、跨线两道整批拦只核剩下的
  const 剩项目 = 项目们.filter((x) => !挡.has(x));
  const 移交中 = await 移交中不能领(剩, "分");
  if (移交中) return { ok: false, error: 移交中 };
  // 1212A-70：公海分配（指定给某人）不跨业务线当负责人；公海领取（自己领、重复客户领取）本件不拦，仍由 enterprise.pool_by_line 开关管。
  // 放在「只能分本线的」「移交中」两道之后（1212A-70i）：看不到的客户不能从这句提示里知道客户名
  const 跨线 = (await 客户跨线问题(给.id, 剩, prisma, org)) ?? (await 项目跨线问题(给.id, 剩项目, prisma, org));
  if (跨线) return { ok: false, error: 跨线 };
  if (无效.size && 无效.size === new Set(ids).size) return { ok: false, error: 无效.size > 1 ? `${((await 无效回执(无效, ids, "分")).无效说明 ?? "")}；${await 先恢复话(me)}` : `标了无效的客户不能分配，${await 先恢复话(me)}` };
  if ((回避.size || 冷.挡?.size) && !项目们.length && !剩.length) return { ok: false, error: [回避.size ? 回避分客户话(回避.size) : "", ...new Set(冷.挡?.values())].filter(Boolean).join("；") }; // 项目行的回避在 在事务里分公海项目们 里各说各的原因（挡）
  await 钉住老签约();
  // 恢复过的客户分配也计本月已分（E-666 七）：分配方式叫法、不设配额开着事务外读好（事务里读设置会等到超时），一起勾的项目行用同一份
  const 恢复计数 = 企业版() ? { way: await 分配方式叫法(0), 查额: !(await 不设配额开着()) } : undefined;
  const 分项目 = 项目们.length ? { ids: 项目们, 上下文: { org, way: 恢复计数?.way ?? "", 带: 带待办勾(带待办), 查额: 恢复计数?.查额 ?? false, 挡 } } : undefined;
  // 一个事务分完、整批核持有上限（M-公海-18，11-10）：超了一个都不分；一起勾的项目行同一个事务、合起来核（11-11）
  const r = await 公海客户出手([...new Set(剩)], 给.id, me.id, "pool-assign", 带待办勾(带待办), undefined, 分项目, 要补潜客培育(企业版(), b.projectMode), undefined, 恢复计数, 冷.挡);
  if (!r.ok) return { ok: false, error: r.超 };
  const { 到: 分到, 数: 带走, 记下: 带过来, 公海项目, 分项目结果 } = r.值;
  const 随带 = 对随带({ 客户: ids, 项目: 项目们 }, { 客户: 分到.map((x) => x.id), 项目: 分项目结果?.分到 ?? [] }, 分项目结果?.整包, 公海项目); // 回避的客户 / 项目可能跟着同一客户整包走了：按实际带走的对一遍，再拼回执
  for (const x of 随带.客户) { 回避.delete(x); 冷.挡?.delete(x); }
  if (分项目结果) 分项目结果.没分到 = 分项目结果.没分到.filter((x) => !随带.项目.includes(x.id));
  const 跳过回执 = async () => { // 回执：没权限 = 标了无效的 + 回避的；几样话都走 无效说明（两个页面现成接在回执后面）
    const 效 = await 无效回执(无效, ids, "分");
    const 话 = [效.无效说明, 回避.size ? 回避分客户话(回避.size) : "", await 接手冷却话(冷.挡), 随带.话].filter(Boolean).join("；"), 挡数 = 回避.size + (冷.挡?.size ?? 0);
    return { 没权限: 无效.size + 挡数, ...效, ...(挡数 ? { 无效: 无效.size + 挡数, 回避: [...回避, ...(冷.挡?.keys() ?? [])], 回避话: Object.fromEntries(冷.挡 ?? []) } : {}), ...(话 ? { 无效说明: 话 } : {}), ...(随带.话 ? { 随带 } : {}) };
  };
  const 项目 = 分项目结果 ? { 领到: 分项目结果.分到, 没领到: 分项目结果.没分到, ...(分项目结果.整包.原.length ? { 整包: 分项目结果.整包 } : {}) } : undefined;
  await 记项目分配(me, 给, 分项目结果);
  if (!分到.length) {
    if (项目?.领到.length) 刷新(ids);
    return { ok: true, updated: 0, unchanged: ids.length - 无效.size - 回避.size - (冷.挡?.size ?? 0) - 随带.客户.length, ...(await 跳过回执()), ...(项目 ? { 项目, 给谁: 给, ...(await 撤不了标记(给, 项目.整包?.原.map((x) => x.id) ?? [], 项目.领到)) } : {}) };
  }
  if (公海项目.length) 带走.项目 = (带走.项目 ?? 0) + 公海项目.length;
  await recordAudit({
    user: me, action: "assign", entity: "Customer", entityId: 分到.length === 1 ? 分到[0].id : null, targets: { ids: 分到.map((x) => x.id) },
    summary: `把公海里 ${分到.length} 名${b.customer}分给「${给.name}」`,
    detail: { ids: 分到.map((x) => x.id), 给: 给.id, 原负责人: 分到.map((x) => ({ id: x.id, salesOwnerId: x.值 })) },
  });
  刷新(ids);
  await 公海分配通知(me, 给.id, "客户", 分到.map((x) => x.id), 公海项目.length);
  return { ok: true, updated: 分到.length, unchanged: ids.length - 分到.length - 无效.size - 回避.size - (冷.挡?.size ?? 0) - 随带.客户.length, ...(await 跳过回执()), 带走, 原负责人: 分到, 带过来, 给谁: 给, 公海项目, ...(项目 ? { 项目 } : {}), ...(await 撤不了标记(给, [...分到, ...(项目?.整包?.原 ?? [])].map((x) => x.id), 项目?.领到)) };
}

/** 一起分出去的项目行：事务提交了才记操作日志、发分配通知、告诉随客户换了负责人的同事（同 分配公海项目） */
async function 记项目分配(me: Awaited<ReturnType<typeof requireUser>>, 给: { id: string; name: string }, 结果: 分项目们结果 | null | undefined): Promise<void> {
  if (!结果?.分到.length) return;
  const { 分到, 跟来, 连客户, 随客户 } = 结果;
  await recordAudit({
    user: me, action: "pool-assign", entity: "Project", entityId: 分到.length === 1 ? 分到[0] : null, targets: { ids: 分到, 含所属客户: true },
    summary: `把线索公海里 ${分到.length} 个项目分给 ${给.name}`,
    detail: { ids: 分到, 给: 给.id },
  });
  revalidatePath("/projects");
  await 公海分配通知(me, 给.id, "项目", 分到, 跟来, 连客户);
  if (随客户.length) await 同事待分配随客户通知(me.id, 给.id, 随客户);
}


class 移交挂着 extends Error {}
/** 撤销放进公海那条操作日志的开头：刚撤回过的 按它认「是我自己刚才撤回的」，两处要对上 */
const 撤销放进摘要 = "撤销了刚才的放进公海";
/**
 * 撤销放进公海时「不在公海」的那几位里，哪几位是我自己刚才已经撤回的（PR 472 审查第 3 条）：A 标签页撤回了，B 标签页再点撤销，
 * 原来报「被人领走或分走了」。撤回时进公海那条 pool-release 删掉了、前端也只传 id（值 是空），只能按撤销那条操作日志认：
 * 时限内我记的「撤销了刚才的放进公海」带着这位，且那之后没有领取记录（customerClaim）、也没有换负责人记录（customerOwnerLog）。
 * 判法的局限（小修 1126-g 第 3 条）：只认这两张表，不核「现在还在撤回时还给的那位名下」。市场分配（market-transfer）、离职交接
 * （offboard-handover）、超时未跟进自动转（reply-overdue）、撤回交接（handover-actions）换客户负责人时不写换负责人记录，
 * 撤回之后这位被这几条路换走了，这里照样认成「刚才已经撤回了」。只影响撤销条上那句话、计不计撤成，不写库、不动负责人；
 * 撤销时限内（撤销时限毫秒）撞上这几条路的概率很低，不另记「还给谁」再比（那样会把现在这几种说法改成「被人领走或分走了」）。
 * 包 看全部：被别人领走、换给别人的，限定着查不到那几条记录，会被错认成已撤回
 */
async function 刚撤回过的(我: string, 客户们: string[]): Promise<Set<string>> {
  if (!客户们.length) return new Set();
  const 要 = new Set(客户们);
  const 日志 = await prisma.auditLog.findMany({
    where: { userId: 我, action: "pool", entity: "Customer", at: { gte: new Date(Date.now() - 撤销时限毫秒) }, summary: { startsWith: 撤销放进摘要 } },
    orderBy: { at: "desc" }, select: { at: true, detail: true },
  });
  const 撤回于 = new Map<string, Date>();
  for (const l of 日志) {
    let 们: unknown;
    try { 们 = (JSON.parse(l.detail ?? "{}") as { ids?: unknown }).ids; } catch { continue; }
    if (!Array.isArray(们)) continue;
    for (const id of 们) if (typeof id === "string" && 要.has(id) && !撤回于.has(id)) 撤回于.set(id, l.at);
  }
  if (!撤回于.size) return new Set();
  // 撤回之后有没有领取 / 换负责人记录：两张表各查一次（小修 1126-g 第 2 条，原来逐位各 count 两次），按每位自己的撤回时刻比
  const 这几位 = [...撤回于.keys()];
  const 最早 = new Date(Math.min(...[...撤回于.values()].map((d) => d.getTime())));
  const [领, 换] = await 看全部(() => Promise.all([
    prisma.customerClaim.findMany({ where: { customerId: { in: 这几位 }, at: { gt: 最早 } }, select: { customerId: true, at: true } }),
    prisma.customerOwnerLog.findMany({ where: { customerId: { in: 这几位 }, at: { gt: 最早 } }, select: { customerId: true, at: true } }),
  ]));
  const 动过 = new Set([...领, ...换].filter((x) => x.at > 撤回于.get(x.customerId)!).map((x) => x.customerId));
  return new Set(这几位.filter((id) => !动过.has(id)));
}
/** 撞的是公海那一行的主键（customerPool.customerId）：先到的那次已经放回公海。别的表的唯一约束照旧抛（同 repeat-inquiry.ts 序号撞了） */
function 公海行撞了(e: unknown): boolean {
  if (!e || typeof e !== "object" || (e as { code?: unknown }).code !== "P2002") return false;
  const meta = (e as { meta?: { modelName?: unknown } }).meta;
  if (typeof meta?.modelName === "string" && meta.modelName !== "CustomerPool") return false;
  return JSON.stringify(meta ?? "").includes("customerId");
}

/**
 * 撤销放进公海：把这几位从公海里拿回来。企业版负责人按那条 pool-release 还回去、那条删掉（P-撤销-01）；别的版本负责人本来就没动过。
 * 撤销领取：负责人还给原来的人、再放回公海；**只还领取时带过来的那几条活**（带过来），
 * 领取之前就归我的计划、待办、商机不动（复查：原来按「我名下没做完的」整个转回去，把我自己的也送走了）。
 * 只撤自己刚才那一下：只认「现在还归我、不在公海」的那几位；原负责人已经停用的不还（还给停用的人等于丢进黑洞），留在我这儿。
 * 无负责人占位账号也是停用的，但还给它就是回到没人负责的公海，不是黑洞，照撤（11-02，见 lib/pool.ts）。
 * 撤销分配（老板）：同撤销领取，「我」换成分到的那位（给谁）——只认现在还归他、不在公海的，他名下带过去的活还回去
 * 负责人真换过的还要对上换负责人记录（2026-10-28）：最近一条得是我把他从原负责人换到现在这位的。
 * 不然业务员把自己的客户当「刚领的」撤，原负责人随手填个同事，就绕过交接把客户塞到同事名下
 * 企业版被撤的那条换负责人记录删掉、不另记（P-撤销-01，操作日志 AuditLog 由界面按动作记）；进公海那条 pool-release 留着，它记着原负责人
 * 企业版跟着客户一起领 / 分过来的项目公海里的项目（公海项目）放回项目公海，认不认由 撤回项目公海 看留痕（10-30）
 * 出公海时给零项目客户补的潜客培育项目（带过来.培育，M-公海-14）：没动过的整条删掉，客户按原样回到零项目；动过的这一位不撤（不然客户回了公海、
 * 名下挂着同事在推的项目，M-公海-02 例外二）
 */
export async function 撤销公海(动作: "放进" | "领取" | "分配", 原: 出公海原值[], 带过来?: 带走的, 给谁?: string, 公海项目?: string[]): Promise<公海结果 & { /** 因移交没了结没撤的几位：线索公海那边的项目跟着不撤（T-0935） */ 移交没撤?: string[]; /** 这一次真放回线索公海的项目（每位客户那笔事务提交了才算，T-0935） */ 撤成项目?: string[]; /** 中途出错、还能再撤的几位：再点一次只交这几位（T-0993） */ 没撤完?: string[] }> {
  const me = await requireUser();
  const ids = 原.map((x) => x.id);
  if (!ids.length) return { ok: true, updated: 0, unchanged: 0, 没权限: 0 };
  if (动作 === "分配") {
    const org = await 权限组织();
    if (!能管公海(me, org) || !给谁) return { ok: false, error: "只有总管理和销售管理能撤销分配" };
    // 销管、条线总管理只能撤本业务线的（P-公海-07）
    const 别线 = await 公海按线拦(prisma, me, org, { 客户: ids, 项目: Array.isArray(公海项目) ? 公海项目.filter((x): x is string => typeof x === "string") : [] }, "撤销分配");
    if (别线) return { ok: false, error: 别线 };
  }
  /** 这几位现在归谁：领取 = 我，分配 = 分到的那位 */
  const 现 = 动作 === "分配" ? 给谁! : me.id;
  if (动作 === "放进") {
    // 先认出真撤得动的那几位，退回计数只减它们（企业版统一公海）
    // 企业版：放进去超过撤销时限就撤不回（原负责人不能自己领回）
    const 时限内 = 企业版() ? { at: { gte: new Date(Date.now() - 撤销时限毫秒) } } : {};
    // 原负责人放进去之后自己看不到这位（回避，11-03），包 看全部 才撤得动；只认自己放进去的、时限内的，范围没放宽
    const 找 = (db: Pick<Prisma.TransactionClient, "customerPool">) =>
      db.customerPool.findMany({ where: { customerId: { in: ids }, userId: me.id, ...时限内 }, select: { customerId: true, at: true, prevCustStatus: true } });
    let 撤: string[], 收于 = new Map<string, Date>(); // 收于 = 每位那一下进公海的时刻（T-0889：录音按它放回）
    let r: { count: number };
    if (企业版()) {
      // 企业版：负责人还回去（P-撤销-01）；跟着一起进线索公海的那几个项目同一个事务里还给原负责人（P-公海-06）
      if ((await 看全部(() => 找(prisma))).length) await 钉住老签约();
      // 哪几位真撤回了在事务里认（复审 11-25）：事务外认完到这里之间被人领走的不算，也不给它写回客户状态
      ({ 撤, r, 收于 } = await 查完再写((tx) => 看全部(async () => {
        const 行 = await 找(tx);
        const 这几位 = 行.map((x) => x.customerId);
        if (!这几位.length) return { 撤: [] as string[], r: { count: 0 }, 收于: new Map<string, Date>() };
        const 删 = await tx.customerPool.deleteMany({ where: { customerId: { in: 这几位 }, userId: me.id } });
        if (Array.isArray(公海项目) && 公海项目.length) await 撤回连带项目(tx, 这几位, 公海项目, me.id);
        await 还原进公海前负责人(tx, 这几位);
        // 客户状态还回进公海前存的值（记在客户公海那一行，cust-status-undo.ts；撤回连带项目 里重算过，要放在它后面）。
        // 没记的（别的入池、老行）、跟着进公海的项目没还全的，照旧用上面的重算
        for (const x of 行) await 写回进公海前状态(tx, x.customerId, 读原状态(x.prevCustStatus), x.at, me.id);
        return { 撤: 这几位, r: 删, 收于: new Map(行.map((x) => [x.customerId, x.at])) };
      })));
    } else {
      撤 = (await 看全部(() => 找(prisma))).map((x) => x.customerId);
      r = await 看全部(() => prisma.customerPool.deleteMany({ where: { customerId: { in: 撤 }, userId: me.id } }));
    }
    const { 录音话 } = await 还原收着的录音({ 项目们: async () => (await 分段查(Array.isArray(公海项目) ? 公海项目 : [], (项段) => 分段查(撤, (客段) => defaultClient.project.findMany({ where: { id: { in: 项段 }, customerId: { in: 客段 } }, select: { id: true, customerId: true } })))).flatMap((p) => { const at = 收于.get(p.customerId); return at ? [{ id: p.id, 收于: at }] : []; }) }); // T-0889：跟着撤回来的项目上收着的录音放回去
    if (r.count) {
      忘掉企业版范围();
      // 操作日志紧跟着事务记（小修 1126-g 第 2 条）：另一个标签页同时撤、事务里没认到的，按这条认「刚才已经撤回了」（刚撤回过的）；
      // 记在退回计数、发通知之后，中间这段对面查不到，会说成「被人领走或分走了」
      await recordAudit({
        user: me, action: "pool", entity: "Customer", entityId: 撤.length === 1 ? 撤[0] : null, targets: { ids: 撤 },
        summary: `${撤销放进摘要}：${r.count} 位客户回到原负责人名下`,
        detail: { ids: 撤 },
      });
      await 记退回(撤, -1);
      // E-612：撤回的不算放回过一次，今天的限额台账作废这几条
      await 作废已放回(prisma, me.id, "customer", 撤);
      // 前面那条「放回了公海」已经发给原负责人了：告诉他客户回来了
      await 客户撤销放回通知(me, 撤);
    }
    刷新(ids);
    // 没撤成的要说出来，口径同撤销领取 / 分配（复审 11-26 M1）：一位都没撤成回 ok:false + 原因，撤成一部分带 有没撤成 + 整句。
    // 不在公海了 = 我自己刚才已经撤回（另一个标签页撤过，PR 472 审查第 3 条），或被人领走 / 分走；
    // 还在公海 = 过了时限，或那一行不是我放的（系统补记、别人放的）
    const 撤了 = new Set(撤); const 没撤 = [...new Set(ids)].filter((id) => !撤了.has(id));
    if (!没撤.length) return { ok: true, updated: r.count, unchanged: ids.length - r.count, 没权限: 0, ...(录音话 ? { 提示: `已撤销 ${r.count} 位；${录音话}` } : {}) };
    const 还在 = new Set((await 看全部(() => prisma.customerPool.findMany({ where: { customerId: { in: 没撤 } }, select: { customerId: true } }))).map((x) => x.customerId));
    const 位 = (n: number) => (ids.length === 1 ? "这位" : `${n} 位`);
    const 已撤回 = (await 刚撤回过的(me.id, 没撤.filter((id) => !还在.has(id)))).size;
    const 走了 = 没撤.length - 还在.size - 已撤回;
    const 没撤成 = 走了 + 还在.size;
    const 话 = [
      r.count && `已撤销 ${r.count} 位`,
      已撤回 && `${位(已撤回)}刚才已经撤回了`,
      走了 && `${位(走了)}已经被人领走或分走了，这次没有撤销`,
      还在.size && `${位(还在.size)}过了撤销时限或不是你放进公海的，这次没有撤销`, 录音话,
    ].filter(Boolean).join("；");
    // 刚才已经撤回的算撤成（同撤销领取 / 分配的「已撤回」）：一位都没撤成、也没有已撤回的才回 ok:false
    if (!r.count && !已撤回) return { ok: false, error: 话 };
    return {
      ok: true, updated: r.count, unchanged: ids.length - r.count - 已撤回, 没权限: 0,
      ...(已撤回 ? { 已撤回 } : {}),
      提示: 话,
      ...(没撤成 ? { 有没撤成: true as const } : {}),
    };
  }
  const 还归我 = await prisma.customer.findMany({ where: { id: { in: ids }, salesOwnerId: 现, pool: null }, select: { id: true } });
  const 在职的 = new Set((await prisma.user.findMany({ where: { id: { in: 原.map((x) => x.值) }, OR: [{ active: true }, { email: 无负责人占位邮箱 }] }, select: { id: true } })).map((u) => u.id));
  const 换过 = 原.filter((x) => x.值 !== 现);
  const 我换的 = await 是我刚换的(换过.map((x) => ({ customerId: x.id, 原: x.值, 现 })), me.id);
  // 负责人没换过的（原负责人自己领回 / 分给原负责人）没有换负责人记录，认领取记录：时限内领给 现 的才撤。
  // 不认的话，主管填 给谁 = 负责人，就能把任意一位（看不到的、虚线只读的）客户塞进公海（2026-10-28 审查）
  const 没换过 = 原.filter((x) => x.值 === 现).map((x) => x.id);
  const 刚领的 = new Set(没换过.length
    ? (await 看全部(() => prisma.customerClaim.findMany({
        where: { customerId: { in: 没换过 }, userId: 现, at: { gte: new Date(Date.now() - 撤销时限毫秒) } },
        select: { customerId: true },
      }))).map((c) => c.customerId)
    : []);
  const 退 = 原.filter((x) => 还归我.some((c) => c.id === x.id) && 在职的.has(x.值) && (x.值 === 现 ? 刚领的.has(x.id) : 我换的.has(x.id)));
  await 钉住老签约();
  /*
    上面认「还归我」和下面写之间有缝（代码体检 C1，仿 X-81）：这时主管把这位转给了别人，原来照样放回公海、负责人改回旧值，
    盖掉刚做的转让。事务里按「负责人还是 现」条件写，改到 0 行整笔回滚（公海那一行、删掉的换负责人记录都不留），这一位不算撤成
  */
  const 撤成: typeof 退 = [];
  const 撤成项目: string[] = [];
  let 培育拦 = 0, 培育话: string = 培育项目动过;
  const 移交没撤: string[] = [];
  let 改过 = 0;
  let 已撤回 = 0;
  const 企 = 企业版();
  // 某一位超时 / 抛错只记下、接着撤后面的（T-0993）：前面的已经各自提交，抛出去会漏掉日志、收回通知、刷新。同一种错连着几位就停，剩下的一并算没撤完
  const 没撤完: string[] = [];
  const 连错 = 连着出错();
  for (const x of 退) {
    if (连错.该停()) { 没撤完.push(x.id); continue; }
    let 出错了 = false;
    /*
      包 看全部（3703 11-25）：上面已认过这一位能撤（还归 现、时限内是我领 / 换的），事务里不再按人限定。
      不包的话，领的人自己退过公海（身上有原负责人回避）时，放回公海那一行写下去，这位客户就成了「负责人是他 ∧ 在公海」，
      回避客户条件 把它挡掉：还负责人改到 0 行、整笔回滚，撤销没做成（main 起就这样，销售撤销领取都撤不动）
    */
    const 成 = await prisma.$transaction((tx) => 看全部(async () => {
      if (企 && (await 名下挂着移交(tx, [x.id], 现))) throw new 移交挂着();
      // 先放回公海、再把负责人还回去（团队范围同步：放回公海那一刻还归我，之后人人可写；反过来还完负责人我就写不了公海那一行）
      // 出公海前存的客户状态记在领取这一行（cust-status-undo.ts），删之前读出来；不是 现 领的那一行不认
      const 领 = await tx.customerClaim.findUnique({ where: { customerId: x.id }, select: { userId: true, prevCustStatus: true, at: true } });
      // E-978：重建公海行沿用原进公海时刻，不把 90 天冷却重置；没有 pool-release 留痕的取哪个见 重建公海时刻（要在还客户分配之前读）
      const 原进 = await 重建公海时刻(tx, x.id, 领?.userId === 现 ? 领.at : undefined);
      await tx.customerPool.create({ data: { customerId: x.id, userId: me.id, reason: "手动", ...(原进 ? { at: 原进 } : {}) } });
      // 历史负责人记在还负责人之前：业务员互看时，还完这位就是同事的客户，挂在下面新建会被挡
      if (企) await 删被撤的换负责人记录(tx, x.id, x.值, 现, me.id);
      else await 记换负责人(tx, [{ customerId: x.id, from: 现, to: x.值 }], me.id, "undo");
      const 还 = await tx.customer.updateMany({ where: { id: x.id, salesOwnerId: 现 }, data: { salesOwnerId: x.值 } });
      if (!还.count) throw new Error(负责人被改过);
      // 出公海时盖成「公海捞取」的客户分配还回原值（P-撤销-01）
      await 还公海捞取前的客户分配(tx, x.id, x.分, { 操作人: me.id, 事由: 动作 === "分配" ? "撤销分配" : "撤销领取", db: tx });
      const 原状态 = 领?.userId === 现 ? 读原状态(领.prevCustStatus) : undefined;
      // 被误分的人本月已分退回一个（T-0875）：要在删领取行、删补的培育之前
      if (企 && 动作 === "分配" && 领?.userId === 现) await 退公海已分(tx, { customerId: x.id, 给: 现, 操作人: me.id, 时刻: 领.at });
      await tx.customerClaim.deleteMany({ where: { customerId: x.id, userId: 现 } });
      // 领取 / 分配时带过来的活还回去：还挂在领到的人名下、还没做完的才还。
      // 还给谁：x.值 是占位账号时活本来挂在进公海前的负责人名下，按 pool-release 认；客户本身回占位账号
      if (带过来) {
        const 实际旧 = 企 ? await 公海前负责人(tx, x.id, x.值) : x.值;
        await 还带过来的活(tx, 带过来, x.id, 现, 实际旧);
        await 还项目(tx, 带过来.项目, x.id, 现, 实际旧, me.id);
      }
      // 出公海时补的潜客培育项目：没动过的删掉；动过的整笔回滚，这一位不撤
      if (企 && Array.isArray(带过来?.培育) && 带过来.培育.length) {
        const 收 = await 撤回补的潜客培育(tx, 带过来.培育, { customerId: x.id, 负责人: 现, 创建人: me.id }); if (收 !== true) throw new Error(收 || 培育项目动过);
      }
      let 项目全回了 = true;
      const 放回的项目: string[] = [];
      if (企 && Array.isArray(公海项目) && 公海项目.length) {
        // 包 看全部：客户刚放回公海，限定着查不到它下面的项目
        await 看全部(async () => {
          const 们 = await 分段查(公海项目.filter((p) => typeof p === "string"), (段) => tx.project.findMany({ where: { id: { in: 段 }, customerId: x.id }, select: { id: true } }));
          for (const p of 们) {
            if (await 撤回项目公海(tx, p.id, 现, me.id)) 放回的项目.push(p.id);
            else 项目全回了 = false;
          }
        });
      }
      // 客户状态（P-撤销-01 按原样回滚；撤回项目公海 里重算过，所以放在它后面）：这位这次带出来的项目全回了公海、领取行上记了原值，原样还回；
      // 撤了一半（有项目撤不成、前端少带了几个、同一位客户的项目行还没撤）、老领取行没记：带出来的项目回了公海、补的潜客培育删了，按剩下的重算
      // 领取那一刻之后建的项目（补的潜客培育前端没带回来、没删掉）还在，也算没撤完
      if (!(项目全回了 && (await 写回出公海前状态(tx, x.id, 原状态, 领?.at)))) await 进出公海重算(tx, [x.id]);
      return 放回的项目;
    })).catch((e): false => {
      if (e instanceof Error && e.message === 负责人被改过) return (改过++, false);
      if (e instanceof Error && (e.message === 培育项目动过 || e.message === 培育有低价话)) return (培育话 = e.message, 培育拦++, false);
      if (e instanceof 移交挂着) return (移交没撤.push(x.id), false);
      // 同一位并发撤两次（双击、两个请求同时到）：都过了上面「还归我」，后到的在 customerPool.create 撞主键（P2002）。
      // 先到的那次已经撤成，这一位不算这次撤成、也不算失败，界面只说一句（11-26 审查）；只认公海那一行的主键，别的唯一约束照旧抛。
      // 撞上的也可能不是并发撤销：上面认完「还归我」、进事务前，这位被别的路放进了公海（本人又放了一次、自动回收）。
      // 这时同样算已撤回（客户确实在公海了）、领取记录不删（事务整笔回滚），概率很低，不另分辨
      if (公海行撞了(e)) return (已撤回++, false);
      出错了 = true;
      没撤完.push(x.id);
      连错.记(e, "撤销公海");
      return false;
    });
    if (!出错了) 连错.清();
    if (成) {
      撤成.push(x);
      撤成项目.push(...成);
    }
  }
  // 撤销老板分配：接手人还没读的「公海分给你」改成只列还在他名下的，一个不剩就收回；再点一次认得出（T-0993）
  if (动作 === "分配" && 给谁) await 改小公海分给你通知(me, 给谁, "客户", ids, 没撤完, { 项目: 公海项目 });
  if (撤成.length) {
    忘掉企业版范围(); // 又回公海了，放回人的回避名单变了
    await recordAudit({
      user: me, action: 动作 === "分配" ? "assign" : "claim", entity: "Customer", entityId: 撤成.length === 1 ? 撤成[0].id : null, targets: { ids: 撤成.map((x) => x.id) },
      summary: `撤销了刚才的公海${动作 === "分配" ? "分配" : "领取"}：${撤成.length} 位客户${退放()}公海`,
      detail: { ids: 撤成.map((x) => x.id), 原负责人: 撤成.map((x) => ({ id: x.id, salesOwnerId: x.值 })) },
    });
  }
  刷新(ids);
  // 事先筛掉的（上面 退 没认的：不归 现 了、原负责人已停用、过了时限）也算没撤成，要说出来（复审 11-26 M1）
  const 筛掉 = ids.length - 退.length;
  /*
    筛掉的里判得出原因的先挑出来（只撤销分配：领取的人看自己名下的客户不会被范围挡）：客户还归分到的人、不在公海，
    只是限定着（上面 还归我）查不到 = 接手的人在我管理范围外，按现行权限撤不了，话里只说这一条。别的筛掉原因判不出来，照旧总括
  */
  const 退过 = new Set(退.map((x) => x.id));
  const 范围外 = 动作 === "分配" && 筛掉
    ? (await 看全部(() => prisma.customer.findMany({
        where: { id: { in: ids.filter((id) => !退过.has(id)) }, salesOwnerId: 现, pool: null }, select: { id: true },
      }))).filter((c) => !还归我.some((x) => x.id === c.id)).length
    : 0;
  const 移交拦 = 移交没撤.length;
  const 没撤成 = 改过 + 培育拦 + 移交拦 + 筛掉 + 没撤完.length;
  const 话 = () => 撤销公海话(ids.length, 撤成.length, 已撤回, 改过, 培育拦, 筛掉, 动作, 范围外, 移交拦, 没撤完.length, 培育话);
  // 一位都没撤成（撤成、已撤回都是 0）：一律 ok:false，别让界面报「已撤销」。只有一种原因（全被改走 / 全是培育动过）照旧说那一句；
  // 原因混着、或有事先筛掉的，按人拼成一句（复审 11-26 S3）。有并发里先撤回去的：那几位已经回了公海，算成了、只说一句
  if (!撤成.length && !已撤回) {
    return { ok: false, error: 筛掉 || 移交拦 || 没撤完.length || (改过 && 培育拦) ? 话() : 培育拦 ? 培育话 : `${负责人被改过}，刷新看看`, ...(移交拦 && 公海项目?.length ? { 移交没撤 } : {}), ...(没撤完.length ? { 没撤完 } : {}) };
  }
  // 撤成的、已撤回的、没撤成的混着：拼成一句给撤销条（只撤成、没别的话说时不带，撤销条照旧「已撤销」）；
  // 有没撤成的带 有没撤成，撤销条按出错样式留久一点、悬停停表（复审 11-26 M2）
  return {
    ok: true, updated: 撤成.length, unchanged: ids.length - 撤成.length - 已撤回, 没权限: 0,
    ...(已撤回 ? { 已撤回 } : {}),
    ...(已撤回 || 没撤成 ? { 提示: 话() } : {}),
    ...(没撤成 ? { 有没撤成: true as const } : {}),
    ...(移交拦 && 公海项目?.length ? { 移交没撤 } : {}),
    ...(撤成项目.length ? { 撤成项目 } : {}),
    ...(没撤完.length ? { 没撤完 } : {}),
  };
}

/** 查重领取那条沟通（同记沟通的必填：沟通方式 / 类型、内容、时间）；下一步是接手人的格，这里不收 */
export type 查重领取沟通 = { type: string; method?: string | null; initiator?: string | null; content: string; occurredAt: string };
/**
 * 新建线索项目那条路要的（查重领取口径.新建线索项目）：这次的渠道（必填，不默认带客户来源；新建线索那套主 / 子渠道，主渠道占位 id 也认）、
 * 这次的对接人（必填：选客户原有的联系人就挂他、不改他；选「新的人」填名字新建，见 dedupe-claim.ts 认对接人）
 */
export type 查重领取新项目 = { 渠道?: string | null; 对接人?: 录的对接人 | null };
/**
 * 领取时记的那条沟通的附件票（员工反馈 F-054「最次得能加个图片」）：领了就分给销售，领取人不是负责人、按沟通附件原规矩传不上；
 * 照建档向导签一张首条附件票给领取人（lib/enterprise/first-follow-ticket.ts：只认他 + 这条沟通，15 分钟），浏览器凭票把框里挑的截图 / 录音传上去
 */
export type 查重领取附件票 = { followUpId: string; 票: string };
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
  if (!企业版() || (await getBusiness()).projectMode !== true) return { ok: false as const, error: "查重领取只在企业版项目模式里有" };
  if (!能查重领取(await 权限组织(), me.id)) return { ok: false as const, error: 不是市场成员查重领取话 };
  const 找 = await 查重领取找公海客户(类型, 值, 客户id, me);
  if (!找.ok) return 找;
  const { 挑, 号 } = 找;
  if (await 发起人领不回(prisma, 挑, me.id)) return { ok: false as const, error: 原负责人不能领回提示 };
  // 打开框就说清领不了的（交的时候 查重领取 照样再判）：分配方式用不了、移交中、标了无效
  const 不行 = (await 查重领取方式问题(me, !自动分配能用())) ?? (await 移交中不能领([挑.id], "领"));
  if (不行) return { ok: false as const, error: 不行 };
  if ((await 无效的([挑.id])).size) return { ok: false as const, error: `标了无效的客户不能领取，${await 先恢复话(me)}` };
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
  if (!企业版() || b.projectMode !== true) return { ok: false, error: "查重领取只在企业版项目模式里有" };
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
  if ((await 无效的([cid])).size) return { ok: false, error: `标了无效的客户不能领取，${await 先恢复话(me)}` };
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
    const 谁 = 指定 ?? 挑接手人(底.排位(), 跳过, 查满, 底.不限额);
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
      const r = await 公海客户出手([cid], 谁, me.id, "pool-assign", undefined, undefined, undefined, !新建 && 要补潜客培育(企业版(), b.projectMode), {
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
          if (!指定 && 挑接手人(底.排位(undefined, await 本月分配行(候.人们, 候.月, tx), 底.用补位 ? await 待用补位行(候.人们, tx) : undefined), 跳过, 查满, 底.不限额) !== 谁) throw new 查重领取换人(false);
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
          // 判无效补发：标这个待补用在这条分配上（同 assign-actions 分项目给）
          // 没标上（按说不会）= 抛换人：整笔回滚、按最新的数重挑
          if (补位id && !挂.公海 && !(await 用掉补位(tx, 补位id, 记.id, 项目id))) throw new 查重领取换人(false);
          // 新建线索项目那条路：沟通是建项目带出的首条（M-公海-54）；领旧项目的不是
          沟通id = await 查重领取记沟通(tx, me.id, 项目id, 好, new Date(), 新建);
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
      if (e instanceof 查重领取作废) return e.缺号 ?? { ok: false, error: (await 无效的([cid])).size ? `标了无效的客户不能领取，${await 先恢复话(me)}` : e.message };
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

// ───────── E-612 放回公海每日限额：上级审批 ─────────

export type 审批结果 = { ok: true; 批了: number; 没成: { id: string; 原因: string }[] } | { ok: false; error: string };
const 驳回理由上限 = 200;

/** 放回前预告：会有几条挂待上级审批、找谁批（release-cap.ts 算放回额度）；带 ids 再看要不要先做线索判断（T-0853，return-judge.ts） */
export async function 放回额度预告(条数: number, ids?: string[]): Promise<放回额度 & { 线索判断?: 退回判断预告; 录音?: number }> {
  const me = await requireUser();
  const 判 = ids ? await 退回线索判断预告(me, ids, 放进公海一次最多, async (选, 们) => ((await 虚线只读挡(defaultClient, 选)) ? [] : (await 退回拦截(们)).能放)) : null;  const 录音 = Array.isArray(ids) ? await 退回预告录音数(me, ids.slice(0, 放进公海一次最多), async (们) => (await 退回拦截(们 as Parameters<typeof 退回拦截>[0])).能放) : 0;
  return { ...(await 算放回额度(me, 条数, "customer", ids)), ...(判 ? { 线索判断: 判 } : {}), ...(录音 ? { 录音 } : {}) };
}

/** 一批同申请人的行，一条条照申请人身份放回（跳过限额）。放不了的标「已作废」写原因 */
async function 照申请人放回(行们: { id: string; userId: string; kind: string; targetId: string; reason: string | null; opts: string | null }[]): Promise<{ 成: string[]; 没成: { id: string; 原因: string }[] }> {
  const 成: string[] = [];
  const 没成: { id: string; 原因: string }[] = [];
  const 作废 = async (id: string, 原因: string) => {
    // 没放成：线索留在他名下，从现在起重新计时（超时 / 三态的重新计时都从这行的 decidedAt 读，见 重计时刻们）
    const 行 = await prisma.entReleaseCap.update({ where: { id }, data: { status: "已作废", note: 原因, decidedAt: new Date() } });
    await 放回办结([id]);
    await 驳回后重新计时([行]);
    没成.push({ id, 原因 });
  };
  for (const 行 of 行们) {
    // 每条单独兜住：一条放回时抛了，只作废这一条（线索留在他名下、重新计时），不连累后面的、也不让这条停在「已批准」没放成
    try {
      await 放一条(行);
    } catch (e) {
      console.error("[退回审批] 照申请人退回出错", e);
      await 作废(行.id, "退回时出错，没有退回").catch(() => {});
    }
  }
  async function 放一条(行: (typeof 行们)[number]): Promise<void> {
    const u = await prisma.user.findUnique({ where: { id: 行.userId } });
    if (!u || !u.active) { await 作废(行.id, "申请人已停用，没有退回"); return; }
    // 照申请人的身份放（可见范围、回避名单按他算，不按批准的上级）
    const 身 = u as Awaited<ReturnType<typeof requireUser>>;
    // T-0945：负责人还得是提交那一刻的那位，申请人此刻还得有权放回他的（放回那里照申请人现在的权限核）；上级代退的换个说法
    const 应归 = 提交时负责人(行.opts);
    const 不在话 = 应归 && 应归 !== 行.userId ? 离开原主说明 : null;
    if (行.kind === "customer") {
      const r = await 以谁的身份(u.id, () => 放进公海核心(身, [行.targetId], 行.reason, true, 申请带的判断(行.opts), 应归, 申请原因种(行.opts)));
      if (r.ok && r.updated > 0) 成.push(行.id);
      else await 作废(行.id, r.ok || r.error === 客户不在名下说明 ? 不在话 ?? 客户不在名下说明 : r.error);
      return;
    }
    const opts = (() => { try { return JSON.parse(行.opts ?? "null") as { 验证放行?: boolean } | null; } catch { return null; } })();
    const 时 = new Date();
    // 放回后负责人就清空了，先读下原负责人（留痕要）
    const 放前 = await 看全部(() => prisma.project.findUnique({ where: { id: 行.targetId }, select: { ownerId: true, customerId: true, name: true } })).catch(() => null);
    const r = await 以谁的身份(u.id, () => 放回公海(身, 行.targetId, 行.reason, { 跳过限额: true, ...(应归 ? { 应归: { id: 应归, 话: 不在话 ?? 离开名下说明 } } : {}), 判断: 申请带的判断(行.opts), 已审: 申请原因种(行.opts), ...(opts?.验证放行 ? { 验证放行: true } : {}) }));
    if (!r.ok || "待审批" in r) { await 作废(行.id, r.ok ? "没有退回" : r.error); return; }
    const p = await 看全部(() => prisma.project.findUnique({ where: { id: 行.targetId }, select: { name: true, customerId: true } }));
    const 选了 = 行.reason?.trim() || null;
    await recordAudit({ user: u as Awaited<ReturnType<typeof requireUser>>, action: "update", entity: "Project", entityId: 行.targetId, summary: `把项目「${p?.name ?? ""}」退回线索公海（上级审批后）${选了 ? `（${选了}）` : ""}`, ...(选了 || "线索判断" in r ? { detail: { ...(选了 ? { 回收原因: 选了 } : {}), ...("线索判断" in r ? { 线索判断: r.线索判断 } : {}) } } : {}) });
    if (opts?.验证放行) await 看全部(() => prisma.entLeadVerifyLog.create({ data: { projectId: 行.targetId, step: "销售认领", verdict: "退回公海", userId: u.id, at: 时 } }));
    // E-612 × E-628 四 / E-615 一：批准后才执行的放回，和直接放回一样留「放回留痕」（照申请人身份记；只标不拦，出错不影响已放回）
    if (放前) {
      const 留原因 = await 收原因("recycle", "项目退公海", 行.reason, 申请原因种(行.opts)).catch(() => null);
      await 记放回留痕(身, [{ 类: "Project", id: 行.targetId, 客户id: 放前.customerId, 原负责人: 放前.ownerId || null, 名: 放前.name }], 留原因?.ok ? 留原因.值 : null).catch(() => null);
      await 项目放回公海通知(身, 行.targetId, 留原因?.ok ? 留原因.值 : null); // 上级代退的告诉原负责人，同直接放回（自己退自己的不发，T-0945）
    }
    revalidatePath("/projects");
    if (p) revalidatePath(`/projects/${行.targetId}`);
    成.push(行.id);
  }
  return { 成, 没成 };
}

async function 进门审批(ids: string[]): Promise<{ ok: true; me: Awaited<ReturnType<typeof requireUser>>; 行们: NonNullable<Awaited<ReturnType<typeof prisma.entReleaseCap.findMany>>> } | { ok: false; error: string }> {
  const me = await requireUser();
  if (!企业版()) return { ok: false, error: "企业版才有退回公海审批" };
  const org = await 权限组织();
  if (!org) return { ok: false, error: "企业版才有退回公海审批" };
  if (只读角色(me, org)) return { ok: false, error: 只读话of(me, org) };
  const 选 = [...new Set((Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && !!x))];
  if (!选.length) return { ok: false, error: "没选要处理的申请" };
  const 行们 = (await prisma.entReleaseCap.findMany({ where: { id: { in: 选 }, status: "待审批" }, orderBy: { createdAt: "asc" } })).filter((r) => 能批(org, me, r));
  if (!行们.length) return { ok: false, error: "这些申请已经处理过了，或不归你审批，刷新看看" };
  return { ok: true, me, 行们 };
}

/** 上级批准放回：逐条照申请人身份放进公海（跳过限额，别的校验照旧）；放不了的标已作废并回原因。只认还是待审批的，并发只生效一次 */
export async function 批准放回(ids: string[]): Promise<审批结果> {
  const 门 = await 进门审批(ids);
  if (!门.ok) return 门;
  const 抢到 = new Set(await 抢定(门.行们.map((r) => r.id), "已批准", 门.me.id));
  const 要放 = 门.行们.filter((r) => 抢到.has(r.id));
  if (!要放.length) return { ok: false, error: "这些申请刚被处理过了，刷新看看" };
  const { 成, 没成 } = await 并成一条录音通知(() => 照申请人放回(要放)); // T-1173
  const 成集 = new Set(成);
  const 按人 = new Map<string, string[]>();
  for (const r of 要放) if (成集.has(r.id)) 按人.set(r.userId, [...(按人.get(r.userId) ?? []), r.id]);
  for (const [人, rows] of 按人) await 通知申请人批准(人, rows.length, 门.me.name, rows[0]);
  if (没成.length) await 通知没放成(门.me.name, 没成.map((x) => ({ ...要放.find((y) => y.id === x.id)!, 原因: x.原因 })));
  if (成.length) {
    await recordAudit({ user: 门.me, action: "release-cap-approve", entity: "Customer", entityId: null, summary: `批准 ${成.length} 条退回公海`, detail: { ids: 成, 没成 }, targets: { ids: await 看全部(() => 申请们的客户ids(prisma, 要放.filter((r) => 成集.has(r.id)))) } }); // 明细是申请号；清单记客户 id
    忘掉企业版范围();
  }
  revalidatePath(审批页);
  刷新([]);
  return { ok: true, 批了: 成.length, 没成 };
}

/** 上级驳回放回：理由必写；线索不动，申请人收到一条「没有批准」通知 */
export async function 驳回放回(ids: string[], 理由原文: string): Promise<审批结果> {
  const 门 = await 进门审批(ids);
  if (!门.ok) return 门;
  const 理由 = (typeof 理由原文 === "string" ? 理由原文 : "").trim();
  if (!理由) return { ok: false, error: "请写一句驳回理由" };
  if (理由.length > 驳回理由上限) return { ok: false, error: `理由最多 ${驳回理由上限} 个字` };
  const 抢到 = new Set(await 抢定(门.行们.map((r) => r.id), "已驳回", 门.me.id, 理由));
  const 驳 = 门.行们.filter((r) => 抢到.has(r.id));
  if (!驳.length) return { ok: false, error: "这些申请刚被处理过了，刷新看看" };
  await 驳回后重新计时(驳);
  await 通知驳回(门.me.name, 驳, 理由);
  await recordAudit({ user: 门.me, action: "release-cap-reject", entity: "Customer", entityId: null, summary: `驳回 ${驳.length} 条退回公海：${理由}`, detail: { ids: 驳.map((r) => r.id), 理由 }, targets: { ids: await 看全部(() => 申请们的客户ids(prisma, 驳)) } });
  revalidatePath(审批页);
  return { ok: true, 批了: 0, 没成: [] };
}
