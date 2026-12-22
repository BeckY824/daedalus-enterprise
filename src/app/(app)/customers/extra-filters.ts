/**
 * 客户列表「更多筛选」里按字段类型筛的那一批（E-1095 第 3 条，1214A-filt）：列表里能显示的字段，缺的按类型补；签约金额按区间（T-0171）。
 * 一律按「列上显示的口径」筛（1216A-82）：有 / 无 = 列上显示的是不是「—」；占位横线算没填。
 * 条目名单由调用方按「这个人看得到什么」决定：电话字段权限是「藏」的人，名单里就没有「联系电话」，
 * 地址栏手写 xf=hasphone:1 也认不出（不报错、不提示）。团队版一项都没有（界面和手写都不变）。
 * 本文件不连库（客户页组件也用）：要查库的几项（邮箱、微信、联系电话、地址）由调用方传 取编号条件，实现在 extra-filter-sql.ts。
 * 通用口径在 lib/extra-filters.ts。
 */
import type { Prisma } from "@/generated/prisma";
import { 日期段, 额外筛选条件, type 额外条目, type 额外值 } from "@/lib/extra-filters";

export type 客户额外条目 = 额外条目<Prisma.CustomerWhereInput>;

/** 要查库的有 / 无项：服务端传进来（extra-filter-sql.ts）；页面那头不传，只用得到名字和类型 */
export type 查库的项 = "email" | "wechat" | "phone" | "address";
export type 取编号条件 = (项: 查库的项, 有: boolean) => Promise<Prisma.CustomerWhereInput>;

/** 有 = 有值（不是 null、不是空串）；无 = null 或空串。字段在 Customer 自己身上 */
const 有无本身 = (字段: "referrerCustomerId") => (v: 额外值): Prisma.CustomerWhereInput | null => {
  if (v.类型 !== "has") return null;
  return v.有 ? { [字段]: { not: null } } : { [字段]: null };
};

/** 外贸档案（CustomerExtra）上的字段：没有档案行也算「无」 */
const 有无档案 = (字段: "website") => (v: 额外值): Prisma.CustomerWhereInput | null => {
  if (v.类型 !== "has") return null;
  return v.有
    ? { extra: { is: { AND: [{ [字段]: { not: null } }, { [字段]: { not: "" } }] } } }
    : { OR: [{ extra: { is: null } }, { extra: { is: { [字段]: null } } }, { extra: { is: { [字段]: "" } } }] };
};

/** 邮箱、微信、联系电话、地址：和列上同一个取法，要查库（extra-filter-sql.ts）。没传 取编号条件（只画界面的那头）= 当没筛 */
const 查库有无 = (项: 查库的项, 取?: 取编号条件) => ({
  条件: (): Prisma.CustomerWhereInput | null => null,
  异步条件: async (v: 额外值): Promise<Prisma.CustomerWhereInput | null> => (v.类型 === "has" && 取 ? 取(项, v.有) : null),
});

const 日期列 = (字段: "lastFollowAt" | "expectedSignAt") => (v: 额外值): Prisma.CustomerWhereInput | null => {
  const 段 = 日期段(v);
  return 段 ? { [字段]: 段 } : null;
};

/** 分配方式默认五个名（字典 assign 的默认项，lib/enterprise/dict.ts 字典定义.assign.默认 同序） */
export const 分配方式默认名 = ["指定分配", "自动分配", "公海捞取", "暂不分配", "个人自持"] as const;
/** 页面和服务端同一份：字典里现有的（含停用的，老客户上还存着）在前、默认五个名补在后，去重 */
export const 合分配方式选项 = (字典里的: readonly string[] = []): { value: string; label: string }[] =>
  [...new Set([...字典里的, ...分配方式默认名])].filter(Boolean).map((x) => ({ value: x, label: x }));
const 业务线选项 = ["内贸", "外贸", "通用"].map((x) => ({ value: x, label: x }));

const 多选 = (字段: "assignWay" | "bizLine") => (v: 额外值): Prisma.CustomerWhereInput | null =>
  v.类型 === "multi" && v.值.length ? { OR: v.值.map((x) => ({ [字段]: x })) } : null; // 最多 60 个选项（lib/extra-filters 最多选），不会过 999

/** 签约金额区间：币种由调用方定（当前排序币种），没传 取金额条件（只画界面的那头）= 当没筛 */
export type 取金额条件 = (小?: number, 大?: number) => Promise<Prisma.CustomerWhereInput>;
const 金额区间 = (取?: 取金额条件) => ({
  条件: (): Prisma.CustomerWhereInput | null => null,
  异步条件: async (v: 额外值): Promise<Prisma.CustomerWhereInput | null> => (v.类型 === "num" && 取 ? 取(v.小, v.大) : null),
});
/** xf 里写没写签约金额这一项（要不要读金额权限和币种、要不要把币种一起带给别的出口） */
export const 写了金额 = (xf: unknown): boolean => typeof xf === "string" && /(^|;)amount:/.test(xf);

/** 看得到金额 = 金额能排（enterprise/amount-sort-gate.ts）：按行遮金额的人也不给，拿区间能试出大小 */
export type 谁看 = { 企业版: boolean; 看得到电话: boolean; 看得到金额?: boolean; 取金额条件?: 取金额条件; 分配方式名们?: readonly string[]; 取编号条件?: 取编号条件 };

export function 客户额外条目们(谁: 谁看): 客户额外条目[] {
  // 团队版界面不变：一项都不多（手写也不认）
  if (!谁.企业版) return [];
  return [
    { 键: "lastfollow", 名: "最近跟进", 类型: "date", 条件: 日期列("lastFollowAt") },
    { 键: "expectedsign", 名: "预计签约", 类型: "date", 条件: 日期列("expectedSignAt") },
    { 键: "assignway", 名: "分配方式", 类型: "multi", 选项: 合分配方式选项(谁.分配方式名们), 条件: 多选("assignWay") },
    { 键: "bizline", 名: "业务线", 类型: "multi", 选项: 业务线选项, 条件: 多选("bizLine") },
    { 键: "hasemail", 名: "邮箱", 类型: "has", ...查库有无("email", 谁.取编号条件) },
    { 键: "haswechat", 名: "微信", 类型: "has", ...查库有无("wechat", 谁.取编号条件) },
    { 键: "haswebsite", 名: "官网", 类型: "has", 条件: 有无档案("website") },
    { 键: "hasaddress", 名: "地址", 类型: "has", ...查库有无("address", 谁.取编号条件) },
    { 键: "hasreferrer", 名: "介绍人", 类型: "has", 条件: 有无本身("referrerCustomerId") },
    ...(谁.看得到金额 ? [{ 键: "amount", 名: "签约金额", 类型: "num" as const, ...金额区间(谁.取金额条件) }] : []),
    // 电话类只给有 / 无，不许按号码片段试探；字段权限藏了电话的人连这一项都没有
    ...(谁.看得到电话 ? [{ 键: "hasphone", 名: "联系电话", 类型: "has" as const, ...查库有无("phone", 谁.取编号条件) }] : []),
  ];
}

export const 客户额外条件 = (raw: string | undefined, 谁: 谁看) => 额外筛选条件(raw, 客户额外条目们(谁));
