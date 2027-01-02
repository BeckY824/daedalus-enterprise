/**
 * 把登录认人要用的两个判断「加载即登记」给 lib/auth-hooks.ts（T-1921），由 instrumentation-node 引入。
 * 用到时才动态引模块：加载本文件不带进数据库客户端，用例里按模块路径 vi.mock 的照旧生效。
 */
import { 登记登录口 } from "@/lib/auth-hooks";

登记登录口({
  是岗位账号: async (id) => (await import("@/lib/biz-core/post-account")).是岗位账号(id),
  能以视图看: async (真身Id, 被看Id) => {
    const { 读组织 } = await import("@/lib/biz-core/org");
    const { 能切换视图, 能被看 } = await import("@/lib/biz-core/view-as");
    const org = await 读组织();
    return 能切换视图(org, 真身Id) && 能被看(org, 被看Id);
  },
});
