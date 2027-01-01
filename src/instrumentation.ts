/**
 * Next.js 服务启动时调一次，Node 和 Edge 两种运行时都会调。启动时做的事全在 instrumentation-node.ts（起钟、老数据活、日志、能力开关等）；
 * 这里不许直接引用到 node 模块的代码，引用一律写在 NEXT_RUNTIME 判断的花括号里，Edge 那份包才会整段去掉（提前 return 去不掉）。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await (await import("./instrumentation-node")).register();
  }
}

/**
 * 服务器动作报错记服务端日志（25C，复盘第 1 类）：Next 每个请求出错都会调这里（渲染、路由、动作）；只记动作那一种，
 * 一行带路由、动作编号、digest（浏览器那头兜底提示里给人看的编号）、原文，不带 cookie 等请求头（lib/action-error.ts）。
 * 浏览器那头给人看的是一句中文（components/UpdateBanner.tsx 接没人接住的、各处 catch 用 给人看的错）
 */
export async function onRequestError(
  err: unknown,
  request: { path: string; method: string; headers: Record<string, string | string[] | undefined> },
  context: { routeType: string; routePath: string; routerKind?: string; revalidateReason?: string },
) {
  try {
    const { 动作出错日志行 } = await import("./lib/action-error");
    const 行 = 动作出错日志行(err, request, context);
    if (行) console.error(行, err instanceof Error && err.stack ? `\n${err.stack.split("\n").slice(1, 6).join("\n")}` : "");
  } catch {
    /* 记日志自己出错不能再往外抛 */
  }
  // 企业版运行记录（28-⑤）：渲染、路由、动作出错都落一行（只记路由模式、错误名、脱敏首行、digest、角色，lib/telemetry/server.ts）
  if (process.env.NEXT_RUNTIME !== "edge") {
    if (!(await import("./lib/house-rules")).有规矩("部署") || process.env.CRM_TELEMETRY === "0") return;
    try {
      await (await import("./lib/telemetry/server")).记服务端出错(err, request, context);
    } catch {
      /* 同上 */
    }
  }
}
