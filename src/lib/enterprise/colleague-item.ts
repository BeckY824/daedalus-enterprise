/**
 * E-1005 / P-看-22：客户负责人只能动自己名下的事项。这是「同事名下事项挡」（follow-perm.ts）那条判定的纯函数版，
 * 服务端和页面（复盘页、计划页）共用同一句，页面不给点勾、服务端也一定拒，两边不会各说各的。
 * 条件：事项负责人 ≠ 我，且 客户负责人 = 我，且 客户不在公海，且 我不是系统管理员。不碰库、可进客户端组件。
 */
export function 是同事名下的(q: { 我id: string; 事项负责人id: string | null | undefined; 客户负责人id: string | null | undefined; 客户在公海: boolean; 我是系统管理员: boolean }): boolean {
  if (!q.事项负责人id || q.事项负责人id === q.我id) return false;
  if (q.我是系统管理员 || q.客户在公海) return false;
  return !!q.客户负责人id && q.客户负责人id === q.我id;
}

/** 公海客户上的待办、计划：谁名下都不给勾 / 改 / 删（服务端 客户事项挡 同一句「先领取再改」）；客户详情页标在行上 */
export const 公海事项锁话 = "客户在公海，先领取再改";
