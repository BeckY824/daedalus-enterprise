/**
 * 新建客户 / 项目时「本人最近用过的前 3 项置顶」（T-0280）里不碰库的那半：类型和把选项挪到前面的纯函数。
 * 取数在 channel-recent.ts（和「常用渠道」同一套、同一次查询）；这里只管排：不预填、不改选项的值，只挪位置。
 * 单独一个文件、不 import prisma：向导、地址格这些客户端组件要用，不能把服务端代码打进浏览器包。
 */
export type 常用项 = { 国家: string[]; 币种: string[]; 业务线: string[] };

type 项 = { value?: unknown };
type 组 = { label: string; options: 项[] };
const 是组 = (x: 项 | 组): x is 组 => Array.isArray((x as 组).options);

/**
 * 把选项里属于「常用」的几项挪到最前面，按常用的顺序（新到旧）。
 * 给了组名（国家、币种这种分组长列表）= 前面另开一个小组、原位置去掉（同一个值不出现两次）；不给（业务线这种三项平铺）= 平铺里直接挪到前面。
 * 常用里有、选项里没有的值（停用 / 灰掉的 / 老数据）一律跳过，不补进去；常用为空 = 原样返回
 */
export function 置顶<T extends 项 | 组>(选项: readonly T[], 常用: readonly string[] | undefined, 组名?: string): T[] {
  if (!常用?.length) return [...选项];
  const 全: 项[] = 选项.flatMap((x) => (是组(x) ? x.options : [x]));
  const 挑 = 常用.map((v) => 全.find((o) => o.value === v && !(o as { disabled?: boolean }).disabled)).filter((o): o is 项 => !!o);
  if (!挑.length) return [...选项];
  const 中 = new Set<项>(挑);
  if (!组名) return [...挑, ...选项.filter((x) => !中.has(x as 项))] as T[];
  const 剩 = 选项.map((x) => (是组(x) ? { ...x, options: x.options.filter((o) => !中.has(o)) } : x)).filter((x) => !是组(x) || x.options.length > 0).filter((x) => 是组(x) || !中.has(x)) as T[];
  return [{ label: 组名, options: 挑 } as unknown as T, ...剩];
}
