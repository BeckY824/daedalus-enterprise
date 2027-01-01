/** 撤回导入「导入之后有人补过东西」的原话和认号判法：普通导入撤销、企业版整批撤回共用（T-1798） */
import { 验号码 } from "@/lib/biz-core/contact-format";
import { 跨类键 } from "@/lib/enterprise/contact-dedupe-cross";

/** 普通导入的撤销（undo-attached.ts）和企业版整批撤回（revert-attached.ts）说同一套话 */
export const 补过话 = {
  抬头: "导入之后填过开票抬头",
  客户关联: "导入之后和别的客户做了关联",
  背调: "导入之后做过背调",
  别家联系人: "导入之后有别的客户的联系人挂到了他名下",
  别的项目: "导入之后有别的项目关联了他",
  名片: "导入之后给他传过名片或照片",
  中间人: "有项目把他设成了中间人",
} as const;

export const 联系人加过号话 = "导入之后又给他加过联系方式";
export const 联系人关联项目话 = "有人把他关联到了项目";
export const 联系人挂别家话 = "他还挂在别的客户上";

/** 和企业版 值表 同一个形状；这一层不引企业版导入 */
type 写过值 = Record<string, string | number | boolean | null>;

export type 查到 = { 类: string; kind: string | null; value: string | null; numberKey: string | null };

/** 导入写进主表的这一格，记进子表时是哪一行；座机这类验不过的不进子表，人原样再存一遍才会有，按跨类键认 */
export function 是写过的(行: Pick<查到, "kind" | "value" | "numberKey">, 写过: 写过值): boolean {
  for (const [列, 类型, 类] of [["phone", "手机号", "phone"], ["email", "邮箱", "email"], ["wechat", "微信", "wechat"]] as const) {
    const 原 = 写过[列];
    if (!原) continue;
    const r = 验号码(类型, String(原));
    if (r.ok && r.键 && 行.kind === 类 && 行.numberKey === r.键) return true;
    if (列 === "phone" && 行.kind === "landline" && 跨类键(String(原)).键 === 跨类键(行.value ?? "").键) return true;
  }
  return false;
}
