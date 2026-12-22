/**
 * 通用查询的「为空 / 非空 / 人不等于」遇到数据库必填列怎么办（T-0768）。
 *
 * Prisma 对必填列直接拒收 `null`（`{列: null}`、`{列: {not: null}}` 都抛），所以必填列要换一种写法。
 * 哪列必填按表结构（Prisma.dmmf）现算，不手写名单：以后加列、改可空，这里不用跟着改。只在服务端用。
 */
import { Prisma } from "@/generated/prisma";

type 列定义 = { isRequired: boolean; default?: unknown };
let 索引: Map<string, 列定义> | undefined;

/** 这一列在数据库里必填就给出它的定义，可空返回 undefined。模型 = prisma 上的小驼峰名（customer、entBlocker） */
function 必填列(模型: string, 列: string): 列定义 | undefined {
  索引 ??= new Map(Prisma.dmmf.datamodel.models.flatMap((m) =>
    m.fields.map((f) => [`${m.name[0].toLowerCase()}${m.name.slice(1)}.${f.name}`, f as 列定义] as const)));
  const 定义 = 索引.get(`${模型}.${列}`);
  return 定义?.isRequired ? 定义 : undefined;
}

export const 是必填列 = (模型: string, 列: string): boolean => !!必填列(模型, 列);

/** 「没填存 0」的只有金额类列（项目金额、商机金额：列名是金额且默认 0）。次数、排序的默认 0 是真实值 */
const 没填记零 = (列: string, 定义: 列定义) => 定义.default === 0 && /amount$/i.test(列);

/**
 * 必填数字列问「为空 / 非空」：金额没填的存成 0，照查会答「0 条」，不报错但误导。给模型一句怎么改写；不是这种情况返回 null
 */
export function 必填数字提示(模型: string, 列: string, 名: string): string | null {
  const 定义 = 必填列(模型, 列);
  if (!定义) return null;
  return 没填记零(列, 定义)
    ? `「${名}」这一格必有值，没填记 0，不能用「为空」「非空」：要查没填的用「等于」0，要查填了的用「不等于」0`
    : `「${名}」这一格必有值（0 也是真实值），不能用「为空」「非空」：直接用「等于」「大于」「小于」加一个数`;
}

/**
 * 「为空 / 非空」成 where。可空列照旧比 null；必填文本列没填的存空串，比空串；
 * 其余必填列恒有值：为空 = 恒 0 条（`in: []`），非空 = 这一条不加限制（`{}`）。只管这一条，和别的条件由调用方 AND 在一起
 */
// 空条件 {} 只能放进 AND，不能放进 OR：Prisma 会把 OR 里的 {} 忽略掉，不是恒真
export function 空不空where(模型: string, 列: string, 是文本: boolean, 为空: boolean): Record<string, unknown> {
  if (!是必填列(模型, 列)) return { [列]: 为空 ? null : { not: null } };
  if (是文本) return { [列]: 为空 ? "" : { not: "" } };
  return 为空 ? { [列]: { in: [] } } : {};
}
