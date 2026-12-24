/**
 * 项目附件「上传时选类型」的纯规则（T-0498，浏览器和服务端共用，不碰库）。
 * 四个基础类型存在 Attachment.tag（合同 / 方案 / 验收报告 / 其它，lib/enterprise/customer-v2.ts 项目附件分类们）；
 * 回款凭证、发票不是附件格：选了就带着文件进现有的回款凭证 / 发票录入（各自的权限、识别、确认照旧）。
 */
import { 项目附件分类们 } from "@/lib/enterprise/customer-v2";

export type 基础类型 = "合同" | "方案" | "验收" | "其它";
export type 附件类型 = 基础类型 | "回款凭证" | "发票";

/** 界面叫「验收」，存的是「验收报告」这一格 */
export const 基础类型们: readonly 基础类型[] = ["合同", "方案", "验收", "其它"];
export const 类型转分类 = (t: 基础类型): (typeof 项目附件分类们)[number] => (t === "验收" ? "验收报告" : t);
export const 分类转类型 = (tag: string | null | undefined): 基础类型 => (tag === "验收报告" ? "验收" : tag === "合同" || tag === "方案" ? tag : "其它");
export const 是基础类型 = (v: unknown): v is 基础类型 => (基础类型们 as readonly unknown[]).includes(v);

/** 谁能选哪几类：凭证关着（财务管理 / 凭证开关）整块不给；能不能传回款凭证、录发票各按那边服务端算好的旗 */
export type 类型权 = { 凭证开: boolean; 能传回款凭证: boolean; 能录发票: boolean };
/** 只读的人（财务名单里的）没有四类基础类型，只留自己有权的回款凭证 / 发票 */
export function 可选类型(权: 类型权, 只读 = false): 附件类型[] {
  return [...(只读 ? [] : 基础类型们), ...(权.凭证开 && 权.能传回款凭证 ? (["回款凭证"] as const) : []), ...(权.凭证开 && 权.能录发票 ? (["发票"] as const) : [])];
}
export const 要选回款 = (t: 附件类型 | null): boolean => t === "回款凭证";

/** 改类型只在四类之间；凭证、发票不能从这里改出改入 */
export const 改类型不行话 = "回款凭证、发票不能在这里改类型，请到回款 / 发票那边处理";
export const 改价截图不能改类型话 = "这是客户同意改价的截图，只留在改价记录里，不能改类型";
export const 改类型没权话 = "只有能删这份附件的人才能改类型";
