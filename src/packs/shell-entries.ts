/** 装配层：外壳（左栏入口）和首页要各包给的东西（解耦，T-1707），只在服务端用。没装回 false／0 条；顶层不许调用口；出错照原样往外抛 */
import { 装着 } from "./installed";
import { 岗位登录人 } from "@/lib/auth";
import { 能用开票列表 } from "@/packs/finance/lib/invoice-list";
import { 教练台入口of } from "@/packs/coach/lib/coach-desk-config";
import { 能力矩阵入口of } from "@/packs/coach/lib/skill-score-db";
import { 能进话术库 } from "@/packs/coach/lib/script-roles";
import { 能进待确认 } from "@/packs/coach/lib/recording-star";
import { 能看打法页 } from "@/packs/coach/lib/playbook-gate";
import { 待回复主题of } from "@/packs/coach/lib/coach-topic-db";
import type { 包名 } from "@/lib/pack-slots";

export function 外壳口of(装: (包: 包名) => boolean = 装着) {
  return {
    岗位登录人: async () => (装("财务") ? 岗位登录人() : null),
    能用开票列表: async (...参: Parameters<typeof 能用开票列表>) => (装("财务") ? 能用开票列表(...参) : false),
    教练台入口of: async (...参: Parameters<typeof 教练台入口of>) => (装("教练") ? 教练台入口of(...参) : false),
    能力矩阵入口of: async (...参: Parameters<typeof 能力矩阵入口of>) => (装("教练") ? 能力矩阵入口of(...参) : false),
    能进话术库: async (...参: Parameters<typeof 能进话术库>) => (装("教练") ? 能进话术库(...参) : false),
    能进待确认: async (...参: Parameters<typeof 能进待确认>) => (装("教练") ? 能进待确认(...参) : false),
    能看打法页: async (...参: Parameters<typeof 能看打法页>) => (装("教练") ? 能看打法页(...参) : false),
    待回复主题of: async (...参: Parameters<typeof 待回复主题of>): ReturnType<typeof 待回复主题of> => (装("教练") ? 待回复主题of(...参) : { 条数: 0, 最早: null }),
  };
}
export const 外壳口 = 外壳口of();
