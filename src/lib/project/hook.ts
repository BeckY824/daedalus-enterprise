/**
 * 新建客户的同一个事务里接着建别的（项目模式的建档向导，2026-10-23）。
 *
 * saveCustomer 在 "use server" 文件里，第二个参数浏览器那边也能塞一个别的服务端动作进来；
 * 只认这里登记过的函数，塞进来的一律当没给。
 */
import type { Prisma } from "@/generated/prisma";

export type 接着建 = (tx: Prisma.TransactionClient, customerId: string) => Promise<void>;

const 登记过的 = new WeakSet<接着建>();

export function 登记接着建(fn: 接着建): 接着建 {
  登记过的.add(fn);
  return fn;
}

export function 认得(fn: unknown): fn is 接着建 {
  return typeof fn === "function" && 登记过的.has(fn as 接着建);
}

/**
 * 建档向导的联系人带着号（联系方式子表那几行，11-17 AI 新线索卡）：客户本身可以没有电话（M-必填-01 要的是任一联系方式，
 * 只有座机、WhatsApp 这类占不了企业号码的号也算）。同样只认这里登记过的，浏览器塞不进来
 */
const 带号的 = new WeakSet<接着建>();
export function 记联系人带号(fn: 接着建): 接着建 {
  带号的.add(fn);
  return fn;
}
export function 联系人带号(fn: unknown): boolean {
  return 认得(fn) && 带号的.has(fn);
}

/**
 * 建档向导 / 首页 AI 建档把联系人上的号码交给 saveCustomer 核名字放行（P-挂靠-06）：
 * 号码挂在已登记的「接着」上，saveCustomer 只在 认得(接着) 时才取；浏览器直调多传的参数一概不认
 */
const 接着号表 = new WeakMap<接着建, readonly string[]>();
export function 记接着号们(fn: 接着建, 号们: readonly string[]): 接着建 {
  接着号表.set(fn, 号们);
  return fn;
}
export function 接着号们(fn: unknown): readonly string[] {
  return 认得(fn) ? (接着号表.get(fn) ?? []) : [];
}

/** 人填的联系人姓名（T-0724）：saveCustomer 拿它比「客户名和联系人姓名一模一样」。同上，只认登记过的「接着」 */
const 接着联系人名表 = new WeakMap<接着建, readonly string[]>();
export function 记接着联系人名们(fn: 接着建, 名们: readonly (string | null | undefined)[]): 接着建 {
  接着联系人名表.set(fn, 名们.filter((x): x is string => typeof x === "string" && !!x.trim()));
  return fn;
}
export function 接着联系人名们(fn: unknown): readonly string[] {
  return 认得(fn) ? (接着联系人名表.get(fn) ?? []) : [];
}

const 会分出去的 = new WeakSet<接着建>();
export function 记会分出去(fn: 接着建): 接着建 {
  会分出去的.add(fn);
  return fn;
}
/** 这位客户先落在建的人名下、建好就分出去（自动分配、指定给别人、指定时间）：市场成员录另一条线时 saveCustomer 按它放行（E-1535） */
export function 记过会分出去(fn: unknown): boolean {
  return 认得(fn) && 会分出去的.has(fn);
}

/**
 * 建档向导已按最终负责人判过「接收 = 关」（projects/actions.ts 建档向导：指定别人看那位的接收、留在自己名下看自己的接收，过渡建不判；暂不分配不算过渡建、判自己）：
 * 同一笔里客户那一步（saveCustomer，客户落在建的人名下）不再按「自建」重判，免得替别人建被误拦。
 * 只认服务端登记过的「接着」，浏览器直调塞不进来，也不靠入口字样
 */
const 已判负责人的 = new WeakSet<接着建>();
export function 记已判负责人(fn: 接着建): 接着建 {
  已判负责人的.add(fn);
  return fn;
}
export function 已判负责人(fn: unknown): boolean {
  return 认得(fn) && 已判负责人的.has(fn);
}
