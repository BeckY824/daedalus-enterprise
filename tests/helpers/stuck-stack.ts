import type { Page } from "playwright";

/**
 * 页面卡住时看它在跑什么（T-1861：设置搜索 12-27 起 7 次整页 60 秒不动，日志里只有「超时」，判不出是谁）。
 * 开页后先调一次拿到「现场」，卡住时再调「现场()」：从外面打断页面脚本三次，返回每次停在哪几个函数；
 * 打断不了 = 不在跑页面脚本，卡的是浏览器自己（没出帧、进程没响应）。只用来写日志，不改页面。
 */
export async function 备好现场(page: Page): Promise<() => Promise<string>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Debugger.enable");
  return async () => {
    const 停们: string[] = [];
    for (let i = 0; i < 3; i++) {
      const 停 = await new Promise<string | null>((好) => {
        const 钟 = setTimeout(() => 好(null), 5000);
        cdp.once("Debugger.paused", (e) => {
          clearTimeout(钟);
          好(e.callFrames.slice(0, 12).map((f) => `${f.functionName || "匿名"}:${f.location.lineNumber + 1}`).join(" ← "));
        });
        cdp.send("Debugger.pause").catch(() => {});
      });
      if (停 === null) { 停们.push("5 秒打断不了：没在跑页面脚本"); break; }
      停们.push(停);
      await cdp.send("Debugger.resume").catch(() => {});
      await new Promise((好) => setTimeout(好, 300));
    }
    return 停们.map((x, i) => `第 ${i + 1} 次：${x}`).join("\n");
  };
}
