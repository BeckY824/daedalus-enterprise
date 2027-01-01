/**
 * 新建客户时交来的号（企业版建好记到主联系人，E-260）的全公司查重。
 *
 * 原来这里还有客户「电话」格就地改、清空、客户本身号码几行的读库规矩（11-17）：E-260 客户没有电话这一说法
 * （客户「客户没有电话这一说法」），客户详情的电话格、号码几行都删了，那几样（客户还有别的联系方式、同步电话子表、电话子表键们）跟着删；
 * 号码一律在联系人上，改号走联系人卡。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import type { 谁 } from "@/lib/team-scope";
import { 全公司查号, 回收站里查号, 回收站里有提示, 撞号结论 } from "./contact-dedupe";
import { 公海话按角色 } from "./pool-say";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 跨类键 } from "./contact-dedupe";
import { 清微信 } from "@/lib/biz-core/contact-format";

type 库 = Prisma.TransactionClient | typeof prisma;

/**
 * 号码全公司查重：联系人的号、子表（手机 / 座机 / WhatsApp 共用号键），排除这位客户自己（他自己的联系人也不算撞）。
 * 在用的撞了说首条那位（同建档向导的提示）；在用的没撞再看回收站。都没撞回 null（团队版同事那边调用方另问）
 */
export async function 客户电话撞号(db: 库, customerId: string | undefined, 号: { 值: string; 键: string }, 我: string, 读的我: 谁 | null): Promise<string | null> {
  return 这类撞号(db, customerId, "手机号", "手机号", 号, 我, 读的我);
}

export type 撞着 = { 叫法: string; 类型: "手机号" | "邮箱" | "微信"; 值: string; 键: string; 提示: string; /** 撞的那位（看得到才有） */ 客户id?: string | null };

/** 只查不组话（写事务里能用：组话要另外读库）。回收站那句过 公海话按角色 原样不变 */
async function 这类撞着(db: 库, customerId: string | undefined, 类型: 撞着["类型"], 叫法: string, 号: { 值: string; 键: string }, 我: string, 读的我: 谁 | null): Promise<撞着 | null> {
  if (!号.值 || !号.键) return null;
  const ids = await 全公司查号(db, 类型, 号.值, 号.键, customerId);
  // 子表里挂在回收站客户上的行也会查出 id，首条认不出（看不到删了的）= 在用的没撞，往下看回收站
  const 论 = ids.length ? await 撞号结论(db, ids, 我, 读的我, 号.值) : null;
  if (论 && 论.状态 !== "首次录入") return { 叫法, 类型, 值: 号.值, 键: 号.键, 提示: 论.提示, 客户id: 论.撞?.id };
  if ((await 回收站里查号(db, 类型, 号.值, 号.键, customerId)).length) return { 叫法, 类型, 值: 号.值, 键: 号.键, 提示: 回收站里有提示 };
  return null;
}

/** 给人看的那句；在事务外调。提示是事务里组的、客户名没按人打码，在这里补（T-1099）；值是人自己交的，原样 */
export const 撞着话 = async ({ 叫法, 类型, 值, 键, 提示, 客户id }: 撞着, 我: string): Promise<string> => `${叫法} ${值}：${(await 名字打码器(我)).名(await 公海话按角色(提示, { id: 我 }, { 类型, 值, 键 }), 客户id)}`;

async function 这类撞号(db: 库, customerId: string | undefined, 类型: 撞着["类型"], 叫法: string, 号: { 值: string; 键: string }, 我: string, 读的我: 谁 | null): Promise<string | null> {
  const 撞 = await 这类撞着(db, customerId, 类型, 叫法, 号, 我, 读的我);
  return 撞 ? 撞着话(撞, 我) : null;
}

const 档案号格 = [["wechat", "微信", "微信"], ["whatsapp", "手机号", "WhatsApp"], ["email", "邮箱", "邮箱"]] as const;
type 档案号 = { wechat?: string | null; email?: string | null; whatsapp?: string | null };

/**
 * 客户外贸档案里手动改的微信 / WhatsApp / 邮箱（T-1064）：改成别家占着的就回撞到的那个。
 * 按 跨类键 比：没动、只改格式（大小写、空格、横杠、+86、老号带的标签字）的老号不查
 */
export async function 档案号撞着(db: 库, customerId: string, 原: 档案号 | null | undefined, 改: 档案号, 我: string, 读的我: 谁 | null): Promise<撞着 | null> {
  for (const [格, 类型, 叫法] of 档案号格) {
    const 值 = String(改[格] ?? "").trim();
    let 旧 = String(原?.[格] ?? "");
    if (格 === "wechat" && 旧) 旧 = 清微信(旧).值;
    const 键 = 跨类键(值).键;
    if (!键 || 键 === 跨类键(旧).键) continue;
    const 撞 = await 这类撞着(db, customerId, 类型, 叫法, { 值, 键 }, 我, 读的我);
    if (撞) return 撞;
  }
  return null;
}

/** 这三格交的和现值一字不差 = 没动号 */
export const 档案号动了 = (原: 档案号 | null | undefined, 改: 档案号): boolean => 档案号格.some(([格]) => 改[格] !== undefined && (改[格] ?? null) !== (原?.[格] ?? null));
