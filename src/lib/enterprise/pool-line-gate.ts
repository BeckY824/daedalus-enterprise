/**
 * AI 侧读项目、读跟进的统一出口（T-0803，P-公海-21 / E-881）：X³ 工具、客户页智能总结、战前速览、话术、项目下一步都从这里拿查询条件。
 *
 * 口径：别业务线的公海项目只让看到项目名和「在公海」。阶段、金额、下一步、跟进内容、有没有结束，直接看不到，
 * 也不能拿筛选、排序、分组、计数、比较试出来。所以一律**先排再取**，不是取出来再遮：
 *   - 项目()     不管问什么，别线公海项目整条不进查询。要列名字另走 别线项目名()
 *   - 别线项目名() 唯一能带出别线项目的地方，只回 id 和名字，按名字排；条件里出现名字以外的字段就一个都不回
 *   - 项目下的()  卡点、节点记录、回款、提成这些挂在项目下的表
 *   - 沟通()     同事写在别线项目上的排掉，自己写的留下；「问」里拿项目的阶段、金额这类去比时，自己写的那条也排掉（出不出现就说出了答案）
 *   - 沟通遮了几条() 供上层说实话：有跟进，但不显示；不能说成没跟进过
 * 默认从严：下面白名单没登记的字段一律当看不到，新加字段不用来改这里。
 * 判谁是别线不在这里（pool-line-view.ts）。口子一次算好整次复用，不逐行查库。
 * 守卫：tests/ent-t0803-gate-guard.test.ts，AI 侧直接查项目 / 跟进而没过口子的会红。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 项目不在公海, 项目在公海 } from "@/lib/project-core/pool-cond";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 沟通在别线话 } from "@/lib/biz-core/pool-line-ai";
import { 冷却内容不显示 } from "@/lib/biz-core/cooldown-talk-hide";
import { 非别线公海项目条件, 非别线沟通项目条件, 非别线项目沟通条件 } from "@/lib/biz-core/pool-line-view";

/** 别线公海项目看得到的列（只写在这一处）：按它们筛、排才列得出别线项目的名字 */
export const 别线项目看得到的列: ReadonlySet<string> = new Set(["id", "name"]);
/** 沟通和项目之间那张表（FollowUpProject）上能拿来比的列；node 是记沟通时项目在哪个节点，不在里面 */
const 挂表看得到的列: ReadonlySet<string> = new Set(["followUpId", "projectId"]);
const 连词 = new Set(["AND", "OR", "NOT", "is", "isNot", "some", "none", "every"]);

type 在哪 = "外" | "挂" | "项目";
/** 一份 where 里有没有拿项目的、白名单以外的字段去比 */
export function 用到别的项目列(w: unknown, 在: 在哪): boolean {
  if (Array.isArray(w)) return w.some((x) => 用到别的项目列(x, 在));
  if (!w || typeof w !== "object" || w instanceof Date) return false;
  return Object.entries(w).some(([k, v]) => {
    if (v === undefined) return false;
    if (连词.has(k)) return 用到别的项目列(v, 在);
    if (在 === "项目") return !别线项目看得到的列.has(k);
    if (k === "project" || k === "projects") return 用到别的项目列(v, "项目");
    if (k === "projectNode") return 用到别的项目列(v, "挂");
    return 在 === "挂" ? !挂表看得到的列.has(k) : 用到别的项目列(v, "外");
  });
}

const 并 = <W extends object>(...段: (W | null | undefined)[]): W => {
  const 有 = 段.filter((x): x is W => !!x && Object.keys(x).length > 0);
  return (有.length > 1 ? { AND: 有 } : (有[0] ?? {})) as W;
};

/** 收着时，回答里固定带的一句：不随查没查到变，不然这句话本身就成了答案 */
export const 别线项目不算说明 = "别业务线的公海项目不在结果和数字里：只能按名字找到、只给名字；阶段、金额、下一步、有没有结束都看不到，不要猜，也不要说成没有";

export type AI口 = {
  我: 谁;
  /** 这条规矩对他生效：开关开着、限在某条业务线。不生效时下面几个条件都原样返回 */
  收着: boolean;
  项目: (where?: Prisma.ProjectWhereInput) => Prisma.ProjectWhereInput;
  项目下的: <W extends object>(where: W) => W;
  /** @param 问 用户问的条件 @param 固定 系统自己加的可见范围（不是用户能换着试的） */
  沟通: (问: Prisma.FollowUpWhereInput, 固定?: Prisma.FollowUpWhereInput | null) => Prisma.FollowUpWhereInput;
  /** @param 固定 系统自己加的可见范围，不查列 */
  别线项目名: (条件: Prisma.ProjectWhereInput, 最多: number, 固定?: Prisma.ProjectWhereInput | null) => Promise<{ id: string; name: string }[]>;
  /** 只许按客户 / 可见范围数：带上关键词、日期去数，几条就成了答案 */
  沟通遮了几条: (customerId: string, 固定?: Prisma.FollowUpWhereInput | null) => Promise<number>;
  /** 一条都没剩时：真没跟进过回 null；其实有、只是都不显示，回那句实话 */
  沟通空话: (customerId: string, 固定: Prisma.FollowUpWhereInput | null, 剩: number) => Promise<string | null>;
};

export async function 开AI口(谁或id: 谁 | string): Promise<AI口> {
  const 我: 谁 = typeof 谁或id === "string" ? ((await prisma.user.findUnique({ where: { id: 谁或id }, select: { id: true, role: true } })) ?? { id: 谁或id }) : 谁或id;
  const [公海的, 挂的项目, 非别线沟通] = await Promise.all([非别线公海项目条件(我), 非别线沟通项目条件(我), 非别线项目沟通条件(我)]);
  const 照给: Prisma.ProjectWhereInput | null = 公海的 && { OR: [项目不在公海, 公海的] };
  const 沟通: AI口["沟通"] = (问, 固定) =>
    并(固定, 问, 非别线沟通, 挂的项目 && 用到别的项目列(问, "外") ? { OR: [{ projectNode: { is: null } }, { projectNode: { is: { project: { is: 挂的项目 } } } }] } : null);
  const 沟通遮了几条: AI口["沟通遮了几条"] = async (customerId, 固定) => {
    if (!非别线沟通) return 0;
    const [全, 给] = await Promise.all([prisma.followUp.count({ where: 并({ customerId }, 固定) }), prisma.followUp.count({ where: 沟通({ customerId }, 固定) })]);
    return 全 - 给;
  };
  return {
    我,
    收着: !!照给,
    项目: (where) => 并(where, 照给),
    项目下的: (where) => (照给 ? ({ AND: [where, { project: { is: 照给 } }] } as unknown as typeof where) : where),
    沟通,
    沟通遮了几条,
    沟通空话: async (customerId, 固定, 剩) => {
      if (剩) return null;
      if (await 沟通遮了几条(customerId, 固定)) return 沟通在别线话;
      // 查得到却一条没剩 = 本人回避期内的都收了（AI可读沟通，T-0804）
      return (await prisma.followUp.count({ where: 沟通({ customerId }, 固定) })) ? `有跟进，但${冷却内容不显示}` : null;
    },
    别线项目名: async (条件, 最多, 固定) => {
      if (!公海的 || 最多 <= 0 || 用到别的项目列(条件, "项目")) return [];
      const 基 = 并(条件, 固定, 项目在公海);
      // 「别线」没有能直接写进 where 的反面（NOT 碰上空值会漏），两句取回来相减；看全部只用于后一句，前一句照看得到的范围
      const [全, 本线] = await Promise.all([
        prisma.project.findMany({ where: 基, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
        看全部(() => prisma.project.findMany({ where: 并(基, 公海的), select: { id: true } })),
      ]);
      const 给 = new Set(本线.map((p) => p.id));
      return 全.filter((p) => !给.has(p.id)).slice(0, 最多);
    },
  };
}
