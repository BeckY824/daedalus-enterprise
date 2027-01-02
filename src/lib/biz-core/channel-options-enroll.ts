/**
 * 项目列表「渠道」筛选选项的开机登记口（T-1798）：清单怎么出留在 enterprise/channel-options.ts，加载即登记。没登记时下拉是空的、打日志，列表照出。
 */
type 取法 = () => Promise<{ value: string; label: string }[]>;
/** 存在 globalThis 上：Next 把 instrumentation 和各路由打成不同的包时也共用同一份 */
const g = globalThis as unknown as { __channelOptions?: 取法 };

/** 仅 enterprise/channel-options.ts 调；传 null = 摘掉（测试用） */
export function 登记渠道筛选选项(f: 取法 | null): void {
  g.__channelOptions = f ?? undefined;
}

export const 读渠道筛选选项: 取法 = async () => {
  if (!g.__channelOptions) {
    console.warn("[渠道筛选] 选项没接上，下拉先空着");
    return [];
  }
  return g.__channelOptions();
};
