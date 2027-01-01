/**
 * query_metric 签约金额 / 单数的「口径 + 没登记签订日期笔数 + 组成明细」那一段（E-1302 / E-1303）。
 * 从 tools.ts 拆出来：tools.ts 在文件行数基线里只减不增。
 */
import { 签约日期开着 } from "@/lib/project-core/sign-date-on";
import { prisma, defaultClient } from "../prisma";
import { 签约金额看不到话, 带待核话 } from "./records-reply";
import { 待核角标说明 } from "@/lib/project-core/amount-pending-words";
import { 分段查 } from "@/lib/sql-chunk";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask"; import { 记客户 } from "@/lib/biz-core/name-mask";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 未删条件 } from "@/lib/biz-core/soft-delete-core";
import { 别线公海只给名 } from "@/lib/biz-core/pool-line-view";
import type { AI口 } from "@/lib/biz-core/pool-line-gate";
import { 非历史创建人账号 } from "../pool";
import { 签约口径说明 } from "../report-query";
import { 未分配话 } from "./answer-totals";
import { 数未填签约日期 } from "@/lib/enterprise/home-cards-db";
import { 统计起算条件, 读统计起算日 } from "@/lib/biz-core/stats-start";
import { 起算说明话 } from "@/lib/biz-core/stats-start-pure";
import type { 签约组成 } from "@/lib/agent/report-run";
import { 已转行键, 看不到的签约话 } from "../project/sign-stats-db";
import { 教练用户where } from "./coach-people";
import type { QuerySpec } from "../report-query";

export const 组成上限 = 30;

/**
 * 「负责人」参数（签约金额 / 单数追问某个人的数怎么来的）：名字换成 id 塞进 spec.ownerIds，总数、拆分、组成都只算他名下的。
 * 查不到 / 重名要说清，不替人选一位。没权限看他的单不另判：范围由库里的可见规则收，查出 0 笔时在组成回答里说「没查到可见的」。
 */
export async function 指定负责人(args: Record<string, unknown>, spec: QuerySpec, 我?: string): Promise<{ spec: QuerySpec; 回?: { summary: string; data: Record<string, unknown> }; 负责人名?: string }> {
  const 名 = typeof args.负责人 === "string" ? args.负责人.trim() : "";
  if (!名) return { spec };
  const 回 = (summary: string, error: string) => ({ spec, 回: { summary, data: { error } } });
  if (spec.metric !== "contract_amount" && spec.metric !== "contract_count") return 回("负责人只能配签约指标", "「负责人」参数只用于签约金额 / 签约单数；别的指标按「销售」拆分看每个人的数");
  const 教练 = 我 ? await 教练用户where(我, true) : {}; // 设了名单的销售教练只认名单里的人（T-0528）；销售管理的名册范围只管成员名册，指标按负责人不限
  let 们 = await prisma.user.findMany({ where: { name: 名, ...非历史创建人账号, ...教练 }, select: { id: true, name: true } });
  if (!们.length) 们 = await prisma.user.findMany({ where: { name: { contains: 名 }, ...非历史创建人账号, ...教练 }, select: { id: true, name: true } });
  if (!们.length) return 我 && Object.keys(教练).length
    ? 回(`你能看的同事里没有叫${名}的`, `你能看的同事里没有叫「${名}」的。换个写法，或先用 query_records 查「同事」表看你能看的人。`)
    : 回(`没有叫${名}的同事`, `没有叫「${名}」的同事。换个写法，或先用 query_records 查「同事」表看全名。`);
  const 不同名 = [...new Set(们.map((u) => u.name))];
  if (们.length > 1)
    return 回(`叫${名}的同事不止一位`, 不同名.length === 1
      ? `有 ${们.length} 位同事都叫「${不同名[0]}」，这里分不出是哪一位：不要替用户选一位，请用户补充（比如所在部门），或按「销售」拆分看每个人的数。`
      : `「${名}」对上了 ${不同名.length} 位同事（${不同名.slice(0, 5).join("、")}${不同名.length > 5 ? " 等" : ""}）：请用户说明是哪一位，再用全名查。`);
  return { spec: { ...spec, ownerIds: [们[0].id] }, 负责人名: 们[0].name };
}

/** 232：订单阶段、没填签约日期、也没有进订单记录的单数（业绩没数它们）：同首页「还没填」N，按这个人看得到的范围 */
async function 没算进业绩数(我: string, 口?: AI口): Promise<number> {
  const u = await prisma.user.findUnique({ where: { id: 我 }, select: { id: true, role: true } });
  return u ? 数未填签约日期(u, undefined, 口?.收着 ? 口.项目() : undefined) : 0;
}

/** 签约金额里「金额待核」的单数（T-0955）：看不到金额的在取数时就没标 */
export const 待核数of = (组成: Pick<签约组成, "笔们">): number => 组成.笔们.filter((x) => x.待核).length;

/** 一单多份合同、币种不止一种时怎么读明细（T-1034） */
const 别币话 = "有的单多份合同币种不同：「金额」只是主币种那份，别的币种在「其他币种金额」里";

/** 按项目口径的签约指标多给模型的几格；想看 = 追问「怎么来的」时才列明细（listParts） */
export async function 签约组成回答(全组成: 签约组成, 金额: boolean, 想看: boolean, 谁?: { 我: string; 负责人名?: string; 口?: AI口 }): Promise<Record<string, unknown>> {
  // 别线公海项目取数时就排掉了，笔数、金额、明细里都没有（pool-line-gate.ts，T-0803）。这里只管客户在别线公海、项目没进公海的：不列行、只报笔数，自己负责的照旧只列名字
  const 别客 = 想看 && 谁 ? await 别线公海只给名(谁.我, 全组成.笔们.map((x) => x.customerId)) : new Set<string>();
  const 是别线 = (x: { customerId: string }) => 别客.has(x.customerId);
  const 组成 = { ...全组成, 笔们: 全组成.笔们.filter((x) => !是别线(x) || (x.ownerId === 谁?.我 && !x.pooledAt)) };
  const 藏 = 全组成.看不到的单数 ?? 0;
  const 没列 = 全组成.笔们.length - 组成.笔们.length;
  // 两种币不混排：先列笔数最多的币种，同一币种内金额从大到小（USD 的 1500 和 CNY 的 1000 不能比大小）
  const 币数 = new Map<string, number>();
  for (const x of 组成.笔们) 币数.set(x.币种 ?? "", (币数.get(x.币种 ?? "") ?? 0) + 1);
  const 多币 = 金额 && 币数.size > 1;
  // 主币种都一样、只有补充协议是外币的，也要提示不能相加（T-1034）
  const 有别币 = 金额 && 组成.笔们.some((x) => x.别币?.length);
  const 笔 = [...组成.笔们].sort((a, b) => (多币 ? (币数.get(b.币种 ?? "") ?? 0) - (币数.get(a.币种 ?? "") ?? 0) || (a.币种 ?? "").localeCompare(b.币种 ?? "") : 0) || (金额 ? (b.金额 ?? 0) - (a.金额 ?? 0) : 0) || b.进订单日.localeCompare(a.进订单日));
  const 列 = 笔.slice(0, 组成上限);
  const 没算 = 谁 && 签约日期开着() ? await 没算进业绩数(谁.我, 谁.口) : 0;
  const 起算话 = (await 统计起算条件()) ? 起算说明话(await 读统计起算日()) : "";
  const 看 = 想看 ? await 看得到的客户(列.map((x) => x.customerId)) : null;
  const 客户们 = 想看 ? await 分段查([...new Set(列.map((x) => x.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } })) : [];
  const 客户名们 = new Map(客户们.map((c) => [c.id, c]));
  const 人名们 = 想看 ? new Map((await 分段查([...new Set(列.flatMap((x) => [x.ownerId, x.签约负责人 ?? x.ownerId]))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name])) : null;
  const 别线笔数 = 列.filter(是别线).length;
  return {
    口径: 签约口径说明(组成.金额口径 ?? "预计成交金额"),
    ...(谁?.负责人名 ? { 负责人: 谁.负责人名, ...(组成.总笔数 === 0 && 组成.不计金额笔数 === 0 ? { 负责人说明: "看不到（权限）：按这个负责人没查到你看得到的订单，他名下这段时间没有进订单的单，或这些单你没有权限看；回答第一句说「看不到」，不要先报 0 元 / 0 单，也不是金额为 0；不要说成他没有业绩；他若已离职（账号停用）历史单仍可查，照说「已离职」，不要说查不到" } : {}) } : {}),
    总笔数: 组成.总笔数,
    项目上没填签约日期的笔数: 组成.没填签约日期 ?? 0,
    没填签约日期的说明: 组成.没填签约日期 ? `其中 ${组成.没填签约日期} 单暂按进订单那天算（还没填签约日期）；要补上请对应的负责人在项目详情里填「签约日期」` : 藏 ? "你看得到的这些单都填了签约日期" : "进了订单的这些单都填了签约日期",
    ...(藏 ? { 已转给同事的单说明: `总笔数里${看不到的签约话(藏).replace(/^另有/, "有")}；笔数和金额合计已经算上，只报数，不要猜是哪几单` } : {}),
    ...(全组成.没算的已转单数 ? { 没算进来的单: "另有已转给同事的单没算进来（带着客户筛选，看不到它们合不合条件）" } : {}),
    没算进业绩的笔数: 没算,
    没算进业绩的说明: 没算 ? `另有 ${没算} 单（你看得到的订单阶段老订单，导入时就在订单、没有进订单记录）没填签约日期，${没算} 单没算进业绩；填了签约日期才会算，不分时间段${起算话}` : "订单阶段的老订单都已填签约日期，没有漏算的",
    ...(起算话 ? { 起算说明: 起算话.replace(/^；/, "") } : {}),
    订单备注没登记签订日期的笔数: 组成.没登记签订日期,
    订单备注登记了签订日期的笔数: 组成.总笔数 - 藏 - 组成.没登记签订日期,
    ...(金额 && 待核数of(全组成) ? { 金额待核说明: 带待核话("上面的签约金额合计", 待核数of(全组成)) } : {}),
    ...(金额 && 组成.金额被遮笔数 ? { 金额看不到的说明: 签约金额看不到话(组成.金额被遮笔数) } : {}),
    ...(金额 && 组成.不计金额笔数 ? { 进了订单但金额不计的笔数: 组成.不计金额笔数, 不计原因: "结局是异常状态，或只因创建人看得到（不给金额）" } : {}),
    ...(想看
      ? {
          组成: 列.map((x) => {
            const 客 = 客户名们.get(x.customerId);
            const 露 = 看!.has(x.customerId) && !!客;
            const 在公海 = !!客?.pool;
            const 项目 = 露 ? 公海名打码(x.项目名, 在公海) : "（项目对你不可见）";
            const 客名 = 露 && 客 ? 公海名打码(客户显名(客), 在公海) : "（客户对你不可见）";
            if (露 && 是别线(x)) return { 项目, 客户: 客名, 说明: "别业务线的公海客户：只给名字，不给负责人、金额和日期" };
            return {
              项目,
              客户: 客名,
              负责人: x.pooledAt ? "公海" : 人名们!.get(x.ownerId) ?? "已不在的成员",
              ...(x.签约负责人 && (x.pooledAt || x.签约负责人 !== x.ownerId) ? { 签约那天的负责人: 人名们!.get(x.签约负责人) ?? "已不在的成员" } : {}),
              算在哪天: x.进订单日,
              签约日期: x.签约日期 ?? "还没填（暂按点进订单那天算）",
              ...(金额 ? { 金额: x.金额, 币种: x.币种, ...(x.别币?.length ? { 其他币种金额: x.别币 } : {}), ...(x.待核 ? { 金额待核: 待核角标说明 } : {}), ...(x.只进合计 ? { 金额说明: "已转给同事，单笔金额不给你看；合计里算了" } : {}) } : {}),
              预计成交日期: x.预计成交,
              订单备注签订日期: x.签订日期 ?? "没登记",
            };
          }).map((行, i) => 记客户(行, 列[i].customerId)), // 打码按哪位客户认（T-1099）
          已列出: 列.length,
          ...(多币 ? { 币种说明: "有两种以上币种：按币种分开排（先列笔数最多的币种，同币种内金额从大到小），不同币种的金额不能比大小、不能相加" + (有别币 ? `；${别币话}` : "") } : 有别币 ? { 币种说明: `${别币话}，不同币种的金额不能比大小、不能相加` } : {}),
          ...(没列 ? { 没列出说明: `总笔数里有 ${没列} 笔是别业务线公海客户的，只报笔数，没列出名字和金额，所以这里的金额加起来不等于总数` } : 别线笔数 ? { 别线说明: `其中 ${别线笔数} 笔是别业务线的公海客户，只给了名字、没给金额，所以这里的金额加起来不等于总数` } : {}),
          ...(笔.length > 列.length ? { 组成说明: `只列了${金额 ? (多币 ? "按币种分开排在前面的" : "金额最大的") : "最近点进订单的"}${列.length}笔，共${笔.length}笔；其余没列，不要把这${列.length}笔说成全部` } : {}),
        }
      : { 怎么来的: "追问「这个数怎么来的」时，带 listParts: true 再查一次，列出组成这个数的那几笔；问的是某一个人时再加 负责人（他的全名）" }),
  };
}

/**
 * query_metric 一次最多列 12 行（按月是最近 12 个月）；列不全时写明只列了几行、共几行，不让模型拿一部分下全部结论。
 * T-0858：签约金额按币种分行，同一个人 / 渠道会占两行以上。个数按分组键（人 / 渠道 id）数，不按行数，也不按名字（会重名）；
 * 截断也按个截（前 12 个的各币种行都在），不把一个人截成半个。行带分组键（runQuery 带键）才认得出，交出去前去掉。
 * 「未填/未分配」不是一个人 / 渠道：不算进个数、不占 12 个的位置，有就列出来，说成「N 个，另有未分配一行」。
 * 话里只说个数、不说行数（行数和个数不一样时）：两个总数摆在一起模型会念错。
 */
export function 只列一部分<R extends { label: string; key?: string; currency?: string }>(带键行: R[], 按月: boolean, 认: (行: Omit<R, "key">, 键: string) => Omit<R, "key"> = (行) => 行): { shown: Omit<R, "key">[]; truncation: string | null; 共几个: number; 列几个: number; 未分行: number; 已转行: number; 行数话: string } {
  const 谁 = (r: R, i: number) => (按月 ? r.label.slice(0, 7) : r.key === undefined ? `#${i}` : r.currency ? r.key.slice(0, r.key.lastIndexOf("|")) : r.key);
  const 键们 = 带键行.map(谁);
  const 是未分 = (k: string) => !按月 && (k === "__none__" || k === 已转行键); // 已转给同事的单也不是一个渠道
  const 组们 = [...new Set(键们)].filter((k) => !是未分(k));
  const 列组 = new Set(按月 ? 组们.slice(-12) : 组们.slice(0, 12));
  const 去键 = (行: R): Omit<R, "key"> => { const { key, ...r } = 行, 键 = key ?? (行 as R & { 组键?: string }).组键; return 键 === undefined ? r : 认(r, 键); };
  const shown = 带键行.filter((_, i) => 列组.has(键们[i]) || 是未分(键们[i])).map(去键);
  const 总 = 带键行.length;
  const 共 = 组们.length, 列 = 列组.size;
  const 未分行 = 键们.filter(是未分).length, 已转行 = 键们.filter((k) => k === 已转行键).length;
  const 数 = { shown, 共几个: 共, 列几个: 列, 未分行, 已转行 };
  // 不分组（键是 __all__）的几行只是几种币，不说「几个」
  const 分币 = !按月 && 共 < 总 - 未分行 && 组们[0] !== "__all__";
  const 另 = 未分配话(未分行, 已转行);
  const 说个数 = 分币 || 未分行 > 0;
  const 行数 = !说个数 ? `${总} 行` : 共 ? `${共} 个${分币 ? "（同一个有几种币就分成几行）" : ""}${另}` : 另.slice(3);
  if (总 <= shown.length) return { ...数, truncation: null, 行数话: 行数 };
  return {
    ...数,
    行数话: 行数 + (按月 ? `（只列了有数据的最近 12 个月，共 ${共} 个月）` : 说个数 ? `（只看了前${列}个，共${共}个）` : `（只看了前${shown.length}行，共${总}行）`),
    truncation: 按月
      ? `只列了有数据的最近12个月（共${共}个月），更早月份请指定起止日期查询；列出的这几行不是全部月份，有合计的，合计的范围看「合计范围」`
      : 说个数
        ? `只列了数值排在前面的${列}个${分币 ? "（同一个按币种分成几行，都列了）" : ""}${另}，完整范围共${共}个${另}；其余${共 - 列}个没看，不要拿这${列}个下「全部」的结论，回答里写明「共${共}个，只列了前${列}个${另}」，个数不要按行数说`
        : `只列了数值最高的${shown.length}行，完整范围共${总}行；其余${总 - shown.length}行没看，不要拿这${shown.length}行下「全部」的结论，回答里写明「只列了前${shown.length}行」`,
  };
}

/**
 * 不带「负责人」、按销售分组或合计的签约指标：有同事名下有订单、但这个人的订单不在他的可见范围里时，那位同事不会出现在行里，
 * 模型就说成「他 0 元」。这里数出有几位（不点名），告诉模型是「您看不到」。只加说明，可见范围仍是库里那一层（带范围的 prisma 对比不限定的 defaultClient）。
 */
export async function 看不到业绩的人(spec: QuerySpec, 指定名?: string): Promise<Record<string, unknown>> {
  if (指定名 || spec.ownerIds) return {};
  if (spec.metric !== "contract_amount" && spec.metric !== "contract_count") return {};
  if (spec.groupBy && spec.groupBy !== "sales") return {};
  // 两边同一口径：未删（含共享确认借的软删）、订单阶段、不在公海；「全部」不走带范围客户端，所以未删条件在这里显式并上
  const 条 = { where: { phase: "订单", ...项目不在公海, ...未删条件("Project") }, select: { ownerId: true }, distinct: ["ownerId" as const] };
  const [全, 看] = await Promise.all([defaultClient.project.findMany(条), prisma.project.findMany(条)]);
  const 见 = new Set(看.map((p) => p.ownerId));
  if (!全.some((p) => !见.has(p.ownerId))) return {};
  return { 看不到业绩的人: "有同事名下的业绩您没有权限看，没算在上面的行和合计里（不限时间段）；用户问到某位不在行里的同事时，第一句说「看不到（权限）」，不要说他 0 元 / 0 单，也不要说他没有业绩；不要自己编人数" };
}
