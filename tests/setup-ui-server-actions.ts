/**
 * vitest 全局 setup：界面用例（*.ui.test.ts）用 esbuild 把组件打成浏览器包时，兜底把「"use server" 动作文件」自动换成桩（12-12）。
 *
 * 背景：1212A 班车上 FollowAttachments 新引了 script-library/star-actions（录音加精按钮），"use server" 文件一路 import prisma / nodemailer / next 服务端，
 * 浏览器包打不下（node:stream 解析失败，109 个错），35 个界面用例整文件红；手写桩要一份份补，下次新加动作文件还会再来一遍。
 *
 * 做法：vi.mock 包一层 esbuild.build，往每次打包的 plugins 末尾追加一个插件：解析到的文件首条语句是 "use server" 且没有被用例自己的桩接走，
 * 就按源码导出名自动补成空跑桩（同 helpers/action-stubs 补全动作桩，默认 async()=>({ok:true})）。用例自己写的桩排在前面，照旧优先；
 * 要特别返回值的用例仍然手写。所以新加动作文件被客户端组件引用时不用再改任何用例。
 * 注意：不挡「客户端组件误引了非 "use server" 的服务端模块」——那种仍会在打包时红，是真问题。
 */
import { vi } from "vitest";
import fs from "node:fs";
import { 导出名 } from "./helpers/action-stubs";

const 命名空间 = "auto-use-server-stub";
/** 返回值会被直接拿去画的动作：给 {ok:true} 会让整页画崩，默认给空结果 */
const 特别默认: Record<string, string> = { 读知晓: "async()=>({项:[],还有:0})" };

vi.mock("esbuild", async (importOriginal) => {
  const real = await importOriginal<typeof import("esbuild")>();
  const 兜底: import("esbuild").Plugin = {
    name: "auto-use-server-stub",
    setup(b) {
      b.onResolve({ filter: /.*/ }, async (a) => {
        if (a.pluginData?.__autoStubSkip || a.namespace === 命名空间) return undefined;
        if (!/^(@\/|\.{1,2}\/|\/)/.test(a.path)) return undefined; // 只管仓库内文件，node_modules 不碰
        const r = await b.resolve(a.path, { kind: a.kind, resolveDir: a.resolveDir, importer: a.importer, namespace: a.namespace, pluginData: { __autoStubSkip: true } });
        if (r.errors.length || r.namespace !== "file" || !/\.[jt]sx?$/.test(r.path)) return undefined;
        let 头: string;
        try { 头 = fs.readFileSync(r.path, "utf8").slice(0, 600); } catch { return undefined; }
        // 文件第一条语句是 "use server"（前面只能有注释）
        if (!/^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*["']use server["']/.test(头)) return undefined;
        return { path: r.path, namespace: 命名空间 };
      });
      b.onLoad({ filter: /.*/, namespace: 命名空间 }, (a) => {
        const 名们 = 导出名(fs.readFileSync(a.path, "utf8"));
        const 代码 = 名们.map((n) => (n === "default" ? "export default async()=>({ok:true});" : `export const ${n}=${特别默认[n] ?? "async()=>({ok:true})"};`)).join("");
        return { contents: 代码, loader: "js" };
      });
    },
  };
  const build: typeof real.build = (o) => real.build({ ...o, plugins: [...(o.plugins ?? []), 兜底] });
  return { ...real, build, default: { ...real, build } };
});
