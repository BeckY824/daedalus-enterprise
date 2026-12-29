/** 首页「待回复主题」的数（底座和教练包共用的类型）。最早.项目去：项目页会跳去的最终地址（首页服务端按 lib/project/customer-detail-direct.ts 算好）；没给 = /projects/<id> */
export type 待回复主题数 = { 条数: number; 最早: { at: string; projectId: string; title: string; 项目去?: string } | null };
