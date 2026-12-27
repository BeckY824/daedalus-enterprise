/** 「看了也算读」能标哪些：种类是白名单，编号只认字母数字短横（键是服务端拼的，客户端传不进任意前缀） */
export type 看过种 = "邀请" | "入组" | "共享确认" | "分给我的线索" | "删除申请" | "划转审核" | "跟进计划";

/**
 * 界面上点开某件事只发这个窗口事件，由 components/NoticeSeenListener 调服务端动作（看别人时不挂它）。
 * 组件不直接引动作文件：浏览器里打包的组件不该为「点一下」带上服务端那一串。
 */
export const 看过事件 = "crm:notice-seen";
export type 看过详情 = { 种: 看过种; 编号?: string };
export function 点开即读(种: 看过种, 编号?: string): void {
  window.dispatchEvent(new CustomEvent<看过详情>(看过事件, { detail: { 种, 编号 } }));
}

export function 看过匹配(种: 看过种, 编号: string | undefined, meId: string): { 前缀: string[] } | null {
  if (种 === "删除申请") return { 前缀: ["delete-request:"] };
  if (种 === "划转审核") return { 前缀: ["legacy-transfer:"] };
  if (typeof 编号 !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(编号)) return null;
  if (种 === "邀请") return { 前缀: [`invite:${编号}:${meId}:`] };
  if (种 === "入组") return { 前缀: [`apply:${编号}:`] };
  if (种 === "共享确认") return { 前缀: [`share-confirm:ask:${编号}:`, `share-confirm:remind:${编号}`] };
  if (种 === "分给我的线索") return { 前缀: [`assign:auto:${编号}:`, `assign:manual:${编号}:`, `project-assign:${编号}:`, `pool-assign:project:${编号}:`] };
  if (种 === "跟进计划") return { 前缀: [`due:plan:${编号}:`, `overdue:plan:${编号}:`] };
  return null;
}
