/** T-1475：手机建档弹窗打字只重画那一格；交给表单的字一个不少（马上保存、拼音、粘贴填入、草稿、切已有客户、关弹窗） */
import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
beforeAll(async () => {
  // 只挂小件和一张故意画得慢的假表单：交得晚、交半截在这里一定露出来
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,AutoComplete,Input} from 'antd';
    import QuickInput from '@/app/(app)/projects/new/quick-input';
    window.__存=[];window.__收=[];window.__失焦=[];window.__重画=0;
    function 慢({v}){const t=performance.now();while(performance.now()-t<8);return <i>{v}</i>}
    function 页(){const [d,setD]=React.useState({name:'',content:''});const [显,set显]=React.useState(true);const [老,set老]=React.useState(false);window.__重画++;
      const 改=(k,v)=>{window.__收.push(v);setD(o=>{const n={...o,[k]:v};localStorage.setItem('稿',JSON.stringify(n));return n})};
      return <div>{Array.from({length:20},(_,i)=><慢 key={i} v={d.name+d.content}/>)}
        {显&&!老&&<QuickInput value={d.name} 不收={v=>v.startsWith('old:')} onChange={v=>改('name',v)}>{快=><AutoComplete {...快} options={d.name?[{value:'old:1',label:'已有的那位'}]:[]} onSelect={v=>{if(v==='old:1'){set老(true)}}} onBlur={()=>window.__失焦.push(d.name)}><Input aria-label="名称"/></AutoComplete>}</QuickInput>}
        {老&&<b>已认老客户</b>}
        {显&&<QuickInput value={d.content} onChange={v=>改('content',v)}>{快=><Input.TextArea {...快} aria-label="内容"/>}</QuickInput>}
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>window.__存.push(d)}>保存</button>
        <button onClick={()=>setD({name:'粘贴来的',content:'粘贴内容'})}>粘贴</button>
        <button onClick={()=>setD({name:'',content:''})}>清空</button>
        <button onClick={()=>set老(false)}>换回</button>
        <button onClick={()=>set显(false)}>关</button><p id="表单">{d.name}|{d.content}</p></div>}
    createRoot(document.getElementById('root')).render(<App><页/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w = 390): Promise<Page> {
  const p = await browser.newPage({ viewport: { width: w, height: 800 } }); p.setDefaultTimeout(5000);
  await p.route("http://npm.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await p.goto("http://npm.test"); await p.addStyleTag({ content: 读全局样式() }); await p.addScriptTag({ content: bundle });
  await p.getByLabel("名称").waitFor();
  return p;
}
/** 同一个任务里打字并接着做一件事：表单还没来得及画 */
const 打并 = (p: Page, 格: string, 字: string, 接: string) => p.evaluate(([格, 字, 接]) => {
  const e = document.querySelector(`[aria-label="${格}"]`) as HTMLInputElement; e.focus();
  const 设 = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value")!.set!;
  for (let i = 1; i <= 字.length; i++) { 设.call(e, 字.slice(0, i)); e.dispatchEvent(new InputEvent("input", { bubbles: true })); }
  if (接 === "失焦") e.blur();
  else if (接 === "离开") window.dispatchEvent(new Event("pagehide"));
  else if (接) [...document.querySelectorAll("button")].find((b) => b.textContent === 接)!.click();
}, [格, 字, 接]);
const 表单 = (p: Page) => p.locator("#表单").textContent();

it("打字后马上点保存（按钮不抢焦点，像 iPhone）：存的是最后一个字；两格各打各的都不丢", async () => {
  const p = await 开();
  try {
    await 打并(p, "名称", "编造公司甲", ""); await 打并(p, "内容", "聊了报价", "保存");
    expect(await p.evaluate(() => (window as never as { __存: unknown[] }).__存)).toEqual([{ name: "编造公司甲", content: "聊了报价" }]);
  } finally { await p.close(); }
});

it("失焦时表单自己的 onBlur 读到的是最后的字；没失焦停一下也会自己交", async () => {
  const p = await 开();
  try {
    await 打并(p, "名称", "编造公司乙", "失焦");
    expect(await p.evaluate(() => (window as never as { __失焦: string[] }).__失焦)).toEqual(["编造公司乙"]);
    await 打并(p, "内容", "只打字", "");
    await expect.poll(() => 表单(p)).toBe("编造公司乙|只打字");
  } finally { await p.close(); }
});

it("拼音没上屏不交半截，上屏后交整词；电脑宽照旧每个字当场交", async () => {
  const p = await 开();
  try {
    await p.getByLabel("内容").focus();
    const c = await p.context().newCDPSession(p);
    await c.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
    await c.send("Input.imeSetComposition", { text: "nihao", selectionStart: 5, selectionEnd: 5 });
    await p.waitForTimeout(400);
    expect(await p.getByLabel("内容").inputValue()).toBe("nihao");
    expect(await p.evaluate(() => (window as never as { __收: string[] }).__收)).toEqual([]);
    await c.send("Input.insertText", { text: "你好" });
    await expect.poll(() => 表单(p)).toBe("|你好");
    expect(await p.evaluate(() => (window as never as { __收: string[] }).__收.filter((x) => /[a-z]/.test(x)))).toEqual([]);
  } finally { await p.close(); }
  const 宽 = await 开(1280);
  try {
    await 打并(宽, "内容", "abc", "");
    expect(await 宽.evaluate(() => (window as never as { __收: string[] }).__收)).toEqual(["a", "ab", "abc"]);
  } finally { await 宽.close(); }
});

it("粘贴填进来的盖掉正在打的，清空也跟着空；之后接着打照常", async () => {
  const p = await 开();
  try {
    await 打并(p, "名称", "打到一半", "粘贴");
    await expect.poll(() => p.getByLabel("名称").inputValue()).toBe("粘贴来的");
    await p.waitForTimeout(300);
    expect([await p.getByLabel("名称").inputValue(), await p.getByLabel("内容").inputValue(), await 表单(p)]).toEqual(["粘贴来的", "粘贴内容", "粘贴来的|粘贴内容"]);
    await p.getByRole("button", { name: "清空" }).click();
    await expect.poll(() => p.getByLabel("名称").inputValue()).toBe("");
    await p.getByLabel("名称").pressSequentially("再打");
    await expect.poll(() => 表单(p)).toBe("再打|");
  } finally { await p.close(); }
});

it("刚打完就离开页面：草稿是全的字；关掉也不丢", async () => {
  const p = await 开();
  const 稿 = () => p.evaluate(() => JSON.parse(localStorage.getItem("稿") ?? "null"));
  try {
    await 打并(p, "名称", "编造公司丙", "离开");
    expect((await 稿())?.name).toBe("编造公司丙");
    await 打并(p, "内容", "最后一句", "关");
    expect(await 稿()).toEqual({ name: "编造公司丙", content: "最后一句" });
  } finally { await p.close(); }
});

it("下拉挑已有客户：选项值不当成名称；切回来名称还是原来打的", async () => {
  const p = await 开();
  try {
    await p.getByLabel("名称").pressSequentially("编造");
    await p.locator(".ant-select-item-option").getByText("已有的那位").click();
    await p.getByText("已认老客户").waitFor();
    await p.getByRole("button", { name: "换回" }).click();
    expect(await p.getByLabel("名称").inputValue()).toBe("编造");
    expect(await p.evaluate(() => (window as never as { __收: string[] }).__收.some((x) => x.startsWith("old:")))).toBe(false);
  } finally { await p.close(); }
});

it("乱序打字、停顿、粘贴、清空：停下来后格子和表单一定一样", async () => {
  const p = await 开();
  let 种 = 1475; const 掷 = (n: number) => (种 = (种 * 48271) % 2147483647) % n; const 迹: string[] = [];
  try {
    for (let i = 0; i < 40; i++) {
      const 做 = 掷(6);
      if (做 < 3) { const 字 = "甲乙丙丁戊己".slice(0, 1 + 掷(6)); 迹.push("打" + 字); await 打并(p, 掷(2) ? "名称" : "内容", 字, ""); }
      else if (做 === 3) { 迹.push("停"); await p.waitForTimeout(掷(120)); }
      else { const b = 做 === 4 ? "粘贴" : "清空"; 迹.push(b); await p.getByRole("button", { name: b }).click(); }
    }
    await p.waitForTimeout(600);
    expect(`${await p.getByLabel("名称").inputValue()}|${await p.getByLabel("内容").inputValue()}`, `种子 1475：${迹.join(" ")}`).toBe(await 表单(p));
  } finally { await p.close(); }
});

it("建档表单里名称、电话、沟通内容、备注都包了这个小件", () => {
  const s = readFileSync("src/app/(app)/projects/new/ProjectWizard.tsx", "utf8");
  expect(s.match(/<QuickInput /g)?.length ?? 0).toBeGreaterThanOrEqual(6);
  for (const k of ["d.phone", "d.客户.name", "d.跟进.content", "d.客户.remark", "d.项目.remark"]) expect(s).toContain(`<QuickInput value={${k}}`);
});
