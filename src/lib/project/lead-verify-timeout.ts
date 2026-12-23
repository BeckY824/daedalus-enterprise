/**
 * 重复咨询线索的验证时限（P-线索-05，客户 E-379 定 1.5 小时）：
 * 出口 C 建的重复咨询线索（Project.source = repeat-inquiry）在线索验证里等人判（等市场复核、等销售终验、等总管理终判），
 * 照新线索同一个钟（reply-overdue.ts）：等到 1 小时提醒被等的那位，再 30 分钟没判就按链上最近一次判定自动落定
 * （lead-verify.ts 到期落定，来源写「验证时限到期自动落定」），通知被等的人和发起人。
 * 北京 22:00–08:30、周末、法定节假日不执行，顺延到下一工作日 08:30 重新计时：直接用 reply-overdue.ts 的 该做 / 不执行（不另写一套）。
 * 起钟时刻 = 进入这一步的时刻，不加库结构，读已有的列：
 *   市场复核 = verifiedAt（销售初判交上来）；销售终验 = reviewedAt（市场复核判有效）；
 *   总管理终判 = 销售提交异议的 ackedAt，没走异议（初判无效直接交总管理）= verifiedAt。
 * 生效时刻 = max(本钟自己的 Setting 验证时限生效key, 超时转生效时刻)：本钟第一遍扫（= 上线时刻）记成那一刻，超时转开关从关拨开时那边重记，
 *   起钟早于生效时刻的（上线前就在等的、关着期间进入的）一律不提醒不落定，只认之后进入这一步的。
 * 跨负责人并申请待确认期间（E-380，project-merge-request.ts）这条线索（被并走那条）暂停：不提醒不落定；申请结束（失效 / 拒绝 / 撤回）后从头计时：起钟取 max(起钟, 申请结束时刻)。
 * E-1017：销售终验这一步、有效沟通没填齐时，30 / 60 分钟两次提醒同时发给销售和他的直属上级（没有上级只发销售）；已填齐照旧只发被等的人；
 *   90 分钟照常通知创建人，创建人因缺项代判不了的，再提醒销售 + 直属上级一次（键 头:补），之后不再催；初判、市场复核、总管理终判不动。
 * 提醒发出的时刻 = 站内通知（EntNotice kind 验证时限）的 createdAt，不另存。销售认领不是验证，不走这个钟。
 * 跑在每分钟那一遍（nightly.ts，排在超时自动转后面）；提醒的开关同「超时未跟进自动转」，E-850 起「重复咨询到期自动落定」作废（开关已从设置页拿掉），只提醒、不再自动落定。从不抛。
 */
import { 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { prisma } from "../prisma";
import { getSetting, invalidateSettingsCache } from "../settings";
import { 看全部 } from "../team-scope";
import { 分段查 } from "../sql-chunk";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读组织 } from "@/lib/enterprise/org";
import { 初判代判者, 直属上级of } from "@/lib/enterprise/org-core";
import { 市场复核要读的 } from "@/lib/enterprise/org";
import { 该发哪拍, 被等们, 代判排除们, 解析代判人, 步起点, 并后起点, 通知键头, 换手时刻们, 代判缺有效沟通, 代判列表链接, type 节拍, type 验证钟步 } from "./lead-verify-creator";
import { 在一轮里, 列项, 汇总列几项, type 汇总种 } from "@/lib/enterprise/digest-round";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 不执行, 超时提醒到期, 超时转出安排, 超时自动转开着, 超时转生效时刻, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 重复咨询来源 } from "./system-created";
import { 有效线索节点 } from "./stage-gates";
import { 本人提醒, 上级提醒, 代判提醒, type 提醒话 } from "./lead-verify-words";
import { 生效组织规则 } from "./org-rules-store";
import { 实际待, 无效交给, 能拍板, type 待哪步 } from "./lead-verify";
import { 打得开项目的 } from "./customer-detail-direct";
import { 记夜扫结果, 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 跨并暂停中的项目, 跨并重新起算时刻们 } from "@/lib/enterprise/project-merge-request";

export const 验证时限通知种类 = "验证时限";
type 钟步 = "市场复核" | "销售终验" | "总管理终判";
export type 验证时限明细 = { 提醒: number; 落定: number; 没落成: number };

type 验证行 = { pending: string | null; verifiedAt: Date | null; reviewedAt: Date | null; ackedAt: Date | null; salesAck: string | null };

/** 进入这一步的时刻；读不出（旧数据没记）= null，这条不走钟 */
export function 起钟时刻(步: 钟步, v: 验证行): Date | null {
  if (步 === "市场复核") return v.verifiedAt;
  if (步 === "销售终验") return v.reviewedAt;
  return v.salesAck === "提交异议" ? v.ackedAt : v.verifiedAt;
}

/** 本钟的生效时刻存在这一行（Setting，ISO 时刻；坏了不覆盖，这一遍按现在算） */
export const 验证时限生效key = "enterprise.lead_verify_timeout.since";
/**
 * E-1006 两个独立生效记录（照 超时转生效key 写法：第一次运行时写入当时时刻，不写日历日期；坏值不覆盖、按现在算）：
 *   初判计时 = 销售初判这一步开始计时（起钟早于它的老线索不进初判计时）；
 *   90 拍代判 = 30/60/90 新节拍和 90 拍代判（起钟早于它的在途行仍按原 60 分钟提醒、再 30 分钟再提醒，不进 90 拍）。
 * 上线那一刻起，只有之后新进入这一步的才走新规矩，不会一部署就群发。
 */
export const 初判计时生效key = "enterprise.lead_verify_timeout.initial_since";
export const 九十拍生效key = "enterprise.lead_verify_timeout.nudge90_since";
/** E-1017 补发（90 后再提醒销售 + 直属上级一次）的生效记录：首遍扫描记下当时时刻；上线前已发过 90 的不补发 */
export const 补发生效key = "enterprise.lead_verify_timeout.remind_since";
const 记过坏值 = new Map<string, string>();
async function 读或记生效时刻(key: string, 现在: Date): Promise<Date> {
  let v = await getSetting<unknown>(key);
  if (v == null) {
    // 没有才建：并发的另一个进程先建了就读它的，不覆盖
    try {
      await prisma.setting.create({ data: { key, value: JSON.stringify(现在.toISOString()) } });
      invalidateSettingsCache();
      return 现在;
    } catch (err) {
      // 只认「别人先建了」（唯一键冲突 P2002）；其余错误照常抛，不悄悄按现在算
      if ((err as { code?: string })?.code !== "P2002") throw err;
      invalidateSettingsCache();
      v = await getSetting<unknown>(key);
    }
  }
  const t = typeof v === "string" ? new Date(v) : null;
  if (t && !Number.isNaN(t.getTime())) return t;
  if (v != null) {
    // 钟一分钟一遍：同一个坏值只报一次（照 reply-overdue 记过坏生效值）
    const 坏 = JSON.stringify(v);
    if (记过坏值.get(key) !== 坏) {
      记过坏值.set(key, 坏);
      console.warn(`[验证时限] ${key} 存的值解析不出时刻，不覆盖，先按现在算；请系统管理员改成 ISO 时刻`);
    }
  }
  return 现在;
}
const 本钟生效时刻 = (现在: Date) => 读或记生效时刻(验证时限生效key, 现在);
let 记过坏转生效值: string | null = null;

/** 没人可通知时的落定时刻：该提醒的那刻当作提醒已发，照 超时转出安排 往后排（落在不执行时段 = 下个工作日重新计时再 +30 分钟） */
export function 兜底落定时刻(起: Date): Date {
  let 虚 = 超时提醒到期(起);
  for (let i = 0; i < 20; i++) {
    const 安排 = 超时转出安排(虚);
    if (安排.种 === "转") return 安排.时;
    虚 = 安排.时;
  }
  return 虚;
}
/** 关着时被等的人为空的提示、开着但生效时刻读不出的提示：进程内同一条只打一次 */
const 已记无人 = new Set<string>();

/** E-1017：90 拍后终验仍缺有效沟通，再提醒销售 + 直属上级一次的键后缀（只此一次） */
const 补键后缀 = "补";
const 键头 = 通知键头; // 和代判核通知用同一个（lead-verify-creator.ts）

/** 一遍最多扫多少行（测试里传小的） */
export const 扫描上限 = 500;

/** E-496：被等的人这一轮几条线索验证提醒 / 自动落定 → 飞书 1 条（站内逐条照旧；几种都有分几段，含「卡住」）。客户原话「一律同一人同一轮一条」，卡住也进这一轮 */
const 提醒汇总种: 汇总种 = {
  种: "提醒", 类名: "线索验证待处理", kind: 验证时限通知种类,
  文: (条们) => ({ 标题: `${条们.length} 条线索验证待处理`, 正文: ["这几条重复咨询线索已等满时限，请按每条后面写的处理：", ...列项(条们).map((行, i) => { const 短 = i < 汇总列几项 ? (条们[i]?.附 as { 短?: string } | undefined)?.短 : undefined; return 短 ? `${行}（${短}）` : 行; })].join("\n"), 链接: "/projects" }),
};

export async function 验证时限扫一遍(现在: Date = new Date(), 上限: number = 扫描上限): Promise<验证时限明细> {
  const 明细: 验证时限明细 = { 提醒: 0, 落定: 0, 没落成: 0 };
  if (!企业版()) return 明细;
  await 刷新公司自定日();
  if (不执行(现在)) { 记夜扫没跑("验证时限"); return 明细; }
  try {
    if (!(await 超时自动转开着()) || (await 视图中跳过())) { 记夜扫没跑("验证时限"); return 明细; }
    const 转生效 = await 超时转生效时刻(现在);
    // 超时转生效时刻存坏了会回「现在」，起钟都早于它 = 这一遍全跳过：打一行日志（同一个坏值只一次），别静默
    if (转生效.getTime() === 现在.getTime()) {
      const 原 = await getSetting<unknown>(超时转生效key);
      if (原 != null && JSON.stringify(原) !== 记过坏转生效值) {
        记过坏转生效值 = JSON.stringify(原);
        console.warn(`[验证时限] ${超时转生效key} 存的值解析不出时刻，这一遍按现在算、所有在等的线索都不提醒不落定；请系统管理员改成 ISO 时刻`);
      }
    }
    const 生效 = new Date(Math.max((await 本钟生效时刻(现在)).getTime(), 转生效.getTime()));
    const 初判生效 = new Date(Math.max(生效.getTime(), (await 读或记生效时刻(初判计时生效key, 现在)).getTime()));
    const 九十生效 = await 读或记生效时刻(九十拍生效key, 现在);
    const 补发生效 = await 读或记生效时刻(补发生效key, 现在);
    const 项目条件 = { source: 重复咨询来源, phase: "线索", node: 有效线索节点, result: null, pooledAt: null, awaitAssignAt: null, deletedAt: null };
    const 行们 = await 看全部(() => prisma.entLeadVerify.findMany({
      where: {
        pending: { in: ["市场复核", "销售终验", "总管理终判"] },
        // 生效前就在等的行不进扫描，不占名额：起钟时刻只会是这三列之一（起钟时刻）
        OR: [{ verifiedAt: { gte: 生效 } }, { reviewedAt: { gte: 生效 } }, { ackedAt: { gte: 生效 } }],
        project: 项目条件,
      },
      include: { project: { select: { id: true, name: true, ownerId: true, creatorId: true, customer: 市场复核要读的.customer } } },
      orderBy: { updatedAt: "desc" },
      take: 上限,
    }));
    // E-1006：销售初判（线索分到销售、销售还没判）也计时：没有验证行，或验证行是「暂未判定」且没在等哪步
    // 起钟 = 建线索 / 最后一次分配·领取·转派 / 验证行更新里最晚的：这几样任何一样在初判生效之后都可能进来，先放进来，下面按算出的起钟再筛
    const 近分配 = await 看全部(() => prisma.entLeadAssign.findMany({ where: { createdAt: { gte: 初判生效 }, projectId: { not: null } }, select: { projectId: true }, distinct: ["projectId"], orderBy: { createdAt: "desc" }, take: 上限 }));
    const 初判条件 = { OR: [{ entLeadVerify: null }, { entLeadVerify: { pending: null, verdict: "暂未判定", finalResult: null, verifiedAt: null } }] };
    const 初判选 = { id: true, name: true, ownerId: true, creatorId: true, createdAt: true, customer: 市场复核要读的.customer, entLeadVerify: { select: { updatedAt: true } } } as const;
    const 初判前 = await 看全部(() => prisma.project.findMany({
      where: {
        ...项目条件,
        AND: [
          初判条件,
          { OR: [
            { createdAt: { gte: 初判生效 } },
            { entLeadVerify: { updatedAt: { gte: 初判生效 } } },
            { logs: { some: { kind: { in: ["transfer", "pool-claim"] }, at: { gte: 初判生效 } } } },
          ] },
        ],
      },
      select: 初判选,
      orderBy: { createdAt: "desc" },
      take: 上限,
    }));
    // 近分配的项目 id 可能很多：分段查，和上面的合并去重；两段各自已封顶 上限，合并后不再截（按建于截会把刚换手的老线索截掉）
    const 近分配项目 = await 看全部(() => 分段查(近分配.map((a) => a.projectId!), (段) => prisma.project.findMany({ where: { ...项目条件, AND: [初判条件, { id: { in: 段 } }] }, select: 初判选 })));
    const 初判们 = [...new Map([...初判前, ...近分配项目].map((p) => [p.id, p])).values()]
      .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
    const 换手们 = await 换手时刻们(初判们.map((p) => p.id));
    if (!行们.length && !初判们.length) return 明细;
    return await 在一轮里(async (轮) => {
    const org = await 读组织();
    const 交给 = await 无效交给(org);
    const 隐藏培育 = (await 生效组织规则()).阶段.隐藏潜客培育 === true;
    let 失败 = 0;
    let 首错: unknown;
    const 全部ids = [...行们.map((v) => v.projectId), ...初判们.map((p) => p.id)];
    const 并停 = await 跨并暂停中的项目(prisma, 全部ids, 现在);
    const 并重起 = await 跨并重新起算时刻们(prisma, 全部ids);
    type 条 = { id: string; name: string; 步: 验证钟步; 原起: Date | null; p: { id: string; ownerId: string; creatorId: string; 代判人?: string | null } };
    const 条们: 条[] = [];
    for (const v of 行们) {
      const 步 = 实际待(v.pending, 交给) as 待哪步 | null;
      if (步 !== "市场复核" && 步 !== "销售终验" && 步 !== "总管理终判") continue;
      条们.push({ id: v.projectId, name: v.project.name, 步, 原起: 起钟时刻(步, v), p: { ...v.project, 代判人: 初判代判者(v) } });
    }
    for (const p of 初判们) 条们.push({ id: p.id, name: p.name, 步: "销售初判", 原起: 步起点("销售初判", p.entLeadVerify ? { verifiedAt: null, reviewedAt: null, ackedAt: null, salesAck: null, updatedAt: p.entLeadVerify.updatedAt } : null, p.createdAt, 换手们.get(p.id)), p });
    for (const c of 条们) {
      try {
        if (并停.has(c.id) || !c.原起 || c.原起.getTime() < 生效.getTime()) continue;
        if (c.步 === "销售初判" && c.原起.getTime() < 初判生效.getTime()) continue; // 初判计时生效前就在等的老线索不进初判计时
        const 重起 = 并重起.get(c.id);
        const 起 = 并后起点(c.原起, 重起)!;
        const 旧节拍 = 起.getTime() < 九十生效.getTime(); // 90 拍生效前就在等的：仍按原 60 分钟提醒，不进 90 拍
        const 头 = 键头(c.id, 起);
        // 已发过的拍：键 头:30 / 头:60 / 头:90（旧键 头:提醒 = 30、头:再… = 60 也认），取最早那条的发出时刻
        const 发过 = await prisma.entNotice.findMany({ where: { kind: 验证时限通知种类, dedupeKey: { startsWith: `${头}:` } }, orderBy: { createdAt: "asc" }, select: { createdAt: true, dedupeKey: true } });
        const 已发: { 30?: Date; 60?: Date; 90?: Date } = {};
        let 已补 = false;
        for (const n of 发过) {
          const k = (n.dedupeKey ?? "").slice(头.length + 1);
          if (k === 补键后缀) { 已补 = true; continue; } // E-1017 的补发不算节拍
          const 拍: 节拍 = k === "30" || k === "提醒" ? "30" : k === "90" ? "90" : "60";
          if (!已发[拍]) 已发[拍] = n.createdAt;
        }
        const 拍 = 该发哪拍(起, 已发, 现在, 旧节拍);
        const 被等 = 被等们(org, c.步, c.p as Parameters<typeof 被等们>[2]);
        const 链接 = `/projects/${encodeURIComponent(c.id)}#lead-verify`;
        // E-1017：销售终验、有效沟通没填齐时，提醒销售的同时发给他的直属上级（在职才算；没有上级只发销售）
        const 加上级 = (人们: string[]) => [...new Set(人们.flatMap((id) => { const 上 = 直属上级of(org, id); return 上 && org.成员.has(上) ? [id, 上] : [id]; }))];
        // 页面给不给他判定按钮和这里是同一个判断（能拍板；企业版只看组织里的业务角色，不看账号 role）
        const 能判 = (id: string) => 能拍板({ id, role: "" }, c.步, c.p as Parameters<typeof 能拍板>[2], org);
        /**
         * 同一拍、同一个键（每人一条）：正文按这个人自己页面上有的按钮写；
         * 等复核、等最终确认能判但打不开这个项目的（按客户创建人找到的、无主线索复核人），链到 /projects 的「待复核的线索」去判，不放宽可见
         */
        const 发 = async (人们: string[], 话of: (id: string, 能: boolean, 待复核: boolean) => 提醒话, title: string, 键尾: string, 去列表 = false) => {
          const 打得开 = c.步 === "市场复核" || c.步 === "总管理终判" ? await 打得开项目的(人们, c.id) : null;
          let 数 = 0;
          // 去列表 = 90 分钟代判：代判人多半打不开项目，链到「待复核的线索」那一块直接判；自己能拍板的（系统管理员）照旧链项目页
          for (const id of new Set(人们)) {
            const 能 = 能判(id);
            const 待复核 = 能 && !!打得开 && !打得开.has(id);
            const 说 = 话of(id, 能, 待复核);
            数 += await 轮.记([id], 提醒汇总种, c.name, { kind: 验证时限通知种类, title, body: 说.话, link: 去列表 && !能 ? 代判列表链接 : 待复核 ? "/projects" : 链接, key: `${头}:${键尾}` }, 1, { 短: 说.短 });
          }
          return 数;
        };
        if (!拍) {
          // 90 通知已发给创建人、创建人因缺项代判不了（终验只能等销售补齐）：再提醒销售 + 直属上级一次（键 头:补），之后不再催
          if (c.步 === "销售终验" && 已发[90] && 已发[90].getTime() >= 补发生效.getTime() && !已补 && !旧节拍 && !不执行(现在)) {
            const 差 = await 代判缺有效沟通(c.id);
            if (差.length) {
              const n = await 发(加上级(被等), (id, 能) => (被等.includes(id) ? 本人提醒({ 步: c.步, 拍: "90", 差, 最后: true }) : 上级提醒({ 拍: "90", 差, 最后: true, 能拍板: 能 })), `线索验证待处理：${c.name}`, 补键后缀);
              明细.提醒 += n;
            }
          }
          continue;
        }
        const 代判排除 = 代判排除们(org, c.步, c.p as Parameters<typeof 代判排除们>[2]);
        // 判「有效」/「接受复核」要先填齐的（和页面灰按钮同一个函数）；复核、最终确认不看这几项
        const 差 = c.步 === "销售初判" || c.步 === "销售终验" ? await 代判缺有效沟通(c.id) : [];
        let 收 = 被等;
        let 话: Parameters<typeof 发>[1];
        if (拍 === "90" && c.步 !== "总管理终判") {
          const 代 = 解析代判人(org, c.p.creatorId, 代判排除);
          收 = 代.人们;
          const 步 = c.步;
          话 = (_, 能, 待复核) => 代判提醒({ 步, 差, 称: 代.称, 能拍板: 能, 隐藏培育, 待复核 });
        } else {
          if (c.步 === "销售终验" && 差.length) 收 = 加上级(被等);
          // 没有在职直属上级时不写「已同步提醒直属上级」
          const 有上级 = 收.length > 被等.length;
          话 = (id, 能, 待复核) => (被等.includes(id) ? 本人提醒({ 步: c.步, 拍, 差, 隐藏培育, 有上级, 待复核 }) : 上级提醒({ 拍, 差, 能拍板: 能 }));
        }
        const n = await 发(收, 话, 拍 === "90" && c.步 !== "总管理终判" ? `线索验证请你代判：${c.name}` : `线索验证待处理：${c.name}`, 拍, 拍 === "90" && c.步 !== "总管理终判");
        明细.提醒 += n;
        if (n === 0 && !已记无人.has(头)) {
          已记无人.add(头);
          console.warn(`[验证时限] ${c.id} 等${c.步}但没有可通知的人，没人会收到提醒`);
        }
      } catch (e) {
        明细.没落成++;
        失败++;
        if (失败 === 1) 首错 = e;
        console.error(`[验证时限] ${c.id} 出错，下一遍再试`, e);
      }
    }
    if (条们.length && 失败 === 条们.length) 记夜扫结果("验证时限", { e: 首错 }, 0);
    return 明细;
    });
  } catch (e) {
    console.error("[验证时限] 这一遍没扫成，下一遍再试", e);
    记夜扫结果("验证时限", { e }, 0); // 这里吞了错，外层看到的是成功，自己记一条
  }
  return 明细;
}

/** 钟上调的（每分钟一遍） */
export const 钟上验证时限 = 验证时限扫一遍;
