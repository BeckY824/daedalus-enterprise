/** 首页 AI：这一轮原话里点没点名这个项目（从 project-tools.ts 拆出） */

/**
 * 人这一轮的原话（不含附件、前几轮）有没有点名说是 p 这个项目：
 *   - 原话里有它的 id；或
 *   - 它的名字在原话里「露出」过：至少有一处不是整个落在客户全称 / 简称的某次出现里
 *     （「X 那个项目」说的是客户 X，不是项目「X」；客户「甲-乙-丙」、项目「甲」，说客户全称不算点了项目），并且
 *   - 原话里露出的其他候选名字都只是它名字的一截（说「X（2）」时「X」也算出现过）；和它完全同名的兄弟项目露出了就分不清，不算点名。
 * 没原话（单测、别的入口）一律不算点名。候们是同一位客户名下的项目，客户名按 p 的算
 */
export function 本轮点名(p: { id: string; name: string; customer: { name: string; shortName: string | null } }, 候们: { id: string; name: string }[], 问题?: string): boolean {
  const 话 = (问题 ?? "").trim();
  if (!话) return false;
  if (话.includes(p.id)) return true;
  const 名 = p.name.trim();
  const 客名们 = [p.customer.name, p.customer.shortName ?? ""].map((s) => s.trim()).filter(Boolean);
  /** 词在原话里至少有一处不是整个落在某次客户名出现里 */
  const 露出 = (词: string) => {
    if (!词) return false;
    const 盖住 = (i: number) => 客名们.some((c) => {
      for (let j = 话.indexOf(c); j >= 0; j = 话.indexOf(c, j + 1)) if (j <= i && i + 词.length <= j + c.length) return true;
      return false;
    });
    for (let i = 话.indexOf(词); i >= 0; i = 话.indexOf(词, i + 1)) if (!盖住(i)) return true;
    return false;
  };
  if (!露出(名)) return false;
  return 候们.every((c) => {
    const 它 = c.name.trim();
    return c.id === p.id || !露出(它) || (它 !== 名 && 名.includes(它));
  });
}
