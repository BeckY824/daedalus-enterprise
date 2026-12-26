/**
 * query_records 查挂在项目下的表时，条件里直接写「项目名称」「客户名称」就认（T-1227）：换成 query.ts 现成的一跳关联，
 * 权限、公海、打码照走关联那条路。这里只改规格，不查库；只引 query.ts 的类型（query.ts 要引这里，不能反着引值）。
 */
import type { 条件, 查询规格 } from "./query";

type 关联 = NonNullable<查询规格["关联"]>;

/** 挂在项目下、原来没有「到客户」关联的表：经项目走到客户 */
export const 项目下的客户关联 = Object.fromEntries(
  (["卡点", "项目成员", "节点记录", "项目回款", "线索验证", "提成", "提成分配"] as const).map((从) => [`${从}.客户`, { 从, 列: "project", 经: "customer", 到: "客户" as const, 名: "所属客户", 藏名: true }]),
);

const 项目名写法 = new Set(["项目名称", "项目名", "项目", "所属项目"]);
const 客户名写法 = new Set(["客户名称", "客户名", "客户", "所属客户", "公司名称", "公司名"]);
/** 这些运算都按「包含」认：名字常常只说一半 */
const 按包含 = /^(|等于|是|为|=|==|eq|equals|is|包含|含|contains|like|模糊)$/i;

type 原条件 = { 字段?: unknown; 运算?: unknown; 值?: unknown };
const 改 = (c: 原条件, 字段: string): 原条件 => ({ 字段, 运算: 按包含.test(String(c.运算 ?? "").trim()) ? "包含" : c.运算, 值: c.值 });

/**
 * 原地改 r（规整过的入参）：名称条件从「条件」和「关联」里挑出来归到项目 / 客户两条关联上，带非名称条件的那条放回 r.关联（照原来的路校验和检查），
 * 其余返回（只会是名称条件）。表不在项目下面的原样不动，返回空。
 */
export function 认名称条件(表: string, r: Record<string, unknown>, 有关联: (路径: string) => boolean): { 路径: string; 条件: 原条件[] }[] {
  if (!有关联(`${表}.项目`) || 表 === "项目") return [];
  const 组 = new Map<string, 原条件[]>();
  const 放 = (路径: string, c: 原条件) => 组.set(路径, [...(组.get(路径) ?? []), c]);
  const 名条件 = (c: 原条件, 在项目里: boolean): boolean => {
    const k = String(c?.字段 ?? "").trim();
    if (客户名写法.has(k)) return 放(`${表}.客户`, 改(c, "姓名")), true;
    if (项目名写法.has(k) || (在项目里 && ["名称", "name"].includes(k))) return 放(`${表}.项目`, 改(c, "名称")), true;
    return false;
  };
  const 原关 = r.关联 as { 路径?: unknown; 条件?: unknown } | undefined;
  const 原路 = typeof 原关?.路径 === "string" ? 原关.路径.trim() : "";
  // 带非名称条件的那一组（只会是原来那条关联）必须排第一：字段权限、金额看不到、人名换编号都只看第一条
  let 带别的 = "";
  if (原路 && 有关联(原路)) {
    for (const c of (Array.isArray(原关!.条件) ? 原关!.条件 : []) as 原条件[]) {
      // 回款以外的表，关联里照字段原名写的「名称」按原运算查（等于还是等于）：那些结果不按项目分开给，放宽会混进别的项目
      const 照原样 = 表 !== "项目回款" && ["名称", "name"].includes(String(c?.字段 ?? "").trim());
      if (原路 === `${表}.项目` && !照原样 && 名条件(c, true)) continue;
      const 客名 = String(c?.字段 ?? "").trim();
      if (原路 === `${表}.客户` && (客户名写法.has(客名) || (表 === "项目回款" && ["姓名", "名称", "name"].includes(客名)))) 放(原路, 改(c, "姓名"));
      else 放(原路, c), (带别的 = 原路);
    }
  }
  const 条件 = (Array.isArray(r.条件) ? r.条件 : []) as 原条件[];
  r.条件 = 条件.filter((c) => !名条件(c, false));
  const [头, ...尾] = [...组].sort(([甲], [乙]) => Number(乙 === 带别的) - Number(甲 === 带别的)).map(([路径, 条件]) => ({ 路径, 条件 }));
  if (头) r.关联 = 头;
  return 尾;
}

/** 规格里全部关联 */
export const 各关联 = (s: 查询规格): 关联[] => (s.关联 ? [s.关联, ...(s.另关联 ?? [])] : []);
