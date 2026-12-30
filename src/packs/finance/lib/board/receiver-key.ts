/** 收货三样拼成一串（T-1429）：页面和服务端共用，比有没有改过；空串和 null 当一样。不碰库 */
export const 收件串 = (x: { address?: string | null; receiverName?: string | null; receiverPhone?: string | null }): string =>
  JSON.stringify([x.address ?? "", x.receiverName ?? "", x.receiverPhone ?? ""]);
