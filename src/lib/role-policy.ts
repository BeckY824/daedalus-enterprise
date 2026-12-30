/**
 * 团队版项目模式 1b（2026-10-23）：部门、业务角色、「角色 × 范围」配置表。只有纯函数。
 *
 * 隔离按「一级部门」算，由云端按负责人所在的部门推，不往密文里写（不加路由字段：老客户端的 核对范围 会把多一个字段的包当成伪造）：
 * - 客户：销售 / 渠道负责人所在的一级部门，两人分在两个部门时两边都算；
 * - 没有负责人、负责人不在任何部门（老成员没分部门、已经离队）的：算团队默认的一级部门（建得最早的那个）；
 * - 公海客户照旧带着放进公海前的负责人（pool-actions），所以跟原部门走。
 * 团队只有 0 / 1 个一级部门时不隔离：老团队升级前后人人看到的数据完全一样。
 */
/**
 * coach = 销售教练（企业版 11-17）：看全部、只读（另能在项目沟通卡里发起教练主题）。
 * 排在最后：老角色的顺序（主角色 = 排最前的那个、设置页下拉的前几项）不动；教练只兼总管理、管理员，主角色照旧是那两个
 */
export const 业务角色 = ["director", "admin", "sales_mgr", "sales", "channel_ops", "marketing_mgr", "project_ops", "coach"] as const;
export type 业务角色 = (typeof 业务角色)[number];
export const 角色名: Record<业务角色, string> = {
  director: "总管理", admin: "管理员", coach: "销售教练", sales_mgr: "销售管理", sales: "销售成员",
  channel_ops: "渠道运营", marketing_mgr: "市场管理", project_ops: "项目组员",
};
/**
 * 只读角色（企业版）：业务角色里有这几个、又不兼总管理（director）= 看得到、什么业务数据都不能改。
 * 管理员（admin，11-01）、销售教练（coach，11-17「照只读管理员那套」）。permissions.ts 只读角色、line-viewer.ts 按线、卡点只读都认这一份
 */
export const 只读业务角色: readonly 业务角色[] = ["admin", "coach"];
/** 管理员能兼的业务角色（P-角色-02，E-789 三，12-03）：只销售、销售管理；不兼总管理，别的角色也不兼 */
/** 销售角色：销售、销售管理（教练名单、市场转客户等认这两个；各处都收在这一个常量） */
export const 销售角色们: readonly 业务角色[] = ["sales", "sales_mgr"];
export const 管理员可兼角色: readonly 业务角色[] = ["sales", "sales_mgr"];
/**
 * 兼管理员（P-角色-02）：有 admin、没有 director，又兼了销售 / 销售管理。权限取并集：
 * 只读的部分照旧（不进后台设置、不导入导出，这些本来只认总管理）；写、当负责人、领公海按所兼角色走（只读角色() 对他是 false）；
 * 管理员给的「看全部」落在 permissions.ts 管理员看全部（设了业务线的按线只看）
 */
export const 是兼管理员们 = (们: readonly string[]): boolean =>
  们.includes("admin") && !们.includes("director") && 们.some((r) => 管理员可兼角色.includes(r as 业务角色));
/**
 * E-821（12-04）：多角色取并集——只读这条只在没有别的角色给写权限时生效：
 * 管理员（admin）单身份（可加教练）= 只读；兼了销售 / 销售管理的（兼管理员，P-角色-02）按所兼角色走；
 * 教练只在角色全是 coach / admin 时才只读（纯教练），兼了销售等的按别的角色走。总管理压过一切（不只读）
 */
export const 是只读角色们 = (们: readonly string[]): boolean =>
  !们.includes("director") && !是兼管理员们(们) && (们.includes("admin") || (们.includes("coach") && 们.every((r) => r === "coach")));
/** 兼教练：有 coach、没有 director / admin，另还有别的角色（并集：教练给看全部，别的角色给写） */
export const 是兼教练们 = (们: readonly string[]): boolean =>
  们.includes("coach") && !们.includes("director") && !们.includes("admin") && 们.some((r) => r !== "coach");
/** 这组角色能不能一起设：能 = null；不能 = 那一句（设置页下拉、服务端 设成员 共用） */
export function 角色组合问题(们: readonly string[]): string | null {
  // 管理员不兼总管理（P-角色-02：总管理本来就能看全部、写全部）
  if (们.includes("admin") && 们.includes("director")) return "管理员不兼总管理";
  // 管理员只兼销售、销售管理（E-789 三，12-03）；教练照旧可兼；别的角色没定，仍拦
  if (们.includes("admin") && 们.some((r) => r !== "admin" && r !== "coach" && !管理员可兼角色.includes(r as 业务角色))) return "管理员只能兼销售、销售管理，不兼其他业务角色";
  // P-教练-09「教练不兼角色」12-04 废（E-821）：教练可兼别的角色，权限取并集
  return null;
}
/**
 * 数据范围：本人 / 本人 + 互看开关 / 本一级部门 / 全公司。
 * 「本人 + 直属下属」（self_reports）只列在选项里，这一版不实现（直属上级的权限没定稿），设了按「本人」算
 */
export const 数据范围 = ["self", "self_share", "dept", "all", "self_reports"] as const;
export type 数据范围 = (typeof 数据范围)[number];
/**
 * 默认值 = 现在的行为（只有一个一级部门时）：老板 → 总管理看全部；主管 → 销售管理看本部门（= 全队）；业务员 → 销售成员看自己 + 互看开关。
 * 管理员按 10-23 拍板也默认看全公司（「配置表里能改」）；渠道运营、市场管理、项目组员同销售成员
 */
export const 默认范围: Record<业务角色, 数据范围> = {
  director: "all", admin: "all", coach: "all", sales_mgr: "dept", sales: "self_share", channel_ops: "self_share", marketing_mgr: "self_share", project_ops: "self_share",
};
/** 能建部门、调人、改角色和配置表的角色（建团队的人永远能） */
export const 能管人 = new Set<业务角色>(["director", "admin"]);
export const 是业务角色 = (x: unknown): x is 业务角色 => (业务角色 as readonly string[]).includes(x as string);
export const 是数据范围 = (x: unknown): x is 数据范围 => (数据范围 as readonly string[]).includes(x as string);

/** 老角色（SyncMember.role）→ 业务角色：老团队没有 SyncMemberRole 行时这样推 */
export function 推业务角色(建的人: boolean, 老角色: string | null | undefined): 业务角色 {
  return 建的人 ? "director" : 老角色 === "manager" ? "sales_mgr" : "sales";
}
/** 业务角色 → 老角色：设业务角色时同步写回 SyncMember.role，老客户端按名单对本机角色、照旧能用 */
export const 老角色 = (r: 业务角色): "manager" | "member" => (r === "sales_mgr" || r === "admin" || r === "director" ? "manager" : "member");

export type 部门行 = { id: string; parentId: string | null; createdAt: Date | string; sort?: number };
export const 部门最多层数 = 3;

/** 部门 → 它的一级部门（顺着 parentId 往上走；断链、成环的算不在任何部门） */
export function 一级部门表(depts: readonly 部门行[]): Map<string, string> {
  const by = new Map(depts.map((d) => [d.id, d]));
  const out = new Map<string, string>();
  for (const d of depts) {
    let cur: 部门行 | undefined = d;
    for (let i = 0; cur && cur.parentId && i < 部门最多层数 + 2; i++) cur = by.get(cur.parentId);
    if (cur && !cur.parentId) out.set(d.id, cur.id);
  }
  return out;
}
/** 团队默认的一级部门：建得最早的（同一刻按 sort、id）。没有一级部门 = null */
export function 默认一级部门(depts: readonly 部门行[]): string | null {
  const tops = depts.filter((d) => !d.parentId).sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt) || (a.sort ?? 0) - (b.sort ?? 0) || a.id.localeCompare(b.id));
  return tops[0]?.id ?? null;
}

export type 成员部门 = { accountId: string; deptId: string | null };
/**
 * 虚线上级（2026-10-23 总控转用户拍板）：能看虚线链上所有人的客户，只读。默认整条链往下（A 虚线管 B、B 虚线管 C，A 也看 C），跨部门照样看。
 * 留口子不做界面：层数（1 = 只看直接虚线下属）、可改（「加跟进」= 像互看那样能在他们客户下加跟进）。
 * 和实线主管一个口径只看客户那条线（客户和它下面的跟进、商机、订单…），个人范围（没归属的联系人、线索）不含
 */
export const 虚线上级规则: { 层数: number; 可改: "只读" | "加跟进" } = { 层数: Infinity, 可改: "只读" };

/** 我虚线管着的人（acct_ 前缀，和范围 owners 一样）：按层往下走，只算在册的人，成环不会转圈 */
export function 虚线下属(上级of: ReadonlyMap<string, string | null | undefined>, 我: string, 在册: ReadonlySet<string>, 层数 = 虚线上级规则.层数): Set<string> {
  const 下面 = new Map<string, string[]>();
  for (const [a, up] of 上级of) if (up && 在册.has(a) && 在册.has(up)) 下面.set(up, [...(下面.get(up) ?? []), a]);
  const 见过 = new Set([我]), 结果 = new Set<string>();
  let 这层 = [我];
  for (let 层 = 0; 层 < 层数 && 这层.length; 层++) {
    const 下层: string[] = [];
    for (const a of 这层) for (const b of 下面.get(a) ?? []) if (!见过.has(b)) { 见过.add(b); 结果.add(`acct_${b}`); 下层.push(b); }
    这层 = 下层;
  }
  return 结果;
}

/**
 * 线索自动分配用的成员编制（10-23 总控：这一版只留口子，不做界面、不做分配逻辑、不落库）。
 * 以后接的时候：每人一份，内贸、外贸分开算（同一个人两边可以不一样）；没有这一份 = 默认分配编制
 */
export type 业务线 = "内贸" | "外贸";
export type 分配编制 = {
  /** 参与分配：暂停 = 这段时间不给他派新线索（手上的不动） */
  参与分配: "允许" | "暂停";
  /** 当前限额：手上没跟完的线索最多几条，null = 不限 */
  当前限额: number | null;
};
export type 成员分配编制 = {
  /** 在职状态：离职中 / 休假的人不参与分配（离队的人本来就不在名单里） */
  在职: "在职" | "休假" | "离职中";
  按业务: Record<业务线, 分配编制>;
};
