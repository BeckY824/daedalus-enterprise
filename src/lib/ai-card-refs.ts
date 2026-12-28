/** 对话落库时「当时带过确认卡」记什么：卡不存，建客户卡另记卡号，重开时按卡号认写没写成（T-1449）。浏览器也引，不带服务端依赖 */
export type 带卡记 = { 带卡?: boolean; 卡数?: number; 建客卡?: string[] };

export function 记带卡(卡们: unknown[] | undefined): 带卡记 {
  if (!卡们?.length) return {};
  const 建客卡 = (卡们 as { kind?: unknown; 卡号?: unknown }[]).flatMap((p) => (p.kind === "add_lead" && typeof p.卡号 === "string" && p.卡号 ? [p.卡号] : []));
  return { 带卡: true, ...(建客卡.length ? { 卡数: 卡们.length, 建客卡 } : {}) };
}
