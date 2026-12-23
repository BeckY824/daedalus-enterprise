/** 外贸 WhatsApp 沟通要有手机号：浏览器也用的那句话和认法（判在 wa-need-phone.ts，服务端） */
export const 缺手机号话 = "这位客户还没有手机号，外贸用 WhatsApp 沟通要先补手机号，补好再存";
export type 缺手机号回 = { ok: false; error: string; 缺手机号: true };
/** 「去补手机号」回的不是地址、是「客户在公海」：谁都改不了联系人，先领 */
export const 公海里的 = "公海";
export const 公海补号话 = "领取时沟通方式先选别的，领到后补上手机号再记 WhatsApp 沟通";
/** 这次没存上是不是因为缺手机号（提示写在「沟通方式」那格下，按钮旁、底部不再写同一句） */
export const 是缺手机号 = (话: string | null | undefined): boolean => 话 === 缺手机号话;
