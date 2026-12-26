/**
 * T-1101 c2（U064 U076）：手机（767 以下）正文 15、输入框 16（iOS 聚焦不放大页面），电脑不变；
 * 筛选条的漏斗图标实际线宽不超过 1.5px。antd 自己的字号不跟 --fs-body 走，这里量实际算出来的值。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 读样式文件 } from "./css-read";
import { 打包 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {App,Button,Card,DatePicker,Input,InputNumber,Select,Table,Tabs} from 'antd';
    import {FilterOutlined} from '@ant-design/icons';
    import AntdConfig from '@/components/AntdConfig';
    const 项=[{value:'a',label:'一个很长很长的编造渠道伙伴名称有限责任公司'}];
    window.__render=()=>createRoot(document.getElementById('root')).render(<AntdConfig><App><div style={{padding:12}}>
      <p id='plain'>正文一段</p>
      <input id='raw' defaultValue='x'/><textarea id='rawta' defaultValue='x'/>
      <Input id='in' defaultValue='x'/><Input id='insm' size='small' defaultValue='x'/><Input.TextArea id='ta' defaultValue='x'/>
      <Input id='inpre' prefix='搜' defaultValue='x'/>
      <InputNumber id='num' defaultValue={1}/><DatePicker id='date'/>
      <Select id='sel' style={{width:'100%'}} options={项} defaultValue='a'/>
      <Select id='selq' size='small' showSearch style={{width:'100%'}} options={项} defaultValue='a'/>
      <Button id='btn' icon={<FilterOutlined/>}>筛选</Button>
      <Card><span id='card'>卡片正文</span></Card>
      <Tabs items={[{key:'a',label:'页签'}]}/>
      <Table pagination={false} rowKey='k' columns={[{title:'名称',dataIndex:'n'}]} dataSource={[{k:1,n:'表格正文'}]}/>
    </div></App></AntdConfig>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 量(width: number) {
  const page = await browser.newPage({ viewport: { width, height: 860 } });
  try {
    await page.setContent("<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>");
    await page.addStyleTag({ content: 读样式文件("globals.css") });
    await page.addScriptTag({ content: 包 });
    await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
    await page.locator("#btn svg").waitFor();
    await page.locator(".ant-table-cell").first().waitFor();
    return await page.evaluate(() => {
      const 字 = (s: string) => getComputedStyle(document.querySelector(s)!).fontSize;
      const 框 = ["#raw", "#rawta", "input#in", "input#insm", "textarea#ta", "input#inpre", "input#num", "input#date"];
      const 选 = [...document.querySelectorAll(".ant-select")].map((el) => [...el.querySelectorAll("*"), el].filter((x) => x.tagName === "INPUT" || [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())).map((x) => getComputedStyle(x).fontSize));
      // 漏斗顶边那一笔：沿中线从外沿往下数填色的单位数，换成屏上像素
      const svg = document.querySelector<SVGSVGElement>("#btn svg")!;
      const path = svg.querySelector("path")!;
      let 单位 = 0;
      for (let y = 150; y < 300; y += 1) if (path.isPointInFill(new DOMPoint(512, y + 0.5))) 单位 += 1;
      return {
        正文: [字("body"), 字("#plain"), 字("#card"), 字("#btn"), 字(".ant-table-tbody .ant-table-cell"), 字(".ant-tabs-tab-btn")],
        框: 框.map((s) => `${s} ${字(s)}`),
        选,
        线宽: (单位 * svg.getBoundingClientRect().height) / svg.viewBox.baseVal.height,
        横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
  } finally {
    await page.close();
  }
}

it("390：正文 15、输入框 16、不横滚、漏斗图标是细线", async () => {
  const r = await 量(390);
  expect(r.正文).toEqual(Array(6).fill("15px"));
  expect(r.框.filter((x) => !x.endsWith(" 16px"))).toEqual([]);
  expect(r.选.map((x) => [...new Set(x)])).toEqual([["16px"], ["16px"]]);
  expect(r.线宽).toBeGreaterThan(0.5);
  expect(r.线宽).toBeLessThanOrEqual(1.5);
  expect(r.横滚).toBe(0);
}, 60_000);

it("1366：正文仍 14，输入框不放大", async () => {
  const r = await 量(1366);
  expect(r.正文).toEqual(Array(6).fill("14px"));
  expect(r.框.filter((x) => x.endsWith(" 16px"))).toEqual([]);
  expect(r.选.flat()).not.toContain("16px");
  expect(r.线宽).toBeLessThanOrEqual(1.5);
}, 60_000);

it("360：长名下拉打开后选项跟正文一个字号、不跑出屏外", async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  try {
    await page.setContent("<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>");
    await page.addStyleTag({ content: 读样式文件("globals.css") });
    await page.addScriptTag({ content: 包 });
    await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
    await page.locator(".ant-select").first().click();
    const 项 = page.locator(".ant-select-item-option").first();
    await 项.waitFor();
    expect(await 项.evaluate((e) => getComputedStyle(e).fontSize)).toBe("15px");
    await expect.poll(() => page.locator(".ant-select-dropdown").evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= 360; })).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  } finally {
    await page.close();
  }
}, 60_000);
