/**
 * 「分配方式」五种合法值——全站只在这里定义一次（T-0710，方案-T-0223 第七节）。
 * 客户表的分配方式列和项目表的分配方式列用同一份：指定分配 / 自动分配 / 公海捞取 / 暂不分配 / 个人自持，
 * 序号 0..4 对应字典 assign 的固定 id dict-assign-0..4（改名后叫法跟字典，序号不变，读法见 dict.ts 分配方式五值名）。
 *
 * 纯函数、不 import 任何东西（dict-kinds.ts 的字典默认、proj-fields.ts 的系统分配方式、market-transfer.ts 的客户层分配方式都从这里取，
 * 不能反过来 import 它们，否则循环）。各写入口落值前过 核分配方式落值，不在五种里的不落库；
 * 旧三值（自持 / 非自持 / 公海领取、出公海归您）T-0304 起 c2 已无，读到时只归一、不写库（归一分配方式）。
 *
 * 两人同时改同一位客户的分配方式：行内改（customers/actions.ts patchCustomer）是无条件更新，后提交的算数，同一条语句落人工锁定标记；
 * 只有系统按项目推导（assign-write.ts）是条件写——「现值还是我读到的那个、且没有锁定标记」才写，所以不会盖掉人工改的。不新增乐观锁。
 */
export const 五种分配方式 = ["指定分配", "自动分配", "公海捞取", "暂不分配", "个人自持"] as const;
export type 分配方式五值 = (typeof 五种分配方式)[number];

export const 是五值 = (v: unknown, 名们: readonly string[] = 五种分配方式): v is string => typeof v === "string" && 名们.includes(v);

/** 曾用名那一类字典行（assign-rename.ts 改名时记）：kind、id 写法、从 id 认归哪一项（不是曾用名行 = null） */
export const 分配方式曾用类 = "assignOld";
export const 曾用名id = (项号: number, 名: string): string => `dict-assign-${项号}-old-${名}`;
export const 曾用名归哪项 = (id: string): number | null => { const m = /^dict-assign-([0-4])-old-/.exec(id); return m ? Number(m[1]) : null; };

/**
 * 读到的值归一成五值之一：空 / 空白 → null；本来就是五值 → 原样（去首尾空白）；旧三值 → 转成对应五值（旧映射由调用方给，见 dict-kinds.ts 旧分配方式转五值）；
 * 认不出的 → null（只表示「归不进五种」，调用方别拿它去覆盖库里的值）。只返回值，不碰库
 */
export function 归一分配方式(v: unknown, 旧映射: Readonly<Record<string, string>>, 名们: readonly string[] = 五种分配方式): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return null;
  if (名们.includes(t)) return t;
  const 转 = 旧映射[t];
  return 转 && 名们.includes(转) ? 转 : null;
}

export const 分配方式不在范围话 = (v: string): string => `分配方式「${v}」不在可选范围内，请刷新后重选`;

export type 落值范围 = {
  /** 启用着的五值现在的叫法（人工选得到的） */
  可选: readonly string[];
  /** 五值现在的叫法，含被停用的和曾用名（库里原值是停用的那一项、原样交回时放行） */
  全部: readonly string[];
  旧映射: Readonly<Record<string, string>>;
};
export type 落值结果 = { 动作: "写"; 值: string | null } | { 动作: "不动" } | { 动作: "拒"; 错: string };

/**
 * 编辑页 / 行内改 / 导入 等写客户「分配方式」一格前的闸：
 * - 没交（undefined）→ 不动；交空 → 清空（人工清空允许）；
 * - 交的是启用着的五值之一 → 写；
 * - 和库里现值一样（原样带回）：现值是五值（含停用）→ 写回同值；现值是旧值 / 别的怪值 → 不动（不写库，也不挡住同一次保存里的其他格）；
 * - 交的是旧三值、又和现值不同（没刷新的老页面）→ 归一成五值再写；
 * - 其余（乱写、字典里多出来的第六项）→ 拒。
 */
export function 核分配方式落值(交: string | null | undefined, 改前: string | null | undefined, 范围: 落值范围): 落值结果 {
  if (交 === undefined) return { 动作: "不动" };
  const v = (交 ?? "").trim() || null;
  if (v === null) return { 动作: "写", 值: null };
  if (范围.可选.includes(v)) return { 动作: "写", 值: v };
  if (v === (改前 ?? "").trim()) return 范围.全部.includes(v) ? { 动作: "写", 值: v } : { 动作: "不动" };
  const 转 = 归一分配方式(v, 范围.旧映射, 范围.可选);
  if (转) return { 动作: "写", 值: 转 };
  return { 动作: "拒", 错: 分配方式不在范围话(v) };
}
