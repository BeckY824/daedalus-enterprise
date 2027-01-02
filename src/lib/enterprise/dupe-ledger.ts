/**
 * 企业版新建客户查重的「同一套」（2026-11-10，机制表 P-挂靠-01 / X-48 / X-23）：客户名或号码撞上已有客户，
 * 都露出现有负责人（姓名 · 级别 · 状态）＋「申请挂靠」入口，记撞号台账（EntDupeHit），按台账数三档预警。
 *
 * - 号码那一半的查重、拦截、同号协同照旧在 contact-dedupe.ts / same-number-collab.ts；这里只在撞了「有人在跟」的客户时补露出 + 台账。
 * - 客户名那一半是新的：名字按 名键 比（全角转半角、去空白、不分大小写，和导入查重同一个口径）；公司（school 列）填了的也按 名键 比公司。
 *   只比全称（name）和公司：抬头（显示名，现算）、简称都不参与（P-抬头-17 / P-抬头-04）；全称空着的不比名字，空全称的老客户也撞不上
 * - 公海客户、没负责人（占位）的客户不提示（P-挂靠-01「公海客户、要回避的客户不提示」）；撞的是我自己名下的，只说「你名下已有」，不记台账、不给申请挂靠。
 * - 查询人在那位客户的项目组里（负责人或已加入的组员）= 同组：提示「同组协作」带项目名和组员，台账照记但标同组、不算预警（回执 X6「不记风险」）。
 * - 第一期不做强录：命中只拦截提示 + 台账留痕；第三档（绕过强录）随强录推迟，常量留着、不触发。
 * - 申请挂靠记下来、定审批人（客户现在的负责人，换负责人时跟着换）、在职就通知他；审批、24 小时转实线上级、批准后的只读卡在 attach-approval.ts（P-挂靠-02 / P-看-13）。
 */
import { 自动分配能用 } from "@/lib/biz-core/auto-assign-on";
import { 是待补名 } from "./customer-name-rule";
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 能力 } from "@/lib/capability";
import { 看全部, 看得到, type 谁 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 名键 } from "@/lib/biz-core/name-key";
import { 名键必含字 } from "@/lib/biz-core/search-keyword";
import { 角色名 } from "@/lib/role-policy";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 拆角色, 直属上级of } from "@/lib/project-core/org-core";
import { 读组织 } from "@/lib/biz-core/org";
import { 按能开发 } from "./notice-open";
import { 通知里的客户名, 撞的写法 } from "@/lib/biz-core/notice-mask";
import { 全称或显名 } from "@/lib/biz-core/customer-title";
import { 离职负责人找谁 } from "./departed-owner";
import { 全公司查号, 首条撞的, type 验好的号 } from "./contact-dedupe";
import { 并进未建, 读未建线索, type 未建线索记录 } from "@/lib/biz-core/unbuilt-record";
import { 点过不是的客户 } from "./repeat-inquiry-v1";
import { 公海按线开着 } from "@/lib/pool-by-line-switch";
import { 公海别线的 } from "@/lib/biz-core/pool-line-guard";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能领公海 } from "@/lib/biz-core/permissions";
import { 名查重可领 } from "./dedupe-claim";
import { 本人冷却话们 } from "./dupe-pool-cooling";
import { 客户编号文字 } from "@/lib/customer-no";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 号码脱敏器按客户 } from "@/lib/biz-core/phone-mask";
import { 主联系人号码选, 客户电话 } from "@/lib/biz-core/primary-contact-phone";
import { 签无台账凭据 } from "./dedup-off-pass";

/** 台账的键类型：号码四种照 号码类型 的叫法，名字两种 */
export type 撞号键类型 = "手机号" | "邮箱" | "微信" | "旺旺ID" | "客户名" | "公司名";

/** 三档预警的口子（回执 X6）。第三档（绕过强录）随强录推迟：开着 = false，代码里不触发 */
export const 撞号预警 = {
  天数: 7,
  /** 第一档：同一人同一客户 7 天内撞上 ≥ 这么多次 → 告诉那位客户的负责人 */
  第一档次数: 3,
  /** 第二档：同一客户 7 天内被 ≥ 这么多个不同的人撞上 → 告诉负责人的直属上级 */
  第二档人数: 3,
  第三档开着: false,
  /** 同一人同一客户同一键这么多分钟内再查（查重按钮 → 保存再挡一次）只算一行 */
  合并分钟: 10,
} as const;

export type 负责人露出 = { 姓名: string; 级别: string | null; 状态: "在职" | "已离职"; 离职找?: string };
export type 同组情况 = { 项目: string; 成员: string[] };

/** 给界面的那一块：撞号id 是台账那一行（关着 dedup-trace 时是无台账凭据），确认卡拿它；同组的、没记上的没有 */
export type 撞号露出 = {
  撞号id: string | null;
  键类型: 撞号键类型;
  /** 看得到才给（同 撞号结论） */
  客户id: string | null;
  /** 看得到、或者撞的就是客户名（录的人自己打的）才给 */
  客户名: string | null;
  负责人: 负责人露出;
  同组?: 同组情况;
  已申请?: true;
  /** 重复咨询确认卡（E-850）：客户当前状态；已选 = 台账上已有「是 / 否」结果 */
  客户状态?: "活跃" | "沉睡" | "即将回收" | "公海";
  重复咨询已选?: "确认重复咨询" | "填理由新建";
  /** 这个号码本人已有「已批准」的 30 天二次新建申请（E-850 r3）：确认卡显示已批准、保存放行 */
  二次新建已批准?: true;
  /** 撞上的号码就是这位客户已有的号：点「是」联系人姓名免填（T-1266） */
  联系人免填?: true;
  /** 撞上的是本人名下的客户（T-1438，只有号码类键出这张卡）：只能打开老客户或写明理由另建，没有「是，重复咨询」 */
  本人?: true;
};

/** 「小甲 · 销售成员 · 在职」 */
export const 负责人一行 = (r: 负责人露出) => [r.姓名, r.级别, r.状态].filter(Boolean).join(" · ");

/** 负责人的姓名 · 级别（主业务角色）· 状态；占位负责人（公海）、找不到人 = null */
export async function 露出负责人(ownerId: string): Promise<负责人露出 | null> {
  const [u, m] = await Promise.all([
    prisma.user.findUnique({ where: { id: ownerId }, select: { name: true, active: true, email: true } }),
    prisma.entMember.findUnique({ where: { userId: ownerId }, select: { bizRole: true } }),
  ]);
  if (!u || u.email === 无负责人占位邮箱) return null;
  const 主 = 拆角色(m?.bizRole)[0];
  const 找谁 = u.active ? null : await 离职负责人找谁(ownerId);
  return { 姓名: u.name, 级别: 主 ? 角色名[主] : null, 状态: u.active ? "在职" : "已离职", ...(找谁 ? { 离职找: 找谁 } : {}) };
}

/** 我在不在这位客户的项目组里（项目负责人或已加入的组员）：在就回最早那个项目的名字和组员 */
async function 同组(customerId: string, 我: string): Promise<同组情况 | null> {
  const p = await 看全部(() => prisma.project.findFirst({
    where: { customerId, OR: [{ ownerId: 我 }, { members: { some: { userId: 我, inviteStatus: "JOINED" } } }] },
    select: { name: true, ownerId: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  }));
  if (!p) return null;
  const ids = [...new Set([p.ownerId, ...p.members.map((m) => m.userId)])];
  const 人 = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const 名 = new Map(人.map((u) => [u.id, u.name]));
  return { 项目: p.name, 成员: ids.map((id) => 名.get(id)).filter((x): x is string => !!x) };
}

type 台账行 = {
  userId: string; keyType: 撞号键类型; keyValue: string; customerId: string; ownerId: string;
  sameGroup: boolean; result: 撞号结果;
  /** 来源入口，服务端写（建档向导 / 不写 = 别的入口）；确认重复咨询 认它，不信前端 */
  entry?: string;
};
export const 入口建档向导 = "建档向导";

/**
 * 台账「结果」：查重按钮、保存被拦 = 拦截；同号协同写进了现有项目（出口 A）= 写进现有项目；市场成员在负责人名下新建了线索（出口 C，重复咨询第一步）= 新建线索；
 * 出口 C 交销售挑不到人、整笔没建 = 没人接：原因（台账没有原因列，原因跟在结果后面，没人接结果 拼）；查的人在同一个项目组 = 同组提示
 */
export type 撞号结果 = "拦截" | "写进现有项目" | "新建线索" | "同组提示" | `${typeof 没人接前缀}${string}` | `${typeof 写进现有项目带渠道前缀}${string}`;
/** 出口 C 遇沉睡客户（E-706）：沟通写进了现有项目，市场同事填的渠道跟在结果后面（台账没有渠道列，同 没人接 拼法） */
export const 写进现有项目带渠道前缀 = "写进现有项目：渠道 ";
export const 写进现有项目带渠道 = (渠道名: string) => `${写进现有项目带渠道前缀}${渠道名}`.slice(0, 200) as `${typeof 写进现有项目带渠道前缀}${string}`;
export const 没人接前缀 = "没人接：";
export const 没人接结果 = (为什么: string) => `${没人接前缀}${为什么}`.slice(0, 200) as `${typeof 没人接前缀}${string}`;

/**
 * 「未建线索」待补建记录（机制总表 P-公海-15 后半，客户 E-223「从第一天起挑不到人的咨询都留得下来」，迁移 165 EntDupeHit.unbuilt）：
 * 出口 C 整笔没建的两种——交销售挑不到人（没人接）、主路径客户负责人到持有上限（到上限，用户 11-23 定照挑不到人处理）——
 * 台账这一行存补建要用的字段。记录的样子和读写在 unbuilt-record.ts；「挂靠申请」页「重复咨询待补建」一栏、补建 / 不补建在 repeat-unbuilt.ts
 */
export { 读未建线索, type 未建线索记录 } from "@/lib/biz-core/unbuilt-record";

/** 往一行上记待补建：原来没有 = 存成一个对象；已有 = 追加成数组（不盖掉前一次，同一人 10 分钟内再交两次都留得下） */
function 追加未建(原: string | null | undefined, 记录: 未建线索记录): string {
  // 同一条咨询已经留着（连点、两个标签页）：认那一条，不多留
  const 并 = 并进未建(原, 记录);
  if (并) return 并;
  const 已有 = 读未建线索(原);
  // 原来有字却读不出（不该有）：原样包进数组留着，不丢
  if (原 && !已有.length) return JSON.stringify([原, 记录]);
  return JSON.stringify(已有.length ? [...已有, 记录] : 记录);
}

/**
 * 记「未建线索」（兜底那一路）：落在这次撞号那一行上（同一人、同一客户、同一键、10 分钟内最新的）；
 * 找不到（这一刻撞不上：客户刚进公海、负责人是占位）就补一行（结果 = 没人接：原因）。那一行已有待补建 = 追加，不盖掉。
 * 平常走 没建记台账（和撞号那一次写在一起），它没写成才来这里。从不抛：没记上回 null、记错误日志，调用方要让人知道
 */
export async function 记未建线索(
  d: { userId: string; keyType: string; keyValue: string; customerId: string; ownerId: string }, 记录: 未建线索记录,
): Promise<string | null> {
  try {
    return await prisma.$transaction(async (tx) => {
      const 有 = await tx.entDupeHit.findFirst({
        where: { userId: d.userId, customerId: d.customerId, keyType: d.keyType, keyValue: d.keyValue.slice(0, 200), createdAt: { gte: new Date(Date.now() - 撞号预警.合并分钟 * 60_000) } },
        orderBy: { createdAt: "desc" },
        select: { id: true, unbuilt: true },
      });
      if (有) {
        await tx.entDupeHit.update({ where: { id: 有.id }, data: { unbuilt: 追加未建(有.unbuilt, 记录) } });
        return 有.id;
      }
      const 行 = await tx.entDupeHit.create({
        data: { userId: d.userId, keyType: d.keyType, keyValue: d.keyValue.slice(0, 200), customerId: d.customerId, ownerId: d.ownerId, result: 没人接结果(记录.没建原因), unbuilt: JSON.stringify(记录) },
        select: { id: true },
      });
      return 行.id;
    });
  } catch (e) {
    console.error("[撞号台账] 未建线索没记上：", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * 出口 C 整笔没建（交销售没人接 / 主路径负责人到持有上限）：撞号台账这一行记「没人接：原因」，待补建记录在同一次写入里一起存
 *（查号码时记的那一行 10 分钟内并进去；那一行已有待补建 = 追加成数组）。这一刻撞不上（客户刚进公海、负责人是占位）、
 * 或这一次没写成 = 走 记未建线索 再补一行。返回存了待补建的台账行 id；都没写成 = null（调用方让人知道，不能悄悄丢）
 */
export async function 没建记台账(我: string, 读的我: 谁 | null, 号: 验好的号, customerId: string, ownerId: string, 记录: 未建线索记录): Promise<string | null> {
  if (有规矩("查重合并") && ["手机号", "邮箱", "微信", "旺旺ID"].includes(号.类型)) {
    const r = await 撞上客户记(我, 读的我, 号.类型 as 撞号键类型, 号.值, customerId, 没人接结果(记录.没建原因), 记录);
    if (r.行?.未建记上) return r.行.id;
  }
  return 记未建线索({ userId: 我, keyType: 号.类型, keyValue: 号.值, customerId, ownerId }, 记录);
}

/**
 * 记一行（10 分钟内同一人同一客户同一键的并进上一行），新记的看要不要预警。带 未建 = 同一次写入存待补建记录（并进的那一行已有 = 追加）。
 * 从不抛：台账没记上不挡查重（回 null）；预警没发出去不算没记上
 */
async function 记撞号(d: 台账行, 未建?: 未建线索记录): Promise<{ id: string; action: string | null; 未建记上: boolean } | null> {
  // 能力注册表 dedup-trace（底线层）：非试验田授权恒开，现状模式 = 企业版就写，和改前一样；只有试验田把它关了才不写（查重判定、拦截照旧，只是不留台账）。
  // 「未建线索」的待补建记录是业务数据不是留痕，走 记未建线索 兜底，不受这个开关影响：关掉 dedup-trace 后 记未建线索 照样写台账
  // 另：关掉 dedup-trace（只有试验田授权才关得掉）= 不留台账行；挂靠申请已按 E-850 取消，和这里无关。
  // 12-06 用户改口：关着时撞号照常弹确认卡，只是不记台账——卡上的撞号id 换成服务端签的无台账凭据（撞上客户记 里发，dedup-off-pass.ts），
  // 「确认重复咨询」认凭据、服务端重判；「不是」的放行记在本人签名 cookie 里（点过不是的客户 读）。这里仍返回 null = 不写台账
  if (!能力("dedup-trace")) return null;
  let 行: { id: string; action: string | null; 新: boolean };
  try {
    const 近 = new Date(Date.now() - 撞号预警.合并分钟 * 60_000);
    const 写 = async (tx: Pick<typeof prisma, "entDupeHit">) => {
      const 找 = (入口: { entry: string | null } | Record<string, never>) => tx.entDupeHit.findFirst({
        where: { userId: d.userId, customerId: d.customerId, keyType: d.keyType, keyValue: d.keyValue, createdAt: { gte: 近 }, ...入口 },
        orderBy: { createdAt: "desc" },
        select: { id: true, action: true, result: true, unbuilt: true, entry: true },
      });
      // 只有「拦截」（查重那一下）按入口分行：没带入口的（首页「+」查重等）不并进建档向导那一行——并了，首页点「是」会被当成向导来源要材料。
      // 带入口的写入先找同入口的那一行，找不到再退到没带入口的行（向导后查才并进首页那行、升成建档向导；不碰别的入口的行，防「向导→首页→向导」把首页行升级）。
      // 「结果更新」（出口 C 新建线索、写进现有项目、没建）不带入口：并进最近那一行，不另起一行（否则向导行停在「拦截」、台账裂两行、预警多算）
      const 有 = d.entry
        ? (await 找({ entry: d.entry })) ?? (await 找({ entry: null }))
        : await 找(d.result !== "拦截" ? {} : { entry: null });
      if (有) {
        // 查重按钮记的「拦截」，保存时写进了现有项目 / 新建了线索：改成后者
        const data = {
          ...(d.result !== "拦截" && 有.result !== d.result ? { result: d.result } : {}),
          ...(未建 ? { unbuilt: 追加未建(有.unbuilt, 未建) } : {}),
          // 同一人 10 分钟内从建档向导又查到同一客户：来源并成建档向导（首页框先查、向导后查的，确认卡在向导里点）
          ...(d.entry && 有.entry !== d.entry ? { entry: d.entry } : {}),
        };
        if (Object.keys(data).length) await tx.entDupeHit.update({ where: { id: 有.id }, data });
        return { id: 有.id, action: 有.action, 新: false };
      }
      const 建 = await tx.entDupeHit.create({ data: { ...d, ...(未建 ? { unbuilt: JSON.stringify(未建) } : {}) }, select: { id: true, action: true } });
      return { ...建, 新: true };
    };
    // 带待补建：找那一行和改它放一个事务里（两次几乎同时交，不让后一次读到旧值盖掉前一次）
    行 = 未建 ? await prisma.$transaction((tx) => 写(tx)) : await 写(prisma);
  } catch (e) {
    console.warn("[撞号台账] 没记上：", e instanceof Error ? e.message : e);
    return null;
  }
  if (行.新 && !d.sameGroup) await 看预警(行.id, d).catch((e) => console.warn("[撞号台账] 预警没发出去：", e instanceof Error ? e.message : e));
  return { id: 行.id, action: 行.action, 未建记上: !!未建 };
}

/**
 * 第一档、第二档：数够了就发，同一对象 7 天内同一档只发一次（按 warnTier 的位看发没发过）。
 * 结果是「新建线索」「没人接：…」的不算次数（出口 C 是正常承接，没人接也是正常承接没接上，不是试探；重复咨询研判 11-21 默认）
 */
async function 看预警(行id: string, d: 台账行): Promise<void> {
  const 起 = new Date(Date.now() - 撞号预警.天数 * 86_400_000);
  // 自己撞自己名下的（T-1438，写明理由另建那条）：不算试探，不给自己和上级发
  if (d.ownerId === d.userId) return;
  const 不同组 = { customerId: d.customerId, userId: { not: d.ownerId }, sameGroup: false, createdAt: { gte: 起 }, NOT: [{ result: "新建线索" }, { result: { startsWith: 没人接前缀 } }] };
  const [org, 客户, 查的人] = await Promise.all([
    读组织(),
    看全部(() => prisma.customer.findUnique({ where: { id: d.customerId }, select: { id: true, name: true, shortName: true, customerNo: true } })),
    prisma.user.findUnique({ where: { id: d.userId }, select: { name: true } }),
  ]);
  const 客户名 = 客户 ? 通知里的客户名(客户) : "";
  const link = `/customers/${d.customerId}`;
  let 位 = 0;

  const 我查几次 = await prisma.entDupeHit.count({ where: { ...不同组, userId: d.userId } });
  if (我查几次 >= 撞号预警.第一档次数 && org.成员.has(d.ownerId)) {
    const 发过 = await prisma.entDupeHit.findFirst({ where: { ...不同组, userId: d.userId, id: { not: 行id }, warnTier: { in: [1, 3] } }, select: { id: true } });
    if (!发过) {
      const n = await 按能开发([d.ownerId], {
        kind: "撞号预警",
        title: `撞号预警：${查的人?.name ?? "同事"} ${撞号预警.天数} 天内第 ${我查几次} 次撞上你负责的客户「${客户名}」`,
        // 撞上的号码打码（P-转-12 提醒里不带手机号，审核 11-18 P1-2）
        body: `新建客户时按${撞的写法(d.keyType, d.keyValue)} 撞上。第一档预警：同一人 ${撞号预警.天数} 天内撞同一位客户 ${撞号预警.第一档次数} 次`,
        link, key: `撞号预警1:${行id}`,
      });
      if (n) 位 |= 1;
    }
  }

  const 们 = await prisma.entDupeHit.findMany({ where: 不同组, distinct: ["userId"], select: { userId: true } });
  if (们.length >= 撞号预警.第二档人数) {
    const 上级 = 直属上级of(org, d.ownerId);
    const 发过 = 上级 ? await prisma.entDupeHit.findFirst({ where: { ...不同组, id: { not: 行id }, warnTier: { in: [2, 3] } }, select: { id: true } }) : null;
    if (上级 && !发过) {
      const 名们 = await prisma.user.findMany({ where: { id: { in: [d.ownerId, ...们.map((r) => r.userId)] } }, select: { id: true, name: true } });
      const 名 = new Map(名们.map((u) => [u.id, u.name]));
      const n = await 按能开发([上级], {
        kind: "撞号预警",
        title: `撞号预警：${撞号预警.天数} 天内 ${们.length} 个人撞上 ${名.get(d.ownerId) ?? "下属"} 负责的客户「${客户名}」`,
        body: `撞上的人：${们.map((r) => 名.get(r.userId) ?? "同事").join("、")}。第二档预警：同一位客户 ${撞号预警.天数} 天内被 ${撞号预警.第二档人数} 个不同的人撞上`,
        link, key: `撞号预警2:${行id}`,
      }, { id: d.ownerId, name: 名.get(d.ownerId) });
      if (n) 位 |= 2;
    }
  }
  if (位) await prisma.entDupeHit.update({ where: { id: 行id }, data: { warnTier: 位 } });
}

/** 撞上客户 不出卡的头三条（号码类撞上本人名下的另算，T-1438）：公海 / 没负责人 / 我自己名下的 */
function 不出卡(c: { pool: unknown; salesOwnerId: string | null }, 我: string): boolean {
  return !!c.pool || !c.salesOwnerId || c.salesOwnerId === 我;
}

/**
 * 这几位客户里 撞上客户 会出确认卡、要本人点「不是」的（E-850 审查必改）：和 撞上客户记 同一个判断
 * （不出卡 + 占位负责人 / 用户不存在 + 我已在项目组里 = 同组只提示、不出卡）。给 撞的都点过否 只要求这几位点过；db 可传事务
 */
export async function 需点不是的(
  db: Pick<typeof prisma, "customer" | "user" | "project">, 我: string, ids: readonly string[],
): Promise<string[]> {
  return (await 分类撞客户(db, 我, ids)).需点;
}

/**
 * 撞上的客户分类（E-850 审查必改 6）：需点 = 会出卡、要本人点「不是」的；本人名下的也要本人点「不是」（T-1438，不按同组算）；绕不过 = 公海 / 同组（点过别人的「不是」不能放行它们：
 * 同号同事 B 点过 + 公海 / 同组客户 A 也撞上，仍要拦）；其余（无负责人 / 占位负责人、不在公海）= 免点
 */
export async function 分类撞客户(
  db: Pick<typeof prisma, "customer" | "user" | "project">, 我: string, ids: readonly string[],
): Promise<{ 需点: string[]; 绕不过: string[] }> {
  if (!ids.length) return { 需点: [], 绕不过: [] };
  const cs = await 分段查([...ids], (段) => 看全部(async () => db.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } })));
  const 公海 = cs.filter((c) => !!c.pool).map((c) => c.id);
  const 本人 = cs.filter((c) => !c.pool && c.salesOwnerId === 我).map((c) => c.id);
  const 有主 = cs.filter((c) => !不出卡(c, 我));
  if (!有主.length) return { 需点: 本人, 绕不过: 公海 };
  const 主们 = [...new Set(有主.map((c) => c.salesOwnerId!))];
  const 人 = await 分段查(主们, (段) => db.user.findMany({ where: { id: { in: 段 } }, select: { id: true, email: true } }));
  const 好人 = new Set(人.filter((u) => u.email !== 无负责人占位邮箱).map((u) => u.id));
  const 候选 = 有主.filter((c) => 好人.has(c.salesOwnerId!));
  if (!候选.length) return { 需点: 本人, 绕不过: 公海 };
  const 条件 = { OR: [{ ownerId: 我 }, { members: { some: { userId: 我, inviteStatus: "JOINED" as const } } }] };
  const 组 = await 分段查(候选.map((c) => c.id), (段) => 看全部(async () => db.project.findMany({ where: { customerId: { in: 段 }, ...条件 }, select: { customerId: true } })));
  const 同组们 = new Set(组.map((p) => p.customerId));
  return { 需点: [...本人, ...候选.filter((c) => !同组们.has(c.id)).map((c) => c.id)], 绕不过: [...公海, ...候选.filter((c) => 同组们.has(c.id)).map((c) => c.id)] };
}

/**
 * 撞上这位客户：露出负责人、记台账。公海 / 没负责人 / 占位负责人 / 我自己名下的 = null（不提示、不记）。
 * 结果 = 这次怎么处理的：查重按钮、保存被拦都是「拦截」，同号协同写进了现有项目是「写进现有项目」，出口 C 建了线索是「新建线索」、交销售没人接是「没人接：原因」
 */
export async function 撞上客户(
  我: string, 读的我: 谁 | null, 键类型: 撞号键类型, 键值: string, customerId: string, 结果: Exclude<撞号结果, "同组提示"> = "拦截", 入口?: string,
): Promise<撞号露出 | null> {
  return (await 撞上客户记(我, 读的我, 键类型, 键值, customerId, 结果, undefined, 入口)).露;
}

/** 撞上客户 的本体；带 未建 = 台账这一行同一次写入存待补建记录（没建记台账 用），行 = 台账写下的那一行（没撞上 / 没记上 = null） */
async function 撞上客户记(
  我: string, 读的我: 谁 | null, 键类型: 撞号键类型, 键值: string, customerId: string, 结果: Exclude<撞号结果, "同组提示">, 未建?: 未建线索记录, 入口?: string,
): Promise<{ 露: 撞号露出 | null; 行: { id: string; 未建记上: boolean } | null }> {
  const 无 = { 露: null, 行: null };
  if (!有规矩("查重合并")) return 无;
  const c = await 看全部(() => prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } },
  }));
  // 本人名下只有号码类撞号出卡记台账（写明理由另建，T-1438）；同名一律不能新建（T-0704），名字键照旧不出
  const 本人 = !!c && !c.pool && c.salesOwnerId === 我 && ["手机号", "邮箱", "微信", "旺旺ID"].includes(键类型);
  if (!c || (!本人 && 不出卡(c, 我))) return 无;
  const 负责人 = await 露出负责人(c.salesOwnerId!);
  if (!负责人) return 无;
  const 组 = 本人 ? null : await 同组(c.id, 我);
  const 行 = await 记撞号({
    userId: 我, keyType: 键类型, keyValue: 键值.slice(0, 200), customerId: c.id, ownerId: c.salesOwnerId,
    sameGroup: !!组, result: 组 ? "同组提示" : 结果, ...(入口 ? { entry: 入口 } : {}),
  }, 未建);
  const 看得见 = 看得到(c, 读的我);
  // 关着 dedup-trace（试验田）= 没有台账行，确认卡认服务端签的无台账凭据；开着（c2 恒开）照旧是台账行 id
  const 撞号id = 组 ? null : 行?.id ?? (!能力("dedup-trace") ? 签无台账凭据({ userId: 我, customerId: c.id, keyType: 键类型, keyValue: 键值, ...(入口 ? { entry: 入口 } : {}) }) : null);
  const 露: 撞号露出 = {
    撞号id,
    键类型,
    客户id: 看得见 ? c.id : null,
    // 查重提示里叫 全称或显名（11-19 口径：按公司名撞上、对方没全称时叫出显名，不出空白）
    客户名: 看得见 || 键类型 === "客户名" ? (await 名字打码器(我)).名(全称或显名(c), c.id) : null,
    负责人,
    ...(本人 ? { 本人: true as const } : {}),
    ...(组 ? { 同组: 组 } : {}),
    ...(!组 && ["手机号", "邮箱", "微信", "旺旺ID"].includes(键类型) && (await (await import("./repeat-inquiry-v1")).已批准二次新建可放行(prisma, 我, [c.id], 键值)) ? { 二次新建已批准: true as const } : {}),
    ...(!组 && !本人 && (await (await import("./repeat-contact")).号码对得上客户(c.id, 键类型, 键值)) ? { 联系人免填: true as const } : {}),
    ...(行?.action === "申请挂靠" ? { 已申请: true as const } : {}),
    ...(组 ? {} : { 客户状态: await (await import("./repeat-inquiry-v1")).客户当前状态(c.id).catch(() => "活跃" as const) }),
  };
  return { 露, 行: 行 ? { id: 行.id, 未建记上: 行.未建记上 } : null };
}

/** 号码撞了（查号结论「重复」）：认首条（同 撞号结论），露出 + 记台账 */
export async function 号码撞上(我: string, 读的我: 谁 | null, 号: 验好的号, 结果: Exclude<撞号结果, "同组提示"> = "拦截", 入口?: string): Promise<撞号露出 | null> {
  if (!有规矩("查重合并") || !["手机号", "邮箱", "微信", "旺旺ID"].includes(号.类型)) return null;
  // 本人已点过「不是」的跳过，出下一位的卡（E-850 审查必改）
  const ids = await 全公司查号(prisma, 号.类型, 号.值, 号.键);
  const 点过 = await 点过不是的客户(prisma, 我, ids, 号.值);
  const 挑 = await 首条撞的(prisma, ids.filter((id) => !点过.has(id)));
  return 挑 ? 撞上客户(我, 读的我, 号.类型 as 撞号键类型, 号.值, 挑.id, 结果, 入口) : null;
}

/** 我名下.同名们：我名下撞上的不止一位时才有（建档最早的在前），界面让人自己选记到哪位：们 = 前 20 位，共 = 一共几位 */
/** 我名下.按：按全称撞上还是按公司撞上（11-19 复审：说法按它选「同名 / 同公司」，客户名照用全称或显名） */
/**
 * T-0704（E-1513 第 3、4 条）：同名一律不能新建，「不是同一个客户」那条路已关。第三种 公海同名 = 撞上的是公海里（或没有负责人）的客户：
 *   可领 = 同线 / 自有线、我能领公海：摆「领取」键去公海领取；查重领取 = 同线、角色不能领公海但能走自动分配那张卡（渠运、市场管理）：摆「按规则分配」键，
 *   按 E-850 第三条建线索项目（创建人是他本人、客户按规则自动分给销售）；不能领 = 同线、角色既不能领公海也走不了自动分配（或客户标了无效 / 原负责人领不回）：提示找人领取；
 *   冷却中 = 能领公海、但本线同名的几位都是本人退回 / 从本人名下收回还在冷却期（T-1736）：说哪天能领，不摆键；
 *   别线 = 公海按业务线开着、撞上的是别线公海客户：只说「别线公海已有这个客户」，不带客户名和编号（E-881 只给名字，这里连名字也不回，用户自己打的就是它）；
 *   无主 = 不在公海也没有负责人的同名客户，只能请管理员处理。
 */
export type 公海同名种 = "可领" | "冷却中" | "查重领取" | "不能领" | "别线" | "无主";
export type 同名一位 = { id: string; name: string; 附注: string | null };
export type 名撞结论 = { 我名下: { 客户名: string; 客户id: string; 按: "客户名" | "公司名"; 同名们?: { 们: 同名一位[]; 共: number } } } | { 撞: 撞号露出 } | { 公海同名: { 种: 公海同名种; 客户名: string | null; 客户id: string | null; 按: "客户名" | "公司名"; 冷却话?: string } };

/** 名键太短（一个字）的不比：撞得太多、多半不是同一位 */
const 够长 = (k: string) => k.length >= 2;

/** inPool = 客户在客户公海里；salesOwnerId 可能是 null（没有负责人）或占位负责人 */
type 名查重行 = { id: string; name: string; shortName: string | null; customerNo: number | null; school: string | null; salesOwnerId: string | null; inPool: boolean };
type 名库 = Pick<typeof prisma, "$queryRawUnsafe" | "customer">;

/** 名键里没有汉字的：原名带汉字的必不同（名键不动汉字）；原名全是可见 ASCII 的，去空格转小写就是名键，直接比；其余（全角、é 这类）都取回内存里比 */
const 无汉字名SQL = (列: string) => `(${列} NOT GLOB '*[一-鿿]*' AND (${列} GLOB '*[^ -~]*' OR lower(replace(${列}, ' ', '')) = ?))`;

/**
 * 同名要比的客户：全公司在用的（含公海、没负责人的；回收站的不算），按建档先后（同一刻按 id）。T-0704 起公海也算：同名一律不能新建。
 * 原来整批 1.9 万位经 Prisma 取回来在内存里比名键（单人 70 ms，11-14）；现在先在库里用 名键必含字 筛（名键对上的原名一定含这几个字，见 search-keyword.ts），
 * 只取回几位，再在内存里照旧比名键——结果一样，顺序一样。挑不出这种字的（全是字母数字的名字）按 无汉字名SQL 筛（T-0963，原来整批取回）。
 * db 可传事务（建档那一步在事务里复查同名用，只读，不写台账）
 */
async function 名查重候选(db: 名库, 名k: string, 公k: string): Promise<名查重行[]> {
  const 或: string[] = [], 参: string[] = [];
  for (const [列, k] of [['c."name"', 名k], ['c."school"', 公k]] as const) {
    if (!够长(k)) continue;
    const 字 = 名键必含字(k);
    或.push(字.length ? `(${字.map(() => `instr(${列}, ?) > 0`).join(" AND ")})` : 无汉字名SQL(列));
    参.push(...(字.length ? 字 : [k]));
  }
  // NOT INDEXED：顺表扫一遍（7 ms）；没统计信息的 SQLite 会挑 deletedAt / createdAt 索引逐行回表（26 ms）。命中的几位再排序
  // 裸 SQL 不过软删扩展，自己带 deletedAt IS NULL（同 看全部 + 扩展的口径：没删）；公海那一行用 EXISTS 带出来
  // 简称、客户编号一起取（11-19 客户名称选填）：提示里叫 全称或显名，对方没全称时兜得到；编号裸 SQL 可能回 BigInt，转成数
  const 行 = await db.$queryRawUnsafe<(Omit<名查重行, "customerNo" | "inPool"> & { customerNo: number | bigint | null; inPool: number | bigint | boolean })[]>(
    `SELECT c.id, c."name", c."shortName", c."customerNo", c."school", c."salesOwnerId", EXISTS (SELECT 1 FROM "CustomerPool" p WHERE p."customerId" = c.id) AS "inPool" FROM "Customer" c NOT INDEXED WHERE (${或.join(" OR ")}) AND c."deletedAt" IS NULL ORDER BY c."createdAt" ASC, c.id ASC`,
    ...参,
  );
  return 行.map((r) => ({ ...r, customerNo: r.customerNo == null ? null : Number(r.customerNo), inPool: Number(r.inPool) === 1 || r.inPool === true }));
}

/**
 * 「同名」的唯一判法（T-0704：所有新建客户入口共用这一处，建档那一步的事务里复查也用它）：名键（全角转半角、去空白、不分大小写，同导入查重）对上全称，
 * 或对上填了的公司（school 列）；一个字的名键不比（撞得太多）。不碰台账、不看谁能看谁，只读；db 可传事务。排除 排除id（编辑 / 事务里不排除自己时不传）
 */
export async function 同名客户们(db: 名库, 名: string | null | undefined, 公司?: string | null, 排除id?: string): Promise<(名查重行 & { 按: "客户名" | "公司名" })[]> {
  if (!有规矩("查重合并")) return [];
  // 「名称待补」是占位名，不参与同名（T-0724）
  const 名k = 是待补名(名) ? "" : 名键(名 ?? "");
  const 公k = 是待补名(公司) ? "" : 名键(公司 ?? "");
  if (!够长(名k) && !够长(公k)) return [];
  const 们 = await 名查重候选(db, 名k, 公k);
  const 撞名 = (c: { name: string }) => 够长(名k) && 名键(c.name) === 名k;
  const 撞公司 = (c: { school: string | null }) => 够长(公k) && !!c.school && 名键(c.school) === 公k;
  return 们.filter((c) => c.id !== 排除id && (撞名(c) || 撞公司(c))).map((c) => ({ ...c, 按: 撞名(c) ? ("客户名" as const) : ("公司名" as const) }));
}

/** 同名几位的公司和号码：号码按客户脱敏、名字和公司过打码器（同客户下拉）；看不到的客户只给客户编号（NO. 那串） */
async function 同名几位(读的我: 谁 | null, 们: readonly 名查重行[]): Promise<同名一位[]> {
  const ids = 们.map((c) => c.id);
  const 行 = await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, phone: true, contacts: 主联系人号码选 } }));
  const 按 = await 号码脱敏器按客户(ids);
  const 号们 = new Map(行.map((x) => [x.id, 按(x.id)(客户电话(x) ?? "")]));
  const 打 = await 名字打码器();
  return 们.map((c) => {
    const 号 = 号们.get(c.id);
    if (号 === undefined || !看得到(c, 读的我)) return { id: c.id, name: "", 附注: 客户编号文字(c.customerNo) };
    return { id: c.id, name: 打.名(全称或显名(c), c.id), 附注: [打.名(c.school, c.id), 号 || "没留号码"].filter(Boolean).join(" · ") };
  });
}

/**
 * 新建客户按客户名（和填了的公司）查重（E-1513：同名一律不能新建；原来的「不是同一个客户 + 理由 + 二次新建审批」这条路关掉了）。
 * 全公司在用的客户都比（看全部；回收站里的软删扩展已经滤掉），命中就回结论、不放行：
 *   我名下的 > 同事名下的（露出负责人，找负责人协同或走重复咨询）> 公海里的（同线 / 自有线：能领公海的提示去领，不能领的指路；别线：只说别线公海已有）> 没有负责人的。
 *   撞了好几位认建档最早的，先认我名下的。「号们」形参留着只为老调用不改：批准过的二次新建不再放行同名。
 */
export async function 客户名查重(我: string, 读的我: 谁 | null, 名: string, 公司?: string | null, 入口?: string, _号们?: readonly (string | null | undefined)[]): Promise<名撞结论 | null> {
  if (!有规矩("查重合并")) return null;
  const 命中 = await 同名客户们(prisma, 名, 公司);
  if (!命中.length) return null;
  const 我的们 = 命中.filter((c) => !c.inPool && c.salesOwnerId === 我), 我的 = 我的们[0];
  if (我的) return { 我名下: { 客户名: (await 名字打码器(我)).名(全称或显名(我的), 我的.id), 客户id: 我的.id, 按: 我的.按, ...(我的们.length > 1 ? { 同名们: { 们: await 同名几位(读的我, 我的们.slice(0, 20)), 共: 我的们.length } } : {}) } };
  // 同事名下：露出负责人（撞上客户 不认公海 / 没负责人 / 占位负责人，那几种落到下面）
  const 在用 = 命中.filter((c) => !c.inPool);
  for (const c of 在用) {
    const 露 = await 撞上客户(我, 读的我, c.按, c.按 === "客户名" ? 名.trim() : (公司 ?? "").trim(), c.id, "拦截", 入口);
    if (露) return { 撞: 露 };
  }
  const 池 = 命中.filter((c) => c.inPool);
  if (池.length) {
    const org = await 权限组织();
    const 人 = (await prisma.user.findUnique({ where: { id: 我 }, select: { id: true, role: true } })) ?? { id: 我 };
    // 「公海按业务线」开着才分本线 / 别线（同 公海领取按线拦：关着谁都领得了）；判不出线的放行（P-公海-24）
    const 别 = new Set((await 公海按线开着()) ? (await 公海别线的(prisma, 人, org, { 客户: 池.map((c) => c.id) })).客户.map((c) => c.id) : []);
    const 本线们 = 池.filter((c) => !别.has(c.id));
    const 能领 = 能领公海(人, org);
    // 本人还在冷却期的领不了（公海列表也不给他看）：本线里有能领的就指那一位（T-1736）
    const 冷却 = 能领 ? await 本人冷却话们(我, 本线们.map((c) => c.id)) : new Map<string, string>();
    const 本线 = 本线们.find((c) => !冷却.has(c.id)) ?? 本线们[0];
    if (本线) {
      const 冷却话 = 冷却.get(本线.id);
      const 种: 公海同名种 = 冷却话 ? "冷却中" : 能领 ? "可领" : (await 名查重可领(我, 本线.id)) ? "查重领取" : "不能领";
      return { 公海同名: { 种, 客户名: 公海名打码(全称或显名(本线), true), 客户id: 本线.id, 按: 本线.按, ...(冷却话 ? { 冷却话 } : {}) } };
    }
    return { 公海同名: { 种: "别线", 客户名: null, 客户id: null, 按: 池[0].按 } };
  }
  // 不在公海、也没有可露出的负责人：照样不能新建
  return { 公海同名: { 种: "无主", 客户名: null, 客户id: null, 按: 在用[0]?.按 ?? "客户名" } };
}

/** 名字撞了拦下的那句话（保存被拦、向导面板共用）。有确认卡 = 界面会摆撞号确认卡；首页 AI 卡记到已有客户没有这张卡，传 false，不指向不存在的卡（E-850 同单） */
export function 名撞说法(r: 名撞结论, 客户叫法 = "客户", 有确认卡 = true): string {
  // 按名撞上说「同名」，按公司撞上说「同公司」（11-19 复审：原来靠客户名空不空判，有全称的按公司撞上也说成同名）；客户名是全称或显名，不会空
  if ("我名下" in r) {
    const 名 = r.我名下.客户名 ? `「${r.我名下.客户名}」` : "";
    const 几位 = r.我名下.同名们 ? ` ${r.我名下.同名们.共} 位` : "";
    return r.我名下.按 === "公司名" ? `你名下已有${几位}同公司的${客户叫法}${名}，请勿重复录入` : `你名下已有${几位}同名${客户叫法}${名}，请勿重复录入`;
  }
  if ("公海同名" in r) {
    const { 种, 客户名, 按 } = r.公海同名;
    const 同 = 按 === "公司名" ? "同公司" : "同名";
    const 名 = 客户名 ? `「${客户名}」` : "";
    if (种 === "别线") return `别线公海已有这个${客户叫法}，不能新建：请找那条线的人领回再协同`;
    if (种 === "可领") return `公海里已有${同}的${客户叫法}${名}，不能新建：请到公海领取它，再在它名下建项目`;
    if (种 === "冷却中") return `公海里已有${同}的${客户叫法}${名}，不能新建：${r.公海同名.冷却话}`;
    if (种 === "查重领取") return `公海里已有${同}的${客户叫法}${名}，不能新建：你的角色不能直接领取公海里的${客户叫法}，在新建线索页点「${自动分配能用() ? "按规则分配" : "领取并指定分配"}」，可在这位${客户叫法}下新建线索项目并写一条沟通，${自动分配能用() ? "系统按规则自动分给销售" : "由你选一位销售接手"}`;
    if (种 === "不能领") return `公海里已有${同}的${客户叫法}${名}，不能新建：你的角色不能领取公海里的${客户叫法}，请找销售或销售管理领取后协同`;
    return `已有${同}的${客户叫法}，暂时没有负责人，不能新建：请找系统管理员处理`;
  }
  const { 撞 } = r;
  const 谁的 = 撞.客户名 ? `${客户叫法}「${撞.客户名}」` : `同事名下的${客户叫法}`;
  const 按 = 撞.键类型 === "公司名" ? "公司名重复" : `${客户叫法}名重复`;
  if (撞.同组) return `${按}：${谁的}你已在项目「${撞.同组.项目}」组里（同组协作），不用重建`;
  const 找 = 撞.负责人.离职找 ? `，负责人已离职，请联系 ${撞.负责人.离职找}` : "";
  return `${按}：${谁的}已由 ${负责人一行(撞.负责人)} 负责，同名不能新建${找}；${有确认卡 ? "请找负责人协同，或在确认卡里选「是，重复咨询」走重复客户处理" : "请找负责人协同"}`;
}

export type 挂靠结果 = { ok: true; 提示: string } | { ok: false; error: string };

/**
 * 申请挂靠（E-849 / E-850 已取消）：不再能发起新申请，撞号走确认卡「这次是不是重复咨询」（number-actions.ts 确认重复咨询）。
 * 函数留着只为旧页面还没刷新的人点到时有一句人话；存量申请由钟上关掉（attach-approval.ts 关闭未审完挂靠），已批准的只读卡 90 天失效
 */
export async function 申请挂靠(_我: { id: string; name: string }, _撞号id: string): Promise<挂靠结果> {
  if (!有规矩("查重合并")) return { ok: false, error: "企业版才有申请查看这家客户" };
  return { ok: false, error: "申请查看这家客户已取消：撞到已有客户，请在撞号提示里选「这次是不是重复咨询」" };
}
