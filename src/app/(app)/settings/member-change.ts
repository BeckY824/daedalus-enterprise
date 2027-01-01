/** 设成员 收的改动（org-actions.ts 是服务端动作文件，类型单放） */
export type 成员改动 = {
  deptId?: string | null;
  /** 业务角色可多选（10-27），存逗号串；传数组也收 */
  bizRole?: string | string[];
  line?: string | null;
  /** 两边都做（T-1755）：传 true 时业务线一并清空 */
  bothLines?: boolean;
  /** 能用教练（T-1816） */
  canCoach?: boolean;
  managerId?: string | null;
  dottedManagerId?: string | null;
};
