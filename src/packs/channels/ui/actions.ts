"use server";

import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 入口名字把关 } from "@/lib/enterprise/name-restore-gate";
import { hasVisibleText } from "@/lib/form-validation";

import { 版本冲突, 版本条件 } from "@/lib/edit-version";
import { revalidatePath } from "next/cache";
import { 包库, 包库带原始 } from "@/lib/pack-db";
import { 读客户, 读人员, 读项目 } from "@/lib/pack-read";
import { 查完再写 } from "@/lib/check-then-write";
import { 认回打码号, 录入电话 } from "@/lib/phone";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 唯一负责人, 负责人候选 } from "@/lib/owners";
import { getBusiness } from "@/lib/business";
import { 不在了 } from "@/lib/not-there";
import { 有规矩 } from "@/lib/house-rules";
import { 投入起算条件读 } from "@/lib/enterprise/stats-start";
import { 选的原因 } from "@/lib/enterprise/dict";
import { 读组织 } from "@/lib/enterprise/org";
import { 拼全称, 全称上限, 能录投入, 不能录投入, 能管渠道, 不能管渠道 } from "@/packs/channels/lib/channel-stats";
import { 看全部 } from "@/lib/team-scope";
import { 找或建主渠道, 建渠道挂主 } from "@/lib/enterprise/channel-main";
import { 查余额提醒 } from "@/packs/channels/lib/balance-notice";
import { 读漏斗名单, type 漏斗名单参数, type 漏斗名单行 } from "@/packs/channels/lib/channel-funnel-list";
import { 换人 } from "@/packs/channels/lib/tenure-db";
import { 主渠道名上限, 写策略, 读策略, 子渠道名, 拆主子 } from "@/lib/enterprise/channel-main-core";
import { parseDateInput } from "@/lib/date-input";
import { 规整币种, 是币种 } from "@/lib/currency";
import { 包没装 } from "@/lib/packs-off";

const prisma = 包库("渠道");
const 事务库 = 包库带原始("渠道"); // 改负责人要和历任在同一个事务里写

/**
 * 成功时回传渠道 id（新建是新 id，编辑是原 id）。
 * 「新建学员」里就地建渠道后要立刻把它选中，没有 id 就选不上。
 */
/**
 * 企业版里谁能新建、编辑、停用、删除渠道（10-30 B1、11-19）：只有系统管理员、市场管理（channel-stats.ts 的 能管渠道）。
 * 界面上别人看不到按钮，这里再挡直调；排在校验前面，没权限的人先听到这一句。团队版照旧不挡
 */
async function 挡管(me: { id: string; role: string }): Promise<string | null> {
  if (!有规矩("渠道")) return null;
  return 能管渠道(await 读组织(), me) ? null : 不能管渠道;
}

export async function saveChannel(input: {
  id?: string;
  name: string;
  phone: string | null;
  remark: string | null;
  /** 一个人的工作区里界面上不问这一项，留空由服务端填成那唯一的人 */
  channelOwnerId?: string | null;
  /** 打开编辑框那一刻的 updatedAt。给了就当闸门：期间有人改过不盖掉（排查 D3） */
  版本?: string | null;
  /**
   * 企业版渠道表单（2026-10-29）交这几样：渠道属性、主渠道（platform，存主渠道名）必填，子渠道（source）选填，
   * name（渠道全称）一律拼成「主渠道|子渠道」，子渠道空着全称就是主渠道名；交来的 name 不看（P16：全称不让手填，界面上只给预览）。
   * 主渠道按名字找（channel-main.ts），没有就建一个；主渠道不设子渠道的，子渠道必须留空（11-08 渠道两层）。
   * 不交 attr（客户表单里就地建渠道、首页 AI 改渠道、老测试）照原来只要 name，属性这几列不动；企业版新建时主渠道当场按名字挂好
   * （建渠道挂主：全称「|」前那段，没有就建同名主渠道），不再等渠道页打开时补（11-17 复盘第 7 类：读页面不写库）
   */
  attr?: string | null;
  platform?: string | null;
  source?: string | null;
  /** 运营策略（字典 channelStrategy，多选）；不交 = 不动 */
  strategies?: string[] | null;
  /** YYYY-MM-DD，空 = 没有结束日期 */
  endDate?: string | null;
  active?: boolean;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  const 挡 = await 挡管(me);
  if (挡) return { ok: false, error: 挡 };
  for (const k of ["name", "platform", "source"] as const) { // 打过码的名字换回原号，认不出拒（T-1099）：建主渠道之前
    if (typeof input[k] !== "string") continue;
    const 关 = await 入口名字把关("Channel", input.id, { name: input[k] });
    if (!关.ok) return 关;
    input = { ...input, [k]: 关.data.name };
  }
  const 企业表单 = input.attr !== undefined;
  let 企业列: { attr: string | null; platform: string; endDate: Date | null; mainId: string; strategies?: string | null } | null = null;
  /** 挂的主渠道自己的负责人（迁移 118）：新建子渠道没单独填负责人时沿用 */
  let 主负责人: string | null = null;
  if (企业表单) {
    const 原 = input.id ? await prisma.channel.findUnique({ where: { id: input.id }, select: { attr: true, name: true, mainId: true, strategies: true } }) : null;
    const 主名 = (input.platform ?? "").trim();
    const 有主 = 主名 ? await prisma.entChannelMain.findUnique({ where: { name: 主名 }, select: { id: true, allowSub: true, active: true, ownerId: true, attr: true } }) : null;
    // 子渠道没单独填属性：沿用主渠道的（迁移 118，P-渠道-11）；主渠道也没填才报
    const 属性 = (input.attr ?? "").trim() || (有主?.attr ?? "").trim();
    // 编辑时交空只会是「沿用着没动过」：主渠道刚被人改名或清了属性，叫人重开（T-1595）
    if (!属性) return { ok: false, error: 原 && !原.attr && 主名 ? 版本冲突 : "请选择渠道属性" };
    // 编辑老渠道时属性没动：那一项后来停用了也照旧收
    let attr: string | null = 属性;
    if (属性 !== 原?.attr) {
      const 查 = await 选的原因("channelAttr", 属性);
      if (!查.ok) return 查;
      attr = 查.值 ?? (有规矩("渠道") ? null : 属性);
    }
    // 编辑时原来没自己填、表单里是沿用主渠道带出来的：仍空着跟主渠道走，不因为改了别的格写死（T-1595）
    if (原 && !原.attr && 属性 === 有主?.attr) attr = null;
    if (!主名) return { ok: false, error: "请选择主渠道" };
    // 子渠道和主渠道写成一样的，当没写（全称就是主渠道名）
    const 子 = (input.source ?? "").trim() === 主名 ? "" : (input.source ?? "").trim();
    const 结束 = input.endDate ? parseDateInput(input.endDate) : null;
    if (input.endDate && !结束) return { ok: false, error: "结束日期不对，请重新选" };
    input = { ...input, name: 拼全称(主名, 子) };
    if (input.name.length > 全称上限) return { ok: false, error: `主渠道加子渠道拼成的全称最多 ${全称上限} 个字，请缩短` };
    const 主没动 = Boolean(原 && 有主 && 原.mainId === 有主.id);
    // 字数、「|」只挡新挂的主渠道：老数据里超长、带竖线的主渠道名照收，编辑这些老渠道别的格子不被卡住
    if (主名.length > 主渠道名上限 && !主没动) return { ok: false, error: `主渠道名最多 ${主渠道名上限} 个字` };
    // 主渠道名里带「|」会和全称的分隔撞（拆不回来）；老数据里已经这样挂着的照收
    if (/[|｜]/.test(主名) && !主没动) return { ok: false, error: "主渠道名里不能有「|」" };
    // 停用的主渠道不再挂新渠道；编辑老渠道、主渠道没换的照收
    if (有主 && !有主.active && !主没动) return { ok: false, error: `主渠道「${主名}」已停用，请换一个` };
    // 不设子渠道的主渠道：子渠道必须留空；老渠道子渠道没改的照收
    if (有主 && !有主.allowSub && 子 && !(主没动 && 原 && 子渠道名(原.name, 主名) === 子)) {
      return { ok: false, error: `主渠道「${主名}」不设子渠道，子渠道请留空` };
    }
    let strategies: string | null | undefined;
    if (input.strategies !== undefined) {
      const 原策略 = new Set(读策略(原?.strategies));
      const 们: string[] = [];
      for (const x of input.strategies ?? []) {
        const v = typeof x === "string" ? x.trim() : "";
        if (!v) continue;
        // 老渠道上已有的策略后来停用了也照旧收，新选的要在字典里
        if (!原策略.has(v)) {
          const 查 = await 选的原因("channelStrategy", v);
          if (!查.ok) return 查;
        }
        们.push(v);
      }
      strategies = 写策略(们);
    }
    企业列 = { attr, platform: 主名, endDate: 结束, mainId: 有主?.id ?? "", ...(strategies !== undefined ? { strategies } : {}) };
    主负责人 = 有主?.ownerId ?? null;
  }
  // 名字只有空格不收（第二轮 r2-data：原来存出一条没有名字的）
  if (!hasVisibleText(input.name)) return { ok: false, error: "请填写渠道名称" };
  // 企业版里不走渠道表单新建的（客户表单就地建）：名字按「主|子」拆开，主渠道停用、不设子渠道的照样挡（11-08 渠道两层）
  const 就地建 = 有规矩("渠道") && !企业表单 && !input.id;
  if (就地建) {
    const { 主, 子 } = 拆主子(input.name.trim());
    const 有主 = 主 ? await prisma.entChannelMain.findUnique({ where: { name: 主 }, select: { active: true, allowSub: true, ownerId: true } }) : null;
    if (有主 && !有主.active) return { ok: false, error: `主渠道「${主}」已停用，请换一个` };
    if (有主 && !有主.allowSub && 子) return { ok: false, error: `主渠道「${主}」不设子渠道，渠道名请只写「${主}」` };
    主负责人 = 有主?.ownerId ?? null;
  }
  const b = await getBusiness();
  const name = input.name.trim();
  // 没交负责人：新建的先沿用主渠道的负责人（P-渠道-10），再退到「只有一个人」；编辑的不拿主渠道的去换，原负责人照留
  const 原负责人 = input.id && !input.channelOwnerId ? (await prisma.channel.findUnique({ where: { id: input.id }, select: { channelOwnerId: true } }))?.channelOwnerId : null;
  // 主渠道负责人已经停用 / 不能当负责人了的不沿用：不把新渠道挂到离职的人头上
  const 沿用 = !input.id && !input.channelOwnerId && 主负责人 && (await 负责人候选()).some((u) => u.id === 主负责人) ? 主负责人 : null;
  const channelOwnerId = input.channelOwnerId || 原负责人 || 沿用 || (await 唯一负责人());
  if (!channelOwnerId) return { ok: false, error: "请选择渠道负责人" };

  const dup = await prisma.channel.findFirst({
    where: { name, ...(input.id ? { id: { not: input.id } } : {}) },
    select: { id: true },
  });
  if (dup) return { ok: false, error: `渠道「${name}」已存在` };

  // 共享试用区的渠道页给的是打码号码：交回来的正是原号打码的样子就认回原号，别的带 * 的不收（2026-10-02 排查 A6）
  const 原号 = input.id ? (await prisma.channel.findUnique({ where: { id: input.id }, select: { phone: true } }))?.phone : null;
  const 号 = 认回打码号(input.phone?.trim() || null, 原号);
  if (号 && 号.includes("*")) return { ok: false as const, error: "电话里不能有 *" };
  /*
    未改的历史号码与准确打码返回保持原文；只规范新填写/更改的号码。
    号码以外的字不再截掉、原文悄悄塞进备注（11-17 复盘第 4 类）：整格拦下，说清为什么（录入电话）
  */
  const 电话 = 号 === 原号 ? { ok: true as const, phone: 号 ?? "" } : 录入电话(号, { 必填: false });
  if (!电话.ok) return { ok: false as const, error: 电话.error };
  // 主渠道还没有的，到这儿（名字、电话都查过了）才建，免得校验没过留下一个空主渠道
  if (企业列 && !企业列.mainId) 企业列.mainId = (await 找或建主渠道(企业列.platform)).id;
  // 就地建的也在这儿当场挂好主渠道（同名主渠道没有就建），不留 mainId 空的渠道等别处补
  const 就地挂 = 就地建 ? await 建渠道挂主(name, null) : null;
  const remark = input.remark?.trim() || "";
  const data = {
    name,
    phone: 电话.phone || null,
    remark: remark || null,
    channelOwnerId,
    ...(企业列 ?? {}),
    ...(就地挂 ?? {}),
    ...(typeof input.active === "boolean" ? { active: input.active } : {}),
  };

  let 新建id: string | undefined;

  if (input.id) {
    const 改前 = await prisma.channel.findUnique({ where: { id: input.id }, select: { channelOwnerId: true } });
    if (!改前) return { ok: false, error: "这个渠道已经不在了（可能已删除）" };
    const 写了 = await 事务库.$transaction(async (tx) => {
      // 事务里再读一次原负责人：没变的不记历任
      const 前 = await tx.channel.findUnique({ where: { id: input.id }, select: { channelOwnerId: true } });
      const r = await tx.channel.updateMany({ where: { id: input.id, ...版本条件(input.版本) }, data });
      if (r.count && 前 && 前.channelOwnerId !== channelOwnerId) await 换人(tx, input.id!, channelOwnerId, me.id, new Date());
      return r;
    });
    if (写了.count === 0) return { ok: false, error: 版本冲突 };
    /**
     * 改渠道负责人**不再**连带改写已有学员。
     *
     * 原来这里有一条 updateMany 把该渠道名下所有学员的 channelOwnerId 一起换掉——
     * 张沁做了一年的渠道换李蔚然接手，改一下负责人，张沁过去一年的业绩就全划走了，
     * 而且是静默的。这和 attribution.ts 的「归属固化」（改上游不追溯改写下游）
     * 是同一条原则：没动那个学员的数据，他的归属就不该变。
     * 新负责人只对**之后新增**的学员生效；个别登记错的学员，到他档案里单独改。
     */
    const 换了负责人 = Boolean(改前 && 改前.channelOwnerId !== channelOwnerId);
    // 审计里记的是渠道下的全部客户，不按「按组织看客户」只数自己看得见的
    const 已有 = 换了负责人 ? await 看全部(() => 读客户("渠道").customer.count({ where: { channelId: input.id } })) : 0;
    await recordAudit({
      user: me, action: "update", entity: "Channel", entityId: input.id,
      summary: `修改渠道「${name}」` +
        (换了负责人 ? `，渠道负责人变更，仅影响之后新增的${b.customer}；已有 ${已有} 名保持原归属` : ""),
      detail: { name, 原负责人: 改前?.channelOwnerId, 新负责人: channelOwnerId, 已有学员不受影响: 已有 },
    });
  } else {
    const c = await 事务库.$transaction(async (tx) => {
      const 建 = await tx.channel.create({ data: { ...data, createdById: me.id } });
      await 换人(tx, 建.id, channelOwnerId, me.id, new Date());
      return 建;
    });
    新建id = c.id;
    await recordAudit({
      user: me, action: "create", entity: "Channel", entityId: c.id,
      summary: `新建渠道「${name}」`,
    });
  }

  revalidatePath("/channels");
  revalidatePath("/customers");
  return { ok: true, id: 新建id ?? input.id! };
}

export async function toggleChannel(id: string, active: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  const 挡 = await 挡管(me);
  if (挡) return { ok: false, error: 挡 };
  /*
    另一个窗口已经删了这个渠道：原来 update 直接抛 P2025，界面上点了没反应（2026-10-04 第 2 期 2a，r2-data 那条【下一版】）。
    说一句「已经不在了」
  */
  // 主渠道停用时不让单开子渠道（P-渠道-13）：开了也选不到，列表上照样是「已停用」，等于点了没反应
  if (active) {
    const 主 = (await prisma.channel.findUnique({ where: { id }, select: { main: { select: { name: true, active: true } } } }))?.main;
    if (主 && !主.active) return { ok: false, error: `主渠道「${主.name}」已停用，先到「主渠道」里启用` };
  }
  let c: { name: string };
  try {
    c = await prisma.channel.update({ where: { id }, data: { active } });
  } catch (e) {
    return 不在了(e);
  }
  await recordAudit({
    user: me, action: "update", entity: "Channel", entityId: id,
    summary: `${active ? "启用" : "停用"}渠道「${c.name}」`,
  });
  revalidatePath("/channels");
  return { ok: true };
}

export async function deleteChannel(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  const 挡 = await 挡管(me);
  if (挡) return { ok: false, error: 挡 };
  const b = await getBusiness();
  // 已带来学员的渠道不能删，否则推荐链会断、归属数据变成孤儿。
  // attributionChannelId 也要算进来：归属落在该渠道上的学员同样会被置空。
  // 要数全部客户：开了「按组织看客户」只数自己看得见的，别人名下有客户也会被当成空渠道删掉
  const used = await 看全部(() => 读客户("渠道").customer.count({
    where: { OR: [{ channelId: id }, { attributionChannelId: id }] },
  }));
  if (used > 0) {
    return { ok: false, error: `该渠道名下已有 ${used} 名${b.customer}，不能删除。如需停用请点「停用」` };
  }
  // 录过投入的也不删：投入跟着渠道级联删掉，钱的记录就没了
  const 投入 = await prisma.entChannelInvest.count({ where: { channelId: id } });
  if (投入 > 0) return { ok: false, error: `该渠道已录了 ${投入} 笔投入，不能删除。如需停用请点「停用」` };
  // 项目来源挂在这个渠道上的也不删（11-03 A1-1）：项目来源可以和客户来源不同，外键 SetNull 会把项目来源悄悄清空、渠道统计少算。
  // 和数客户一样数全部项目，不按看得见的范围
  const 项目 = await 看全部(() => 读项目("渠道").project.count({ where: { channelId: id } }));
  if (项目 > 0) return { ok: false, error: `该渠道是 ${项目} 个项目的项目来源，不能删除。如需停用请点「停用」` };
  // 回收站里的客户、项目 30 天内还能恢复、合并还能撤回：渠道先没了，回来就丢了来源（T-1607）
  const [回收客, 回收项] = await 看全部(() => 看已删(() => Promise.all([
    读客户("渠道").customer.count({ where: { deletedAt: { not: null }, OR: [{ channelId: id }, { attributionChannelId: id }] } }),
    读项目("渠道").project.count({ where: { deletedAt: { not: null }, channelId: id } }),
  ])));
  if (回收客 + 回收项 > 0) {
    const 有 = [回收客 ? `${回收客} 名${b.customer}` : "", 回收项 ? `${回收项} 个项目` : ""].filter(Boolean).join("、");
    return { ok: false, error: `回收站里还有 ${有}用着这个渠道，恢复后会丢来源，不能删除。如需停用请点「停用」` };
  }
  const 待删 = await prisma.channel.findUnique({ where: { id }, select: { name: true } });
  // 另一个窗口已经删了：说一句，不抛（2026-10-04 第 2 期 2a）。查完到删之间又被删的那一下也接住
  if (!待删) return { ok: false, error: "这个渠道已经不在了（可能在别处删了），刷新看看" };
  try {
    await prisma.channel.delete({ where: { id } });
  } catch (e) {
    return 不在了(e);
  }
  await recordAudit({
    user: me, action: "delete", entity: "Channel", entityId: id,
    summary: `删除渠道「${待删.name}」`,
  });
  revalidatePath("/channels");
  return { ok: true };
}

/* ───────────── 企业版主渠道（2026-11-08 渠道两层） ───────────── */

/**
 * 新建 / 编辑主渠道。谁能做同渠道（能管渠道）。
 * 改名：下面每个子渠道的 platform 和全称一起改（一个事务），改完的全称和别的渠道撞了就不改、说是哪个。
 * 关掉「可设子渠道」：下面已有子渠道名的照旧留着（不硬拆），只是之后新建、改子渠道名时挡
 */
export async function saveMainChannel(input: {
  id?: string;
  /** 改已有的：只交动过的那几格，没交的留库里现在的——拨开关不把别人刚改的名字退回去（T-1595）。新建必须交名字 */
  name?: string;
  allowSub?: boolean;
  selfDev?: boolean;
  category?: string | null;
  active?: boolean;
  /**
   * 主渠道负责人、渠道属性（获客方式）（迁移 118，P-渠道-10 / P-渠道-11）：不交 = 不动（行上拨开关不带这两样），null / 空 = 清空。
   * 新换的负责人要在负责人候选里、属性要在字典 channelAttr 里；原值没动的照收（人后来停用、属性后来停用，改名不被卡住）。
   * 只改主渠道这一行：下面的子渠道、已有客户 / 项目身上的渠道负责人都不动
   */
  ownerId?: string | null;
  attr?: string | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  const 挡 = await 挡管(me);
  if (挡) return { ok: false, error: 挡 };
  if (!有规矩("渠道")) return { ok: false, error: "主渠道只在企业版里用" };
  const 不改名 = !!input.id && input.name === undefined;
  let name = (input.name ?? "").trim();
  if (!name && !不改名) return { ok: false, error: "请填写主渠道名" };
  // 打过码的名字原样交回来先换回原号（T-1200）：不换就当成改名，子渠道的 platform 会写进星号
  if (!不改名) {
    const 关 = await 入口名字把关("EntChannelMain", input.id, { name });
    if (!关.ok) return 关;
    name = 关.data.name;
  }
  const 原 = input.id ? await prisma.entChannelMain.findUnique({ where: { id: input.id }, select: { name: true, ownerId: true, attr: true } }) : null;
  if (input.id && !原) return { ok: false, error: "这个主渠道已经不在了，刷新看看" };
  if (不改名) name = 原!.name;
  // 字数、「|」只在新建或改名时挡：老数据里超长、带竖线的主渠道名照样能拨开关
  if (!原 || 原.name !== name) {
    if (name.length > 主渠道名上限) return { ok: false, error: `主渠道名最多 ${主渠道名上限} 个字` };
    if (/[|｜]/.test(name)) return { ok: false, error: "主渠道名里不能有「|」，它是主渠道和子渠道的分隔" };
  }
  const 撞 = await prisma.entChannelMain.findFirst({ where: { name, ...(input.id ? { id: { not: input.id } } : {}) }, select: { id: true } });
  if (撞) return { ok: false, error: `主渠道「${name}」已存在` };
  const 归属: { ownerId?: string | null; attr?: string | null } = {};
  if (input.ownerId !== undefined) {
    const 人 = (typeof input.ownerId === "string" ? input.ownerId : "").trim() || null;
    if (人 && 人 !== 原?.ownerId && !(await 负责人候选()).some((u) => u.id === 人)) return { ok: false, error: "主渠道负责人不存在或已停用，请重新选" };
    归属.ownerId = 人;
  }
  if (input.attr !== undefined) {
    const 属性 = (typeof input.attr === "string" ? input.attr : "").trim() || null;
    if (属性 && 属性 !== 原?.attr) {
      const 查 = await 选的原因("channelAttr", 属性);
      if (!查.ok) return 查;
      归属.attr = 查.值;
    } else 归属.attr = 属性;
  }
  const 开关 = {
    ...(!input.id || input.allowSub !== undefined ? { allowSub: Boolean(input.allowSub) } : {}),
    ...(!input.id || input.selfDev !== undefined ? { selfDev: Boolean(input.selfDev) } : {}),
    ...(input.category !== undefined ? { category: input.category?.trim() || null } : {}),
    ...(typeof input.active === "boolean" ? { active: input.active } : {}), ...归属,
  };

  if (!input.id) {
    // 查最大排序 + 写在一笔事务里；查完到写之间别处刚建了同名主渠道，撞唯一键回友好话，不抛
    let m: { id: string };
    try {
      m = await 查完再写(async (tx) => {
        const 最后 = await tx.entChannelMain.aggregate({ _max: { sort: true } });
        return tx.entChannelMain.create({ data: { name, ...开关, sort: (最后._max.sort ?? 0) + 1 } });
      });
    } catch (e) {
      if ((e as { code?: string })?.code === "P2002" && 撞的是名字(e)) return { ok: false, error: `主渠道「${name}」已存在` };
      throw e;
    }
    await recordAudit({ user: me, action: "create", entity: "EntChannelMain", entityId: m.id, summary: `新建主渠道「${name}」` });
    revalidatePath("/channels");
    return { ok: true, id: m.id };
  }

  if (!原) return { ok: false, error: "这个主渠道已经不在了，刷新看看" };
  const 改名 = 原.name !== name;
  const 子们 = 改名 ? await prisma.channel.findMany({ where: { mainId: input.id }, select: { id: true, name: true } }) : [];
  const 新全称 = 子们.map((c) => ({ id: c.id, 旧: c.name, 新: 拼全称(name, 子渠道名(c.name, 原.name)) }));
  const 见过 = new Set<string>();
  for (const x of 新全称) {
    // 同组里两个老子渠道改名后拼成同一个全称（例：「旧名|A」和老数据里写成「新名|A」的），也算撞
    if (见过.has(x.新)) return { ok: false, error: `改名后有两个子渠道都叫「${x.新}」，请先改掉其中一个` };
    见过.add(x.新);
    if (x.新.length > 全称上限) return { ok: false, error: `改名后「${x.新}」超过 ${全称上限} 个字，请缩短` };
    const 重 = await prisma.channel.findFirst({ where: { name: x.新, id: { notIn: 新全称.map((y) => y.id) } }, select: { id: true } });
    if (重) return { ok: false, error: `改名后「${x.新}」和已有渠道重名，请先处理那个渠道` };
  }
  try {
    await 查完再写(async (tx) => {
      await tx.entChannelMain.update({ where: { id: input.id }, data: { ...(改名 ? { name } : {}), ...开关 } });
      // 先挪到临时名再改成新名，防止两个子渠道新旧名字互换时撞唯一约束
      for (const x of 新全称) await tx.channel.update({ where: { id: x.id }, data: { name: `__改名中__${x.id}` } });
      for (const x of 新全称) await tx.channel.update({ where: { id: x.id }, data: { name: x.新, platform: name } });
    });
  } catch (e) {
    // 查完到写之间别处刚建了同名的主渠道 / 渠道：整笔撤回，说一句，不抛
    if ((e as { code?: string })?.code === "P2002") return { ok: false, error: "改名时撞上了刚建的同名主渠道或渠道，刷新后再试" };
    if ((e as { code?: string })?.code === "P2025") return { ok: false, error: "这个主渠道已经不在了，刷新看看" };
    throw e;
  }
  await recordAudit({
    user: me, action: "update", entity: "EntChannelMain", entityId: input.id,
    summary: `修改主渠道「${name}」` + (改名 ? `（原名「${原.name}」，${新全称.length} 个子渠道全称跟着改）` : "")
      + (归属.ownerId !== undefined && 归属.ownerId !== 原.ownerId ? "，主渠道负责人变更，下面的子渠道和已有客户保持原归属" : ""),
    detail: { 原名: 原.name, 新名: name, ...开关, ...(归属.ownerId !== undefined ? { 原负责人: 原.ownerId } : {}) },
  });
  revalidatePath("/channels");
  revalidatePath("/customers");
  return { ok: true, id: input.id };
}

/** 停用 / 启用主渠道：停用后新建渠道选不到它，已挂的子渠道和客户都不动 */
export async function toggleMainChannel(id: string, active: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  const 挡 = await 挡管(me);
  if (挡) return { ok: false, error: 挡 };
  if (!有规矩("渠道")) return { ok: false, error: "主渠道只在企业版里用" };
  let m: { name: string };
  try {
    m = await prisma.entChannelMain.update({ where: { id }, data: { active }, select: { name: true } });
  } catch (e) {
    return 不在了(e);
  }
  await recordAudit({ user: me, action: "update", entity: "EntChannelMain", entityId: id, summary: `${active ? "启用" : "停用"}主渠道「${m.name}」` });
  revalidatePath("/channels");
  return { ok: true };
}

/**
 * 删主渠道（11-17）：只删下面一个渠道都没挂的。渠道列表里删的是子渠道——单一入口的子渠道和主渠道同名，
 * 删了子渠道、主渠道还在「主渠道」里，人以为没删掉；主渠道要在主渠道管理里另删。
 * 下面还挂着渠道的不删（客户、项目、投入都挂在子渠道上，外键 SetNull 会让它们悄悄脱离主渠道），先删或改挂子渠道
 */
export async function deleteMainChannel(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  const 挡 = await 挡管(me);
  if (挡) return { ok: false, error: 挡 };
  if (!有规矩("渠道")) return { ok: false, error: "主渠道只在企业版里用" };
  const m = await prisma.entChannelMain.findUnique({ where: { id }, select: { name: true, _count: { select: { channels: true } } } });
  if (!m) return { ok: false, error: "这个主渠道已经不在了（可能在别处删了），刷新看看" };
  if (m._count.channels > 0) return { ok: false, error: `下面还挂着 ${m._count.channels} 个渠道，不能删；不用了就停用` };
  try {
    await prisma.entChannelMain.delete({ where: { id } });
  } catch (e) {
    return 不在了(e);
  }
  await recordAudit({ user: me, action: "delete", entity: "EntChannelMain", entityId: id, summary: `删除主渠道「${m.name}」` });
  revalidatePath("/channels");
  return { ok: true };
}

/* ───────────── 企业版渠道投入（2026-10-29） ───────────── */

export type 投入行 = { id: string; amount: number; currency: string; date: string; remark: string | null; userName: string | null; createdAt: string; /** 消耗 / 充值 */ kind: string; /** 投入日期在数据核算起始时间之前：明细照列、可删，不计入合计 */ 起算前?: true };

/**
 * 能不能给这个渠道录 / 删投入：只有系统管理员、市场管理（10-29 P16、11-19，channel-stats.ts 的 能录投入）。
 * 渠道负责人也不行了；按钮藏了，这里再挡直调。不是企业版（没有业务角色）只认老板
 */
async function 挡投入(me: { id: string; role: string }, channelId: string): Promise<{ 名: string } | { error: string; 不在?: true }> {
  const c = await prisma.channel.findUnique({ where: { id: channelId }, select: { name: true } });
  if (!c) return { error: "这个渠道已经不在了（可能在别处删了），刷新看看", 不在: true };
  // 企业版只认业务角色（11-01：账号管理员不再放行）；不是企业版只认老板
  const 能 = 有规矩("渠道") ? 能录投入(await 读组织(), me) : me.role === "ADMIN";
  return 能 ? { 名: c.name } : { error: 不能录投入 };
}

/** 渠道详情抽屉里的投入记录，新的在前。谁都能看（列表上的投入合计本来就人人看得到）；能不能录一并带回去，不能录的带那句为什么 */
export async function listChannelInvests(channelId: string): Promise<{ ok: true; rows: 投入行[]; 能录: boolean; 不能录因?: string } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (typeof channelId !== "string" || !channelId) return { ok: false, error: "缺渠道" };
  const 查 = await 挡投入(me, channelId);
  if ("error" in 查 && 查.不在) return { ok: false, error: 查.error };
  // 明细全部列出（含起算日之前的，标出来、可删）；合计、产出比、看板才截
  const 截 = (await 投入起算条件读())?.date.gte;
  const 行 = await prisma.entChannelInvest.findMany({ where: { channelId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] });
  const 人 = new Map((await 读人员("渠道").user.findMany({ where: { id: { in: [...new Set(行.map((r) => r.userId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return {
    ok: true,
    能录: !("error" in 查),
    ...("error" in 查 ? { 不能录因: 查.error } : {}),
    rows: 行.map((r) => ({ id: r.id, amount: r.amount, currency: r.currency, date: r.date.toISOString(), remark: r.remark, userName: 人.get(r.userId) ?? null, createdAt: r.createdAt.toISOString(), kind: r.kind, ...(截 && r.date < 截 ? { 起算前: true as const } : {}) })),
  };
}

// "use server" 文件只许导出 async 函数，上限不导出；表单那边写同一个数
const 投入备注上限 = 200;

export async function addChannelInvest(input: { channelId: string; amount: number; currency?: string | null; date: string; remark?: string | null; /** 消耗 / 充值，不填 = 消耗 */ kind?: string | null }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (!input || typeof input.channelId !== "string" || !input.channelId) return { ok: false, error: "缺渠道" };
  const 查 = await 挡投入(me, input.channelId);
  if ("error" in 查) return { ok: false, error: 查.error };
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "投入金额要大于 0" };
  if (amount >= 1e12) return { ok: false, error: "投入金额太大了，检查一下位数" };
  const date = parseDateInput(input.date);
  if (!date) return { ok: false, error: "请选投入日期" };
  if (input.currency && !是币种(input.currency)) return { ok: false, error: "币种不对" };
  const kind = input.kind ?? "消耗";
  if (kind !== "消耗" && kind !== "充值") return { ok: false, error: "投入类型只能是消耗或充值" };
  const currency = 规整币种(input.currency, (await getBusiness()).currency);
  const remark = typeof input.remark === "string" ? input.remark.trim() : "";
  if (remark.length > 投入备注上限) return { ok: false, error: `备注最多 ${投入备注上限} 个字` };
  const r = await prisma.entChannelInvest.create({
    data: { channelId: input.channelId, amount: Math.round(amount * 100) / 100, currency, date, remark: remark || null, kind, userId: me.id },
  });
  await recordAudit({
    user: me, action: "update", entity: "Channel", entityId: input.channelId,
    summary: `给渠道「${查.名}」录入投入 ${currency} ${r.amount}`,
    detail: { 投入id: r.id, 类型: kind, 金额: r.amount, 币种: currency, 日期: input.date, 备注: remark || null },
  });
  await 查余额提醒(input.channelId);
  revalidatePath("/channels");
  return { ok: true, id: r.id };
}

export async function deleteChannelInvest(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (typeof id !== "string" || !id) return { ok: false, error: "缺投入记录" };
  const r = await prisma.entChannelInvest.findUnique({ where: { id } });
  if (!r) return { ok: false, error: "这笔投入已经不在了（可能在别处删了），刷新看看" };
  const 查 = await 挡投入(me, r.channelId);
  if ("error" in 查) return { ok: false, error: 查.error };
  try {
    await prisma.entChannelInvest.delete({ where: { id } });
  } catch (e) {
    return 不在了(e);
  }
  await recordAudit({
    user: me, action: "update", entity: "Channel", entityId: r.channelId,
    summary: `删除渠道「${查.名}」的一笔投入 ${r.currency} ${r.amount}`,
    detail: { 投入id: id, 金额: r.amount, 币种: r.currency, 日期: r.date.toISOString(), 备注: r.remark },
  });
  await 查余额提醒(r.channelId);
  revalidatePath("/channels");
  return { ok: true };
}

/** 设 / 清渠道的余额提醒线（T-1135）：金额空 = 不提醒。权限同录投入；改完马上重算一次 */
export async function setChannelBalanceLine(channelId: string, amount: number | null, currency?: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (typeof channelId !== "string" || !channelId) return { ok: false, error: "缺渠道" };
  const 查 = await 挡投入(me, channelId);
  if ("error" in 查) return { ok: false, error: 查.error };
  if (amount !== null && (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount >= 1e12)) return { ok: false, error: "提醒线要填不小于 0 的金额" };
  if (currency && !是币种(currency)) return { ok: false, error: "币种不对" };
  const 线 = amount === null ? null : Math.round(amount * 100) / 100;
  const 币种 = 线 === null ? null : 规整币种(currency, (await getBusiness()).currency);
  try {
    await prisma.channel.update({ where: { id: channelId }, data: { balanceLine: 线, balanceLineCurrency: 币种 } });
  } catch (e) {
    return 不在了(e);
  }
  await recordAudit({
    user: me, action: "update", entity: "Channel", entityId: channelId,
    summary: 线 === null ? `取消渠道「${查.名}」的余额提醒线` : `把渠道「${查.名}」的余额提醒线设为 ${币种} ${线}`,
    detail: { 提醒线: 线, 币种 },
  });
  await 查余额提醒(channelId);
  revalidatePath("/channels");
  return { ok: true };
}

/** P2002 的 meta.target 含 name（唯一键是名字）才算「同名已存在」；别的唯一键撞了照抛 */
function 撞的是名字(e: unknown): boolean {
  const t = (e as { meta?: { target?: unknown } } | null)?.meta?.target;
  return Array.isArray(t) ? t.some((x) => String(x).includes("name")) : typeof t === "string" ? t.includes("name") : true;
}

/** 漏斗「商机」「订单」点开的名单（T-1096）；进渠道页就能看，列谁按看的人收（channel-funnel-list.ts） */
export async function listChannelFunnel(input: 漏斗名单参数): Promise<漏斗名单行[]> {
  if (包没装("渠道")) return [];
  return 读漏斗名单(await requireUser(), input);
}
