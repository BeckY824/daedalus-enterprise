/**
 * 参考底价减负（T-1683）：哪些单不用财务填参考底价、哪些到交付结清才要。判断只放这一处。
 *   - 历史项目：导入进来的（有导入批次或导入时间，导入程序只写后一样），或建立时间早于组织规则「超时回收.起算日」（没设起算日只认导入）
 *   - 标品：产品需求非空且每一项都是固定的三类标品（认默认名和这三个固定选项现在的叫法）
 * 调用方自己先看财务板块开关：关着不该进来
 */
import { beijingDay } from "@/lib/business-clock"; import { 事务里读 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 事务里读组织规则 } from "@/lib/project-core/org-rules-store";
import { 读产品需求 } from "@/lib/project/profile-rules";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 请求内记住 } from "@/lib/request-memo";

export type 底价情况 = { 历史: boolean; 类: "标品" | "非标" | "没选" };
type 读库 = Pick<包库型<"财务">, "setting" | "entDictItem">;
type 单库 = 读库 & Pick<包库型<"财务">, "project">;
type 项目行 = { id: string; importBatch: string | null; importedAt: Date | string | null; createdAt: Date | string; productNeeds: string | null };

const 标品默认名 = ["常规标品", "硬件标品", "内容标品"];
const 标品号 = ["dict-projProduct-0", "dict-projProduct-1", "dict-projProduct-2"];

export const 是历史项目 = (p: Pick<项目行, "importBatch" | "importedAt" | "createdAt">, 起算日: string | null): boolean =>
  !!p.importBatch || !!p.importedAt || (!!起算日 && beijingDay(new Date(p.createdAt)) < 起算日);

/** 方案敲定这一步（和首款）不要参考底价 */
export const 免参考底价 = (x: 底价情况): boolean => x.历史 || x.类 === "标品";
/** 历史项目挪到交付结清才要；标品一律不要 */
export const 结清要底价 = (x: 底价情况): boolean => x.历史 && x.类 !== "标品";

export async function 底价情况们(项目们: readonly 项目行[], db: 读库): Promise<Map<string, 底价情况>> {
  if (!项目们.length) return new Map();
  const 起算日 = (await 事务里读组织规则(db as 包库型<"财务">)).超时回收.起算日;
  const 现名 = await 分段查(标品号, (段) => db.entDictItem.findMany({ where: { id: { in: 段 } }, select: { name: true } }));
  const 标品名 = new Set([...标品默认名, ...现名.map((x) => x.name)]);
  return new Map(项目们.map((p) => {
    const 需求 = 读产品需求(p.productNeeds);
    const 类 = !需求.length ? "没选" : 需求.every((n) => 标品名.has(n)) ? "标品" : "非标";
    return [p.id, { 历史: 是历史项目(p, 起算日), 类 }];
  }));
}

/** 单个项目；库里没有这单回 null（照原样拦）。结果跟谁看无关，同一次打开只读一遍；事务里传 tx 的照旧现读 */
export function 底价情况(projectId: string, db: 单库): Promise<底价情况 | null> {
  return (db as unknown) === 包库("财务") ? 请求内记住(`底价情况:${projectId}`, () => 读底价情况(projectId, db)) : 读底价情况(projectId, db);
}

async function 读底价情况(projectId: string, db: 单库): Promise<底价情况 | null> {
  const p = await 看全部(() => 看已删(() => 事务里读("财务", "项目", db).project.findUnique({ where: { id: projectId }, select: { id: true, importBatch: true, importedAt: true, createdAt: true, productNeeds: true } })));
  return p ? (await 底价情况们([p], db)).get(p.id)! : null;
}
