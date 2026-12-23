/** 放回公海每日限额（E-612）界面共用的话：纯常量，客户端能引（lib/enterprise/release-cap.ts 是服务端的） */
/** 挂审批的线索现在在谁名下（T-0965）：都是操作人自己的 = 你；都是代别人退的 = 原负责人；一批里两种都有 = 各自负责人 */
export type 归谁 = "你" | "原负责人" | "各自负责人";
export function 归谁of(负责人们: readonly (string | null | undefined)[], 我: string): 归谁 {
  const 代 = 负责人们.filter((x) => x !== 我).length;
  return !代 ? "你" : 代 === 负责人们.length ? "原负责人" : "各自负责人";
}
export const 待审批话 = (n: number, 归: 归谁 = "你") => `今天退回公海已超过限额：${n} 条已提交直属上级审批，批准后才会进公海，批准前仍在${归}名下`;
export const 待审批另 = (n: number, 归: 归谁 = "你") => `${n} 位超出今日放回限额，已提交直属上级审批（批准前仍在${归}名下）`;
export const 预告话 = (已用: number, 会挂起: number, 审批人: string | null, 归: 归谁 = "你") =>
  `今天已放回 ${已用} 条，这次有 ${会挂起} 条超出每日限额，要${审批人 ? ` ${审批人}` : "直属上级"}审批后才进公海，批准前仍在${归}名下`;
