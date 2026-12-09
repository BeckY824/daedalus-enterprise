"use server";
/**
 * 设置 →「系统自检」的只读动作（二阶段 11.6 F）：夜扫各任务最近一次、通知（飞书推送）失败率、近期服务端报错计数。
 * 不写库、不新建表。动作不收任何参数（时钟只在内部函数 系统自检取数 里可注入，测试调内部函数）；服务端先判「能进设置」（系统管理员）。
 */
import { 系统自检取数, type 自检结果 } from "@/lib/enterprise/health-run";

export type { 自检结果 };

export async function 读系统自检(): Promise<自检结果> {
  return 系统自检取数(Date.now());
}
