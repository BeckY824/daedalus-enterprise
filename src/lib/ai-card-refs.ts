/** 对话落库时「当时带过确认卡」记什么：卡不存，另记各张的卡号，重开时按卡号认写没写成（建客户卡 T-1449，别的卡 T-1559）。浏览器也引，不带服务端依赖 */
export type 带卡记 = { 带卡?: boolean; 卡数?: number; 建客卡?: string[]; 别卡?: string[] };

export function 记带卡(卡们: unknown[] | undefined): 带卡记 {
  if (!卡们?.length) return {};
  const 有号 = (卡们 as { kind?: unknown; 卡号?: unknown }[]).filter((p): p is { kind?: unknown; 卡号: string } => typeof p.卡号 === "string" && !!p.卡号);
  const 建客卡 = 有号.filter((p) => p.kind === "add_lead").map((p) => p.卡号), 别卡 = 有号.filter((p) => p.kind !== "add_lead").map((p) => p.卡号);
  return { 带卡: true, ...(有号.length ? { 卡数: 卡们.length } : {}), ...(建客卡.length ? { 建客卡 } : {}), ...(别卡.length ? { 别卡 } : {}) };
}
