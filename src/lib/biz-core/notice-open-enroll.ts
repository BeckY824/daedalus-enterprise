/**
 * 「通知链接只给打得开的人」的开机登记口（T-1798）：做法留在 enterprise/notice-open.ts，加载即登记。没登记时这条通知不发、打日志，业务照走。
 */
/** 还没有负责人（待分配）时叫 TA 找谁 */
export const 没负责人找 = "系统管理员";

/** 打不开时叫 TA 找的人；待分配、公海没有负责人，传 没负责人找 */
export type 找的人 = { id: string; name: string | null | undefined } | typeof 没负责人找;

/** 同 enterprise/notify.ts 的 通知，多一格 无链正文；两边对不上，登记那行类型检查不过 */
export type 能开通知 = {
  kind: string; title: string; body?: string; link?: string | null; key?: string;
  不推飞书?: boolean; 早上再推?: boolean; 记号时刻?: Date; 新记ids?: string[]; 无链正文?: string;
};
type 发法 = (收: readonly (string | null | undefined)[], n: 能开通知, 找谁?: 找的人 | null) => Promise<number>;
/** 存在 globalThis 上：Next 把 instrumentation 和各路由打成不同的包时也共用同一份 */
const g = globalThis as unknown as { __noticeOpen?: 发法 };

/** 仅 enterprise/notice-open.ts 调；传 null = 摘掉（测试用） */
export function 登记按能开发(f: 发法 | null): void {
  g.__noticeOpen = f ?? undefined;
}

export const 按能开发: 发法 = async (收, n, 找谁) => {
  if (!g.__noticeOpen) {
    console.warn("[通知链接] 发通知没接上，这条没发");
    return 0;
  }
  return g.__noticeOpen(收, n, 找谁);
};

/** 不带链接闸的那一下（enterprise/notify.ts 的 notify，加载即登记；上面的 enterprise/notice-open.ts 引它，开机时一并接上） */
type 直发法 = (收: readonly (string | null | undefined)[], n: Omit<能开通知, "无链正文">) => Promise<number>;
const h = globalThis as unknown as { __notice?: 直发法 };

/** 仅 enterprise/notify.ts 调；传 null = 摘掉（测试用） */
export function 登记发通知(f: 直发法 | null): void {
  h.__notice = f ?? undefined;
}

export const 发通知: 直发法 = async (收, n) => {
  if (!h.__notice) {
    console.warn("[通知] 发通知没接上，这条没发");
    return 0;
  }
  return h.__notice(收, n);
};
