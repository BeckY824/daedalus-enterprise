/**
 * 把切换视图拦截和余额不足提醒「加载即登记」给 lib/ai-call-hooks.ts（T-1798），由 instrumentation-node 引入。
 * 用到时才动态引模块：加载本文件不带进数据库客户端，用例里按模块路径 vi.mock 的照旧生效。
 */
import { 登记AI调用口 } from "@/lib/ai-call-hooks";

const 视图 = () => import("@/lib/biz-core/view-as");
const 余额 = () => import("@/lib/enterprise/ai-balance");

/** 记上游错 是同步的，先记在这里，整次调用没成时再交给 ai-balance */
const 上游错 = new WeakMap<object, { status: number; 正文: string }>();

登记AI调用口({
  视图外部拦: async () => (await 视图()).视图外部拦(),
  换断供话: async (c, 抛, 备用错) => {
    const m = await 余额();
    for (const e of [抛, 备用错]) {
      const 错 = e && typeof e === "object" ? 上游错.get(e) : undefined;
      if (错) m.记上游错(e as object, 错.status, 错.正文);
    }
    return m.换断供话(c, 抛, 备用错);
  },
  认余额不足: async (...a) => (await 余额()).认余额不足(...a),
  记上游错: (e, status, 正文) => {
    上游错.set(e, { status, 正文 });
    return e;
  },
  记AI恢复: async (...a) => (await 余额()).记AI恢复(...a),
});
