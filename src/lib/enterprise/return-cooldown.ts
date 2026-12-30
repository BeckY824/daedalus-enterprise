/**
 * 公海转回冷却（E-926 二，底层纯逻辑；本单不接任何转让 / 分配入口，入口清单见 return-cooldown-db.ts 末尾注释）。
 *
 * 要堵的洞：同事 B 从公海领走客户 / 项目，再转让、分配给原负责人 A。原负责人回避（P-公海-04）只挡 A 本人看和领。
 * 做法：一家客户 / 一个项目，谁在什么时候被收回（自己放进公海、系统 / 上级放进公海、超时自动转走），冷却期内不能再把负责人改成他，
 * 中间经几手都挡（事件按人记，B 再放一次公海只会多一个人上名单，洗不掉 A）。
 *
 * 名单不新建表：从现有留痕推（return-cooldown-db.ts 读，这里只认整理好的事件）：
 *   客户 CustomerOwnerLog：pool-release（from = 被收回的人；操作人 = 本人 → 自己放，= 系统 → 系统收回，其他 → 上级代放）、overdue-assign（from = 被转走的人）；
 *   项目 ProjectNodeLog：pool-release（同上）、transfer + 操作人系统 + 原因含 超时自动转理由（timeout.ts 是超时自动转痕）。
 *   撤销（撤销放进公海、撤销自动分配）本来就把那一行删掉，名单随之消失，所以「撤销时限内的撤销不算交回」不用另处理；
 *   事件上带 已撤销 的（调用方自己标的）这里也跳过，双保险。
 *   合并客户：B 的换人记录整体改指留下那家（merge-moved-logs.ts），读名单时不去掉挪来的，名单自然跟到留下那家。
 *
 * 设置（Setting 表，键 冷却设置键，后台可改；没存按默认）：冷却天数默认 90，留空 / 0 = 永久；上级也挡默认是；超时转走也记默认是；领客户时名下公海项目留公海默认是。
 */
export type 收回方式 = "自己放" | "系统收回" | "上级代放" | "超时转走";

export type 收回事件 = {
  /** 被收回的人 */
  人: string;
  at: Date;
  方式: 收回方式;
  /** 调用方认出这一笔已撤销（正常撤销会直接删留痕，用不到） */
  已撤销?: boolean;
};

export type 冷却设置 = {
  /** null = 永久（留空 / 0 / 负数都当永久） */
  冷却天数: number | null;
  /** 上级（销售管理、条线总管理、系统管理员）操作时也挡 */
  上级也挡: boolean;
  /** 超时被自动转走的是否也记进名单 */
  超时转走也记: boolean;
  /** 领客户时，名下公海项目的原负责人若在名单内：留公海（true）还是照旧整包带走（false） */
  领客户项目留公海: boolean;
};

export const 冷却设置键 = "enterprise.pool_return_cooldown";
export const 默认冷却天数 = 90;
export const 默认冷却设置: 冷却设置 = { 冷却天数: 默认冷却天数, 上级也挡: true, 超时转走也记: true, 领客户项目留公海: true };

/** 读回来的设置值（任意 JSON）整理成 冷却设置：没存 / 坏值的字段用默认；冷却天数写 null / 0 / 负数 = 永久，不是整数的取整 */
export function 解析冷却设置(原: unknown): 冷却设置 {
  const o = 原 && typeof 原 === "object" ? (原 as Record<string, unknown>) : {};
  const 布 = (v: unknown, 默: boolean) => (typeof v === "boolean" ? v : 默);
  let 天: number | null = 默认冷却天数;
  if ("冷却天数" in o) {
    const v = o.冷却天数;
    if (v === null || v === "") 天 = null;
    else if (typeof v === "number" && Number.isFinite(v)) 天 = v >= 1 ? Math.floor(v) : null;
  }
  return { 冷却天数: 天, 上级也挡: 布(o.上级也挡, true), 超时转走也记: 布(o.超时转走也记, true), 领客户项目留公海: 布(o.领客户项目留公海, true) };
}

/** 项目的客户 = 项目自己没从他手里收回过，但所在客户还在他的冷却里（T-0975） */
export type 冷却类 = "客户" | "项目" | "项目的客户";
export type 冷却对象 = {
  类: 冷却类;
  /** 这个对象上的收回事件（读不读合并挪来的由读取方定，见 return-cooldown-db.ts） */
  事件: readonly 收回事件[];
  /** 这次换负责人是上级（不是负责人本人）操作的；上级也挡 关着时放行 */
  经上级?: boolean;
  /** 被挡的就是操作人自己：话对本人说（别读着像说别人） */
  本人?: boolean;
};

export type 冷却结果 = { 原因: string; 收回时刻: Date; /** 还要几天（向上取整，至少 1）；永久 = null */ 剩余天数: number | null };

const 毫秒一天 = 24 * 60 * 60 * 1000;

/**
 * 退回公海时说「原负责人领不回」的那一句，带天数的只在这里写（E-926 二、E-978⑤）。
 * 天 = 冷却天数设置：数字 = 满这么多天可领回；null = 永久；undefined = 页面还没拿到，不说数也不说永远
 */
export function 领不回冷却话(谁: string, 天: number | null | undefined, 它 = "它"): string {
  if (天 === null) return `${谁}不能再领回来，也看不到${它}了`;
  if (天 === undefined) return `${谁}冷却期内不能再领回来，也看不到${它}`;
  return `${谁.trimEnd()} ${天} 天内不能再领回来，也看不到${它}；满 ${天} 天还在公海的，可以再领`;
}

/**
 * 提示文案（只写剩余天数，不写日历日期）：「这家客户 12 天内不能回到「某人」手里」；永久冷却不写天数。
 * 对本人说（本人方式 = 他最近那次是怎么出去的）：「这家客户是你放回公海的，12 天内领不回来」；不是自己放的不说成他放的
 */
export function 冷却提示(类: 冷却类, 剩余天数: number | null, 名?: string | null, 本人方式?: 收回方式): string {
  if (本人方式) {
    const 物 = 类 === "项目" ? "这个项目" : 类 === "客户" ? "这家客户" : "这个项目的客户";
    const 怎么 = 本人方式 === "自己放" ? "是你放回公海的" : "是从你名下收回的";
    const 话 = `${物}${怎么}，${剩余天数 === null ? "" : `${剩余天数} 天内`}领不回来`;
    return 类 === "项目的客户" ? `${话}，名下项目也一样，请由其他同事领取或接手` : 话;
  }
  const 谁 = 名 ? `「${名}」` : "他";
  if (类 === "项目的客户") return `这个项目的客户${剩余天数 === null ? "" : ` ${剩余天数} 天内`}不能回到${谁}手里，名下项目也一样，请由其他同事领取或接手`;
  return `${类 === "客户" ? "这家客户" : "这个项目"}${剩余天数 === null ? "" : ` ${剩余天数} 天内`}不能回到${谁}手里`;
}

/**
 * 能不能把这个对象的负责人改成 新负责人id。挡住回 { 原因, 收回时刻 }，放行回 null。
 * 认 新负责人id 在名单里最近一次被收回的时刻：现在 < 收回 + 冷却天数 才挡；永久一直挡。
 * 收回时刻晚于 现在 的（时钟差）也挡。已撤销的、超时转走而设置里不记的不算。
 */
export function 冷却挡(对象: 冷却对象, 新负责人id: string, 现在: Date, 设置: 冷却设置, 名?: string | null): 冷却结果 | null {
  if (!新负责人id) return null;
  if (对象.经上级 && !设置.上级也挡) return null;
  let 最近: 收回事件 | null = null;
  for (const e of 对象.事件) {
    if (e.人 !== 新负责人id || e.已撤销) continue;
    if (e.方式 === "超时转走" && !设置.超时转走也记) continue;
    if (!最近 || e.at.getTime() > 最近.at.getTime()) 最近 = e;
  }
  if (!最近) return null;
  let 剩余天数: number | null = null;
  if (设置.冷却天数 !== null) {
    const 到期 = 最近.at.getTime() + 设置.冷却天数 * 毫秒一天;
    if (现在.getTime() >= 到期) return null;
    剩余天数 = Math.max(1, Math.ceil((到期 - 现在.getTime()) / 毫秒一天));
  }
  return { 原因: 冷却提示(对象.类, 剩余天数, 名, 对象.本人 ? 最近.方式 : undefined), 收回时刻: 最近.at, 剩余天数 };
}

/** 领客户时名下公海项目要不要留在公海（X-36 / M-公海-05 的例外）：设置开着、且领取人在这个项目的名单里被冷却挡 */
export function 领客户项目应留公海(项目事件: readonly 收回事件[], 领取人: string, 现在: Date, 设置: 冷却设置): boolean {
  return 设置.领客户项目留公海 && 冷却挡({ 类: "项目", 事件: 项目事件 }, 领取人, 现在, 设置) !== null;
}

/** 留痕行 → 收回事件（读库那边只管把行读出来，认法都在这里，好单测） */
export type 客户留痕行 = { kind: string; userId: string; fromOwnerId: string | null; at: Date; reason?: string | null };
export type 项目留痕行 = { kind: string; userId: string; fromOwnerId: string | null; at: Date; reason: string | null };

const 系统操作人 = "system"; // 同 lib/project/timeout.ts 系统.id；纯函数不引业务模块，读库那边有用例钉住两边一致
const 超时自动转理由 = "超时未跟进自动转"; // 同 timeout.ts 超时自动转理由，同上

/**
 * 导入放进公海那行留痕的理由，和 enterprise-import 的 无主入池理由 同一整串（E-978 第 5 条：导入不受冷却，E-926 二 读名单时排除；守卫用例钉两边一致）。
 * 整串等值比较、不用「包含」：手动放回写的是「回收原因：${字典值}」，字典值哪怕带这几个字也不能逃过冷却（字典保存也禁了这一项，见 dict-kinds 的 保留回收原因）
 */
export const 导入入池理由 = "回收原因：导入时没有负责人";
const 是导入入池 = (reason: string | null | undefined) => reason === 导入入池理由;

/**
 * 老数据补认（12-08 审查）：这个口径上线前，导入放进公海那行留痕的 reason 是空的，读名单时靠导入账本补认——
 * 留痕是 pool-release、reason 空、有原负责人，且同一客户有一条导入账本（EntImportRow customer）的写入时刻与这行留痕相差不超过 导入对时毫秒，
 * 就当它是导入入池（把 reason 补成 导入入池理由，只在内存里补，不写库）。手动放回是人点的，不会和导入写入同一分钟落在同一客户上
 */
export const 导入对时毫秒 = 60_000;
export function 补认导入入池<T extends 客户留痕行 & { customerId: string }>(行们: readonly T[], 导入写入时刻: ReadonlyMap<string, readonly Date[]>): T[] {
  return 行们.map((r) => {
    if (r.kind !== "pool-release" || (r.reason ?? "") !== "" || !r.fromOwnerId) return r;
    const 对上 = (导入写入时刻.get(r.customerId) ?? []).some((t) => Math.abs(t.getTime() - r.at.getTime()) <= 导入对时毫秒);
    return 对上 ? { ...r, reason: 导入入池理由 } : r;
  });
}

function 放回方式(userId: string, from: string): 收回方式 {
  return userId === from ? "自己放" : userId === 系统操作人 ? "系统收回" : "上级代放";
}

export function 客户留痕转事件(行们: readonly 客户留痕行[]): 收回事件[] {
  const 出: 收回事件[] = [];
  for (const r of 行们) {
    if (!r.fromOwnerId || 是导入入池(r.reason)) continue;
    if (r.kind === "pool-release") 出.push({ 人: r.fromOwnerId, at: r.at, 方式: 放回方式(r.userId, r.fromOwnerId) });
    else if (r.kind === "overdue-assign") 出.push({ 人: r.fromOwnerId, at: r.at, 方式: "超时转走" });
  }
  return 出;
}

export function 项目留痕转事件(行们: readonly 项目留痕行[]): 收回事件[] {
  const 出: 收回事件[] = [];
  for (const r of 行们) {
    if (!r.fromOwnerId || 是导入入池(r.reason)) continue;
    if (r.kind === "pool-release") 出.push({ 人: r.fromOwnerId, at: r.at, 方式: 放回方式(r.userId, r.fromOwnerId) });
    // 只认超时自动转；主动放弃（放弃转理由）是同事自己让出去的，不算被收回
    else if (r.kind === "transfer" && r.userId === 系统操作人 && !!r.reason?.includes(超时自动转理由)) 出.push({ 人: r.fromOwnerId, at: r.at, 方式: "超时转走" });
  }
  return 出;
}
