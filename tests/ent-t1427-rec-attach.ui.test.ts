/* T-1427：沟通上「没挂上的录音」那一行，和新记沟通时「发生时间」默认录音那一刻。浏览器时钟固定注入 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 起 = 20_800 * 86_400_000 + 4 * 3_600_000;
const 昨天 = 起 - 86_400_000;

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {Form,Button} from 'antd';import dayjs from 'dayjs';
    import AttachPending from '@/components/FollowRec/AttachPending';import {useRecTime,useRecTimeText} from '@/components/FollowRec/use-rec-time';import FollowAttachments from '@/components/FollowAttachments';
    const root=createRoot(document.getElementById('root'));
    window.__行=()=>root.render(<><div id="甲"><AttachPending followUpId="a" on挂上={()=>{window.__刷=(window.__刷??0)+1}}/></div><div id="乙"><AttachPending followUpId="b"/></div></>);
    function 表(){const [form]=Form.useForm();const 时=useRecTime(form);const [初]=React.useState(()=>({occurredAt:时.默认时刻()}));
      window.__选=(d)=>时.选到(d);window.__改=(t)=>form.setFieldsValue({occurredAt:dayjs(t)});
      return <Form form={form} initialValues={初}><Form.Item name="occurredAt" noStyle><span/></Form.Item><Form.Item shouldUpdate>{()=><b id="时">{form.getFieldValue('occurredAt')?.valueOf()}</b>}</Form.Item><p id="提">{时.提示}</p></Form>}
    window.__单=()=>root.render(<div id="乙"><AttachPending followUpId="b"/></div>);
    window.__附=(可挂)=>root.render(<FollowAttachments followUpId="a" 附件={[]} 能传 可挂={可挂}/>);
    function 项(){const [t,set]=React.useState(()=>dayjs().format('YYYY-MM-DD HH:mm'));const 时=useRecTimeText(t,set,'YYYY-MM-DD HH:mm');window.__项选=时.选到;return <b id="项">{t}</b>}
    window.__项=()=>root.render(<项/>);
    window.__表=()=>root.render(<表 key={Math.random()}/>);
  `, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开页(挂回?: { status: number; body: unknown }) {
  const page: Page = await browser.newPage();
  const 发: unknown[] = [], 查: string[] = [];
  let 剩 = true;
  await page.route("**/*", async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname !== "/api/coach-rec/follow/attach") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' });
    if (req.method() === "POST") {
      发.push(req.postDataJSON()); 剩 = false;
      return route.fulfill({ status: 挂回?.status ?? 200, json: 挂回?.body ?? { ok: true } });
    }
    查.push(url.searchParams.get("ids")!);
    const 条 = [{ id: "r1", 录于: new Date(昨天).toISOString(), 时长毫秒: 65_000 }];
    return route.fulfill({ json: { ok: true, 们: 剩 ? { a: 条, b: 条 } : {} } });
  });
  await page.clock.setFixedTime(起);
  await page.goto("http://t.local/");
  await page.addScriptTag({ content: bundle });
  return { page, 发, 查 };
}
const 行 = (page: Page) => page.getByTestId("follow-rec-attach");

it("两条沟通都有那一行、合成一次请求；挂了一条两条都没了", async () => {
  const { page, 发, 查 } = await 开页();
  await page.evaluate("window.__行()");
  await 行(page).nth(1).waitFor();
  expect(查).toEqual(["a,b"]);
  expect(await 行(page).first().innerText()).toContain("1 分 5 秒");
  await page.locator("#甲 button").click();
  await expect.poll(() => 行(page).count()).toBe(0);
  expect(发).toEqual([{ followUpId: "a", 录音id: "r1" }]);
  expect(await page.evaluate("window.__刷")).toBe(1);
  await page.close();
});

it("另一个页面先挂走了：说清，那一行收掉", async () => {
  const { page } = await 开页({ status: 409, body: { ok: false, error: "这条录音已经挂到另一条沟通上了" } });
  await page.evaluate("window.__行()");
  await page.locator("#甲 button").click();
  await page.getByRole("alert").filter({ hasText: "另一条沟通" }).waitFor();
  await expect.poll(() => 行(page).count()).toBe(0);
  await page.close();
});

it("直接录的默认录音那一刻，取消回到原默认；传文件只提示；人改过就不动", async () => {
  const { page } = await 开页();
  const 时 = () => page.locator("#时").innerText().then(Number);
  const 选 = (d: unknown) => page.evaluate((x) => (window as unknown as { __选: (d: unknown) => void }).__选(x), d);
  const 录 = { sourceKind: "网页录", 开始于: new Date(昨天).toISOString() };
  await page.evaluate("window.__表()");
  await page.locator("#时").waitFor();
  await 选(录);
  await expect.poll(时).toBe(昨天);
  await 选(null);
  await expect.poll(时).toBe(起);
  await 选({ ...录, sourceKind: "上传" });
  await page.getByText("录音文件是哪天录的，请核对沟通时间").waitFor();
  expect(await 时()).toBe(起);
  await page.evaluate(`window.__改(${起 - 3_600_000})`);
  await 选(录);
  await expect.poll(时).toBe(起 - 3_600_000);
  await page.close();
});

it("两行收掉一行，另一行切回页面时仍会查", async () => {
  const { page, 查 } = await 开页();
  await page.evaluate("window.__行()");
  await 行(page).nth(1).waitFor();
  await page.evaluate("window.__单()");
  await expect.poll(() => page.locator("#甲").count()).toBe(0);
  // 刚摆出来时各查一次，等都发完再清：晚到的那一次会混进来（检查机上红过）
  await expect.poll(() => 查.includes("b")).toBe(true);
  await page.waitForTimeout(200);
  查.length = 0;
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await expect.poll(() => 查).toEqual(["b"]);
  await page.close();
});

it("没给「可挂」（开关关着、不是本人记的）：一个请求都不发", async () => {
  const { page, 查 } = await 开页();
  await page.evaluate("window.__附(false)");
  await page.locator("#root > *").first().waitFor();
  await page.evaluate("new Promise((r) => setTimeout(r, 100))");
  expect(查).toEqual([]);
  await page.evaluate("window.__附(true)");
  await expect.poll(() => 查).toEqual(["a"]);
  await page.close();
});

it("项目页的时间：直接录的默认录音那一刻，取消回到原默认", async () => {
  const { page } = await 开页();
  await page.evaluate("window.__项()");
  const 时 = () => page.locator("#项").innerText();
  const 原 = await 时();
  const 选 = (d: unknown) => page.evaluate((x) => (window as unknown as { __项选: (d: unknown) => void }).__项选(x), d);
  await 选({ sourceKind: "网页录", 开始于: new Date(昨天).toISOString() });
  await expect.poll(时).not.toBe(原);
  await 选(null);
  await expect.poll(时).toBe(原);
  await page.close();
});
