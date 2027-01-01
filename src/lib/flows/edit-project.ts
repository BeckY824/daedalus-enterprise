/** 改项目和它提交后的补做（从 lib/project/db.ts、edit-after.ts 搬来，T-1798）。只给页面、接口、夜扫用 */
import { 打码不能存话 } from "@/lib/biz-core/pool-mask-restore";
import { Prisma } from "@/generated/prisma";
import type { EntTransferObjection } from "@/generated/prisma";
import { 项目直转后作废移交 } from "@/lib/enterprise/project-handover-void";
import { 自动记已退回后补 } from "@/lib/enterprise/objection-judge";
import { prisma } from "@/lib/prisma";
import { 不能当负责人 } from "@/lib/enterprise/owners";
import { 项目分出后只能销售 } from "@/lib/biz-core/owner-sales-only";
import { 改成别线问题 } from "@/lib/biz-core/owner-same-line";
import { 写确认线, 接线已变 } from "@/lib/biz-core/cross-line-confirm";
import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import { 项目冷却问题 } from "@/lib/biz-core/return-cooldown-db";
import { type 看到值 } from "@/lib/project-core/edit-seen";
import { 分出看到的, 换回公海打码, 撞车不写 } from "@/lib/project/edit-seen-write";
import { 查完再写 } from "@/lib/check-then-write";
import { type 位置 } from "@/lib/project-core/nodes";
import { 规整项目 } from "@/lib/project/wizard";
import { 验证中不能改派 } from "@/lib/project-core/lead-verify-guard";
import { 有规矩 } from "@/lib/house-rules";
import { 收掉没清的联系人 } from "@/lib/project/edit-contact";
import { 落主渠道, 项目来源不能改 } from "@/lib/project/main-channel-fill";
import { 落到渠道 } from "@/lib/enterprise/channel-main";
import { 是主渠道入口, 渠道启用 } from "@/lib/biz-core/channel-main-core";
import { parseDateInput } from "@/lib/date-input";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能转让项目, 是系统管理员, 只看换话 } from "@/lib/biz-core/permissions";
import { 公海按线拦 } from "@/lib/biz-core/pool-line-guard";
import { 选的原因, 运输中物流状态 } from "@/lib/biz-core/dict";
import { 去不填 } from "@/lib/biz-core/dict-kinds";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 看全部 } from "@/lib/team-scope";
import { 条线的线, 条线范围of } from "@/lib/biz-core/line-viewer";
import { 客户在公海项目不能转话 } from "@/lib/project-core/pool-rules";
import { 字段权限of, 改不了的话, 项目列字段 } from "@/lib/biz-core/field-perm";
import { 项目级别和地址改成, 项目成交钱改成 } from "@/lib/project/profile-rules";
import { 读状态选项 } from "@/lib/biz-core/status-dict-read";
import { 状态可存 } from "@/lib/biz-core/status-dict";
import { 项目新字段改成, 备货单号改成, 运输中要单号 } from "@/lib/biz-core/proj-fields";
import { 客户状态自动, 跟着项目重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 项目口 } from "@/packs/project-steps";
import { 认业务线, 业务线不认得, 业务线必填 } from "@/lib/biz-core/assign-line";
import { 历史负责人 } from "@/lib/project-core/pool-owner";
import { 项目有未裁定异议, 改回异议人记已退回, 手工退回放行手拨 } from "@/lib/biz-core/objection-guard";
import { 换负责人待办, 待办痕, 手动转让痕 } from "@/lib/biz-core/carry-tasks";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 合同格被占话 } from "@/lib/project/contract-card-db";
import { 订单预计金额只读话 } from "@/lib/project-core/settle-words";
import { 待分配占位, 待分配不能动 } from "@/lib/biz-core/await-assign";
import { 规整指定回复, 时刻转北京墙钟, 回复键们 } from "@/lib/project-core/time-fields";
import { 将回收提醒跟着换人, type 谁 } from "@/lib/project-core/db";
import { 超上限 } from "@/lib/biz-core/holding-cap";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 记转让 } from "@/lib/biz-core/owner-trace-write";
import { 勾掉将回收提醒 } from "@/lib/biz-core/reclaim-day";
import { type 结果, 带推进, 在职, type 编辑项目改动, 按必填推进详 } from "@/lib/project/db";

/**
 * 编辑项目：名称、负责人、金额 + 币种、备注、主联系人，企业版还有预计成交日期、项目来源、项目级别、项目标签、所在地（地址四格 + 详细地址）。
 * 项目标签（迁移 153，F-项目-14）和级别是两列、各自填：选字典 projTag 里启用着的一项，没换（含停用了还留着的那项）原样留，见 字典格改成（物流状态同样）。
 * 规矩同向导第四步（规整项目）；级别和所在地见 profile-rules.ts 项目级别和地址改成，成交需求 / 合同金额 / 定金金额见 项目成交钱改成，
 * 痛点标注 / 合同状态见 proj-fields.ts 项目新字段改成，备货状态 / 物流单号见 备货单号改成、物流状态对字典 projLogistics（迁移 154），业务线（11-02）三选一、不给清空、改了不重新自动分配（都是不是企业版传了也不动）；
 * 负责人得在职，主联系人得是这位客户的。节点、交付两项不走这里。
 * 换负责人 = 转让：能转让项目的人（企业版 = 总管理、负责人的实线上级、负责人本人；不是企业版 = 负责人本人、老板、主管）能转，
 * 只改这一个项目，记谁、何时、从谁到谁；别的字段 = 编辑内容，只给 能管项目 的人（企业版 C2：总管理、上级能转不能改）。
 * 转让带待办（企业版 C-06，11-30 客户 E-566：项目转让和客户转让同一把尺）：原负责人在这个项目上没做完的待办、跟进计划一律搬给新负责人，不给勾、接口也不收这个参数（lib/project/carry-tasks.ts）。
 * 公海里的项目能转让的人指了新负责人 = 出公海。建档人（creatorId）不在这里、哪里都不给改。
 * 没传的 = 不动（11-02 卡片就地改一次只交一格）：名称、负责人、金额、币种、备注也按「传了才改」，
 * 别拿打开页面时的旧值把别人刚改的盖回去，也不会因为顺手带了只能看的金额被字段权限拦
 */
/** 选.只核（T-1777，只由服务端传）：本人移交项目前把闸全走一遍，不写库；不是本人要移交的直接拒 */
export async function 改项目(me: 谁, projectId: string, patch: 编辑项目改动, 选?: { 只核?: boolean }): Promise<结果 & { 要审核?: { 线: import("@/lib/biz-core/cross-line-confirm").线确认[] }; 变了?: string[]; 自动推到?: string[]; 原约?: string; 撞?: { 键: string[]; 现: 看到值; 在公海: boolean } }> {
  const 备 = await 备改项目(me, projectId, patch, 选);
  if (!备.ok) return 备;
  const 结果 = await 备.不加限定(() => 查完再写(备.写)).catch(接线已变);
  await 备.收尾(结果);
  return 结果;
}

/** 改项目 拆三段：事务外读好、写(tx) 进调用方的事务、收尾 在提交后做；几个项目要么都改要么都不改时用。选.确认移交（只由服务端传）：单子审过、接手人点了确认，不再回「要审核」；回收暂停、冷却由 接手() 先问过 */
export async function 备改项目(me: 谁, projectId: string, patch: 编辑项目改动, 选?: { 只核?: boolean; 确认移交?: boolean }) {
  if (!patch || typeof patch !== "object") return { ok: false as const, error: "要改什么？" };
  const { 要改, 看到, 旧整份 } = 分出看到的(patch);
  const { 确认, ...其余 } = 要改; // T-1752：跨线确认不是项目的字段，单独拿出来
  patch = 其余;
  patch = await 收掉没清的联系人(me, projectId, patch);
  if (有规矩("项目") && 是主渠道入口(patch.channelId)) { // 来源补的是「只有主渠道」的占位
    const 落 = await 落主渠道(me, projectId, patch.channelId, 落到渠道);
    if (!落.ok) return { ok: false as const, error: 落.error };
    patch = { ...patch, channelId: 落.id };
  }
  // 项目标签、物流状态（企业版）：对字典要读库，放在事务外（同 改项目画像）
  const 标签 = 有规矩("项目") && patch.projTag !== undefined ? await 字典格改成(String(projectId ?? ""), "projTag", patch.projTag) : null;
  if (标签 && !标签.ok) return 标签;
  const 物流 = 有规矩("项目") && patch.logisticsStatus !== undefined ? await 字典格改成(String(projectId ?? ""), "logisticsStatus", patch.logisticsStatus) : null;
  if (物流 && !物流.ok) return 物流;
  const org = await 权限组织();
  // 1213A-small4 审后修 1：条线总管理转「本线、非下属」的项目——写范围只有自己和实线下属，限定层会滤掉这一行。先用 看全部 读一眼，
  // 四条**同时**满足才放开限定：这次真换负责人；不在公海（pooledAt 为空，公海回避「原负责人 90 天内领不回」不能被一起放掉）；现负责人在 条线范围of 的 转让人们 里；能转让项目 过。其余照旧走限定
  const 线总 = !!org && !!条线的线(org, me.id);
  const 预读 = typeof patch.ownerId === "string" && patch.ownerId
    ? await (线总 ? 看全部 : <R,>(f: () => Promise<R>) => f())(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") } }))
    : null;
  const 放开限定 = !!org && 线总 && !!预读 && patch.ownerId !== 预读.ownerId && !预读.pooledAt
    && !!预读.ownerId && !!条线范围of(org, me.id)?.转让人们.includes(预读.ownerId) && 能转让项目(me, 预读, org);
  // E-926：换了负责人，接手人回收次数已满的不收（读设置，放事务外：事务占着库的唯一连接）
  if (typeof patch.ownerId === "string" && patch.ownerId && !选?.确认移交) {
    const 现负责人 = 预读?.ownerId;
    // 1213A-small9：这一步在权限判断之前（事务外），没资格转让这个项目的人不查——让他在事务里先看到「项目不在了」/ 权限话，不透出冷却 / 回收次数提示
    if (现负责人 && 现负责人 !== patch.ownerId && 能转让项目(me, 预读!, org)) {
      const 满 = await 回收暂停问题(patch.ownerId, undefined, me.id === patch.ownerId ? "主动" : "被动", await 手工退回放行手拨(prisma, me.id, patch.ownerId, { projectId: String(projectId ?? "") })); // 1215A-06c：手工退回给异议人放行手拨暂停
      if (满) return { ok: false as const, error: 满 };
      const 冷 = await 项目冷却问题([String(projectId ?? "")], patch.ownerId, me.id); // E-926 二：先回收暂停、再冷却
      if (冷) return { ok: false as const, error: 冷 };
    }
  }
  const 规则 = await 生效组织规则();
  const 级别 = await 字段权限of(me.id);
  const 状态开 = await 客户状态自动();
  let 自动退回: Awaited<ReturnType<typeof 改回异议人记已退回>> = [], 换走: { 原: string; 新: string } | null = null;
  const 不加限定 = 放开限定 ? 看全部 : <R,>(f: () => Promise<R>) => f();
  const 写 = async (tx: Prisma.TransactionClient) => {
    自动退回 = []; 换走 = null;
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    // 放开了限定的，事务里再核一次：判权限到写库之间被放进公海 / 换了负责人的整个不改，刷新再来
    if (放开限定 && (p.pooledAt || p.ownerId !== 预读?.ownerId)) return { ok: false as const, error: "这个项目刚被别人动过（换了负责人或放进了公海），刷新看看再转" };
    const 能改 = 能管项目(me, p, org);
    const 能转 = 能转让项目(me, p, org);
    // 指定回复时间（11-17）：定时 / 待分配期间录入人也能改（方案「谁能改」；市场管理当负责人也不能编辑 P-判定-02 不因此放开别的格）
    const 录入人改回复 = 有规矩("项目") && !!p.awaitAssignAt && !p.pooledAt && p.creatorId === me.id;
    if (!能改 && !能转 && !录入人改回复) return { ok: false as const, error: p.pooledAt ? "这个项目在公海里，先领取再改" : 只看换话(org, me.id, "只有项目负责人能改") };
    // 只校验、只写这次传了的格子（11-02 就地改）：老项目名称、备注超长或带首尾空白，改别的格子不报错，也不被顺手规整掉
    const 传 = 传了的(patch);
    const 在公海 = async () => !!(await 看全部(() => tx.customerPool.findUnique({ where: { customerId: p.customerId }, select: { customerId: true } })));
    const 换好 = await 换回公海打码(p, patch, 传, 看到, 在公海);
    if (!换好) return { ok: false as const, error: 打码不能存话 };
    patch = 换好;
    const 好 = 规整项目({ ...项目现值(p), name: "未传", remark: null, ...传 }, p.ownerId);
    if ("error" in 好) return { ok: false as const, error: 好.error };
    if (好.ownerId !== p.ownerId && !(await 在职(tx, 好.ownerId))) return { ok: false as const, error: "项目负责人不存在或已停用，请选一位在职成员" };
    if (好.ownerId !== p.ownerId) {
      const 不行 = (await 不能当负责人(好.ownerId)) ?? (await 项目分出后只能销售(好.ownerId, [p.id], tx)); // T-0226：已分出的项目负责人只能是销售；不跨业务线在下面业务线解析之后判（同一次又改了业务线的按新线，1212A-70）
      if (不行) return { ok: false as const, error: 不行 };
    }
    const contactId = patch.contactId === undefined ? p.contactId : patch.contactId || null;
    if (contactId && contactId !== p.contactId) {
      const c = await tx.contact.findUnique({ where: { id: contactId }, select: { customerId: true } });
      if (c?.customerId !== p.customerId) return { ok: false as const, error: "这位联系人不在这个客户下，刷新看看" };
    }
    const 日 = 预计成交日(patch.expectedDealAt, p.expectedDealAt);
    if (日 === undefined) return { ok: false as const, error: "预计成交日期格式不对，请选一个日期" };
    const 来源 = 项目来源改成(patch.channelId, p.channelId);
    // 项目来源有值就锁住（P-删-03，和客户来源同一条）：不给换、不给清空；空着的可以补一次。界面锁住只是辅助，这里是防线
    if (p.channelId && 来源 !== p.channelId) return { ok: false as const, error: 来源 ? 项目来源不能改 : 项目来源不能清空 };
    if (来源 !== p.channelId && 来源) {
      // 停用按 渠道启用（P-渠道-13）：主渠道停了的子渠道同样不收
      const 渠道 = await tx.channel.findUnique({ where: { id: 来源 }, select: { active: true, main: { select: { active: true } } } });
      if (!渠道 || !渠道启用(渠道)) return { ok: false as const, error: "项目来源这个渠道不存在或已停用，换一个" };
    }
    const 位置 = 有规矩("项目") ? 项目级别和地址改成(patch, p) : null;
    if (位置 && !位置.ok) return { ok: false as const, error: 位置.error };
    const 钱 = 有规矩("项目") ? 项目成交钱改成(patch, p, { 其他费用已迁出: patch.otherFee !== undefined && (await 项目口.其他费用已迁出(tx)) }) : null; // 其他费用迁成自定义字段后这一列不再收新值（T-0499）；只在这次真带了这一列时才查，事务里用 tx 读标记
    if (钱 && !钱.ok) return { ok: false as const, error: 钱.error }; const 可补零 = ((!p.pooledAt && p.ownerId === me.id) || (!!org && 是系统管理员(me, org))) && !(await 项目口.取消不补零(tx, p)), 补零 = !!钱?.ok && 可补零 && 项目口.是补零(p, 钱.值); const 挡改 = 钱?.ok ? 项目口.项目钱要走改合同(p, 钱.值, patch.contractAmount !== undefined || patch.contractCurrency !== undefined, 可补零) : null; if (挡改) return { ok: false as const, error: 挡改 };
    const 新字段 = 有规矩("项目") ? 项目新字段改成(patch, p, patch.contractStatus === undefined ? undefined : 状态可存(await 读状态选项("contractStatus", tx), p.contractStatus)) : null;
    if (新字段 && !新字段.ok) return { ok: false as const, error: 新字段.error };
    // 备货状态、物流单号（迁移 154，客户 11-19）：传了才比，规矩见 proj-fields.ts 备货单号改成
    const 备货 = 有规矩("项目") ? 备货单号改成(patch, p, patch.stockStatus === undefined ? undefined : 状态可存(await 读状态选项("stockStatus", tx), p.stockStatus)) : null;
    if (备货 && !备货.ok) return { ok: false as const, error: 备货.error };
    // 业务线（11-02，企业版）：传了才比；三选一，不给清空。改了只换线，不重新自动分配（所在地给的建议由界面提示、人点了才改）
    const 改线 = 有规矩("项目") && patch.业务线 !== undefined;
    const 线 = 改线 ? 认业务线(patch.业务线) : null;
    if (改线 && 线 === undefined) return { ok: false as const, error: 业务线不认得 };
    if (改线 && !线) return { ok: false as const, error: 业务线必填 };
    // 1212A-70：销售、销售管理、条线总管理不能把项目业务线改成别线（含从暂不分配改过去），找系统管理员
    if (改线 && org) {
      const 改成别 = await 改成别线问题(me.id, { bizLine: p.bizLine, ownerId: p.ownerId, 在公海: !!p.pooledAt }, 线, "项目", org);
      if (改成别) return { ok: false as const, error: 改成别 };
    }
    // 指定回复时间（11-17，企业版）：传了哪格改哪格，没传的照库里的；两格一起校验（结束不早于开始）
    const 改回复 = 有规矩("项目") && (patch.指定回复开始 !== undefined || patch.指定回复结束 !== undefined);
    const 回复 = 改回复
      ? 规整指定回复(patch.指定回复开始 !== undefined ? patch.指定回复开始 : 时刻转北京墙钟(p.replyStartAt), patch.指定回复结束 !== undefined ? patch.指定回复结束 : 时刻转北京墙钟(p.replyEndAt))
      : null;
    if (回复 && !回复.ok) return { ok: false as const, error: 回复.error };
    const 回复改了 = 回复?.ok ? 回复键们.filter((k) => (回复.值[k]?.getTime() ?? null) !== (p[k]?.getTime() ?? null)) : [];
    const 新 = { ...好, ...(传.name === undefined ? { name: p.name } : {}), ...(传.remark === undefined ? { remark: p.remark } : {}), contactId, channelId: 来源, ...(位置?.ok ? 位置.值 : {}), ...(钱?.ok ? 钱.值 : {}), ...(新字段?.ok ? 新字段.值 : {}), ...(备货?.ok ? 备货.值 : {}), ...(标签?.ok ? { projTag: 标签.值 } : {}), ...(物流?.ok ? { logisticsStatus: 物流.值 } : {}), ...(改线 && 线 ? { bizLine: 线 } : {}) };
    const 变了: string[] = (Object.keys(新) as (keyof typeof 新)[]).filter((k) => 新[k] !== p[k]);
    const 日变了 = (日?.getTime() ?? null) !== (p.expectedDealAt?.getTime() ?? null);
    if (日变了) 变了.push("expectedDealAt");
    变了.push(...回复改了);
    if (!变了.length) return { ok: true as const, 变了 };
    // 「财务管理」开着：订单阶段的预计成交金额（金额 + 币种）只读（金额第一刀 E-1250 回 2）；赢单前照旧。编辑框、卡片就地改、详情内联、首页 AI 都经这里
    if (结算开着() && p.phase === "订单" && (变了.includes("amount") || 变了.includes("currency"))) return { ok: false as const, error: 订单预计金额只读话 };
    // 多合同开着、项目已有合同行：项目上的合同金额 / 币种只读，合同要在合同卡里改（金额第二刀 H；关着不查）
    const 合同占 = await 合同格被占话(tx, p.id, 变了);
    if (合同占) return { ok: false as const, error: 合同占 };
    // 改负责人 = 转让，要 能转让项目；别的字段 = 编辑内容，要 能管项目（11-01：总管理、上级能转不能改；11-02：负责人本人能改，也能把自己的转出去）
    if (变了.includes("ownerId") && 待分配占位(me, p)) return { ok: false as const, error: 待分配不能动 };
    if (变了.includes("ownerId") && !能转) return { ok: false as const, error: "只有负责人本人、直属上级、条线总管理或系统管理员能转让这个项目" };
    if (变了.some((k) => k !== "ownerId" && !(录入人改回复 && (回复键们 as readonly string[]).includes(k))) && !能改) return { ok: false as const, error: p.pooledAt ? "这个项目在公海里，先领取再改" : 只看换话(org, me.id, "只能转让负责人，项目内容只有负责人能改") };
    let 确认线: import("@/lib/biz-core/cross-line-confirm").线确认[] = [];
    // T-1777：本人转自己负责的项目不当场换，核完回「要审核」由调用方挂移交单；哪个入口调进来都一样
    const 移交口 = 好.ownerId !== p.ownerId && 有规矩("项目") ? await import("@/lib/flows/project-handover") : null;
    const 本人移交 = !选?.确认移交 && !!移交口?.本人要移交(org, me.id, p);
    if (选?.只核 && !本人移交) return { ok: false as const, error: 移交口?.只能移交自己的话 ?? "本来就是接手人负责" };
    if (本人移交 && 变了.some((k) => k !== "ownerId")) return { ok: false as const, error: 移交口!.先过审核话 };
    // 换负责人的跨线判断：排在权限判断之后（没权限的人先看到权限话）
    if (好.ownerId !== p.ownerId) {
      const 移交 = !p.pooledAt && 有规矩("项目") ? await import("@/lib/enterprise/transfer-recheck") : null; if (移交 && (await 移交.名下挂着移交(tx, [p.customerId], p.ownerId))) return { ok: false as const, error: 移交.客户移交中项目话 }; // T-1777
      const 核 = await (await import("@/lib/enterprise/cross-line-transfer")).改项目换人跨线(tx, org, me.id, 好.ownerId, p, 确认, 改线 ? 线 : undefined, 本人移交 || !!选?.确认移交);
      if (核.拒 !== undefined) return { ok: false as const, error: 核.拒 };
      确认线 = 核.线;
    }
    // 企业版字段权限：动了「只能看」的金额（含合同金额、定金金额、成交需求）/ 负责人 / 预计成交日期 / 痛点标注 / 合同状态就拒（名称、备注、联系人不在表里，照旧能改）
    const 挡 = 改不了的话(级别, 变了.flatMap((k) => (项目列字段[k] ? [项目列字段[k]] : [])));
    if (挡) return { ok: false as const, error: 挡 };
    // 别人刚改过的格整次不写（比对和写在同一个事务里）；排在权限、字段权限之后，改不了的人拿不到现值
    const 撞车 = await 撞车不写(p, 看到, 旧整份, 变了, 在公海); if (撞车) return 撞车;
    const 低 = await 项目口.改项目低价话(tx, p.id, 变了, 新, p); if (低) return { ok: false as const, error: 低 }; const 货 = await 项目口.发货堵改(tx, p, 变了, 新, { me, org }); if (货) return { ok: false as const, error: 货 }; // 建议成交价、发货堵旁路（T-1056）
    // 物流状态「运输中」时物流单号必填（客户原话「当物流状态变为运输中时必填」）：这次动了物流状态或单号才判，
    // 改完是运输中（按默认项 dict-projLogistics-1 认，改了名也认）且单号空就拒；就地改、编辑框、完成节点框、ProjectTeam 都走这里
    if (有规矩("项目") && (变了.includes("logisticsStatus") || 变了.includes("trackingNo"))) {
      const 状态 = 物流?.ok ? 物流.值 : p.logisticsStatus;
      const 单号 = 备货?.ok ? 备货.值.trackingNo : p.trackingNo;
      if (状态 && !单号) {
        const 运输 = await 运输中物流状态(tx);
        if (运输.名们.includes(状态)) return { ok: false as const, error: 运输中要单号(状态) };
      }
    }
    const 换人 = 新.ownerId !== p.ownerId;
    if (换人) {
      // 客户在客户公海里的，项目随整包，不能转出去（M-公海-06、X-13）；放在事务里，弹框开着时客户刚进公海也拦。线索公海（客户不在公海）照转。
      // 标了无效的先拦、话说准（M-权限-03、X-42，同 领取项目 / 分配公海项目 的「c.pool && c.poolInvalidAt」）：
      // 不随 领项目带走单项目客户 开关放行，能管公海的人也不能经改项目把无效客户的项目分出去
      const 客 = 有规矩("项目") ? await 看全部(() => tx.customer.findUnique({ where: { id: p.customerId }, select: { poolInvalidAt: true, pool: { select: { customerId: true } } } })) : null;
      const 客户拦 = 客户在公海项目不能转话(客);
      if (客户拦) return { ok: false as const, error: 客户拦 };
      // 公海里的项目改负责人 = 公海分配：销管、条线总管理只能分本业务线的（P-公海-07；能转让项目 按负责人判线，公海里负责人清空了判不出）
      if (p.pooledAt) {
        const 别线 = await 公海按线拦(tx, me, org, { 项目: [p.id] }, "分配");
        if (别线) return { ok: false as const, error: 别线 };
      }
      // 验证中（等复核、等销售）的线索不能改负责人（X-77）
      const 验证中 = await 验证中不能改派(tx, p.id);
      if (验证中) return { ok: false as const, error: 验证中 };
      // 12-22 异议：这个项目有没裁定的转让异议，裁定前不能再转（判定页 #20）
      const 异议拦 = await 项目有未裁定异议(tx, [{ id: p.id, customerId: p.customerId, ownerId: p.ownerId }], "再转");
      if (异议拦) return { ok: false as const, error: 异议拦 };
      if (本人移交) return { ok: false as const, error: 移交口!.先过审核话, 要审核: { 线: 确认线 } }; // 到这一行都没写库；持有上限留到接手人确认时核
      // 这里改不了阶段和结局（规整项目只出名称、负责人、金额、备注），p 的阶段 / 结局就是改完的
      const 超 = await 超上限(tx, 规则, 新.ownerId, p);
      if (超) return { ok: false as const, error: 超 };
    }
    // 换了人：企业版下一步（时间 + 文字）跟着项目走、不清（11-03 A2-3）；超时回收照样从接手那天重新算（转让留痕），
    // 下一步时间不影响回收日（11-18 起只提醒、不收回）。不是企业版照旧清掉
    // 确认的线在所有拦截之后写；下面整行更新里的业务线要跟确认的走，别被表单带来的旧值盖回去
    if (确认线.length) {
      await 写确认线(tx, 确认线);
      const 定 = 确认线[0].新线;
      新.bizLine = 定;
      if (定 !== p.bizLine && !变了.includes("bizLine")) 变了.push("bizLine");
    }
    await tx.project.update({ where: { id: p.id }, data: { ...新, ...(日变了 ? { expectedDealAt: 日 } : {}), ...(回复改了.length && 回复?.ok ? 回复.值 : {}), ...(换人 && !有规矩("项目") ? { nextStepAt: null, nextStepText: null } : {}), ...(换人 && p.pooledAt ? { pooledAt: null } : {}), ...(换人 ? 换负责人(新.ownerId) : {}) } }); if (变了.includes("stockStatus")) await 项目口.手清备货(tx, me, p.id, p.stockStatus, 新.stockStatus); if (变了.some((k) => k === "contractAmount" || k === "contractCurrency" || k === "brokerFee" || k === "otherFee")) await 项目口.公式补齐补固定(tx, me, p.id, "改项目金额"); // 备着的货跟着作废（T-1056）；改了钱按公式补固定（T-0699）
    // 公海里的项目 ownerId 是空的（企业版进公海清负责人）：从谁 记留痕里的历史负责人
    if (换人) {
      const 原 = p.pooledAt ? (await 历史负责人(tx, p.id)) ?? (p.ownerId || null) : p.ownerId;
      if (!p.pooledAt && !选?.确认移交 && 有规矩("项目")) 换走 = { 原: p.ownerId, 新: 新.ownerId };
      await 将回收提醒跟着换人(tx, p, 原, 新.ownerId);
      await 项目口.分到人补底价提醒(tx, [p.id]); // E-797：订单项目换到在职的人，没发过就补发一次底价提醒（每项目最多一次）
      // 原负责人的待办和跟进计划（C-06、E-544、E-566）：一律搬给新负责人、不给勾；碰了几条写进这行留痕
      // 原项目负责人是市场成员（渠运 / 市场管理，兼任销售的按销售算，不看客户归谁）：市场成员自己的待办、计划不搬不关（P-转-10）
      // 动态引：market-transfer → carry-over-db → 本文件
      const 市场手里 = 有规矩("项目") && !!org && (await import("@/lib/enterprise/market-transfer")).原负责人在市场手里(org, 原);
      const 带 = 市场手里 ? undefined : true;
      const 几条 = await 换负责人待办(tx, p, 原, 新.ownerId, 带, undefined, undefined, me.id);
      // 没碰待办（开关关着、原负责人是市场成员）记「手动转让」：超时未跟进自动转靠原因认手动转让（carry-tasks.ts 待办痕头）
      await 记转让(tx, p, me.id, 原, 新.ownerId, "transfer", 待办痕(带, 几条) ?? 手动转让痕);
      // 12-22 审查 M1：系统管理员把项目改回给异议人（待手工退回里的），顺带记成「已退回」
      自动退回 = await 改回异议人记已退回(tx, me, 新.ownerId, { projectId: p.id });
      await 勾掉将回收提醒(tx, 规则, { ...p, ownerId: 新.ownerId }, new Date());
    }
    const { 到: 推进, 推前 } = await 按必填推进详(tx, 规则, me, p.id);
    // 公海里的项目改负责人 = 分出公海、又在推（换人 && p.pooledAt 上面清了 pooledAt）：同推进一样重算客户状态
    if (推进.length || (换人 && p.pooledAt)) await 跟着项目重算(tx, 状态开, [p.customerId]);
    if (补零) await 项目口.记补零(tx, me, p);
    return { ok: true as const, 变了, ...带推进(推进, 推前), ...(补零 || (钱?.ok && 项目口.是新填(p, 钱.值)) ? { 调阶段: true } : {}) };
  };
  const 收尾 = async (结果: Awaited<ReturnType<typeof 写>>) => {
    if (!结果.ok) return;
    if ("调阶段" in 结果) await 项目口.调平付款阶段(me, String(projectId)); // 补零、新填合同金额以后应收变了：照现有规则调平
    if (换走 || 自动退回.length) await 改项目后补(me.id, String(projectId), 换走, 自动退回);
  };
  return { ok: true as const, 写, 收尾, 不加限定 };
}

/** 存字典项名的两格：列 → 字典种类、叫法 */
const 字典格们 = {
  projTag: { 种类: "projTag", 名: "项目标签" },
  // 物流状态（迁移 154，客户 11-19）：同项目标签的规矩
  logisticsStatus: { 种类: "projLogistics", 名: "物流状态" },
} as const;

/**
 * 项目标签（企业版，迁移 153，F-项目-14）、物流状态（迁移 154）：传了才调。空 / 「—」= 清掉；和库里现在的一样（含停用了还留着的那项）原样留、不再对字典；
 * 换成别的要是字典里启用着的一项（选的原因，「其他：…」同别的字典）。项目标签和项目级别不相干，谁也不顶替谁
 */
async function 字典格改成(id: string, 列: keyof typeof 字典格们, v: unknown): Promise<{ ok: true; 值: string | null } | { ok: false; error: string }> {
  const { 种类, 名 } = 字典格们[列];
  if (v != null && typeof v !== "string") return { ok: false, error: `${名}要选列表里的项` };
  const t = 去不填(typeof v === "string" ? v.trim() : null) ?? "";
  if (!t) return { ok: true, 值: null };
  const 原 = await prisma.project.findUnique({ where: { id }, select: { projTag: true, logisticsStatus: true } });
  if (原?.[列] === t) return { ok: true, 值: t };
  return 选的原因(种类, t);
}

/** 改项目 规整前的底子：没传的格子用库里现在的值 */
const 项目现值 = (p: { name: string; ownerId: string; amount: number; currency: string; remark: string | null }) =>
  ({ name: p.name, ownerId: p.ownerId, amount: p.amount, currency: p.currency, remark: p.remark });

/** 把值是 undefined 的键去掉（server action 序列化后本来就没有，直接调的时候 { remark: undefined } 不能把底子盖掉）；null = 明说清空，留着 */
function 传了的(patch: 编辑项目改动): 编辑项目改动 {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as 编辑项目改动;
}

/**
 * 预计成交日期（企业版，10-27 从客户挪到项目）：没传 = 不动；空 = 清掉；认不出 = undefined（报错）。
 * 不是企业版界面上没有这格，传了也不动
 */
function 预计成交日(v: string | null | undefined, 原: Date | null): Date | null | undefined {
  if (v === undefined || !有规矩("项目")) return 原;
  if (v === null || (typeof v === "string" && !v.trim())) return null;
  return parseDateInput(v) ?? undefined;
}

/**
 * 项目来源（企业版，迁移 077）：没传 = 不动；传了就算出要存的值（空 = null），调用方查渠道在不在、启用没。
 * 11-10 起（P-删-03）有值就锁：调用方拿结果和原值比，原来有值又不一样（换了或清空）一律拒；原来空着的可以补一次。
 * 不是企业版界面上没有这格，传了也不动
 */
export { 项目来源不能改 };
export const 项目来源不能清空 = "项目来源建好之后不能清空";

function 项目来源改成(v: string | null | undefined, 原: string | null): string | null {
  if (v === undefined || !有规矩("项目")) return 原;
  return (typeof v === "string" && v.trim()) || null;
}

export async function 改项目后补(我: string, projectId: string, 换走: { 原: string; 新: string } | null, 自动退回: readonly EntTransferObjection[]): Promise<void> {
  // 上级、管理直接转走了正在移交的项目：那张移交单跟着作废，或只去掉这一个（T-1777）
  if (换走) await 项目直转后作废移交(我, projectId, 换走.原, 换走.新);
  if (!自动退回.length) return;
  // 12-22 审查 M1：自动记成「已退回」的补留痕和通知（同「已手工退回」按钮）
  try {
    const 名 = (await prisma.user.findUnique({ where: { id: 我 }, select: { name: true } }))?.name ?? "系统管理员";
    await 自动记已退回后补({ id: 我, name: 名 }, 自动退回);
  } catch (e) { console.warn("[异议] 自动记已退回后补没做完：", e); }
}
