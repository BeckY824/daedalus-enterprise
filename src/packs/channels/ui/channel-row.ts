import type { 渠道统计 } from "@/packs/channels/lib/channel-stats";
import type { 档 } from "@/packs/channels/lib/channel-dash";

/** 一个币种的余额；低 = 低于提醒线（T-1135） */
export type 余额格 = { 币种: string; 合计: number; 低: boolean };

/** 渠道列表一行（ChannelsView、详情抽屉共用） */
export type 渠道行 = {
  id: string;
  /** 渠道全称（库里唯一） */
  name: string;
  /** 表单里不问了，编辑时原样交回（打码号由服务端认回） */
  phone: string | null;
  remark: string | null;
  active: boolean;
  /** 渠道属性；老渠道可能没有 */
  attr: string | null;
  /** attr 是沿用主渠道的，自己没填：编辑时换主渠道要跟着换（T-1595） */
  属性沿用?: boolean;
  /** 渠道名称（企业版两层后 = 主渠道名）；老渠道可能没有 */
  platform: string | null;
  /** 挂在哪个主渠道下（企业版渠道两层，11-08）；11-17 前建、没挂上的老渠道是 null */
  mainId?: string | null;
  /** 运营策略（字典 channelStrategy 多选） */
  strategies?: string[];
  endDate: string | null;
  createdAt: string;
  /** 编辑框的版本号（排查 D3） */
  updatedAt: string;
  createdByName: string | null;
  channelOwnerId: string;
  channelOwnerName: string;
  统计?: 渠道统计;
  余额?: 余额格[];
  提醒线?: number | null;
  提醒线币种?: string | null;
  /**
   * 看板其余几档的统计（2D：列表统计跟看板时间段）：本月 / 本季，地址栏带了自定义再加那一段；「全部」就是 统计。
   * 只有企业版（有看板）才带；切到哪一档列表、抽屉就用哪一份，自定义那一段还在路上时是空的（显示「—」）
   */
  期统计?: Partial<Record<档, 渠道统计>>;
  /** 名下客户数（来源或归属落在这个渠道），删除项变不变灰看它；口径同 deleteChannel */
  客户数?: number;
  /** 录过几笔投入，同上 */
  投入数?: number;
  /** 项目来源是这个渠道的项目数，同上（11-03 A1-1） */
  项目数?: number;
  /** 回收站里还用着它的客户、项目数，同上（T-1599） */
  回收客户数?: number;
  回收项目数?: number;
  /**
   * 挂着的主渠道停用了（P-渠道-13，界面上算出来、不进库）。主渠道停用，下面的子渠道在来源选择里一起选不到，
   * 列表、筛选、详情也一起算「已停用」——原来只看子渠道自己的开关，同一个渠道列表写启用、「主渠道」里写已停用（11-17 客户报）
   */
  主停用?: boolean;
  /** 挂在「历史渠道」主渠道下（E-1186）：不进按渠道分组的统计，列表里标「历史专用」、统计列「—」、看板不摆 */
  历史专用?: boolean;
};
