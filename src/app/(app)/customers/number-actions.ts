"use server";

/**
 * 企业版建档向导的「查重」按钮（2026-10-26，测试清单 B2–B8）：选号码类型 → 验格式 → 全公司查重，回一句对方系统原样的提示。
 * 规矩在 lib/enterprise/contact-format.ts，查重在 lib/enterprise/contact-dedupe.ts；保存时 saveCustomer 再按同一套挡一次。
 * 手机号顺带回归属地（B7，lib/enterprise/phone-region.ts，离线）。
 * 开关关着不认（向导也不显示类型下拉，照旧走 checkDuplicate）
 * 从回收站捞回（客户 11-05：「可以捞回且只有查重触发时可以捞回」）：查重说「回收站里有」时向导 / 首页查重框 / AI 建档卡片给的那颗键
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 权限组织 } from "@/lib/enterprise/org";
import { 没设业务角色, 只读角色, 只读话of, 能领公海 } from "@/lib/enterprise/permissions";
import { 公海提示按能领 } from "@/lib/enterprise/pool-say";
import type { 退回来由 } from "@/lib/project-core/pool-rules";
import { 查重捞回, 回收站叫法 } from "@/lib/enterprise/soft-delete";
import { prisma, defaultClient } from "@/lib/prisma";
import { 读的我 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 记查询, 号码撞别组, 名字撞别组 } from "@/lib/enterprise/scan-query";
import { 恢复到停用负责人通知 } from "@/lib/enterprise/notice-sources";
import { 恢复回来通知 } from "@/lib/enterprise/notice-restored";
import { 名键 } from "@/lib/enterprise-import/clean";
import { 验号码, 查重提示, 二次新建放行 } from "@/lib/enterprise/contact-format";
import { 记撞号确认, 窗内同号已推, 是本人名下, 本人不能点是话 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 是无台账凭据, 验无台账凭据, 记否 } from "@/lib/enterprise/dedup-off-pass";
import { 分类撞客户 } from "@/lib/enterprise/dupe-ledger";
import { 能力 } from "@/lib/capability";
import { 录入材料缺的, 材料没填话 } from "@/lib/enterprise/repeat-material";
import { 补联系人 } from "@/lib/enterprise/repeat-contact";
import { 走重复咨询分支, 没存上话, 规整材料 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import { 恢复有效客户 } from "@/app/(app)/pool/actions";
import { 申请恢复无效客户, type 申请结果 } from "@/lib/enterprise/restore-request";
import { 企业号码查重, type 撞到的人 } from "@/lib/enterprise/contact-dedupe";
import { 查重可领, 查重可领销售, 查重可恢复 } from "@/lib/enterprise/dedupe-claim";
import { 出口C按钮给不给, 撞号在推个数, type 出口C按钮 } from "@/lib/enterprise/repeat-inquiry";
import { 号码归属地 } from "@/lib/enterprise/phone-region";
import { 同号协同情况, type 协同情况 } from "@/lib/enterprise/same-number-collab";
import { 入口建档向导, 号码撞上, 客户名查重, 名撞说法, 申请挂靠 as 记申请挂靠, type 撞号露出, type 名撞结论 } from "@/lib/enterprise/dupe-ledger";

export type 查号码结果 =
  /** 没过格式：未选类型 / 无法识别 / 格式错误 / 待上传 */
  | { ok: false; 状态: string; 提示: string }
  /**
   * 值 = 规整后的号码（手机号去掉 +86 和分隔符），向导拿去填联系人那一格。
   * 归属地 = 只有手机号有（B7）：国内「广东 深圳 中国移动」、国外「英国」；离线表里查不到、别的类型都是 null
   * 可协同 = 撞到有负责人在跟的客户：向导摆「把这次记录写进现有项目」（lib/enterprise/same-number-collab.ts）
   * 原负责人是我 = 撞的是我自己退回公海的（企业版原负责人看不到也领不回），向导不给「打开它」「去领取」（11-03 B7-3）
   * 协同 = 同时带上有没有项目、是不是自己负责、是否已在组，向导按它说那段话（11-03 B6-8 / B7-4）
   * 回收站里有 = 在用的没撞、回收站里撞了（客户 11-05（X-10））：拦下，向导给「从回收站捞回」（从回收站捞回）
   * 挂靠 = 「重复」时露出负责人（姓名 · 级别 · 状态）、台账那一行的 id（给「申请挂靠」）、是否同组（P-挂靠-01，lib/enterprise/dupe-ledger.ts）
   * 市场可领 = 「公海待捞」、我是市场成员（F-016）：给「领取并记沟通」（pool-actions.ts 查重领取，领了自动分给销售），不给「去领取」（公海页市场成员领不了）。
   *   原负责人是我的：我是客户创建人才给（用户 11-19「仅对创建人豁免，对其他人有效」），给了就不带 原负责人是我（两个不同时为真）
   * 已标无效 = 「公海待捞」里标了无效的客户（M-权限-03、X-137）：不给「去领取」「领取并记沟通」；可恢复 = 我有恢复权限（系统管理员、回收站副手，本线），向导 / 首页查重框 / AI 卡给「恢复有效」键
   * 出口C = 「重复」、我是市场成员、客户不在公海 / 交接中（重复咨询第一步，lib/enterprise/repeat-inquiry.ts）：给「在 X 名下新建线索」
   *   （customers/repeat-inquiry-actions.ts 出口C建线索）；负责人接不了指定分配的带 交销售，键写「请上级指定销售」（直属上级手动指定）
   * 在推个数 = 我是市场成员、撞上本机的客户（重复 / 公海待捞 / 我的通讯录已有）：这位客户名下在推的项目个数，含 0（repeat-inquiry.ts 撞号在推个数）。
   *   只有个数，不带项目名；不是市场成员、回收站里的、团队版服务端撞的没有这格
   */
  | { ok: true; 状态: "首次录入" | "公海待捞" | "我的通讯录已有" | "重复" | "回收站里有"; 提示: string; 值: string; 撞: 撞到的人 | null; 归属地: string | null; 可协同?: true; 协同?: 协同情况; 原负责人是我?: true; 代退?: 退回来由; 已标无效?: true; 无效说明?: string; 可恢复?: true; 挂靠?: 撞号露出; 市场可领?: true; 销售可领?: string; 不能领?: true; 出口C?: 出口C按钮; 在推个数?: number };

export async function 查号码(类型: string, 值: string): Promise<查号码结果> {
  return 查号码内核(类型, 值, true);
}

/** 建档向导（ProjectWizard）专用的查号码：入口由服务端定，台账记「建档向导」，确认重复咨询 据此核材料必填（不信前端传的来源参数） */
export async function 向导查号码(类型: string, 值: string): Promise<查号码结果> {
  return 查号码内核(类型, 值, true, 入口建档向导);
}

/**
 * 查号码 的本体。记 = 记一笔扫库检测的查询（lib/enterprise/scan-query.ts）：「+」查重、向导查号码（含离开框自动查）记；
 * 从回收站捞回里的再查不记（服务端内部传 false）。点「建好」兜底核也照记：不给客户端任何「不记」的参数，同人同日同键只一行，不会多出新行
 */
async function 查号码内核(类型: string, 值: string, 记: boolean, 入口?: string): Promise<查号码结果> {
  const me = await requireUser();
  if (!有规矩("客户")) return { ok: false, 状态: "没开", 提示: "企业版才有号码类型" };
  const 号 = 验号码(类型, 值);
  if (!号.ok) return { ok: false, 状态: 号.状态, 提示: 号.提示 };
  const 我 = await 读的我(defaultClient);
  const 结论 = await 企业号码查重(prisma, 号, me.id, 我);
  const 协同 = 结论.状态 !== "首次录入" ? await 同号协同情况(号, me.id) : null;
  // 撞了有人在跟的：露出负责人 + 记撞号台账（问同事撞的本机没这位客户，号码撞上 回 null）
  // 「我的通讯录已有」也要出卡：撞上自己名下的，写明理由能另建（T-1438）
  const 挂靠 = 结论.状态 === "重复" || 结论.状态 === "我的通讯录已有" ? await 号码撞上(me.id, 我, 号, "拦截", 入口) : null;
  const 市场可领 = 结论.状态 === "公海待捞" && await 查重可领(me.id, 号);
  const 销售可领 = 结论.状态 === "公海待捞" ? await 查重可领销售(me.id, 号) : null;
  // 不能领公海的角色（和服务端 领取 同一把尺 能领公海）撞上普通公海客户：界面不摆「去领取」，改说找销售或销售管理
  const 不能领 = 结论.状态 === "公海待捞" && !结论.撞.别线公海 && !结论.已标无效 && !结论.原负责人是我 && !市场可领 && !销售可领 && !能领公海(me, await 权限组织());
  const 可恢复 = 结论.状态 === "公海待捞" && 结论.已标无效 && !!(await 查重可恢复(me, 号));
  const 出口C = 结论.状态 === "重复" ? await 出口C按钮给不给(me.id, 号) : null;
  if (记) void 记查询(me.id, "号码", `${号.类型}|${号.键}`, 号码撞别组(挂靠));
  const 在推个数 = 结论.状态 === "重复" || 结论.状态 === "公海待捞" || 结论.状态 === "我的通讯录已有" ? await 撞号在推个数(me.id, 号) : null;
  // E-850：已批准二次新建放行了的，卡头不再挂「本次录入已拦截」（放行判断同保存，来自 挂靠.二次新建已批准）
  const 提示 = 结论.状态 === "重复" && 挂靠 && 二次新建放行(挂靠) ? 查重提示.重复已批准(挂靠.负责人.姓名, 挂靠.客户名) : 公海提示按能领(结论.提示, !不能领);
  return { ok: true, 状态: 结论.状态, 提示, 值: 号.值, 撞: 结论.撞, 归属地: 号码归属地(号.类型, 号.值)?.文字 ?? null, ...(结论.状态 === "公海待捞" && 结论.已标无效 ? { 已标无效: true as const, ...(结论.无效说明 ? { 无效说明: 结论.无效说明 } : {}), ...(可恢复 ? { 可恢复: true as const } : {}) } : {}), ...(结论.状态 === "公海待捞" && 结论.原负责人是我 && !市场可领 && !销售可领 ? { 原负责人是我: true as const, ...(结论.代退 ? { 代退: 结论.代退 } : {}) } : {}), ...(协同 ? { 可协同: true as const, 协同 } : {}), ...(挂靠 ? { 挂靠 } : {}), ...(市场可领 ? { 市场可领: true as const } : {}), ...(销售可领 ? { 销售可领 } : {}), ...(不能领 ? { 不能领: true as const } : {}), ...(出口C ? { 出口C } : {}), ...(在推个数 != null ? { 在推个数 } : {}) };
}

const 是名字键 = (键类型: string) => 键类型 === "客户名" || 键类型 === "公司名";
const 同名不能选不是话 = "同名客户不能新建，没有「不是同一个客户」这一项：请找负责人协同，或选「是，重复咨询」走重复客户处理";

export type 查客户名结果 = { ok: true; 撞: null } | { ok: true; 撞: 名撞结论; 提示: string } | { ok: false; error: string };

/**
 * 建档向导填完客户名那一步的查重（P-挂靠-01，和号码同一套）：名字（和公司）撞上有人在跟的客户，露出负责人 + 申请挂靠，记台账；
 * 撞的是我名下的只说「你名下已有」。T-0704 起公海、没负责人的同名也拦（公海同名：能领的摆领取、不能领公海的市场成员摆「按规则分配」，别线只说一句）。保存时 saveCustomer 再按同一套挡一次
 */
export async function 查客户名(名: string, 公司?: string | null, 号们?: readonly string[]): Promise<查客户名结果> {
  return 查客户名内核(名, 公司, undefined, 号们);
}

/** 建档向导的客户名查重：同 查客户名，台账那一行记 entry = 建档向导（和 向导查号码 同一条：确认重复咨询 按台账来源核材料）。形参和 查号码 / 查客户名 一样不留兜底开关 */
export async function 向导查客户名(名: string, 公司?: string | null, 号们?: readonly string[]): Promise<查客户名结果> {
  return 查客户名内核(名, 公司, 入口建档向导, 号们);
}

async function 查客户名内核(名: string, 公司: string | null | undefined, 入口?: string, 号们?: readonly string[]): Promise<查客户名结果> {
  try {
    const me = await requireUser();
    if (!有规矩("客户")) return { ok: true, 撞: null };
    const r = await 客户名查重(me.id, await 读的我(defaultClient), 名, 公司, 入口, Array.isArray(号们) ? 号们.filter((x) => typeof x === "string").slice(0, 20) : undefined);
    // 扫库检测：向导查客户名记一笔（连公司名一起查只算一次，键只用名字的 名键，公司不进指纹；名键不够 2 个字不记）；不 await
    const 键 = 名键(名);
    if (键.length >= 2) void 记查询(me.id, "名字", 键, 名字撞别组(r));
    return r ? { ok: true, 撞: r, 提示: 名撞说法(r) } : { ok: true, 撞: null };
  } catch (e) { return 不在了(e); }
}

/**
 * 「申请挂靠」（P-挂靠-01）：撞号台账那一行记上申请、定审批人、通知他；审批在「挂靠申请」页（P-挂靠-02，lib/enterprise/attach-approval.ts）。
 * 和新建同一道挡：没业务角色、只读管理员不行
 */
export async function 申请挂靠(撞号id: string): Promise<{ ok: true; 提示: string } | { ok: false; error: string }> {
  try {
    const me = await requireUser();
    if (!有规矩("客户")) return { ok: false, error: "企业版才有申请查看这家客户" };
    const org = await 权限组织();
    if (!org || 没设业务角色(org, me.id)) return { ok: false, error: "你还没有业务角色，不能改数据，请找总管理设置" };
    if (只读角色(me, org)) return { ok: false, error: 只读话of(me, org) };
    return await 记申请挂靠(me, 撞号id);
  } catch (e) { return 不在了(e); }
}

/**
 * 撞号确认卡「这次是不是重复咨询」（E-850 v1，取代「申请挂靠」）：是 → 记台账并按客户当前状态走分支（活跃 / 沉睡 · 即将回收 / 公海）；
 * 材料 = 这次录入的渠道、联系人、原文（备注），服务端规整后随沟通推给负责人。否 → 理由必填，记台账后放行新建。和新建同一道挡：没业务角色、只读管理员不行。不在公海的客户才有这张卡（公海照领取 / 分配走）
 */
export async function 确认重复咨询(撞号id: string, 是: boolean, 理由?: string, 材料?: { 渠道?: string | null; 联系人?: string | null; 原文?: string | null }, _来源?: "建档向导"): Promise<{ ok: true; 提示: string; 可新建?: true } | { ok: false; error: string }> {
  try {
    const me = await requireUser();
    if (!有规矩("客户")) return { ok: false, error: "企业版才有重复咨询确认" };
    const org = await 权限组织();
    if (!org || 没设业务角色(org, me.id)) return { ok: false, error: "你还没有业务角色，不能改数据，请找总管理设置" };
    if (只读角色(me, org)) return { ok: false, error: 只读话of(me, org) };
    // 建档向导来源：渠道 / 联系人 / 聊了什么缺一样就拒（前端同一道挡，这里兜底直接调接口的）；首页 AI 卡、客户表单原本选填，不带来源就不拦
    // 来源由服务端认：台账那一行的 entry（向导查号码 写），第 5 个参数留着只为兼容旧调用、不作数
    // 关着 dedup-trace（试验田）：卡上是无台账凭据，不查不写台账；服务端验凭据、重判，其余分支和开着时一样
    if (是无台账凭据(撞号id)) return await 确认无台账(me, 撞号id, 是, 理由, 材料);
    // T-0704（E-1513）：按客户名 / 公司名撞上的，「不是同一个客户」这条路关了（同名一律不能新建）；接口也拦，不只藏按钮
    if (!是) {
      const 名行 = await prisma.entDupeHit.findFirst({ where: { id: String(撞号id ?? ""), userId: me.id }, select: { keyType: true } });
      if (名行 && 是名字键(名行.keyType)) return { ok: false, error: 同名不能选不是话 };
    }
    const 台账 = 是 ? await prisma.entDupeHit.findFirst({ where: { id: String(撞号id ?? ""), userId: me.id }, select: { entry: true, customerId: true, keyType: true, keyValue: true } }) : null;
    const 料 = 台账 ? await 补联系人(规整材料(材料), 台账.customerId, 台账.keyType, 台账.keyValue) : 规整材料(材料);
    if (是 && 台账?.entry === 入口建档向导) {
      const 缺 = 录入材料缺的(料);
      if (缺.length) return { ok: false, error: 材料没填话(缺) };
    }
    const 记 = await 记撞号确认(String(撞号id ?? ""), me.id, !!是, 理由);
    if (!记.ok) return 记;
    if (!是) return { ok: true, 提示: "已记下「不是同一客户」的理由，可以继续新建", 可新建: true };
    const 行 = await prisma.entDupeHit.findFirst({ where: { id: 撞号id, userId: me.id }, select: { customerId: true, keyType: true, keyValue: true } });
    if (!行) return { ok: false, error: "这条撞号记录不在了，请重新查重" };
    // 没推成（没人可推 / 分支出错）：把刚记的「确认重复咨询」退回没选，卡上还能再点。出错前已落了一部分的，再点由 客户在公海 / 10 分钟防重 挡住
    const 退回 = () => prisma.entDupeHit.updateMany({ where: { id: 撞号id, userId: me.id, repeatChoice: "确认重复咨询" }, data: { repeatChoice: null } });
    const r = await 走重复咨询分支({ id: me.id, name: me.name }, 行.customerId, `查重（${行.keyType}）`, new Date(), { ...料, 撞键: { 类型: 行.keyType, 值: 行.keyValue } })
      .catch(async (e) => { await 退回().catch((x) => console.error("[确认重复咨询] 选择没退回", x)); throw e; });
    if (!r.已推) {
      // 没人可推 = 什么都没存，不报成功
      await 退回();
      return { ok: false, error: await 没存上话(行.customerId, r.提示) };
    }
    for (const p of ["/customers", "/projects", "/leads"]) revalidatePath(p);
    // 客户已处理、沟通没写成：按出错显示，不当办好（不退回选择）
    if (r.没写成) return { ok: false, error: r.提示 };
    return { ok: true, 提示: r.提示 };
  } catch (e) { return 不在了(e); }
}

/**
 * 确认重复咨询 · 关着 dedup-trace（试验田）的那一路：凭据由服务端签、绑本人、24 小时内；凭据不够用，服务端再判一遍这位客户现在还用不用点
 * （进了公海 / 我已在他的项目组 = 不用点；本人名下的只收「不是」，T-1438）。是 → 走重复咨询分支（和开着时同一个）；否 → 理由必填，记在本人签名 cookie 里放行。两路都不写台账
 */
async function 确认无台账(me: { id: string; name: string }, 凭据: string, 是: boolean, 理由: string | undefined, 材料: { 渠道?: string | null; 联系人?: string | null; 原文?: string | null } | undefined, 现在: Date = new Date()): Promise<{ ok: true; 提示: string; 可新建?: true } | { ok: false; error: string }> {
  if (能力("dedup-trace")) return { ok: false, error: "这条撞号记录不在了，请重新查重" };
  const p = 验无台账凭据(凭据, me.id, 现在);
  if (!p) return { ok: false, error: "这条撞号记录不在了，请重新查重" };
  const 写理由 = (理由 ?? "").trim();
  if (!是 && 是名字键(p.kt)) return { ok: false, error: 同名不能选不是话 };
  if (!是 && !写理由) return { ok: false, error: "选「不是重复咨询」要写清「不是同一客户」的理由" };
  if (!(await 分类撞客户(prisma, me.id, [p.c])).需点.length) return { ok: false, error: "这位客户现在不用确认（已在公海或你已在他的项目组里），请重新查重" };
  if (是 && (await 是本人名下(p.c, me.id))) return { ok: false, error: 本人不能点是话 };
  const 料 = 是 ? await 补联系人(规整材料(材料), p.c, p.kt, p.kv) : 规整材料(材料);
  if (是 && p.e === 入口建档向导) {
    const 缺 = 录入材料缺的(料);
    if (缺.length) return { ok: false, error: 材料没填话(缺) };
  }
  if (!是) {
    if (!(await 记否(me.id, p.c, p.kv, 现在))) return { ok: false, error: "这次没记上，请刷新后重试" };
    return { ok: true, 提示: "已记下「不是同一客户」，可以继续新建", 可新建: true };
  }
  // 防重：同一人同一客户同一号码 10 分钟内已确认过（同一张凭据重复点、连点两下）不再推第二次、不重复通知负责人（开着时靠台账行的 repeatChoice 挡，这里没有台账行）；换个号码不算重复
  // 事务内另有一次同号判断，这里只是提前返回
  if (await 窗内同号已推(me.id, p.c, p.kv, 现在)) return { ok: true, 提示: "这次咨询已经推给负责人了，不用重复点" };
  const r = await 走重复咨询分支({ id: me.id, name: me.name }, p.c, `查重（${p.kt}）`, 现在, { ...料, 号码: p.kv, 撞键: { 类型: p.kt, 值: p.kv } });
  if (!r.已推) return { ok: false, error: await 没存上话(p.c, r.提示) };
  for (const x of ["/customers", "/projects", "/leads"]) revalidatePath(x);
  if (r.没写成) return { ok: false, error: r.提示 };
  return { ok: true, 提示: r.提示 };
}

/** 已不在 = 没捞成：号码已不在回收站（被别人先捞回 / 已彻底删除），按 查 摆新结论，键上用提醒样式、不用成功样式 */
export type 捞回结果 = { ok: true; 提示: string; 查: 查号码结果; 已不在?: true } | { ok: false; error: string };

const 已不在话 = "这个号码已不在回收站里了（可能刚被别人捞回，或已彻底删除），按最新的查重结果来";

/**
 * 查重撞上回收站里的号码，就地捞回（lib/enterprise/soft-delete.ts 查重捞回）。只认号码不认 id：服务端重查一遍，
 * 在用的已经有了（别人先捞了 / 新建了）就不捞，回新的查重结论。谁查重撞上谁能捞，只挡没业务角色、只读管理员（和新建同一道）。
 * 每条回来的记一笔审计 restore；回完再查一遍号，把新结论交回去（客户回到原负责人 / 公海，向导照新结论摆）
 */
export async function 从回收站捞回(类型: string, 值: string): Promise<捞回结果> {
  try {
    const me = await requireUser();
    if (!有规矩("客户")) return { ok: false, error: "回收站只在企业版里有" };
    const org = await 权限组织();
    if (!org || 没设业务角色(org, me.id)) return { ok: false, error: "你还没有业务角色，不能改数据，请找总管理设置" };
    if (只读角色(me, org)) return { ok: false, error: 只读话of(me, org) };
    const 号 = 验号码(类型, 值);
    if (!号.ok) return { ok: false, error: 号.提示 };
    const 先查 = await 查号码内核(类型, 值, false);
    if (!先查.ok || 先查.状态 !== "回收站里有") return { ok: true, 已不在: true, 提示: 已不在话, 查: 先查 };
    const r = await 查重捞回(号, me.id);
    if (!r.ok) {
      // 先查到捞之间被别人捞走 / 彻底删了：一样按「已不在」回新结论，不报成出错
      const 再查 = await 查号码内核(类型, 值, false);
      if (!再查.ok || 再查.状态 !== "回收站里有") return { ok: true, 已不在: true, 提示: 已不在话, 查: 再查 };
      return r;
    }
    for (const x of r.回来的) {
      await recordAudit({
        user: me, action: "restore", entity: x.t, entityId: x.id,
        summary: `查重时从回收站捞回${回收站叫法[x.t]}「${x.名}」${x.连带 ? `（连同 ${x.连带} 条一起）` : ""}${x.停用负责人?.进了公海 ? "，原负责人已停用，放进了客户公海" : ""}`,
      });
    }
    // P-删-06：捞回的客户原负责人已停用，进了客户公海 / 例外留在他名下，告诉他的直属上级（没有就系统管理员），几位合成一条
    for (const x of r.回来的) if (x.t === "Customer") await 恢复回来通知(me, "Customer", x.id, false, x.回来的项目); // 在职负责人、申请删除的人（T-1548）
    await 恢复到停用负责人通知(me, r.回来的.flatMap((x) => (x.停用负责人 ? [{ id: x.id, ...x.停用负责人 }] : [])));
    for (const p of ["/customers", "/contacts", "/projects", "/settings"]) revalidatePath(p);
    const 客户 = r.回来的.filter((x) => x.t === "Customer").length;
    const 联系人 = r.回来的.length - 客户;
    const 提示 = `已从回收站捞回${客户 ? ` ${客户} 位客户（连同联系人、项目、跟进）` : ""}${客户 && 联系人 ? "、" : ""}${联系人 ? ` ${联系人} 位联系人` : ""}`;
    return { ok: true, 提示, 查: await 查号码内核(类型, 值, false) };
  } catch (e) { return 不在了(e); }
}

/**
 * 查重撞上「已标无效」的客户，就地恢复有效（X-137）：只认号码不认 id，服务端重查、重判权限和业务线（查重可恢复），
 * 再走公海页同一个 恢复有效客户（记审计 pool-restore），回新的查重结论，外面照新结论摆（恢复后就是普通的「公海待捞」，领取 / 分配照现有流程）。
 * 没权限的、别线的、已被别人先恢复的：说原因 / 按最新结论摆，不报成出错
 */
export type 恢复无效结果 = { ok: true; 提示: string; 查: 查号码结果; 已不在?: true } | { ok: false; error: string };
export async function 恢复无效并重查(类型: string, 值: string): Promise<恢复无效结果> {
  try {
    const me = await requireUser();
    if (!有规矩("客户")) return { ok: false, error: "企业版才有无效客户" };
    const 号 = 验号码(类型, 值);
    if (!号.ok) return { ok: false, error: 号.提示 };
    const id = await 查重可恢复(me, 号);
    if (!id) {
      const 查 = await 查号码内核(类型, 值, false);
      if (查.ok && 查.状态 === "公海待捞" && 查.已标无效) return { ok: false, error: "只有系统管理员或回收站副手能恢复无效客户（设了业务线的只能恢复本线的）" };
      // 已不是无效（别人先恢复了）：统一说「被别人恢复了」，按最新状态补半句；已被人领走 / 分走的用查重自己的那句
      if (查.ok && !查.已标无效) return { ok: true, 已不在: true, 提示: 查.状态 === "公海待捞" ? 查重提示.被别人恢复了 : 查.提示, 查 };
      return { ok: true, 已不在: true, 提示: "这个客户已不是无效状态了，按最新的查重结果来", 查 };
    }
    const r = await 恢复有效客户([id]);
    if (!r.ok) return { ok: false, error: r.error };
    // 别人先恢复了（updated 0）：不说「已恢复」，按最新结论摆
    // 按最新状态说：还在公海才说「被别人恢复了」，已被领走 / 分走的用查重自己的那句
    if (r.updated === 0) {
      const 查 = await 查号码内核(类型, 值, false);
      return { ok: true, 已不在: true, 提示: 查.ok && 查.状态 !== "公海待捞" ? 查.提示 : 查重提示.被别人恢复了, 查 };
    }
    return { ok: true, 提示: "已恢复成有效客户，可以照常领取或分配", 查: await 查号码内核(类型, 值, false) };
  } catch (e) { return 不在了(e); }
}

/**
 * 查重撞上「已标无效」的客户、我自己恢复不了：当场「申请恢复这个客户」，给在岗系统管理员发站内通知（lib/enterprise/restore-request.ts）。
 * 只认号码不认 id（申请人看不到无效客户的其他信息），服务端重查确实撞到一家已标无效的公海客户才发；同一人同一客户 24 小时一次
 */
export async function 申请恢复无效号码的客户(类型: string, 值: string): Promise<申请结果> {
  try {
    const me = await requireUser();
    if (!有规矩("客户")) return { ok: false, error: "企业版才有无效客户" };
    const 号 = 验号码(类型, 值);
    if (!号.ok) return { ok: false, error: 号.提示 };
    return await 申请恢复无效客户(me, 号);
  } catch (e) { return 不在了(e); }
}
