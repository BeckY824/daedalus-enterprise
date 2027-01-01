/**
 * 线索流失细分（P-界面-66，客户 E-339）：结局「线索流失」的项目再分三类——项目合并 / 重复线索 / 其他线索流失。
 * 看板拆列（lib/project/list.ts 拆流失组）用；数据页线索瀑布、结局分布、项目详情那几处（第二段）也接这一个，口径只有一份。
 *
 * - 项目合并：这个项目作为被并方（fromId）有一张状态「已合并」的项目合并单（EntCustomerMerge kind = 项目）。
 * - 重复线索：线索验证终判「无效线索」、无效原因是「重复线索」；没有（对得上的）终判时，手动结束为线索流失、无效原因选了「重复线索」也算。
 *   「重复线索」按字典同一项认（cust-status-auto-db.ts 重复线索名们：字典 dict-invalid-5 现在的名字 + 原名，改过名也照认）。
 * - 同一项目只归一类：已并掉的只算项目合并；否则有终判按终判（终判的原因不是重复线索 = 其他，不再看手动原因），没终判按手动原因。
 * - 归列要和「这一次结束」对得上：合并单的时间 / 终判的时间 / 那一条手动结束的节点变更时间，和项目 closedAt 相差不超过 归列容差毫秒 才算。
 *   收掉的边角：判过重复线索（或并过）、后来改回进程、再被普通关成线索流失——那次的 closedAt 是新的，旧的终判 / 合并单对不上，按这次手动的原因归。
 *   不加字段、不改历史：撤回合并（单子变已撤回、项目回原结局）、改回进程（结局清掉）的项目下次读就自动回原列。
 * - closedAt 空着的线索流失（老数据）：什么都对不上，归其他线索流失。
 * - 一批 500 个分段查，每段三句（合并单、线索验证、手动结束的节点变更），不按项目查。读的是这几个项目自己的单子和留痕，
 *   调用方已按可见范围筛过项目，这里包 看全部，不再被限定滤掉。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 重复线索名们, 类是重复线索 } from "@/lib/biz-core/cust-status-auto-db";
import { 有效类别们, 留痕号, 留痕原文, 无效说明前缀 } from "@/lib/biz-core/reason-class-read";
import { 项目单 } from "@/lib/biz-core/project-merge-guard";

export type 流失细分 = "项目合并" | "重复线索" | "其他线索流失";

/**
 * 合并单 / 终判 / 手动结束的时间和项目 closedAt 最多差多少还算「同一次结束」（毫秒）：2 分钟。
 * - 项目合并（project-merge.ts 执行项目合并）：closedAt、合并单 at、终判 finalAt 写的是同一个 现在，差 0。
 * - 线索验证判死（lead-verify.ts 判死）：verifiedAt / reviewedAt / finalAt 是进事务前 new Date() 取的，closedAt 是事务里另取的；
 *   查完再写 排队最多等 10 秒、单次最长 15 秒、撞上别的写入最多重来 3 轮，最坏约 75 秒，2 分钟兜得住。
 * - 手动结束（db.ts 改节点 / 终止进程）：closedAt 和节点变更那一行在同一个事务里，差几毫秒。
 * 改回进程再关成线索流失要在 2 分钟内做完才会被误认，实际碰不到。
 */
export const 归列容差毫秒 = 2 * 60 * 1000;

const 一批 = 500;
const 无效原因前缀 = "无效原因：";

type 读库 = Pick<Prisma.TransactionClient, "entCustomerMerge" | "entLeadVerify" | "projectNodeLog" | "entDictItem" | "entReasonClass">;
type 时刻 = Date | string | null | undefined;

const 毫秒 = (t: 时刻): number | null => {
  if (t == null) return null;
  const n = (t instanceof Date ? t : new Date(t)).getTime();
  return Number.isNaN(n) ? null : n;
};
const 对得上 = (a: number | null, b: number | null) => a != null && b != null && Math.abs(a - b) <= 归列容差毫秒;

/** 节点变更备注里的无效原因：「无效原因：X」开头那一段（手动结束是 X + 换行 + 补充，判死 / 合并是 X + 「；」+ 说明） */
export function 备注里的无效原因(reason: string | null | undefined): string | null {
  if (!reason || !reason.startsWith(无效原因前缀)) return null;
  const 值 = reason.slice(无效原因前缀.length).split(/[\n；]/)[0]?.trim();
  return 值 || null;
}

/**
 * 一批项目各归哪一类：只回结局是「线索流失」的那几个（别的结局不在回的 Map 里）。
 * 名们 = 重复线索名们() 读好的（一页里多处调用时只读一次字典），不传现读。
 */
export async function 线索流失细分(
  项目们: readonly { id: string; result: string | null; closedAt: 时刻 }[],
  选项: { db?: 读库; 名们?: readonly string[] } = {},
): Promise<Map<string, 流失细分>> {
  return new Map([...(await 线索流失细分详(项目们, 选项))].map(([id, d]) => [id, d.类]));
}

/**
 * 同 线索流失细分，另带 终判：这一次结束对得上一条线索验证终判（判死 / 合并写的那条）。
 * 数据页线索瀑布用它把「其他线索流失」再分成判无效（终判的原因不是重复线索）和手动点的线索流失——同一份判定，不另对一遍时间。
 */
export type 流失细分详 = { 类: 流失细分; 终判: boolean };
export async function 线索流失细分详(
  项目们: readonly { id: string; result: string | null; closedAt: 时刻 }[],
  选项: { db?: 读库; 名们?: readonly string[] } = {},
): Promise<Map<string, 流失细分详>> {
  const 出 = new Map<string, 流失细分详>();
  const 流失 = 项目们.filter((p) => p.result === "线索流失");
  if (!流失.length) return 出;
  const db = 选项.db ?? prisma;
  return 看全部(async () => {
    const 名 = new Set((选项.名们 ?? (await 重复线索名们(db))).map((n) => n.trim()));
    for (let i = 0; i < 流失.length; i += 一批) {
      const 段 = 流失.slice(i, i + 一批);
      const ids = 段.map((p) => p.id);
      const [单们, 验证们, 手动们] = await Promise.all([
        db.entCustomerMerge.findMany({ where: { kind: 项目单, status: "已合并", fromId: { in: ids } }, select: { fromId: true, at: true } }),
        db.entLeadVerify.findMany({
          where: { projectId: { in: ids }, finalResult: "无效线索" },
          select: { projectId: true, invalidReason: true, verifiedAt: true, reviewedAt: true, finalAt: true },
        }),
        db.projectNodeLog.findMany({
          where: { projectId: { in: ids }, toResult: "线索流失", OR: [{ reason: { startsWith: 无效原因前缀 } }, { reason: { startsWith: 无效说明前缀 } }] },
          select: { id: true, projectId: true, at: true, reason: true },
        }),
      ]);
      const 并 = new Map<string, number[]>();
      for (const d of 单们) 并.set(d.fromId, [...(并.get(d.fromId) ?? []), d.at.getTime()]);
      const 验 = new Map(验证们.map((v) => [v.projectId, v]));
      // T-1086：手写的认类别行（「无效说明：」开头的只认类别行），没有类别行的老数据照旧认名字
      const 验类 = await 有效类别们(db, "判无效", 验证们.map((v) => ({ sourceId: v.projectId, 原文: v.invalidReason })));
      const 痕类 = await 有效类别们(db, "判无效", 手动们.map((l) => ({ sourceId: 留痕号(l.projectId, l.id), 原文: 留痕原文(l.reason) })));
      const 手 = new Map<string, { at: number; 重复: boolean }[]>();
      for (const l of 手动们) {
        const 原因 = 备注里的无效原因(l.reason);
        const 重复 = l.reason?.startsWith(无效说明前缀) ? 类是重复线索(痕类.get(留痕号(l.projectId, l.id)) ?? null, [...名]) : !!原因 && 名.has(原因);
        手.set(l.projectId, [...(手.get(l.projectId) ?? []), { at: l.at.getTime(), 重复 }]);
      }
      for (const p of 段) {
        const 关 = 毫秒(p.closedAt);
        if ((并.get(p.id) ?? []).some((t) => 对得上(t, 关))) { 出.set(p.id, { 类: "项目合并", 终判: false }); continue; }
        const v = 验.get(p.id);
        // 终判那一刻：判死的那一步写的时间（初判即终判 verifiedAt、市场复核 reviewedAt、总管理终判 / 合并 finalAt），取最晚的
        const 判时 = v ? Math.max(...[v.verifiedAt, v.reviewedAt, v.finalAt].map((t) => 毫秒(t) ?? -Infinity)) : null;
        if (v && 对得上(Number.isFinite(判时) ? 判时 : null, 关)) {
          const k = 验类.get(p.id);
          const 重复 = k === undefined ? v.invalidReason != null && 名.has(v.invalidReason.trim()) : 类是重复线索(k, [...名]);
          出.set(p.id, { 类: 重复 ? "重复线索" : "其他线索流失", 终判: true });
          continue;
        }
        // 没终判（或终判是以前那一次的）：按这一次结束的那条节点变更里选的无效原因；同一刻有几条取最近的
        const 这次 = (手.get(p.id) ?? []).filter((l) => 对得上(l.at, 关)).sort((a, b) => b.at - a.at)[0];
        出.set(p.id, { 类: 这次?.重复 ? "重复线索" : "其他线索流失", 终判: false });
      }
    }
    return 出;
  });
}

/**
 * 可能不是「手动点的其他线索流失」的项目（库里条件，数据页按它先筛一遍再交 线索流失细分详 判，不把看得到的全部线索流失都读进内存）：
 * 结局线索流失，且 有已合并的项目合并单（被并方）/ 线索验证终判无效线索 / 有一条改到线索流失、备注带「无效原因：」且写着重复线索某个名字的节点变更。
 * 是 线索流失细分详 三条路的宽松版（只放宽、不收紧）：不在这里面的，那边一定判成 { 其他线索流失, 终判: false }，所以先筛再判和全量判结果一样。
 * 合并单不和项目连表，先取已合并的被并方 id（合并单条数小）；包 看全部，同 线索流失细分详
 *
 * 取回的是「where 里的候选行」，分两部分取、按 id 合并去重（同一个项目可能两边都中）：
 *   - 主条件：线索流失 + （终判无效 / 重复线索节点变更），一句，条件里不带 id 名单；
 *   - 被并方：已并掉的 id 按 分段查 每段 500 个另取（`id in` 超 999 个值又碰上限定层自带的 OR pooledAt not null 会 P2029，Prisma 不拆批），
 *     不管并掉多少个都不放宽成「全部线索流失」，读的行数只和候选个数有关。
 * select 不带 id 也会补上（合并去重要用）。
 */
export async function 细分候选行<S extends Prisma.ProjectSelect>(where: Prisma.ProjectWhereInput, select: S, 选项: { db?: Pick<读库, "entCustomerMerge" | "entDictItem">; 名们?: readonly string[] } = {}): Promise<Prisma.ProjectGetPayload<{ select: S }>[]> {
  const db = 选项.db ?? prisma;
  const { 主, 并掉的ids } = await 看全部(async () => {
    const [并掉的, 名们] = await Promise.all([
      db.entCustomerMerge.findMany({ where: { kind: 项目单, status: "已合并" }, select: { fromId: true } }),
      选项.名们 ? Promise.resolve(选项.名们) : 重复线索名们(db),
    ]);
    const 名 = [...new Set(名们.map((n) => n.trim()).filter(Boolean))];
    const OR: Prisma.ProjectWhereInput[] = [
      { entLeadVerify: { is: { finalResult: "无效线索" } } },
      ...(名.length ? [{ logs: { some: { toResult: "线索流失", OR: 名.map((n) => ({ reason: { startsWith: 无效原因前缀, contains: n } })) } } }] : []),
      // 手写的结束原因归没归成重复线索在类别表里，条件里不连表，整批放进候选
      { logs: { some: { toResult: "线索流失", reason: { startsWith: 无效说明前缀 } } } },
    ];
    return { 主: { result: "线索流失", OR } as Prisma.ProjectWhereInput, 并掉的ids: [...new Set(并掉的.map((d) => d.fromId))] };
  });
  const 选 = { ...select, id: true } as S & { id: true };
  type 行 = Prisma.ProjectGetPayload<{ select: S }> & { id: string };
  const 主行 = (await prisma.project.findMany({ where: { AND: [where, 主] }, select: 选 })) as unknown as 行[];
  const 并行 = (await 分段查(并掉的ids, (段) => prisma.project.findMany({ where: { AND: [where, { result: "线索流失", id: { in: 段 } }] }, select: 选 }))) as unknown as 行[];
  const 见 = new Set<string>();
  return [...主行, ...并行].filter((r) => (见.has(r.id) ? false : (见.add(r.id), true)));
}
