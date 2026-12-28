/** 重要日子提醒的名单、上限和类型：页面和服务端共用，不引服务端代码（引了会进浏览器包，打包失败） */
export const 节日名们 = ["元旦", "春节", "清明节", "劳动节", "端午节", "中秋节", "国庆节"] as const;
export const 提前上限 = 30;
export const 自定义上限 = 100;

export type 提前项 = { 开: boolean; 提前: number };
export type 自定义日 = 提前项 & { id: string; 名: string; 日: string; 每年: boolean };
export type 重要日子设置 = { 开: boolean; 节假日: Record<string, 提前项>; 生日: 提前项; 自定义: 自定义日[] };
