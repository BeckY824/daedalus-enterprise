/**
 * 上线前审查（2026-09-15）发现托管版一条安全头都没有，还带着 x-powered-by。
 * 官网那边 nginx 加了，app 这边漏了。钉在这里，免得哪次重写 next.config 时又掉。
 */
import { describe, it, expect } from "vitest";
import { nextConfig } from "../next.config";

describe("安全响应头", () => {
  it("全路径都带，且不报框架名", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    const 规则 = await nextConfig.headers!();
    const 全站 = 规则.find((r) => r.source === "/:path*");
    expect(全站, "要有一条覆盖所有路径的规则").toBeDefined();
    const 键 = Object.fromEntries(全站!.headers.map((h) => [h.key, h.value]));
    expect(键["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(键["X-Content-Type-Options"]).toBe("nosniff");
    expect(键["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(键["Strict-Transport-Security"]).toMatch(/^max-age=\d+$/);
    expect(键["Strict-Transport-Security"], "preload 撤不回来，不要加").not.toContain("preload");
    expect(键["Permissions-Policy"], "相机、定位都关着；话筒只放本站（录音点评，11-21）").toBe("camera=(), microphone=(self), geolocation=()");
  });

  /**
   * Next 的规则按顺序叠，同名头后面的覆盖前面的，所以这里按 Next 的路径匹配把每条规则过一遍。
   * 手机上拍名片走 <input capture>（dashboard/CardScanKey.tsx），是系统相机，不靠这个头放开。
   * 话筒 11-21 起只放本站（microphone=(self)）：录音点评要网页直接录，实测页 /mic-test.html 先用；别的来源（iframe）照旧不行。
   */
  it("所有路径相机、定位都关着，话筒只放本站", async () => {
    const { getPathMatch } = await import("next/dist/shared/lib/router/utils/path-match");
    const 规则 = await nextConfig.headers!();
    const 头 = (路径: string) => {
      let 值: string | undefined;
      for (const r of 规则) {
        if (!getPathMatch(r.source, { strict: true, removeUnnamedParams: true })(路径)) continue;
        for (const h of r.headers) if (h.key.toLowerCase() === "permissions-policy") 值 = h.value;
      }
      return 值;
    };
    for (const p of ["/login", "/dashboard", "/customers", "/projects/x", "/api/mobile/scan", "/m", "/ocr/v1/paddle.js", "/mic-test.html"]) {
      const v = 头(p);
      expect(v, p).toBe("camera=(), microphone=(self), geolocation=()");
      // 不许写成 * 或带别的来源：只放本站
      expect(v, p).not.toMatch(/microphone=\*|microphone=\(self [^)]/);
    }
  });
});

/** 公海页先出行（T-0476 第二步）：只有 /pool 带 X-Accel-Buffering: no（nginx 默认缓冲会把先出行的流攒到流完），别的路径一条都不带，安全头照旧 */
describe("公海页不被反代攒流", () => {
  it("只 /pool 带 X-Accel-Buffering: no，安全头一并在", async () => {
    const { getPathMatch } = await import("next/dist/shared/lib/router/utils/path-match");
    const 规则 = await nextConfig.headers!();
    const 头 = (路径: string) => {
      const o: Record<string, string> = {};
      for (const r of 规则) {
        if (!getPathMatch(r.source, { strict: true, removeUnnamedParams: true })(路径)) continue;
        for (const h of r.headers) o[h.key.toLowerCase()] = h.value;
      }
      return o;
    };
    expect(头("/pool")["x-accel-buffering"]).toBe("no");
    expect(头("/pool")["x-frame-options"]).toBe("SAMEORIGIN");
    for (const p of ["/pool/x", "/customers", "/projects/x", "/login", "/api/page-version", "/", "/_next/static/a.js", "/favicon.ico"]) {
      expect(头(p)["x-accel-buffering"], p).toBeUndefined();
    }
  });
});

/** 商机列表和商机管道、订单、供应商 10-28 删了（企业版只用项目）：老链接转去项目，不落 404 */
describe("旧商机地址", () => {
  it("/opportunities、/orders、/suppliers 和它们下面的地址都转到 /projects，且不是永久转", async () => {
    // 订单、供应商两页 10-28 删了、表 10-29 也删了（迁移 066），老书签同样转项目
    const 规则 = await nextConfig.redirects!();
    for (const source of ["/opportunities", "/opportunities/:path*", "/orders", "/orders/:path*", "/suppliers", "/suppliers/:path*"]) {
      expect(规则.find((r) => r.source === source), source).toMatchObject({ destination: "/projects", permanent: false });
    }
  });
});

/** [O2] 站点图标要能被浏览器长缓存（Next 默认 max-age=0 + must-revalidate，每开一页回源一次，占 c2 请求的 42%） */
describe("站点图标缓存头", () => {
  it("favicon.ico、icon.svg、apple-icon.png 最后生效的 Cache-Control 是 7 天，别的路径不受影响", async () => {
    const { getPathMatch } = await import("next/dist/shared/lib/router/utils/path-match");
    const 规则 = await nextConfig.headers!();
    const 头 = (路径: string) => {
      let 值: string | undefined;
      for (const r of 规则) {
        if (!getPathMatch(r.source, { strict: true, removeUnnamedParams: true })(路径)) continue;
        for (const h of r.headers) if (h.key.toLowerCase() === "cache-control") 值 = h.value;
      }
      return 值;
    };
    for (const p of ["/favicon.ico", "/icon.svg", "/apple-icon.png"]) expect(头(p), p).toBe("public, max-age=604800");
    for (const p of ["/login", "/dashboard", "/customers", "/api/version", "/icons.svg", "/favicon.ico.bak", "/faviconXico", "/iconXsvg"]) expect(头(p), p).toBeUndefined();
  });
});
