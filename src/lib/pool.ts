/**
 * 公海（2026-10-03，0.46.15 第 6 块）——只放规矩和说法，浏览器和服务端共用。读写库在 lib/enterprise/pool-db.ts。
 *
 * 轻量版：有 CustomerPool 这一行 = 在公海；原负责人不清空，列表上写「公海（原 X）」，谁领了才换人。
 * 只在多人时出现——一个人用的库里，公海就是自己的抽屉，没有意义。
 */
import type { Prisma } from "@/generated/prisma";
import { dayjs } from "@/lib/utils";

/** 签了的、流失的不掉公海：前者是自己的老客户，后者本来就没人要再跟 */
export const 不掉公海的状态: readonly string[] = ["已签约", "已流失"];

/**
 * N 天没跟进了吗：没跟进过的按建档时间算；从公海领走过的，领走那天之前的不算。
 * 按自然日比，和盯盘「N 天没联系」一个口径（lib/sentinel.ts）。天数 0 = 没开自动掉公海，一律不掉。
 */
export function 该掉公海(
  c: { followStatus: string; lastFollowAt: Date | string | null; createdAt: Date | string; claimedAt?: Date | string | null },
  天数: number,
  今: Date = new Date(),
): boolean {
  if (!(天数 > 0) || 不掉公海的状态.includes(c.followStatus)) return false;
  const 起 = [c.lastFollowAt ?? c.createdAt, c.claimedAt].filter(Boolean).map((t) => dayjs(t!)).reduce((a, b) => (b.isAfter(a) ? b : a));
  return dayjs(今).startOf("day").diff(起.startOf("day"), "day") >= 天数;
}

/** 自动掉进去的截止线：最近跟进（没有就建档）早于这一刻的才掉。给查库用，和 该掉公海 同一个口径 */
export function 公海截止(天数: number, 今: Date = new Date()): Date {
  return dayjs(今).startOf("day").subtract(天数 - 1, "day").toDate();
}

/**
 * 没有负责人的公海客户挂的占位账号（11-02）：Customer.salesOwnerId 是必填外键，原系统没写负责人、又没指定默认负责人的客户
 * 只能挂个人，不能挂真人（挂真人 = 大批客户错归一个不相干的同事）。这个号停用（active = false）、不能登录，
 * 候选名单本来就只列在职的；按邮箱认，名字只是显示。没有就建（lib/no-owner-db.ts 无负责人占位Id）
 */
export const 无负责人占位名 = "（无负责人）";
export const 无负责人占位邮箱 = "no-owner@placeholder.local";

/**
 * 历史创建人账号（E-1186）：原表标「离职」的创建人，建一个停用账号只用来在客户 / 项目的「创建人」处显示姓名。
 * 不是成员：不能登录、不能被恢复启用、不出现在任何成员列表里。按邮箱认（former-<姓名哈希>@placeholder.local，
 * scripts/ent-e1186-former-creator.ts 的写法，11-03 沟通归回脚本也是这个写法），名字只是显示。
 */
const 历史创建人邮箱 = /^former-.*@placeholder\.local$/i;
export const 是历史创建人账号 = (email: string | null | undefined): boolean => !!email && 历史创建人邮箱.test(email);
export const 历史创建人话 = "这是只用来显示历史创建人的账号，不是成员，不能启用、编辑或登录";
/** 同一条规则的 where 形态，并进 user.findMany 的 where（和 email: { not: 无负责人占位邮箱 } 并存，键不冲突） */
export const 非历史创建人账号: Prisma.UserWhereInput = { NOT: { AND: [{ email: { startsWith: "former-" } }, { email: { endsWith: "@placeholder.local" } }] } };

/** 列表负责人那一格、记录页头上的标签。挂占位账号的客户没有原负责人，只写「公海」 */
export function 公海标签(原负责人?: string | null): string {
  return 原负责人 && 原负责人 !== 无负责人占位名 && 原负责人 !== "公海" ? `公海（原 ${原负责人}）` : "公海";
}

/** 负责人名字给人看：占位账号不是人，写「公海」（M-公海-03 进公海清负责人后客户挂在它名下）。比对用 id，不用这个 */
export const 负责人显示名 = (名: string): string => (名 === 无负责人占位名 ? "公海" : 名);

/** 自动掉进去的理由，日志和标签提示里都用这一句 */
export const 自动理由 = (天数: number) => `${天数} 天没跟进，自动放进公海`;

/**
 * 客户页第一个页签是谁的客户（2026-10-13 用户拍板）。页签上的数 + 公海的数 = 左栏「客户」角标（同一套限定下数的）。
 *   - 团队业务员：「我的」——限定之下看得到的非公海客户就是自己负责的（销售负责人或渠道负责人是自己）
 *   - 团队老板：「团队」——看全队
 *   - 一个人用、没进团队：「我的」
 * 只按桌面端来定（2026-10-13 用户拍板：专注桌面端，网页版不单做一套叫法）。
 */
export type 客户页签归属 = "我的" | "团队";
export function 客户页签归属(p: { 业务员: boolean; 在团队: boolean }): 客户页签归属 {
  if (p.业务员) return "我的";
  return p.在团队 ? "团队" : "我的";
}
