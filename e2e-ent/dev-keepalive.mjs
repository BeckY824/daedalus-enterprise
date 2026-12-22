/**
 * 测试用开发服务的预载脚本（playwright.enterprise.config.ts 经 NODE_OPTIONS --import 带进去），只管端到端，产品不引用。
 *
 * Node 的 http 服务默认空闲约 5 秒就关长连接。next dev 编译时会占住事件循环，占完先跑到期的定时器：
 * 这时测试端刚好在旧连接上发了请求，服务端没读就把连接关了，page.request 报 read ECONNRESET（浏览器自己会重连，看不见）。
 * next dev 没有 --keepAliveTimeout（只有 next start 有），所以在建服务时改默认值：整套跑完之前不主动关空闲连接。
 * 只改这一个时限，不重试、不碰状态码；服务真崩了、接口真断了照样红。
 */
import http from "node:http";

const 保持毫秒 = 60 * 60_000;
const 原来的 = http.createServer;
http.createServer = function createServer(...参数) {
  const 服务 = Reflect.apply(原来的, this, 参数);
  服务.keepAliveTimeout = 保持毫秒;
  return 服务;
};
