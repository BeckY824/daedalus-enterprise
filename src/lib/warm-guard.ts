/**
 * 发版轮换重启时的「预热」入口的守门（T-0629）。
 *
 * 为什么要有预热：一个进程刚起来，Prisma 引擎、SQLite 页缓存、各模块都是冷的，头几个请求特别慢；
 * 轮换重启（一次只重启一个进程）时，部署脚本在它起来后先打一遍预热，再去重启下一个。
 *
 * 守门：只认「本机直连」的请求。部署脚本在服务器上直接 curl http://127.0.0.1:<PORT>，
 * 而经 nginx 来的请求一定带 X-Forwarded-For / X-Forwarded-Host（nginx 片段无条件写这两项，客户端抹不掉）、Host 是对外域名或 IP。
 * 所以：没有任何转发头 + Host 正好是 127.0.0.1:<PORT> 或 localhost:<PORT> + 带 X-Crm-Warm: 1，三条都满足才放行。
 * 路由本身只做「把缓存装起来」：回的只有各步耗时和成功与否，不回任何业务数据；同一进程里同时只跑一次、10 秒内不重跑。
 */
const 转发头 = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "forwarded"] as const;

export function 是本机预热请求(headers: Headers, port: string | undefined = process.env.PORT): boolean {
  if (!port || !/^\d{2,5}$/.test(port)) return false;
  for (const h of 转发头) if (headers.get(h) !== null) return false;
  if (headers.get("x-crm-warm") !== "1") return false;
  const host = (headers.get("host") ?? "").toLowerCase();
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** 同一进程里的节流：返回 null = 可以跑；否则是不跑的原因 */
const 最短间隔毫秒 = 10_000;
let 跑着 = false;
let 上次结束 = 0;

export function 预热占位(now: number = Date.now()): "忙" | "刚跑过" | null {
  if (跑着) return "忙";
  if (上次结束 && now - 上次结束 < 最短间隔毫秒) return "刚跑过";
  跑着 = true;
  return null;
}

export function 预热收尾(now: number = Date.now()): void {
  跑着 = false;
  上次结束 = now;
}

/** 测试用：清掉节流状态 */
export function 重置预热节流(): void {
  跑着 = false;
  上次结束 = 0;
}
