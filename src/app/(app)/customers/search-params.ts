/** 客户页地址上认的参数（从 page.tsx 拆出） */
import type { 星条件键 } from "@/lib/biz-core/customer-star-filter";

export type SP = Promise<星条件键 & {
  keyword?: string;
  grade?: string;
  followStatus?: string;
  decisionStatus?: string;
  /** 客户状态（企业版字典 custStatus，10-28）；别的版本不认 */
  custStatus?: string;
  /** 客户类型（企业版字典 custType，2026-10-29 P13）；别的版本不认 */
  customerType?: string;
  /** 归档档位（企业版，M-导入-23）；别的版本不认 */
  archiveTier?: string;
  salesOwnerId?: string;
  /** salesOwnerId 的别名（AI 标签、外部链接习惯写 ownerId）；两个都给时 salesOwnerId 优先 */
  ownerId?: string;
  channelOwnerId?: string;
  /** 外贸档案的国家 / 来源（2026-10-05） */
  country?: string;
  source?: string;
  /** 客户等级（2026-10-16）：A–D 或「未分级」 */
  level?: string;
  /** 团队版部门（1b，2026-10-23）：负责人在这个部门连下级里的 */
  /** 客户来源（企业版，11-06） */
  channelId?: string;
  /** 创建（入库）时间段（11-11）：YYYY-MM-DD 两个日历日，两头都算，北京日 */
  createdFrom?: string;
  createdTo?: string;
  /** 「手机号」筛选（11-11）：只比号码，口径见 lib/biz-core/search-keyword.ts 客户号码SQL；电话藏着的人不认 */
  phone?: string;
  /** 「全部阶段」「全部进程」（企业版项目模式，11-12 第 3 批）：名下有一个我能看的项目在这个阶段 / 进程上 */
  phase?: string;
  node?: string;
  /** 「全部回收状态」（客户三态开着才认，P-界面-19 ①）：沉睡 / 待回收 / 暂缓回收中 / 不计时 */
  triState?: string;
  /** 「超过 N 天没跟进」（员工反馈 1I，11-16）：正整数天数，口径见 query.ts 久未跟进条件 */
  idleDays?: string;
  namePending?: string; // 「1」= 只看客户名以「名称待补」开头的（首页提醒点进来，T-1457）
  recycleWithin?: string; // 首页「3 天内回公海」卡点进来（1215A-16），口径见 query.ts 将回公海条件
  xf?: string; page?: string; // xf：按字段类型筛的那批（extra-filters.ts）
  pageSize?: string;
  sort?: string;
  sortCurrency?: string;
  /**
   * 「数据」页上那张「新增学员」卡点进来的。眼下只认「本月」一个值。
   *
   * 它不进筛选栏：筛选栏摆的是每天都在用的那几个，这一条是**从一个数走进它的明细**，
   * 用完就走。但它必须写在筛选提示里让人看见自己正在看一个子集——
   * 否则人会把一屏 24 条当成全部（见 CustomersView 里那条提示）。
   */
  createdWithin?: string;
  /** 只看这个渠道直接带来的（渠道页「直接推荐 N 人」点进来）。口径同 lib/attribution.ts 渠道汇总 */
  directOf?: string;
  /** 从首页那张「开始」卡过来的：直接把新建表单打开，省一次点击 */
  new?: string;
  /**
   * `paste`：直接把导入抽屉开在「粘一段文本」那一栏。
   *
   * 主线是「粘一段聊天 → 客户本自己长出来」，而这条路原来要先点「导入」、
   * 再在抽屉里切到第二个栏位。首页那张「开始」卡、以后的菜单项和快捷键都指这个地址。
   */
  import?: string;
  /** 导入抽屉点「完成」过来的：只看这一批导入建的 / 补过的那几位（审查 D10） */
  batch?: string;
  /** 「1」= 「公海」页签；不给 = 「客户」页签，不含公海里的（子集入口例外，见 query.ts 在看子集） */
  pool?: string;
  /** 市场角色被挡在项目详情外转来的（P-界面-11）：q 搜项目名、hl 高亮那一行，落在「我分出去的」视图 */
  q?: string;
  hl?: string;
  /** 市场角色：view=out 才画「我分出去的」，不带 = 客户列表（UI-1208e B2，地址可直达、可分享） */
  view?: string;
  /** 「范围」（客户 11-18 第 12 题，lib/enterprise/customer-scope.ts）：mine / joined / visible；不给 = 按角色默认 */
  scope?: string;
}>;
