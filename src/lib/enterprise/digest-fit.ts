/**
 * 通知正文按行收进上限（T-1155）：notify.ts 正文到 2000 字硬截断，会留半截行。超了就从后往前整行收掉逐家 / 逐行列的那些，
 * 末尾写「另有 N 家，点开看全部」；说明句（不在两个名单里的行）不动
 */
export function 收进上限(行: readonly string[], 客户行: ReadonlySet<string>, 冷行: ReadonlySet<string>, 原没列家: number, 上限 = 2000): string {
  const 全 = 行.join("\n");
  if (全.length <= 上限) return 全;
  const 留 = 行.filter((l) => !(l.startsWith("……另有 ") && l.endsWith("到客户列表按状态筛"))); // 超 30 家那句并进下面这一句
  let 家 = 原没列家;
  let 项 = 0;
  const 拼 = () => [...留, ...(项 ? [`另有 ${项} 行冷项目没列出，点开看全部`] : []), ...(家 ? [`另有 ${家} 家，点开看全部`] : [])].join("\n");
  for (let i = 留.length - 1; i >= 0 && 拼().length > 上限; i--) {
    if (冷行.has(留[i])) 项++;
    else if (客户行.has(留[i])) 家++;
    else continue;
    留.splice(i, 1);
  }
  return 拼();
}
