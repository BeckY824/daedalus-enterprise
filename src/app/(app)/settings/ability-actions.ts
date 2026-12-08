"use server";
/**
 * 设置 →「能力评估权重」的服务器动作（P2 6.1）：认人以后调 lib/enterprise/ability-config.ts，谁能改、审计都在那边判
 */
import { requireUser } from "@/lib/auth";
import { 读能力权重概况 as 读, 设能力权重 as 设, type 能力权重概况 } from "@/lib/enterprise/ability-config";

export async function 读能力权重(): Promise<能力权重概况 | null> {
  return 读(await requireUser());
}

export async function 设能力权重(权重: number[]) {
  return 设(await requireUser(), 权重);
}
