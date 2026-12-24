/**
 * 客户页「范围」筛选（客户 11-18 第 12 题：「把客户的页签直接加一个筛选项：我负责的、我参与的、我可见的（给管理用）」，E-1615 加「我待跟的」）。
 * 纯数据和纯函数，客户端组件也 import；按范围筛的条件在 customers/query.ts 客户筛选条件 / 关键词分页，谁有「我可见的」见 customer-scope-server.ts 有可见范围项。
 *
 * - mine「我负责的」：客户负责人是我（P-看-03「我的客户只算自己负责的」，和设置里成员的「客户数」同一个数）；
 * - joined「我参与的」：我是这位客户名下某个项目的组员（点了同意、项目没进回收站），或我是创建人（自己建的、现由别人负责、不在公海，只读，E-602 / F-058），客户不是我负责的；
 * - due「我待跟的」：人人有，口径见 customer-due.ts；公海客户照「只看星标」：公海页看得到的带出，别线公海不带；
 * - visible「我可见的」：按权限能看到的全部（原来的列表），没下属的销售、渠道运营没有这一项（E-1618）。
 * 默认：有「我可见的」的就是它；没有的「我负责的」，名下 0 位客户时「我参与的」；地址栏 scope 记选中项，认不出的、没这一项的当默认。
 * 只在企业版项目模式的客户页认；子集（导入这一批、本月新增、直接推荐）不按范围筛
 */
export const 客户范围们 = ["mine", "joined", "due", "visible"] as const;
export type 客户范围 = (typeof 客户范围们)[number];
export const 客户范围名: Record<客户范围, string> = { mine: "我负责的", joined: "我参与的", due: "我待跟的", visible: "我可见的" };
export const 客户范围说明: Record<客户范围, string> = {
  mine: "负责人是我的客户",
  joined: "我加入了名下项目、或我创建的，但负责人不是我的客户",
  due: "轮到我跟、今天到期或已过期没跟的客户",
  visible: "按权限我能看到的全部客户",
};

/** 这个人能选哪几项：有「我可见的」的四项，别人没有那一项 */
export function 客户范围选项(有可见项: boolean): 客户范围[] {
  return 有可见项 ? [...客户范围们] : ["mine", "joined", "due"];
}

/** 默认：有「我可见的」就是它；别人「我负责的」，名下一位也没有的「我参与的」 */
export function 默认客户范围(有可见项: boolean, 名下空 = false): 客户范围 {
  return 有可见项 ? "visible" : 名下空 ? "joined" : "mine";
}

/** 地址栏的 scope → 这次按哪一项筛：认得出、这个人有这一项才认，不然当默认 */
export function 生效客户范围(raw: string | null | undefined, 有可见项: boolean, 名下空 = false): 客户范围 {
  return (客户范围选项(有可见项) as string[]).includes(raw ?? "") ? (raw as 客户范围) : 默认客户范围(有可见项, 名下空);
}

/**
 * 「负责人」筛选框回显哪个人（只管框里显示，列表查询和权限校验不动）：
 * 地址栏带的 salesOwnerId 只有本人、或本人管得到的人（能看全部的谁都算；其余用 看得到下属的）才回显，管不到的列表本来就是 0 条，框里别把那人当已选显示。
 * 组织读不到（团队版 / 没开企业版）传 () => true，不改原行为
 */
export function 回显负责人(raw: string | null | undefined, 我: string, 管得到: (id: string) => boolean): string {
  const v = raw ?? "";
  return !v || v === 我 || 管得到(v) ? v : "";
}

/** 是不是「范围」这一格认的值（客户筛选条件里只认这几个，别的当没带） */
export function 是客户范围(x: unknown): x is 客户范围 {
  return typeof x === "string" && (客户范围们 as readonly string[]).includes(x);
}

/**
 * 客户详情左侧名单底下那句「这里只有最近 N 位，… M 位在表格里 ›」（11-18 第 12 题对齐）：M 必须等于点过去表格里的数。
 * - 停在「我的」，或这个人默认停在「我的」（销售：没有「我可见的」，客户页默认「我负责的」）→ 链 /customers?scope=mine，M = 我负责的总数；
 *   销售在「全部」页签也这样——他的「全部」（负责 + 参与）在客户页没有一项能一次显示，点过去落的是我负责的，数就按它写
 * - 名下一位也没有、默认停在「我参与的」的 → 链 /customers?scope=joined，M = 全部总数（这些人没有「我可见的」，看得到的就是参与的）
 * - 别的（有管理范围的停在「全部」/「本周」）→ 链 /customers（默认我可见的），M = 全部总数
 * 名单里已经摆全了（不多于这几位）给 null，不写这句
 */
export function 名单底句(a: {
  页签: "全部" | "我的" | "本周";
  默认页签: "全部" | "我的";
  全部总数: number;
  全部条数: number;
  我负责总数?: number;
  我的条数?: number;
  默认参与?: boolean;
}): { href: string; 条: number; 名: string; 总: number } | null {
  if (a.默认参与 && a.页签 !== "我的") return a.全部总数 > a.全部条数 ? { href: "/customers?scope=joined", 条: a.全部条数, 名: "我参与的", 总: a.全部总数 } : null;
  const 按我负责 = a.我负责总数 !== undefined && (a.页签 === "我的" || a.默认页签 === "我的");
  if (按我负责) {
    const 在我的 = a.页签 === "我的";
    const 条 = 在我的 ? (a.我的条数 ?? 0) : a.全部条数;
    const 还有 = 在我的 ? a.我负责总数! > 条 : a.全部总数 > a.全部条数;
    return 还有 ? { href: "/customers?scope=mine", 条, 名: "我负责的", 总: a.我负责总数! } : null;
  }
  // 带 scope=visible：市场角色不带 scope 会落「我分出去的」、数对不上 M（P-界面-51）；visible 本就是各管理角色的默认
  return a.全部总数 > a.全部条数 ? { href: "/customers?scope=visible", 条: a.全部条数, 名: "全部", 总: a.全部总数 } : null;
}
