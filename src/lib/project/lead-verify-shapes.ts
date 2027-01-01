/** 线索验证给界面的类型和结果叫法（从 lead-verify.ts 拆出）。纯数据，不连库 */
import type { 待哪步 } from "@/lib/project-core/lead-verify";

export type 待复核项 = {
  projectId: string; 项目: string; 负责人: string; 步: 待哪步;
  无效原因: string | null; 初判说明: string | null; 复核说明: string | null; 异议说明: string | null; 更新于: Date;
  /** 点了去哪：项目页会跳去的最终地址（lib/project/customer-detail-direct.ts 项目链接们，跳转优化 PR-A）；没给 = /projects/<id>，项目页自己判 */
  项目去?: string;
  /** 复核两步：我看得到的客户终止凭证（复核人多半进不了客户页、项目页，T-0876）；没有不带 */
  无效凭证?: { attachmentId: string; name: string }[];
};
