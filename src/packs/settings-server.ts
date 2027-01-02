/** 装配层：设置页和它的动作要财务、飞书两个包给的东西（解耦，T-1707）。没装时回「能力关着」的值；顶层不许调用口；出错照原样往外抛，不许 catch */
import { 在用, 装着 } from "./installed";
import { 设置页两道拦, 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读费用设置 } from "@/packs/finance/lib/fee-settings";
import { 读提成比例, 能改提成比例, 能配每人提成比例 } from "@/packs/finance/lib/commission-db";
import { 读按人提成数据 } from "@/packs/finance/lib/commission-formula-settings";
import { 导入后没固定 } from "@/packs/finance/lib/import-unfixed";
import { 测试飞书连接, 读飞书表配置, 存飞书表, 主表们, type 测试结果, type 飞书表概况 } from "@/packs/feishu/lib/feishu-connect";
import { 解绑飞书 } from "@/packs/feishu/lib/feishu-login";
import type { 包名 } from "@/lib/pack-slots";

export type { 测试结果, 飞书表概况 };
export type { 主表们 };

export function 设置口of(装: (包: 包名) => boolean = 装着, 用: (包: 包名) => boolean = 装 === 装着 ? 在用 : 装) {
  return {
    设置页两道拦: async (): ReturnType<typeof 设置页两道拦> => (装("财务") ? 设置页两道拦() : {}),
    读费用设置: async () => (装("财务") ? 读费用设置() : undefined),
    读提成比例: async () => (装("财务") ? 读提成比例() : null),
    能改提成比例: (...参: Parameters<typeof 能改提成比例>) => (装("财务") ? 能改提成比例(...参) : false),
    能配每人提成比例: (...参: Parameters<typeof 能配每人提成比例>) => (装("财务") ? 能配每人提成比例(...参) : false),
    读按人提成数据: async (...参: Parameters<typeof 读按人提成数据>) => (装("财务") ? 读按人提成数据(...参) : null),
    记启用时间: async (...参: Parameters<typeof 记启用时间>) => {
      if (用("财务")) await 记启用时间(...参);
    },
    导入后没固定: async (...参: Parameters<typeof 导入后没固定>) => (装("财务") ? 导入后没固定(...参) : null),
    测试飞书连接: async (...参: Parameters<typeof 测试飞书连接>): Promise<测试结果> => (装("飞书") ? 测试飞书连接(...参) : { 步们: [] }),
    读飞书表配置: async (): Promise<飞书表概况> => (装("飞书") ? 读飞书表配置() : { appToken: null, 选: { customer: null, contact: null, opportunity: null } as 飞书表概况["选"] }),
    主表们: () => (装("飞书") ? 主表们 : []),
    存飞书表: async (...参: Parameters<typeof 存飞书表>): ReturnType<typeof 存飞书表> => (装("飞书") ? 存飞书表(...参) : { ok: false, error: "这个版本没有接飞书" }),
    解绑飞书: async (...参: Parameters<typeof 解绑飞书>) => {
      if (装("飞书")) await 解绑飞书(...参);
    },
  };
}
export const 设置口 = 设置口of();
