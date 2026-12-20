/**
 * 发版轮换重启时的「预热」入口的守门（T-0629）。
 *
 * 为什么要有预热：一个进程刚起来，Prisma 引擎、SQLite 页缓存、各模块都是冷的，头几个请求特别慢；
 * 轮换重启（一次只重启一个进程）时，部署脚本在它起来后先打一遍预热，再去重启下一个。
 *
 * 守门：只认「本机直连」的请求。部署脚本在服务器上直接 curl http://127.0.0.1:<PORT>。
 * 注意 Next（base-server）会给每个请求补 x-forwarded-host / port / proto / for，所以本机直连也带这些头，不能「见头就拒」。
 * 现在的判法：带 X-Crm-Warm: 1；Host 正好是 127.0.0.1:<PORT> 或 localhost:<PORT>；
 * x-forwarded-for（若有）只能是单个回环地址；x-forwarded-host（若有）必须等于 Host；x-real-ip / forwarded（Next 不补、nginx 会写）有就拒。
 * 经 nginx 来的：Host 是 $host（对外域名，不带端口），x-forwarded-for 是客户端地址，三处都对不上。
 * 路由本身只做「把缓存装起来」：回的只有各步耗时和成功与否，不回任何业务数据；同一进程里同时只跑一次、10 秒内不重跑。
 */
const 回环 = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export function 是本机预热请求(headers: Headers, port: string | undefined = process.env.PORT): boolean {
  if (!port || !/^\d{2,5}$/.test(port)) return false;
  if (headers.get("x-crm-warm") !== "1") return false;
  if (headers.get("x-real-ip") !== null || headers.get("forwarded") !== null) return false;
  const host = (headers.get("host") ?? "").toLowerCase();
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false;
  const xff = headers.get("x-forwarded-for");
  if (xff !== null && !回环.has(xff.trim().toLowerCase())) return false;
  const xfh = headers.get("x-forwarded-host");
  if (xfh !== null && xfh.trim().toLowerCase() !== host) return false;
  return true;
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
