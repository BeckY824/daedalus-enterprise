/** 教练包的「这条通知还要不要办」：异议待裁定、待手工退回（T-1704 甲二）。经 src/packs/assembly.ts 登记给底座 */
import type { 通知判 } from "@/lib/pack-slots";
import { 单状态 } from "./notice-live-base";
import { 异议待裁定, 异议待手工退回 } from "./objection-core";

export const 异议通知判: 通知判 = {
  包: "教练",
  键式: [
    ["异议", /^objection(?:-remind)?:([^:]+)(?::\d+)?$/],
    ["手退", /^objection-hand:([^:]+)$/],
  ],
  没装时: { 态: "只看" },
  段: (件们) => [
    { t: "objection", ids: 件们("异议", "手退"), id: "id", s: "status", from: "EntTransferObjection" },
  ],
  判: async ({ me, 状, 判 }) => {
    const 单 = 单状态(判, 状, me.id);
    单("异议", "objection", 异议待裁定);
    单("手退", "objection", 异议待手工退回); // 裁定撤回、等系统管理员手工退回：退回做完才算办了
  },
};
