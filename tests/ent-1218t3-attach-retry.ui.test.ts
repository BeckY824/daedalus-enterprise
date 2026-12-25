/**
 * T-0505 项目附件上传断网后重试，不再存两份：用真浏览器（playwright）在 390 宽实量。
 *   上传附件（ProjectAttachUpload）：
 *     - 服务端存下了、回话丢了：重试后只有 1 份（pdf、真 JPG 各一条；JPG 重画后大小会变）
 *     - 同名同大小、内容不同：重试后两份都在
 *     - 改了类型再重试：只有 1 份，提示写对，这一行留着
 *     - 查的时候断网：没有再传，写「没查到…」，按钮还能点；网好了再点就正常
 *     - 没有 crypto.subtle：不报错，退回名字 + 大小
 *     - 被退回的回款凭证不算已经在了
 *   各格粘贴 / 拖放 / 点选（AttachmentsPanel）：失败过的同一个文件再传先查；联系人附件行为不变
 * 服务端是假的（route 拦截），按收到的字节算 sha256 存、列表带回，和真接口一个样。样本全是编的。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import nodeCrypto from "node:crypto";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string, 面板包: string;
const 回款们 = [{ id: "pay1", 字: "示例日期 · 1,000" }];
const 指纹 = (b: Buffer | null) => nodeCrypto.createHash("sha256").update(b ?? Buffer.alloc(0)).digest("hex");
const 内容 = (s: string) => Buffer.from(s);

beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import { ProjectAttachUpload } from '@/app/(app)/projects/[id]/ProjectAttachUpload';
    window.__render=(p)=>{
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}>
        <ProjectAttachUpload projectId="p1" 类型们={p.类型们} 回款们={p.回款们} 完成={(x)=>{(window.__done??=[]).push(x)}}/>
      </div></App></ConfigProvider>);
    };`);
  面板包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import AttachmentsPanel from '@/components/AttachmentsPanel';
    window.__render=(p)=>{
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}} data-paste-scope>
        <AttachmentsPanel 归属={p.归属} 分类={p.分类} 不删={p.不删} 紧凑 小标题="其它（0）"/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/**
 * http://settings.test 不是 https，浏览器里没有 crypto.subtle（和线上用 http 打开时一样）；
 * 要量「按内容认」就在页面里补一个 subtle.digest，真正的 SHA-256 交给 node 算
 */
async function 装指纹(p: Page) {
  await p.exposeFunction("__sha256", (b64: string) => nodeCrypto.createHash("sha256").update(Buffer.from(b64, "base64")).digest("hex"));
  await p.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, "subtle", { configurable: true, get: () => ({
      digest: async (_a: string, 体: ArrayBuffer) => {
        let s = ""; new Uint8Array(体).forEach((v) => (s += String.fromCharCode(v)));
        const hex = await (window as unknown as { __sha256: (x: string) => Promise<string> }).__sha256(btoa(s));
        return new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16))).buffer;
      },
    }) });
  });
}

type 存的 = { id: string; tag: string; name: string; size: number; sha256: string; 返回?: boolean };
type 假服务 = { 存了: 存的[]; 请求们: { method: string; url: string }[]; 凭证们: { name: string; size: number; sha256: string; 已退回?: boolean }[]; 控: { 失败次数: number; 失败时存上: boolean; 断网: boolean } };

/** 假服务端：POST 按收到的字节存（失败次数内回 500：失败时存上 = 存了但回话丢了）；GET 列这一格；断网时 GET 直接断 */
async function 起(opts: { 类型们?: string[]; 无指纹?: boolean; 无subtle?: boolean; 原有?: 存的[]; 凭证们?: 假服务["凭证们"] } = {}, 失败: Partial<假服务["控"]> = {}) {
  const 服务: 假服务 = { 存了: [...(opts.原有 ?? [])], 请求们: [], 凭证们: opts.凭证们 ?? [], 控: { 失败次数: 0, 失败时存上: true, 断网: false, ...失败 } };
  const { page, errors } = await 开页(browser, bundle, { 类型们: opts.类型们 ?? ["合同", "方案", "验收", "其它", "回款凭证"], 回款们 }, 390, "", async (p) => { if (!opts.无subtle) await 装指纹(p); });
  await page.evaluate(() => {
    (window as unknown as { __act: unknown }).__act = async (n: string) => (n === "列凭证Action" ? await (window as unknown as { __凭证: () => Promise<unknown> }).__凭证() : { ok: true });
  });
  await page.exposeFunction("__凭证", () => ({ ok: true, 能传: true, 能退回: false, 附件们: 服务.凭证们.map((a, i) => ({ id: `v${i}`, name: a.name, mime: "application/pdf", size: a.size, ...(opts.无指纹 ? {} : { sha256: a.sha256 }), 删得了: true, 已退回: !!a.已退回, 退回原因: null })) }));
  await page.route("http://settings.test/api/**", async (r) => {
    const req = r.request();
    const u = new URL(req.url());
    服务.请求们.push({ method: req.method(), url: decodeURIComponent(req.url()) });
    if (req.method() === "GET") {
      if (服务.控.断网) return r.abort("failed");
      const tag = u.searchParams.get("tag");
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: 服务.存了.filter((a) => !tag || a.tag === tag).map((a) => ({ id: a.id, name: a.name, size: a.size, ...(opts.无指纹 ? {} : { sha256: a.sha256 }) })) }) });
    }
    const name = u.searchParams.get("name")!;
    const 体 = req.postDataBuffer();
    const 凭证 = u.pathname.endsWith("/proof-attachments");
    const 存 = () => { if (凭证) 服务.凭证们.push({ name, size: 体?.length ?? 0, sha256: 指纹(体) }); else 服务.存了.push({ id: `a${服务.存了.length}`, tag: u.searchParams.get("tag") ?? "", name, size: 体?.length ?? 0, sha256: 指纹(体) }); };
    if (服务.控.失败次数 > 0) {
      服务.控.失败次数--;
      if (服务.控.失败时存上) 存();
      return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) });
    }
    存();
    await r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "z", name, mime: "application/pdf", size: 1 } }) });
  });
  return { page, errors, 服务 };
}
const 传的次数 = (s: 假服务, 名: string) => s.请求们.filter((r) => r.method === "POST" && r.url.includes(`name=${名}`)).length;
const 选文件 = (page: Page, 件们: { name: string; 内容: string; type?: string }[]) => page.locator('[data-testid="attach-kind-input"]').setInputFiles(件们.map((f) => ({ name: f.name, mimeType: f.type ?? "application/pdf", buffer: 内容(f.内容) })));
async function 选类型(page: Page, 行: number, 名: string) {
  await page.locator('[data-testid="attach-kind-row"]').nth(行).locator('[data-testid="attach-kind-type"]').click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: new RegExp(`^${名}$`) }).last().click();
}
const 点上传 = (page: Page) => page.locator('[data-testid="attach-kind-submit"]').click();
const 点重试 = (page: Page) => page.locator('[data-testid="attach-kind-retry"]').click();
const 等错 = (page: Page) => page.locator('[data-testid="attach-kind-err"]').waitFor();
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

describe("T-0505 上传附件：重试前按内容认", () => {
  it("服务端存下了、回话丢了（pdf）：重试后只有 1 份", async () => {
    const { page, 服务 } = await 起({}, { 失败次数: 1 });
    try {
      await 选文件(page, [{ name: "a.pdf", 内容: "甲内容" }]);
      await 选类型(page, 0, "其它");
      await 点上传(page); await 等错(page);
      await 点重试(page);
      await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
      expect(服务.存了).toHaveLength(1);
      expect(传的次数(服务, "a.pdf")).toBe(1);
    } finally { await page.close(); }
  });

  it("同名同大小、内容不同：这次第一次没传上（没存），重试后两份都在", async () => {
    const 旧 = 内容("AAAA");
    const { page, 服务 } = await 起({ 原有: [{ id: "old", tag: "其它", name: "same.pdf", size: 旧.length, sha256: 指纹(旧) }] }, { 失败次数: 1, 失败时存上: false });
    try {
      await 选文件(page, [{ name: "same.pdf", 内容: "BBBB" }]);
      await 选类型(page, 0, "其它");
      await 点上传(page); await 等错(page);
      await 点重试(page);
      await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
      expect(服务.存了).toHaveLength(2);
      expect(new Set(服务.存了.map((a) => a.sha256)).size).toBe(2);
    } finally { await page.close(); }
  });

  it("没有 crypto.subtle（网页不是 https）：不报错，退回名字 + 大小，回话丢了也只有 1 份", async () => {
    const { page, errors, 服务 } = await 起({ 无subtle: true }, { 失败次数: 1 });
    try {
      expect(await page.evaluate(() => typeof crypto.subtle)).toBe("undefined");
      await 选文件(page, [{ name: "a.pdf", 内容: "甲内容" }]);
      await 选类型(page, 0, "其它");
      await 点上传(page); await 等错(page);
      await 点重试(page);
      await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
      expect(服务.存了).toHaveLength(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("改了类型再重试：第一次按合同存下了，改成方案再点重试 → 不再传，写明已经在「合同」里，这一行留着", async () => {
    const { page, 服务 } = await 起({}, { 失败次数: 1 });
    try {
      await 选文件(page, [{ name: "a.pdf", 内容: "甲内容" }]);
      await 选类型(page, 0, "合同");
      await 点上传(page); await 等错(page);
      await 选类型(page, 0, "方案");
      await 点重试(page);
      await page.locator('[data-testid="attach-kind-err"]', { hasText: "已经在「合同」里了" }).waitFor();
      expect(await page.locator('[data-testid="attach-kind-err"]').innerText()).toBe("已经在「合同」里了；要换类型，请先到那一格删掉，再重新传");
      expect(服务.存了).toHaveLength(1);
      expect(传的次数(服务, "a.pdf")).toBe(1);
      expect(await page.locator('[data-testid="attach-kind-row"]').count()).toBe(1);
      expect(await page.locator('[data-testid="attach-kind-retry"]').isEnabled()).toBe(true);
      expect(await 不横滚(page)).toBeLessThanOrEqual(0);
      expect((await page.locator('[data-testid="attach-kind-retry"]').boundingBox())!.height).toBeGreaterThanOrEqual(40);
    } finally { await page.close(); }
  });

  it("改了类型再重试：改回原来的类型 → 算传成，行没了，仍只有 1 份", async () => {
    const { page, 服务 } = await 起({}, { 失败次数: 1 });
    try {
      await 选文件(page, [{ name: "a.pdf", 内容: "甲内容" }]);
      await 选类型(page, 0, "合同");
      await 点上传(page); await 等错(page);
      await 选类型(page, 0, "方案"); await 点重试(page);
      await page.locator('[data-testid="attach-kind-err"]', { hasText: "已经在「合同」里了" }).waitFor();
      await 选类型(page, 0, "合同"); await 点重试(page);
      await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
      expect(服务.存了).toHaveLength(1);
    } finally { await page.close(); }
  });

  it("查的时候断网：没有再传，写「没查到…」，按钮还能点；网好了再点就正常", async () => {
    const { page, 服务 } = await 起({}, { 失败次数: 1, 失败时存上: false });
    try {
      await 选文件(page, [{ name: "a.pdf", 内容: "甲内容" }]);
      await 选类型(page, 0, "其它");
      await 点上传(page); await 等错(page);
      服务.控.断网 = true;
      await 点重试(page);
      await page.locator('[data-testid="attach-kind-err"]', { hasText: "没查到上次有没有传上" }).waitFor();
      expect(await page.locator('[data-testid="attach-kind-err"]').innerText()).toBe("没查到上次有没有传上，请检查网络后再点重试");
      expect(传的次数(服务, "a.pdf")).toBe(1);
      expect(await page.locator('[data-testid="attach-kind-retry"]').isEnabled()).toBe(true);
      expect(await 不横滚(page)).toBeLessThanOrEqual(0);
      服务.控.断网 = false;
      await 点重试(page);
      await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
      expect(传的次数(服务, "a.pdf")).toBe(2);
      expect(服务.存了).toHaveLength(1);
    } finally { await page.close(); }
  });

  it("查的时候服务器报错（列表回 500）：同样不传", async () => {
    const { page, 服务 } = await 起({}, { 失败次数: 1, 失败时存上: false });
    try {
      await 选文件(page, [{ name: "a.pdf", 内容: "甲内容" }]);
      await 选类型(page, 0, "其它");
      await 点上传(page); await 等错(page);
      await page.route("http://settings.test/api/attachments?*", (r) => (r.request().method() === "GET" ? r.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : r.fallback()));
      await 点重试(page);
      await page.locator('[data-testid="attach-kind-err"]', { hasText: "没查到上次有没有传上" }).waitFor();
      expect(传的次数(服务, "a.pdf")).toBe(1);
    } finally { await page.close(); }
  });

  it("第一次上传不用先查：整个过程没有列表请求", async () => {
    const { page, 服务 } = await 起();
    try {
      await 选文件(page, [{ name: "a.pdf", 内容: "甲内容" }]);
      await 选类型(page, 0, "其它");
      await 点上传(page);
      await page.locator('[data-testid="attach-kind-said"]').waitFor();
      expect(服务.请求们.filter((r) => r.method === "GET")).toHaveLength(0);
    } finally { await page.close(); }
  });

  it("回款凭证：存下了、回话丢了，重试只有 1 份；被退回的同一份不算已经在了，可以重传", async () => {
    const 体 = 内容("凭证甲");
    {
      const { page, 服务 } = await 起({}, { 失败次数: 1 });
      try {
        await 选文件(page, [{ name: "v.pdf", 内容: "凭证甲" }]);
        await 选类型(page, 0, "回款凭证");
        await 点上传(page); await 等错(page);
        await 点重试(page);
        await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
        expect(服务.凭证们).toHaveLength(1);
      } finally { await page.close(); }
    }
    {
      const { page, 服务 } = await 起({ 凭证们: [{ name: "v.pdf", size: 体.length, sha256: 指纹(体), 已退回: true }] }, { 失败次数: 1, 失败时存上: false });
      try {
        await 选文件(page, [{ name: "v.pdf", 内容: "凭证甲" }]);
        await 选类型(page, 0, "回款凭证");
        await 点上传(page); await 等错(page);
        await 点重试(page);
        await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
        expect(服务.凭证们.filter((a) => !a.已退回)).toHaveLength(1);
        expect(服务.凭证们).toHaveLength(2);
      } finally { await page.close(); }
    }
  });

  // 真图：重画后大小 / 扩展名都会变，要按「真正上传的那份」认
  async function 真图(page: Page, 名: string, type: string, 色: string) {
    const b64 = await page.evaluate(async ([t, c]) => {
      const cv = document.createElement("canvas"); cv.width = 300; cv.height = 200;
      const g = cv.getContext("2d")!; g.fillStyle = c; g.fillRect(0, 0, 300, 200); g.fillStyle = "#123"; g.fillRect(20, 20, 90, 60);
      const b = await new Promise<Blob>((ok) => cv.toBlob((x) => ok(x!), t, 1));
      const buf = new Uint8Array(await b.arrayBuffer()); let s = ""; buf.forEach((v) => (s += String.fromCharCode(v))); return btoa(s);
    }, [type, 色]);
    await page.locator('[data-testid="attach-kind-input"]').setInputFiles([{ name: 名, mimeType: type, buffer: Buffer.from(b64, "base64") }]);
  }
  it("真 JPG：存下了、回话丢了，重试后只有 1 份（重画后大小变了也认得）", async () => {
    const { page, 服务 } = await 起({}, { 失败次数: 1 });
    try {
      await 真图(page, "p.jpg", "image/jpeg", "#ccd");
      await 选类型(page, 0, "其它");
      await 点上传(page); await 等错(page);
      await 点重试(page);
      await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
      expect(服务.存了).toHaveLength(1);
    } finally { await page.close(); }
  });
});

// ------------------------------------------------------------ 各格粘贴 / 拖放 / 点选

async function 起面板(归属: object, 分类: string, 失败: Partial<假服务["控"]> = {}, 原有: 存的[] = [], 不删?: boolean) {
  const 服务: 假服务 = { 存了: [...原有], 请求们: [], 凭证们: [], 控: { 失败次数: 0, 失败时存上: true, 断网: false, ...失败 } };
  const { page, errors } = await 开页(browser, 面板包, { 归属, 分类, 不删 }, 390, "", 装指纹);
  const 键 = Object.keys(归属)[0];
  await page.route("http://settings.test/api/**", async (r) => {
    const req = r.request();
    const u = new URL(req.url());
    服务.请求们.push({ method: req.method(), url: decodeURIComponent(req.url()) });
    if (req.method() === "GET") {
      if (服务.控.断网 && 服务.请求们.filter((x) => x.method === "GET").length > 1) return r.abort("failed");
      const tag = u.searchParams.get("tag");
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: 服务.存了.filter((a) => !tag || a.tag === tag).map((a) => ({ id: a.id, name: a.name, mime: "application/pdf", size: a.size, width: null, height: null, createdAt: "x", 有文件: true, ...(键 === "projectId" ? { sha256: a.sha256 } : {}) })) }) });
    }
    const 体 = req.postDataBuffer();
    const 存 = () => 服务.存了.push({ id: `a${服务.存了.length}`, tag: u.searchParams.get("tag") ?? "", name: u.searchParams.get("name")!, size: 体?.length ?? 0, sha256: 指纹(体) });
    if (服务.控.失败次数 > 0) { 服务.控.失败次数--; if (服务.控.失败时存上) 存(); return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) }); }
    存();
    await r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: `n${服务.存了.length}`, name: u.searchParams.get("name"), mime: "application/pdf", size: 体?.length ?? 0, width: null, height: null, createdAt: "x", 有文件: true } }) });
  });
  await page.locator('[data-testid="attachments-panel"]').waitFor();
  return { page, errors, 服务 };
}
const 类型of = (名: string) => (名.endsWith(".png") ? "image/png" : "application/pdf");
const 点选 = (page: Page, 名: string, 文: string) => page.locator('[data-testid="attachment-upload"] input[type=file]').setInputFiles({ name: 名, mimeType: 类型of(名), buffer: 内容(文) });
/** 拖放：在整格上发 drop，带一个文件 */
const 拖进 = (page: Page, 名: string, 文: string) => page.evaluate(([n, t]) => {
  const dt = new DataTransfer(); dt.items.add(new File([t], n, { type: "application/pdf" }));
  const el = document.querySelector('[data-testid="attachments-panel"]')!;
  el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
  el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
}, [名, 文]);
/** 粘贴：焦点在格里，发 paste 带一个文件 */
const 粘进 = async (page: Page, 名: string, 文: string) => {
  await page.evaluate(() => (document.querySelector('[data-testid="attachments-panel"]') as HTMLElement).setAttribute("tabindex", "-1"));
  await page.locator('[data-testid="attachments-panel"]').focus();
  await page.evaluate(([n, t]) => {
    const dt = new DataTransfer(); dt.items.add(new File([t], n, { type: "application/pdf" }));
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  }, [名, 文]);
};
const 传面板次数 = (s: 假服务, 名: string) => s.请求们.filter((r) => r.method === "POST" && r.url.includes(`name=${名}`)).length;
const 面板错 = (page: Page) => page.locator(".att-up-err");

describe("T-0505 各格粘贴 / 拖放 / 点选：失败过的同一个文件再传先查", () => {
  for (const [名, 传法] of [["点选", 点选], ["拖放", 拖进], ["粘贴", 粘进]] as const) {
    it(`${名}：第一次存上了回话丢了，再${名}同一个文件 → 当传成，不存第二份`, async () => {
      const { page, 服务 } = await 起面板({ projectId: "p1" }, "其它", { 失败次数: 1 });
      try {
        await 传法(page, "a.pdf", "甲内容");
        await 面板错(page).waitFor();
        await 传法(page, "a.pdf", "甲内容");
        await page.locator(".att-up-row[data-state='成']").waitFor();
        expect(服务.存了).toHaveLength(1);
        expect(传面板次数(服务, "a.pdf")).toBe(1);
      } finally { await page.close(); }
    });
  }

  for (const [名, 传法] of [["拖放", 拖进], ["粘贴", 粘进]] as const) {
    it(`${名}：第一次没传上，再${名}同一个文件传成 → 旧的失败提示消失，格里 1 份`, async () => {
      const { page, 服务 } = await 起面板({ projectId: "p1" }, "其它", { 失败次数: 1, 失败时存上: false });
      try {
        await 传法(page, "a.pdf", "甲内容");
        await 面板错(page).waitFor();
        await 传法(page, "a.pdf", "甲内容");
        await page.locator(".att-up-row[data-state='成']").waitFor();
        await expect.poll(() => 面板错(page).count()).toBe(0);
        await page.locator(".att-up-row").first().waitFor({ state: "detached" });
        expect(服务.存了).toHaveLength(1);
        expect(await page.locator('[data-testid="attachments-panel"]').getByText("a.pdf").count()).toBe(1);
      } finally { await page.close(); }
    });
  }

  it("同名同大小、内容不同的文件：失败过的那份（没存上）再传，两份都在", async () => {
    const 旧 = 内容("AAAA");
    const { page, 服务 } = await 起面板({ projectId: "p1" }, "其它", { 失败次数: 1, 失败时存上: false }, [{ id: "old", tag: "其它", name: "same.pdf", size: 旧.length, sha256: 指纹(旧) }]);
    try {
      await 点选(page, "same.pdf", "BBBB");
      await 面板错(page).waitFor();
      await 点选(page, "same.pdf", "BBBB");
      await page.locator(".att-up-row[data-state='成']").waitFor();
      expect(服务.存了).toHaveLength(2);
    } finally { await page.close(); }
  });

  it("查不了（断网）：不再传，写「没查到…」；网好了再传一次就正常", async () => {
    const { page, 服务 } = await 起面板({ projectId: "p1" }, "其它", { 失败次数: 1, 失败时存上: false });
    try {
      await 点选(page, "a.pdf", "甲内容");
      await 面板错(page).waitFor();
      服务.控.断网 = true;
      await 点选(page, "a.pdf", "甲内容");
      await page.locator(".att-up-err", { hasText: "没查到上次有没有传上，请检查网络后再传一次" }).waitFor();
      expect(传面板次数(服务, "a.pdf")).toBe(1);
      服务.控.断网 = false;
      await 点选(page, "a.pdf", "甲内容");
      await page.locator(".att-up-row[data-state='成']").waitFor();
      expect(服务.存了).toHaveLength(1);
    } finally { await page.close(); }
  });

  it("没失败过的文件，故意传两份一样的：照旧都存，也不发列表查询", async () => {
    const { page, 服务 } = await 起面板({ projectId: "p1" }, "其它");
    try {
      await 点选(page, "a.pdf", "甲内容");
      await page.locator(".att-up-row[data-state='成']").waitFor();
      await page.locator(".att-up-row").waitFor({ state: "detached" });
      await 点选(page, "a.pdf", "甲内容");
      await page.locator(".att-up-row[data-state='成']").waitFor();
      expect(服务.存了).toHaveLength(2);
      expect(服务.请求们.filter((r) => r.method === "GET")).toHaveLength(3); // 进来时读 1 次 + 每批传完读 1 次，传之前没有为查重多读
    } finally { await page.close(); }
  });

  it("联系人附件：失败过的同一个文件再传，行为一点没变（照旧再传一次，不查列表）", async () => {
    const { page, 服务 } = await 起面板({ contactId: "c1" }, "名片", { 失败次数: 1 });
    try {
      await 点选(page, "a.png", "甲内容");
      await 面板错(page).waitFor();
      const 读前 = 服务.请求们.filter((r) => r.method === "GET").length;
      await 点选(page, "a.png", "甲内容");
      await page.locator(".att-up-row[data-state='成']").waitFor();
      expect(传面板次数(服务, "a.png")).toBe(2);
      expect(服务.存了).toHaveLength(2);
      expect(服务.请求们.filter((r) => r.method === "GET").length - 读前).toBeLessThanOrEqual(1); // 只有传成后读列表那一次
    } finally { await page.close(); }
  });
});

describe("面板的「不删」：藏删钮，还能传", () => {
  const 有一个 = [{ id: "a0", tag: "", name: "回单.pdf", size: 1, sha256: "x" }];
  it("不删 时没有删钮、有上传入口；不带时有删钮", async () => {
    for (const [不删, 个] of [[true, 0], [false, 1]] as const) {
      const { page } = await 起面板({ settleReceiptId: "r1" }, "", {}, 有一个, 不删);
      try {
        await page.getByText("回单.pdf").first().waitFor();
        expect(await page.locator('[data-testid="attachment-delete"]').count()).toBe(个);
        expect(await page.locator('[data-testid="attachments-panel"] input[type="file"]').count()).toBeGreaterThan(0);
      } finally { await page.close(); }
    }
  });
});
