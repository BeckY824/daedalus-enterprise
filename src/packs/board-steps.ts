/** 装配层：首页、客户页、项目页要看板包给的东西（解耦，T-1707），只在服务端用。没装回空的、说没开通；出错照原样往外抛 */
import dayjs from "dayjs";
import { 装着 } from "./installed";
import { 包停了, 停用话 } from "@/lib/packs-off";
import { 复盘点阵of } from "@/packs/board/lib/review-tabs-db";
import { 看板三态点 } from "@/packs/board/lib/board-tri-dots";
import { 生成项目复盘卡, type 复盘结果 } from "@/packs/board/lib/review-card";
import { 算点阵 } from "@/lib/project-core/follow-dots";
import type { 包名 } from "@/lib/pack-slots";

export type { 复盘结果 };

export function 看板口of(装: (包: 包名) => boolean = 装着) {
  return {
    复盘点阵of: async (...参: Parameters<typeof 复盘点阵of>) => (装("看板") ? 复盘点阵of(...参) : 算点阵([], dayjs())),
    看板三态点: async (...参: Parameters<typeof 看板三态点>) => (装("看板") ? 看板三态点(...参) : undefined),
    生成项目复盘卡: async (...参: Parameters<typeof 生成项目复盘卡>): Promise<复盘结果> =>
      !装("看板") ? { ok: false, error: "项目复盘卡暂未开通" } : 包停了("看板") ? { ok: false, error: 停用话("看板") } : 生成项目复盘卡(...参), // 要调模型、记用量
  };
}
export const 看板口 = 看板口of();
