/**
 * 合并框里「并进来那家」每位联系人的号码行：同一个号码写了两遍（空格、横线、+86 前缀不同）只留第一个写法（T-0260）。
 * 纯函数，不碰库。带 +86 / 86 前缀的 11 位手机和裸 11 位算同一个；别的纯数字号码按数字比；
 * 含字母的（微信号、邮箱）按去空格、不分大小写的原文比。
 */
export function 号码去重(号们: string[]): string[] {
  const 见 = new Set<string>();
  const 出: string[] = [];
  for (const 原 of 号们) {
    const 写法 = (原 ?? "").trim();
    if (!写法) continue;
    const 紧 = 写法.replace(/[\s\-()]/g, "");
    const 国内 = 紧.match(/^\+?86(1\d{10})$/);
    const 键 = 国内 ? 国内[1] : /^\+?\d{5,}$/.test(紧) ? 紧.replace(/\D/g, "") : 紧.toLowerCase();
    if (见.has(键)) continue;
    见.add(键);
    出.push(写法);
  }
  return 出;
}
