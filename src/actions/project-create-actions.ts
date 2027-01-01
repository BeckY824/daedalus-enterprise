"use server";

/** 建档向导、建档只建客户（从 projects/actions.ts 整段搬出，T-1798） */
import { 二次新建挡号码, 撞的都点过否 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 所在地继承客户 } from "@/lib/project/profile-rules";
import { 核换公司, 去掉带走的号, 沿用换公司, 换公司变了, 换后姓名 } from "@/lib/enterprise/change-company";
import { 带出下一步 } from "@/lib/biz-core/follow-next-step";
import { revalidatePath } from "next/cache";
import { 没开, 开着, 刷新项目 } from "@/actions/project-action-common";
import { prisma, defaultClient } from "@/lib/prisma";
import { 不能当负责人, 不能接收 } from "@/lib/enterprise/owners";
import { 自建不接收问题, 过渡建 } from "@/lib/enterprise/receive-create";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { type 沟通附件 } from "@/lib/biz-core/tri-state-quota";
import { 不在了 } from "@/lib/not-there";
import { 看全部, 读的我 } from "@/lib/team-scope";
import { 验号码, 号码类型叫法 } from "@/lib/contact-format";
import { 公海话按角色 } from "@/lib/enterprise/pool-say";
import { 验联系人号码, 企业号码查重, 全公司查号, 撞号结论, 记号码, 联系人号码撞了, 库类型到号码类型, type 联系人的号, type 验好的号 } from "@/lib/enterprise/contact-dedupe";
import { 入口建档向导 } from "@/lib/enterprise/dupe-ledger";
import { 验联系人号码们, type 验好的行 } from "@/lib/enterprise/customer-v2-db";
import { 每人最多号码 } from "@/lib/biz-core/customer-v2";
import { 登记接着建, 记已判负责人, 记会分出去, 记联系人带号, 记接着号们, 记接着联系人名们 } from "@/lib/project-core/hook";
import { 市场判定闸, 落市场判定, 市场判定终止, 终止免下一步 } from "@/lib/enterprise/market-judge-entry";
import { 合成建档提示, 判不合格 } from "@/lib/biz-core/market-judge-core";
import { 记卡记号, 记分配完, 带分配 } from "@/lib/biz-core/ai-card-once";
import { 签首条附件票 } from "@/lib/enterprise/first-follow-ticket";
import { 清历史隐藏标记 } from "@/lib/biz-core/history-hide";
import { hasVisibleText } from "@/lib/form-validation";
import { 别的号撞了, 记别的号行 } from "@/lib/enterprise/wizard-numbers";
import { 新建客户名必填话 } from "@/lib/enterprise/fullname-hint";
import { 核客户名 } from "@/lib/enterprise/customer-name-rule";
import { 规整向导, 向导接着建, 规整只建客户, 只建客户接着建, 项目来源默认, 占位名提示, type 建好的, type 建好的客户, type 向导联系人, type 向导项目, type 向导跟进 } from "@/lib/project/wizard";
import { 补潜客培育 } from "@/lib/biz-core/nurture";
import { 新项目起点 } from "@/lib/biz-core/first-node-db";
import { 记重复标记 } from "@/lib/enterprise/meaningless-dup";
import { 项目变了 } from "@/lib/biz-core/assign-write";
import { 客户状态自动, 跟着项目重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 持有上限起点 } from "@/lib/biz-core/holding-cap";
import { 写前核上限, 整批超上限 } from "@/lib/project-core/db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 有规矩 } from "@/lib/house-rules";
import { 不能新建项目话 } from "@/lib/biz-core/permissions";
import { 读组织, 权限组织 } from "@/lib/biz-core/org";
import { 新数据渠道不行, 落到渠道 } from "@/lib/enterprise/channel-main";
import { 是主渠道入口 } from "@/lib/biz-core/channel-main-core";
import { 认渠道触点, 渠道触点们, 新建来源还差 } from "@/lib/biz-core/touchpoint";
import { 指定问题, 指定满额问题 } from "@/lib/enterprise/assign-eta";
import { 新建指定方向挡 } from "@/lib/enterprise/assign-direction-pick";
import { 新建跨线问题, 新建别线问题, 定时建前问题 } from "@/lib/enterprise/owner-same-line-new";
import { 客户跨线问题 } from "@/lib/biz-core/owner-same-line";
import { 会分出去, 标签相反话 } from "@/lib/biz-core/owner-same-line-core";
import { 客户存了推项目 } from "@/lib/project/auto-advance";
import { 记新建指定分配 } from "@/lib/enterprise/direct-assign";
import { 分给你通知, 项目分给你通知 } from "@/lib/enterprise/notice-sources";
import { 算市场转客户, 转客户给销售 } from "@/lib/enterprise/market-transfer";
import { 市场分配进线索验证 } from "@/lib/biz-core/market-assign-node";
import { 是占位值 } from "@/lib/biz-core/required";
import { saveCustomer, type CustomerInput } from "@/actions/customer-actions";
import { calendarDay } from "@/lib/schedule-date";
import { 定分配方式, 建好再分, 认新建定时 } from "@/lib/flows/after-create-assign";
import { 认业务线, 业务线必填 } from "@/lib/biz-core/assign-line";
import { 按区域分配of, 默认分配方向, 认分配方向, type 分配方向, type 定线号 } from "@/lib/biz-core/customer-region";
import { 本人线of } from "@/lib/enterprise/assign-direction-db";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 认跟进方式 } from "@/lib/biz-core/dict";
import { 首条未计入 } from "@/lib/enterprise/tri-state-detail";
import { 起链话 } from "@/lib/enterprise/reply-overdue";
import { 挡缺手机号 } from "@/lib/biz-core/wa-need-phone";
import { 规整附件摘要 } from "@/lib/enterprise/meaningless-follow";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 新建后定线 } from "@/lib/enterprise/flow-line";
import { 项目链接们 } from "@/lib/biz-core/project-links";

/** 要传附件：弹窗里给首条沟通挑了截图 / 附件（11-18）。交了 true 才回一张附件票（lib/enterprise/first-follow-ticket.ts），建好由浏览器凭票接着传 */
export type 建档向导输入 = { 客户: CustomerInput; 联系人: 向导联系人; 项目: 向导项目; 跟进: 向导跟进; 要传附件?: boolean; /** 换公司带联系人（T-1335）：原联系人从这家老客户挪过来，不新建 */ 换公司?: { 原客户id: string }; /** 首条沟通挑的附件类型（附件建好后才传，不算有效沟通的判断要带上） */ 附件摘要?: 沟通附件; /** 首页 AI 线索卡交 true：卡上已让人勾过区域去处，项目所在地没勾就不跟客户国家走（T-0251） */ 卡上已选区域?: true; /** 建档向导页自己交 true：保存被拦（号码 / 客户名撞上）记的台账行 entry = 建档向导，确认卡「是」要核材料；首页 AI 卡不交 */ 向导页?: true };

/**
 * 同一号码 30 天内第二次新建（E-850 v1）：拦下，转新建人直属上级审批（24 小时没处理转总管理）；批准后同一人同一号码 30 天内可重新提交。
 * 只看手机号 / 电话一类带数字的号（邮箱微信不算）；导入、飞书同步、批量不走这里
 */
async function 二次新建挡(me: { id: string; name: string }, 输入: 建档向导输入) {
  const 话 = await 二次新建挡号码(me, 向导号们(输入), 输入);
  return 话 ? { ok: false as const, error: 话 } : null;
}
/** 分配方向按电话判时看的号（11-18）：第一行电话格、企业号码（手机号）、联系人电话、联系人号码里的手机，按这个顺序（E-260 起都记在主要联系人身上） */
function 向导号们(input: Pick<建档向导输入, "客户" | "联系人">): 定线号[] {
  const 企号 = input.客户.企业号码?.类型 === "手机号" ? input.客户.企业号码.值 : null;
  const 行们 = Array.isArray(input.联系人?.号码们) ? input.联系人.号码们 : [];
  const 手机行 = 行们.filter((r) => r?.kind === "phone").map((r) => r.value);
  // WhatsApp（号码几行里 kind=whatsapp 的、客户 WhatsApp）排在电话后面，电话都判不出才看，按国际号读（审核 11-18 P1-6）
  const WA = [input.客户.extra?.whatsapp, ...行们.filter((r) => r?.kind === "whatsapp").map((r) => r.value)]
    .filter((x): x is string => typeof x === "string" && !!x.trim()).map((whatsapp) => ({ whatsapp }));
  return [...[input.客户.phone, 企号, input.联系人?.phone, ...手机行].filter((x): x is string => typeof x === "string" && !!x.trim()), ...WA];
} /* 建档一起录的手机、座机，还没落库 */ const 向导新号们 = (input: Pick<建档向导输入, "客户" | "联系人">) => [...向导号字们(input).map((值) => ({ 类型: "手机号", 值 })), ...(Array.isArray(input.联系人?.号码们) ? input.联系人.号码们 : []).filter((r) => r?.kind === "landline").map((r) => ({ 类型: "座机", 值: r.value }))];
/** 向导号们 里的字符串号码（名字放行核本次提交的全部号码用，WhatsApp 不算；服务端自己算，不信前端直交） */
function 向导号字们(input: Pick<建档向导输入, "客户" | "联系人">): string[] {
  return 向导号们(input).filter((x): x is string => typeof x === "string");
}
/**
 * 新建弹窗没开「项目」开关（P-界面-36，11-15）：只建客户、主要联系人和首条沟通（团队版算客户沟通；企业版挂在新客户自带的潜客培育项目上，11-17）。
 * 首条沟通的截图 / 附件：企业版首条沟通挂在潜客培育项目上，交了 要传附件 同样签一张附件票、挂到这条首条沟通上（11-18 起）；
 * 团队版没建项目、首条沟通不挂项目，不签票
 */
export type 只建客户输入 = Omit<建档向导输入, "项目">;

/** 建档时指派给别人超了持有上限：「超了上限，」后面那半句 */
const 建档超上限尾 = "客户和项目都没有建；先推进或退回一些，或者换一位负责人";

/**
 * 建档向导的最后一步：客户、主要联系人、项目、首条跟进一笔建好。
 * 客户查重撞了、哪一步写失败了，整笔都不留；中途关掉向导时根本没走到这里
 */
export async function 建档向导(输入: 建档向导输入) {
  try {
    const me = await requireUser();
    const 挡 = await 建档前挡(me, 输入);
    if (挡) return 挡;
    const 二次 = await 二次新建挡(me, 输入);
    if (二次) return 二次;
    // 企业版分配方式（A7，10-27）：只能用分配方式字典里这个人能用、还启用着的那几种（assign-use.ts）。
    // 指定分配 = 负责人是选的那位；另外四种都先建在我名下，自动分配建好后按自动分配转出去、公海捞取建好后放进项目公海
    const 分配 = 有规矩("项目") ? await 定分配方式(me, 输入.项目) : null;
    if (分配 && "error" in 分配) return { ok: false as const, error: 分配.error };
    // 指定分配时间（11-17 PR3）：选了「指定时间」= 先建在我名下待分配（定时），到点再分；指定分配的接手人就是选的负责人
    const 定时 = 分配 && 输入.项目 ? 认新建定时(分配, 输入.项目.定时分配, 输入.项目.ownerId) : null;
    if (定时 && "error" in 定时) return { ok: false as const, error: 定时.error };
    if (定时?.接手人) {
      const 接 = await prisma.user.findUnique({ where: { id: 定时.接手人 }, select: { active: true } });
      if (!接?.active) return { ok: false as const, error: "项目负责人不存在或已停用，请选一位在职成员" };
      const 问题 = (await 不能接收(定时.接手人)) ?? (await 指定问题(await 读组织(), 定时.接手人));
      if (问题) return { ok: false as const, error: 问题 };
    }
    let input = 分配 && (分配.i !== 0 || 定时)
      ? { ...输入, 客户: { ...输入.客户, salesOwnerId: me.id }, 项目: { ...输入.项目, ownerId: me.id } }
      : 输入;
    // 来源选的是「只有主渠道」的占位（没有子渠道的主渠道）：先落成子渠道名留空的那条渠道，后面一律按真的渠道 id 走（channel-main.ts 落到渠道）
    if (有规矩("项目")) {
      const 客源 = await 落到渠道(input.客户.channelId ? String(input.客户.channelId) : null, me);
      if (!客源.ok) return { ok: false as const, error: 客源.error };
      const 项源 = await 落到渠道(input.项目?.channelId ? String(input.项目.channelId) : null, me);
      if (!项源.ok) return { ok: false as const, error: 项源.error };
      if (是主渠道入口(input.客户.channelId) || 是主渠道入口(input.项目?.channelId)) {
        input = { ...input, 客户: { ...input.客户, channelId: 客源.id }, 项目: input.项目 ? { ...input.项目, channelId: 项源.id } : input.项目 };
      }
    }
    // 开了超时回收：项目建在线索阶段，首条跟进也得填下一步时间
    const 规则 = await 生效组织规则();
    // 下一步时间：开了超时回收必填；企业版没开也能选填（验收 #4）；不是企业版没有这格，老草稿里留着的也不认、不写，和原来一样
    const 要下一步 = 规则.超时回收.开 && !(await 终止免下一步(me, 输入.项目?.市场判定)); // T-0551 终止免下一步
    const 认 = input.跟进 ? await 认跟进方式(input.跟进) : input.跟进;
    if (认 && "error" in 认) return { ok: false as const, error: 认.error };
    const 带方式 = 认 ? { ...input, 跟进: 认 } : input;
    const 好 = 规整向导(me, 要下一步 || 有规矩("项目") || !带方式.跟进 ? 带方式 : { ...带方式, 跟进: { ...带方式.跟进, 下一步时间: null } }, new Date(), 要下一步, 有规矩("项目"));
    if ("error" in 好) return { ok: false as const, error: 好.error };
    // 市场判定（E-951）：开关开着、操作人是市场成员才要；合格配指定 / 自动，不合格配暂不分配 + 下一步（培育）或暂不分配 + 原因（终止）
    const 市场判 = await 市场判定闸(me, 输入.项目?.市场判定, { 分配方式: 分配?.i ?? -1, 下一步已填: !!好.跟进.nextStepText, 指定给自己: 输入.项目?.分配方式 === 0 && 分配?.i === 3 });
    if (!市场判.ok) return { ok: false as const, error: 市场判.error };
    /** 市场成员选自动分配：业务线按客户区域定（下面企业版那段算） */
    let 区域定线 = false;
    /** 市场成员自动分配的分配方向（11-18）：建档时算一次，记业务线、建好再分 都用这一个（审核 11-18 P2-4） */
    let 建档方向: 分配方向 | undefined;
    /** 自动分配、人没手选分配方向：项目线是按地址 / 电话自动定的（不是创建人选的） */
    let 自动定线 = false;
    // 企业版新建线索要选渠道或渠道触点（10-26：直接选渠道，不是来源类型；P-渠道-08 起触点也算）
    if (有规矩("项目")) {
      if (是占位值(String(input.客户.name ?? ""))) return { ok: false as const, error: 占位名提示("客户名称") };
      // 渠道和渠道触点至少一个（P-渠道-08）：公司资源 / 客户介绍来的主渠道留空、选触点
      const 触点 = 认渠道触点(input.客户.touchpoint);
      if (触点 === undefined) return { ok: false as const, error: `渠道触点只能是 ${渠道触点们.join(" / ")}` };
      const 来源还差 = 新建来源还差(input.客户.channelId, 触点);
      if (来源还差) return { ok: false as const, error: 来源还差 };
      // 历史渠道（P-渠道-06）只承载历史客户：新建线索不收，和停用的一样挡
      const 渠道不行 = input.客户.channelId ? await 新数据渠道不行(String(input.客户.channelId)) : null;
      if (渠道不行) return { ok: false as const, error: 渠道不行 === "停用" ? "这个渠道不存在或已停用，换一个" : 渠道不行 };
      // 项目来源（迁移 077）：没另选 = 跟客户来源；另选了也得是还启用着、不是历史渠道的。只选了触点、项目也没选渠道的 = 空着
      const 客户渠道 = input.客户.channelId ? String(input.客户.channelId) : null;
      const 来源 = 项目来源默认(input.项目?.channelId, 客户渠道);
      if (来源 && 来源 !== 客户渠道) {
        const 项目渠道不行 = await 新数据渠道不行(来源!);
        if (项目渠道不行) return { ok: false as const, error: 项目渠道不行 === "停用" ? "项目来源这个渠道不存在或已停用，换一个" : 项目渠道不行 };
      }
      if (好.企业) {
        // 新客户这一屏填了国家 / 省 / 市而项目所在地四格都空：项目所在地跟客户走（12-11 T-0251）
        if (!input.卡上已选区域) 好.企业.所在地 = 所在地继承客户(好.企业.所在地, input.客户.企业资料) ?? undefined;
        好.企业.项目来源 = 来源;
        // 分配方式记在项目上（11-01 迁移 106）
        if (分配) 好.企业.分配方式名 = 分配.名;
        // 市场成员（按岗位）选自动分配（P-转-26 自动分配这一半，用户 11-17）：业务线不用选、交了也不认，按客户区域定——
        // 大陆 内贸、非大陆（含港澳台）外贸；客户地址空看项目所在地；都空 = 项目不记线（null，分完按负责人的线），自动分配两条线都算
        const 组织 = await 读组织();
        区域定线 = 分配?.i === 1 && 按区域分配of(组织, me.id);
        if (区域定线) {
          // 分配方向（11-18）：人在界面上改过就按改的（只认内贸 / 外贸）；没改按 客户区域 → 项目所在地 → 电话 → 本人事业部；都判不出 = 不记线、两条线都算
          const 向 = 认分配方向(input.项目?.分配方向);
          if (!向.ok) return { ok: false as const, error: 向.error };
          { const 客标 = 认业务线(input.客户.企业资料?.bizLine); if (向.线 && (客标 === "内贸" || 客标 === "外贸") && 客标 !== 向.线) return { ok: false as const, error: 标签相反话(客标) }; } // 1212A-70i：手选方向和客户标的线相反 = 拒，什么都不写
          建档方向 = 向.线 ? { 线: 向.线, 来源: "手动" } : 默认分配方向({
            客户: input.客户.企业资料 ?? null, 项目: 好.企业.所在地 ?? null, 号们: 向导号们(input), 本人线: await 本人线of(组织, me.id), 标签线: input.客户.企业资料?.bizLine,
          });
          好.企业.业务线 = 建档方向.线;
          自动定线 = !向.线; // 没手选方向：线是按地址 / 电话自动定的，不是创建人选的（下面 70 的项目线判定不拿它拦，和「只建客户」一致）
          // 手动改的存在项目上（Project.assignDir），之后定时到点、超时自动转、列表 / 批量自动分配都认它（审核 11-18 P0-1）
          if (向.线) 好.企业.手选方向 = 向.线;
        } else {
          // 业务线（11-01 清单 A1，16:1x 拍板三选一）：手动选；没选 = 跟客户上选的。企业版新建必填，不填不让建
          if (!好.企业.业务线) {
            const 客线 = 认业务线(input.客户.企业资料?.bizLine);
            if (客线) 好.企业.业务线 = 客线;
          }
          if (!好.企业.业务线) return { ok: false as const, error: 业务线必填 };
        }
      }
    }
    // 12-13 审后：自动分配、客户标签是「暂不分配」或没标、人没手选分配方向 = 项目线由地址自动定的，只判客户线（客户线是暂不分配 = 不拦），不拿自动定的线拦；明确选了线（客户标签、手选方向）照旧拦
    // 1212A-70（E-1246-回）：销售、销售管理、条线总管理不能新建别线的客户 / 项目（客户线、项目线都判；没选线时自动带的线也是判的这一个值）
    // 市场成员这次会分出去的（自动分配、指定给别人、指定时间）放行，会留在自己名下的拒（E-1535）
    const 分出去 = 会分出去({ 分配方式: 分配?.i, 负责人: 定时?.接手人 ?? 好.项目.ownerId, 我: me.id });
    {
      const 别线 = (await 新建别线问题(me.id, input.客户.企业资料?.bizLine, "客户", { 分出去 })) ?? (好.企业 && !(自动定线 && !["内贸", "外贸"].includes(String(认业务线(input.客户.企业资料?.bizLine) ?? ""))) ? await 新建别线问题(me.id, 好.企业.业务线, "项目", { 分出去 }) : null);
      if (别线) return { ok: false as const, error: 别线 };
      const 到点不行 = await 定时建前问题(定时, { salesOwnerId: me.id, bizLine: 认业务线(input.客户.企业资料?.bizLine), pool: null }, 好.企业?.业务线); // T-0784：到点一定分不出去的，建前就拒
      if (到点不行) return { ok: false as const, error: 到点不行 };
    }
    // 「指定分配 + 指定时间」先建在我名下、到点给 定时.接手人：业务线定好了，同样先核方向（P-转-26，11-20 审查）
    const 企 = 有规矩("项目");
    if (企 && 定时?.接手人) {
      const 方向不符 = await 新建指定方向挡(me, await 读组织(), 定时.接手人, 好.企业?.业务线);
      if (方向不符) return { ok: false as const, error: 方向不符 };
      const 跨线 = await 新建跨线问题(me.id, 定时.接手人, 好.企业?.业务线); // 1212A-70：不跨业务线当负责人（指定时间的接手人）
      if (跨线) return { ok: false as const, error: 跨线 };
    }
    const 负责人 = await prisma.user.findUnique({ where: { id: 好.项目.ownerId }, select: { name: true, active: true } });
    if (!负责人?.active) return { ok: false as const, error: "项目负责人不存在或已停用，请选一位在职成员" };
    const 不行 = 好.项目.ownerId !== me.id ? await 不能接收(好.项目.ownerId) : await 不能当负责人(好.项目.ownerId);
    if (不行) return { ok: false as const, error: 不行 };
    // 负责人选了别人 = 指派，开了持有上限的要算；自己建给自己不拦（lib/project/db.ts 超上限）
    let 转客户 = false;
    if (好.项目.ownerId !== me.id) {
      // 企业版指定分配给别人：和分配线索同一条（11-03 A2-1）——只能给销售 / 销售管理；业务线这里不比；
      // 参与状态要「正常」（11-18 第 8 题 B，和新线索列表「分配」一致：暂停、禁止的不能被指定）
      if (有规矩("项目")) {
        const org = await 读组织();
        const 问题 = (await 指定问题(org, 好.项目.ownerId)) ?? (await 指定满额问题(好.项目.ownerId));
        if (问题) return { ok: false as const, error: 问题 };
        // 市场成员指定分配也先定方向（P-转-26，11-20 3703 实操）：负责人要在所选方向（业务线内贸 / 外贸）能挑的人里，不然线会记错
        const 方向不符 = await 新建指定方向挡(me, org, 好.项目.ownerId, 好.企业?.业务线);
        if (方向不符) return { ok: false as const, error: 方向不符 };
        const 跨线 = await 新建跨线问题(me.id, 好.项目.ownerId, 好.企业?.业务线); // 1212A-70：新建时指定给别人，按所选业务线判；自己负责的由 新建别线问题 管（E-1246 已接）
        if (跨线) return { ok: false as const, error: 跨线 };
        // 市场指定给销售 = 市场首次分配，算转客户（X-18，和自动分配同一条）；其余角色指定给别人，客户留在建的人名下（P-转-03）
        转客户 = 算市场转客户(org, { salesOwnerId: me.id, pool: null }, 好.项目.ownerId);
      }
      // 持有上限不在这里核：企业版建档的事务里核（接着 里 写前核上限，11-11），两次同时建不会都过；不是企业版不拦
    }

    /*
      企业版：联系人那一步的电话 / 邮箱 / 微信也按类型验格式、全公司查重（QA #3「邮箱不去重」），
      和第一步选了号码类型的那个号同一套；事务里再比一次（查完再写），建好后记进联系方式子表、挂在这位联系人上。
      开关关着不走：联系人的号和原来一样不查
    */
    const 换 = 输入.换公司 ? await 核换公司(me, 输入.换公司.原客户id, { 企业号码: input.客户.企业号码, phone: input.联系人?.phone }, 输入) : null;
    if (换 && !换.ok) return { ok: false as const, error: 换.error };
    const 带走 = (键: string) => !!换?.号键们.has(键); // 跟着联系人过去的号，下面的查重都跳过
    const 第一步 = 企 && input.客户.企业号码 ? 验号码(input.客户.企业号码.类型, input.客户.企业号码.值) : null;
    const 联号 = 企 ? 验联系人号码(好.联系人, 第一步?.ok ? 第一步 : null) : [];
    if ("error" in 联号) return { ok: false as const, error: 联号.error };
    // 联系方式几行（AI 新线索卡交的、向导第一行下面多加的 联系人.号码们）：四类并进 联号 一起查重，别的类型事务里记
    const 号码行 = 企 ? await 并号码行(input.联系人?.号码们, 联号, 第一步?.ok ? 第一步 : null) : null;
    if (号码行 && "error" in 号码行) return { ok: false as const, error: 号码行.error };
    const 别的号行 = 号码行?.别的 ?? [];
    const 别撞 = await 别的号撞了(别的号行.filter((行) => !带走(行.numberKey)), me.id);
    if (别撞) return { ok: false as const, error: 别撞 };
    // 撞到有人在跟的客户：这次录的写进现有项目（同号再次录入），不建；公海、占位、停用的照原来的提示拦
    const 同号录入 = { 入口: "手工建档", 渠道id: input.客户.channelId, 内容: 好.跟进.content };
    if (第一步?.ok && !带走(第一步.键)) {
      const 结论 = await 企业号码查重(prisma, 第一步, me.id, await 读的我(defaultClient));
      const 协同 = 结论.状态 !== "首次录入" ? await 同号再次录入(me, 第一步, 同号录入) : null;
      if (协同?.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
    }
    const 要查 = 联号.filter((号) => !号.同第一步 && !带走(号.键));
    for (const 号 of 要查) {
      const 结论 = await 企业号码查重(prisma, 号, me.id, await 读的我(defaultClient));
      if (结论.状态 !== "首次录入" && !(await 撞的都点过否(prisma, me.id, await 全公司查号(prisma, 号.类型, 号.值, 号.键), 号.值))) {
        const 协同 = await 同号再次录入(me, 号, 同号录入);
        if (协同.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
        return { ok: false as const, error: `${号.格}：${结论.提示}` };
      }
    }

    const 缺号 = await 挡缺手机号({ 沟通: 好.跟进, 记录人: me.id, 新项目: { bizLine: 好.企业?.业务线, ownerId: 好.项目.ownerId }, 新号们: 向导新号们(input) }); if (缺号) return 缺号; const 自建 = 分配 && 过渡建(分配.i, 定时) ? null : await 自建不接收问题(me.id, 好.项目.ownerId); if (自建) return { ok: false as const, error: 自建 };
    const 建了: Partial<建好的> = {};
    const 向导 = 向导接着建(me, 好, 建了, 清历史隐藏标记, 记重复标记, async (名, 原) => (await 新项目起点(名, { 原节点: 原 })).node, 换 ? 沿用换公司(me, 换, 好.联系人) : undefined);
    // 企业版客户状态跟着项目算（cust-status-auto-db.ts）：开关事务外读，建好项目后在同一笔事务里算
    const 状态开 = 企 && (await 客户状态自动());
    const 线组织 = 转客户 ? await 读组织() : null; // 1212A-70i：组织在事务外读好传入
    // 这笔事务只写刚建的这个客户和它名下的东西，放开范围（11-05 bug）：
    // 指定给别人时，客户一建好在我这儿就可能是只读的（市场成员建的、负责人不是我），
    // 后面写「最后跟进时间」、联系号码、客户状态会被范围拦下，整笔回滚
    const 接着 = !企 ? 登记接着建((tx, customerId) => 看全部(() => 向导(tx, customerId))) : 登记接着建((tx, customerId) => 看全部(async () => {
      // 持有上限（M-公海-18）：指派给别人，新建的线索项目算 1 个，和建在同一个事务里核（11-11），超了整笔回滚、客户项目都没建
      if (好.项目.ownerId !== me.id) await 写前核上限(tx, await 持有上限起点(tx, 规则, 好.项目.ownerId), 1, "分配", 建档超上限尾);
      for (const 号 of 要查) {
        const ids = await 全公司查号(tx, 号.类型, 号.值, 号.键, customerId);
        if (ids.length && !(await 撞的都点过否(tx, me.id, ids, 号.值))) throw new 联系人号码撞了(ids, 号.格, 号.值);
      }
      await 向导(tx, customerId);
      await 记卡记号(tx, me.id, { 记录: 建了.projectId!, 客户: customerId, 项目: 建了.projectId!, 种类: "项目", 联系人: 建了.contactId ?? undefined, ...带分配(分配, 好.项目.name, 好.企业?.业务线, 定时, 区域定线 ? 建档方向 : undefined) }); // T-1361：AI 建客户卡和建档同一事务记号
      await 项目变了(tx, [customerId]); // 1213A-B4：建档向导建的项目，客户分配方式跟项目走
      await 落市场判定(tx, 市场判.判, { projectId: 建了.projectId!, userId: me.id, at: new Date() });
      // 客户先落在我名下（下面 saveCustomer 那一格）；市场指定给销售才转过去
      if (转客户) {
        // 1212A-70i：客户一起转过去，客户的线也要和接手人同线（客户自己选的线可能和项目线不一样；判线和写入同一事务，不过整笔回滚）。
        // 客户没标线又在市场手里的，按这次项目的线判
        const 向线 = 好.企业?.业务线 === "内贸" || 好.企业?.业务线 === "外贸" ? 好.企业.业务线 : null;
        const 客跨线 = await 客户跨线问题(好.项目.ownerId, [customerId], tx, 线组织, undefined, 向线);
        if (客跨线) throw new 整批超上限(客跨线);
        await 转客户给销售(tx, customerId, me.id, 好.项目.ownerId, me.id, 分配?.名 ?? "指定分配");
      }
      // 市场指定给销售：刚建的项目停在潜客培育的进线索验证（审核 11-18，market-assign-node.ts）
      if (转客户) await 市场分配进线索验证(tx, [建了.projectId], 好.项目.ownerId, me.id);
      for (const 号 of 联号) await 记号码(tx, { 刚建的: customerId }, 建了.contactId ?? null, 号);
      await 记别的号行(tx, customerId, 建了.contactId ?? null, 别的号行, 换?.联系人.id);
      await 跟着项目重算(tx, 状态开, [customerId]);
    }));
    if (分出去) 记会分出去(接着);
    记已判负责人(接着); // 上面已按最终负责人判过接收（指定看那位、留自己看自己、过渡建不判）；客户那一步不再按自建重判
    // 联系人带着号：第一行可以空着（M-必填-01 任一联系方式；只有座机这类占不了企业号码的号也能建）。第一行的号建好也记到主要联系人（saveCustomer，E-260）
    if (号码行?.有 || 换) 记联系人带号(接着);
    记接着号们(接着, 向导号字们(input)); 记接着联系人名们(接着, [好.联系人.name]);
    let r: Awaited<ReturnType<typeof saveCustomer>>;
    try {
      // 新客户的业务线跟项目走（客户那一步没另选时；交了个空的也算没选，M-必填-13）。
      // 按客户区域定、区域又没填的（项目不记线）：客户记「暂不分配」（客户业务线必填，同导入没选线时）
      const 跟的线 = 好.企业?.业务线 ?? (区域定线 ? "暂不分配" : null);
      const 客户线 = 企 && 跟的线 && 认业务线(input.客户.企业资料?.bizLine) === null
        ? { 企业资料: { ...(input.客户.企业资料 ?? {}), bizLine: 跟的线 } }
        : {};
      // 企业版指定给别人：项目归接手人，客户不跟着改（P-转-03，三处同一条）。总管理不走 新建只给自己，这里统一落到建的人
      const 客户负责人 = 企 && 好.项目.ownerId !== me.id ? { salesOwnerId: me.id } : {};
      // 项目分配（新建客户给市场成员的那一格，11-18）只给只建客户用：带项目的分配方式在 项目.分配方式，这里不认客户上交的
      r = await saveCustomer({ ...(换 ? 去掉带走的号(input.客户, 换.号键们) : input.客户), ...客户线, ...客户负责人, 项目分配: undefined, id: undefined, updatedAt: null, base: null }, 接着, input.向导页 ? 入口建档向导 : undefined);
    } catch (e) {
      if (e instanceof 整批超上限) return { ok: false as const, error: e.话 };
      if (e instanceof 换公司变了) return { ok: false as const, error: e.message };
      if (!(e instanceof 联系人号码撞了)) throw e;
      return { ok: false as const, error: `${e.格}：${await 公海话按角色((await 撞号结论(prisma, e.ids, me.id, await 读的我(defaultClient), e.号值)).提示, me, { 类型: "手机号", 值: e.号值 ?? "" })}` };
    }
    if (!r.ok) return r;
    await recordAudit({
      user: me, action: "create", entity: "Project", entityId: 建了.projectId,
      summary: `建档：新建项目「${好.项目.name}」（负责人 ${负责人.name}${分配 ? `，分配方式「${分配.名}」` : ""}），连同主要联系人「${(换 && 换后姓名(换.联系人.name, 好.联系人.name)) || 换?.联系人.name || 好.联系人.name || "—"}」和首条跟进`,
      detail: { 项目: 好.项目.name, 负责人: 负责人.name, 金额: 好.项目.amount, 币种: 好.项目.currency, 联系人: (换 && 换后姓名(换.联系人.name, 好.联系人.name)) || (换?.联系人.name ?? 好.联系人.name), ...(换 ? { 换公司原客户: 换.原.日志名, ...(换后姓名(换.联系人.name, 好.联系人.name) ? { 联系人原名: 换.联系人.name } : {}) } : {}), ...(分配 ? { 分配方式: 分配.名 } : {}), ...(分配?.i === 3 && 输入.项目?.分配方式 === 0 ? { 原选: "指定分配（负责人是自己，按 P-转-32 记暂不分配）" } : {}), ...带出下一步(建了.projectId, 好.跟进) },
    });
    // 首条跟进记在潜客培育上：配的必填建档时就齐了的，接着往前推。
    // 客户是刚建的、名下只有这一个项目；指定给了别人时在我这儿已只读，放开范围，不然推进被拦、静默跳过
    await 看全部(() => 客户存了推项目(me, r.id, { 新建的: 建了.projectId }));
    // 客户三态：向导带了首条跟进，马上重算这位的钟（关着不查库，出错不影响建档）
    await 存沟通后重算三态(r.id);
    刷新项目(建了.projectId, r.id);
    // 指定给了别人：项目不在我名下，跳详情页会是「不存在或无权查看」（11-03 A2-1），和自动分配一样回线索列表
    // 流转线（32G）：新增按建的人所在事业部写下（自动分配那一刻再按方向写），要在 建好再分 之前
    if (企) await 新建后定线(建了.projectId, me.id);
    const 再分 = 分配 ? await 建好再分(me, 分配, 建了.projectId!, 好.项目.name, 好.企业?.业务线 ?? null, 定时, 区域定线 ? 建档方向 : undefined) : null;
    if (分配) await 记分配完(me.id);
    // 指定给了别人：告诉接手人。客户转过去了链客户详情（看得到联系方式）；客户没转就是项目分给他，链项目详情。自动分配、进公海走 建好再分 里自己的通知，这里不重复
    if (!再分 && 好.项目.ownerId !== me.id) {
      if (转客户 || !企) await 分给你通知(me, 好.项目.ownerId, [r.id], 好.项目.name);
      else await 项目分给你通知(me, 好.项目.ownerId, 建了.projectId!, 好.项目.name, r.id);
      // 市场成员当场指定给销售 = 指定分配，记进分配数（11-18，direct-assign.ts）。自动分配、定时、进公海走 建好再分（分配线索写记录），这里不重复
      if (企) await 记新建指定分配(me, 建了.projectId);
    }
    const 分了0 = 分配 ? 再分 ?? (好.项目.ownerId !== me.id ? { 提示: `已指派给 ${负责人.name}`, 转走: true } : null) : null;
    // 市场判定判不合格选终止：建好后走现有终止进程（线索流失、原因必填）；没成功把话带回去，项目和判定已记
    const 终止话 = await 市场判定终止(me, 市场判.判, 建了.projectId);
    const 分了 = 终止话 || (市场判.判?.结论 === 判不合格 && 市场判.判.去向 === "终止") ? { ...分了0, 提示: 合成建档提示(市场判.判, 终止话, 分了0?.提示) } : 分了0;
    // contactId：名片原图存到这位联系人的附件上（企业版才有联系人附件；开关关着返回和原来逐字段一样）
    // 首条沟通的截图 / 附件（11-18）：建好这一刻签票给录入人，浏览器凭票接着传（建好就分走了也传得上）
    const 附件票 = 有规矩("项目") && 输入.要传附件 === true && 建了.followUpId ? { followUpId: 建了.followUpId, 票: await 签首条附件票(me.id, 建了.followUpId) } : null;
    // 去：整页建档建好了去哪——项目页会跳去客户页的直接给那个地址（跳转优化 PR-A：不经过 /projects/<id> 的重定向那段空白）；不跳的不带
    const 去 = 有规矩("项目") && !分了?.转走 ? (await 项目链接们(me, [建了.projectId!])).get(建了.projectId!) : undefined;
    // 建档成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：自建的链按首条有效 30 / 60 / 90，钟点服务端算好（跨 22:00 / 周末 / 节假日写顺延后的）；指定给别人 / 自动分配走了的不写
    const 起话 = 企 && !分了?.转走 ? await 起链话([建了.projectId!]) : null;
    return { ok: true as const, customerId: r.id, projectId: 建了.projectId!, ...(有规矩("项目") ? { contactId: 建了.contactId ?? null } : {}), ...(分了 ?? {}), ...(起话 ? { 提示: [分了?.提示, 起话].filter(Boolean).join("；") } : {}), ...(附件票 ? { 附件票 } : {}), ...(去 && !去.startsWith("/projects/") ? { 去 } : {}), ...(await 首条未计入(建了.followUpId, 规整附件摘要(输入.附件摘要))) };
  } catch (e) { return 不在了(e); }
}

/**
 * 新建弹窗没开「项目」开关（P-界面-36，11-15）：客户、主要联系人、首条沟通一笔建好，哪一样写失败整笔不留。
 * 权限和建档同一套：项目模式开关、新建挡由 建档向导 先拦；客户负责人（企业版普通销售只能建给自己）、客户查重、
 * 客户业务线必填都由 saveCustomer 管；号码按类型验格式、全公司查重同建档。不走分配方式、不建项目
 */
export async function 建档只建客户(输入: 只建客户输入) {
  try {
    const me = await requireUser();
    const 挡 = await 建档前挡(me, 输入);
    if (挡) return 挡;
    // E-850：只建客户也算「新建」，同号码 30 天内第二次新建同样拦下转审批
    const 二次 = await 二次新建挡(me, 输入 as 建档向导输入);
    if (二次) return 二次;
    return await 只建客户写(me, 输入);
  } catch (e) { return 不在了(e); }
}

/** 建档、只建客户共用的门：项目模式开关（关着一行不写）、交上来的形状、没设业务角色 / 只读管理员不能新建（11-03 D3-7 ④） */
async function 建档前挡(me: Awaited<ReturnType<typeof requireUser>>, 输入: unknown) {
  if (!(await 开着())) return 没开;
  const 客户 = 输入 && typeof 输入 === "object" ? (输入 as { 客户?: unknown }).客户 : null;
  if (!客户 || typeof 客户 !== "object") return { ok: false as const, error: "建档信息不完整，请从头再走一遍" };
  // 页面上「新建」「新线索」不摆，这里再拦
  const 企 = 有规矩("项目");
  const 新建挡 = 企 ? 不能新建项目话(me, await 权限组织()) : null;
  if (新建挡) return { ok: false as const, error: 新建挡 };
  // E-1033：页面上新建客户名称必填，建档向导 / 只建客户一律在最前面挡（后面各步不留半截；saveCustomer 落库也拦）
  if (企 && !hasVisibleText(String((客户 as { name?: unknown }).name ?? ""))) return { ok: false as const, error: 新建客户名必填话 };
  // T-0724：名称三档也在最前面判（下面号码查重会写撞号台账、写协同），saveCustomer 落库再判一次
  const 名 = 客户 as { name?: unknown; 确认单位名?: unknown };
  return 企 ? 核客户名(String(名.name ?? ""), [(输入 as { 联系人?: { name?: string | null } | null }).联系人?.name], 名.确认单位名) : null;
}

/*
  联系方式几行（联系人.号码们，企业版 11-17）：首页 AI 新线索卡交的、建档向导第一行号码下面多加的，都按联系人表单同一套验
  （号码类型字典 V-号码类型 八种、格式、占位号，最多 每人最多号码 个）。手机 / 邮箱 / 微信 / 阿里国际站ID 并进 联号，和第一行、
  联系人那几格一样全公司查重、记子表（同类同号只记一次）；座机、WhatsApp 这些别的类型只验格式，返回给调用方事务里记到主要联系人名下。
  有 = 交了至少一个号（联系人带号，客户本身可以没有电话）
*/
async function 并号码行(行们: 向导联系人["号码们"], 联号: 联系人的号[], 第一步: 验好的号 | null): Promise<{ 别的: 验好的行[]; 有: boolean } | { error: string }> {
  if (!行们?.length) return { 别的: [], 有: false };
  const 验 = await 验联系人号码们(行们);
  if (!验.ok) return { error: 验.error };
  for (const 行 of 验.行们) {
    const 类型 = 库类型到号码类型[行.kind];
    if (!类型 || 联号.some((h) => h.类型 === 类型 && h.键 === 行.numberKey)) continue;
    const 同第一步 = !!第一步 && 第一步.类型 === 类型 && 第一步.键 === 行.numberKey;
    联号.push({ 类型, 值: 行.value, 键: 行.numberKey, 格: `联系人${号码类型叫法(类型)}`, 同第一步 });
  }
  const 别的 = 验.行们.filter((行) => !库类型到号码类型[行.kind]);
  // 连联系人那几格（向导第一行带进联系人电话）一共最多 每人最多号码 个，同联系人表单。
  // 第一行的号也记在主要联系人身上（E-260），没带进联系人那几格的（改过联系人电话、选的旺旺）多算一个
  const 第一行另算 = 第一步 && !联号.some((h) => h.同第一步) ? 1 : 0;
  if (联号.length + 别的.length + 第一行另算 > 每人最多号码) return { error: `一位联系人最多记 ${每人最多号码} 个号码` };
  return { 别的, 有: 验.行们.length > 0 };
}
async function 只建客户写(me: Awaited<ReturnType<typeof requireUser>>, 输入: 只建客户输入) {
  const 企 = 有规矩("项目");
  let 客户 = 输入.客户;
  if (企) {
    const 客源 = await 落到渠道(客户.channelId ? String(客户.channelId) : null, me);
    if (!客源.ok) return { ok: false as const, error: 客源.error };
    if (是主渠道入口(客户.channelId)) 客户 = { ...客户, channelId: 客源.id };
    if (是占位值(String(客户.name ?? ""))) return { ok: false as const, error: 占位名提示("客户名称") };
    const 触点 = 认渠道触点(客户.touchpoint);
    if (触点 === undefined) return { ok: false as const, error: `渠道触点只能是 ${渠道触点们.join(" / ")}` };
    const 来源还差 = 新建来源还差(客户.channelId, 触点);
    if (来源还差) return { ok: false as const, error: 来源还差 };
    const 渠道不行 = 客户.channelId ? await 新数据渠道不行(String(客户.channelId)) : null;
    if (渠道不行) return { ok: false as const, error: 渠道不行 === "停用" ? "这个渠道不存在或已停用，换一个" : 渠道不行 };
  }
  // 1212A-70（E-1246-回）：只建客户也不能建别线的客户（客户业务线 = 这一页选的）
  { const 别线 = await 新建别线问题(me.id, 客户.企业资料?.bizLine, "客户", { 分出去: 会分出去({ 分配方式: 客户.项目分配?.分配方式, 负责人: 客户.salesOwnerId, 我: me.id }) }); if (别线) return { ok: false as const, error: 别线 }; }
  // 绕过口：开关开着的市场成员（项目模式下）没选项目分配方式就交上来 = 没判，直接拒（同 saveCustomer 新建口）
  if (企 && (await 开着()) && !(客户.项目分配 && typeof 客户.项目分配 === "object")) {
    const 要判 = await 市场判定闸(me, undefined, { 分配方式: -1, 下一步已填: false });
    if (!要判.ok) return { ok: false as const, error: "请先选项目分配方式（指定分配 / 自动分配 / 暂不分配 / 终止）" };
  }
  const 认 = 输入.跟进 ? await 认跟进方式(输入.跟进) : 输入.跟进;
  if (认 && "error" in 认) return { ok: false as const, error: 认.error };
  const 好 = 规整只建客户({ 联系人: 输入.联系人, 跟进: 认 ?? undefined }, new Date(), 企);
  if ("error" in 好) return { ok: false as const, error: 好.error };

  const 换 = 输入.换公司 ? await 核换公司(me, 输入.换公司.原客户id, { 企业号码: 客户.企业号码, phone: 输入.联系人?.phone }, 输入) : null;
  if (换 && !换.ok) return { ok: false as const, error: 换.error };
  const 带走 = (键: string) => !!换?.号键们.has(键); // 带过去的号本来就在老客户名下：下面的查重都跳过
  // 号码：第一步那个号、联系人的号按类型验格式、全公司查重（同建档）；撞到有人在跟的走同号再次录入，不建
  const 第一步 = 企 && 客户.企业号码 ? 验号码(客户.企业号码.类型, 客户.企业号码.值) : null;
  const 联号 = 企 ? 验联系人号码(好.联系人, 第一步?.ok ? 第一步 : null) : [];
  if ("error" in 联号) return { ok: false as const, error: 联号.error };
  const 号码行 = 企 ? await 并号码行(输入.联系人?.号码们, 联号, 第一步?.ok ? 第一步 : null) : null;
  if (号码行 && "error" in 号码行) return { ok: false as const, error: 号码行.error };
  const 别的号行 = 号码行?.别的 ?? [];
  const 别撞 = await 别的号撞了(别的号行.filter((行) => !带走(行.numberKey)), me.id);
  if (别撞) return { ok: false as const, error: 别撞 };
  const 同号录入 = { 入口: "手工建档", 渠道id: 客户.channelId, 内容: 好.跟进.content };
  if (第一步?.ok && !带走(第一步.键)) {
    const 结论 = await 企业号码查重(prisma, 第一步, me.id, await 读的我(defaultClient));
    const 协同 = 结论.状态 !== "首次录入" ? await 同号再次录入(me, 第一步, 同号录入) : null;
    if (协同?.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
  }
  const 要查 = 联号.filter((号) => !号.同第一步 && !带走(号.键));
  for (const 号 of 要查) {
    const 结论 = await 企业号码查重(prisma, 号, me.id, await 读的我(defaultClient));
    if (结论.状态 !== "首次录入" && !(await 撞的都点过否(prisma, me.id, await 全公司查号(prisma, 号.类型, 号.值, 号.键), 号.值))) {
      const 协同 = await 同号再次录入(me, 号, 同号录入);
      if (协同.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
      return { ok: false as const, error: `${号.格}：${结论.提示}` };
    }
  }

  const 缺号 = await 挡缺手机号({ 沟通: 好.跟进, 记录人: me.id, 新项目: { bizLine: 认业务线(客户.企业资料?.bizLine), ownerId: String(客户.salesOwnerId || me.id) }, 新号们: 向导新号们({ 客户, 联系人: 输入.联系人! }) }); if (缺号) return 缺号; const 自建 = 客户.项目分配 ? null : await 自建不接收问题(me.id, String(客户.salesOwnerId || me.id)); if (自建) return { ok: false as const, error: 自建 };
  const 建了: Partial<建好的客户> = {};
  const 建 = 只建客户接着建(me, 好, 建了, 清历史隐藏标记, 补潜客培育, 记重复标记, 换 ? 沿用换公司(me, 换, 好.联系人) : undefined);
  // 只写刚建的这个客户和它名下的东西，放开范围（同建档：负责人不是我时客户一建好在我这儿可能是只读的）
  const 接着 = 登记接着建((tx, customerId) => 看全部(async () => {
    for (const 号 of 要查) {
      const ids = await 全公司查号(tx, 号.类型, 号.值, 号.键, customerId);
      if (ids.length && !(await 撞的都点过否(tx, me.id, ids, 号.值))) throw new 联系人号码撞了(ids, 号.格, 号.值);
    }
    await 建(tx, customerId);
    for (const 号 of 联号) await 记号码(tx, { 刚建的: customerId }, 建了.contactId ?? null, 号);
    await 记别的号行(tx, customerId, 建了.contactId ?? null, 别的号行, 换?.联系人.id);
  }));
  if (号码行?.有 || 换) 记联系人带号(接着);
  记接着号们(接着, 向导号字们({ 客户, 联系人: 输入.联系人 })); 记接着联系人名们(接着, [好.联系人.name]);
  let r: Awaited<ReturnType<typeof saveCustomer>>;
  try {
    // 项目分配里的 下一步已填 只认服务端按首条沟通的下一步算的（E-951 市场判定要看），浏览器交的盖掉
    const 项分配 = 客户.项目分配 && typeof 客户.项目分配 === "object" ? { ...客户.项目分配, 下一步已填: !!好.跟进.nextStepText } : 客户.项目分配;
    r = await saveCustomer({ ...(换 ? 去掉带走的号(客户, 换.号键们) : 客户), ...(项分配 !== undefined ? { 项目分配: 项分配 } : {}), id: undefined, updatedAt: null, base: null }, 接着, 入口建档向导);
  } catch (e) {
    if (e instanceof 换公司变了) return { ok: false as const, error: e.message };
    if (!(e instanceof 联系人号码撞了)) throw e;
    return { ok: false as const, error: `${e.格}：${await 公海话按角色((await 撞号结论(prisma, e.ids, me.id, await 读的我(defaultClient), e.号值)).提示, me, { 类型: "手机号", 值: e.号值 ?? "" })}` };
  }
  if (!r.ok) return r;
  await recordAudit({
    user: me, action: "create", entity: "Customer", entityId: r.id,
    summary: `新建客户${String(客户.name ?? "").trim() ? `「${String(客户.name ?? "").trim()}」` : "（没填名称）"}，连同主要联系人「${(换 && 换后姓名(换.联系人.name, 好.联系人.name)) || 换?.联系人.name || 好.联系人.name || "—"}」和首条沟通（${建了.projectId ? "挂在潜客培育项目上" : "没建项目"}）`,
    detail: { 联系人: (换 && 换后姓名(换.联系人.name, 好.联系人.name)) || (换?.联系人.name ?? 好.联系人.name), ...(换 ? { 换公司原客户: 换.原.日志名, ...(换后姓名(换.联系人.name, 好.联系人.name) ? { 联系人原名: 换.联系人.name } : {}) } : {}), 下一步时间: 好.跟进.nextStepAt ? calendarDay(好.跟进.nextStepAt) : null, ...带出下一步(建了.projectId, 好.跟进) },
  });
  await 存沟通后重算三态(r.id);
  // 流转线（32G）：只建客户带的潜客培育项目，新增按建的人所在事业部
  if (企) await 新建后定线(建了.projectId, me.id);
  // 市场成员新建客户时直接选了销售当负责人 = 指定分配（11-18，direct-assign.ts）：记在刚建的潜客培育项目上；负责人是自己的不记
  if (企) await 记新建指定分配(me, 建了.projectId);
  刷新项目(建了.projectId ?? undefined, r.id);
  revalidatePath("/customers");
  // 首条沟通的截图 / 附件：挂在潜客培育项目上的这条首条沟通，同建档签票给录入人（凭票认首条沟通 要它挂着项目）
  const 附件票 = 企 && 输入.要传附件 === true && 建了.followUpId && 建了.projectId ? { followUpId: 建了.followUpId, 票: await 签首条附件票(me.id, 建了.followUpId) } : null;
  // 市场成员选了项目分配方式（11-18）：自动分配分给谁 / 已指派给谁 / 暂不分配那句；转走 = 客户已不在我名下，弹窗不跳客户页
  // 建档成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：只建客户补的潜客培育项目也起首条 30 / 60 / 90 链；转走（客户已不在我名下）不写
  // 判不合格选终止成功的线索已流失，不再催「有效沟通」（saveCustomer 回 终止了）
  const 起话 = 企 && !r.转走 && !("终止了" in r && r.终止了) && 建了.projectId ? await 起链话([建了.projectId]) : null;
  const 提示 = [r.提示, 起话].filter(Boolean).join("；");
  const 去向 = { ...(提示 ? { 提示 } : {}), ...(r.转走 ? { 转走: true } : {}) };
  return { ok: true as const, customerId: r.id, projectId: null, ...(企 ? { contactId: 建了.contactId ?? null } : {}), ...去向, ...(附件票 ? { 附件票 } : {}), ...(await 首条未计入(建了.followUpId, 规整附件摘要(输入.附件摘要))) };
}
