/**
 * 守门：src 下所有 .ts / .tsx，除 page.tsx / layout.tsx 外不许引样式文件（.css / .scss / .sass / .less，含 .module.css）。
 * 认的写法：import "x.css"、import x from "x.css"、import {a} from、export … from、单 / 双引号、?query、import("x.css")、require("x.css")。
 * 界面用例（esbuild 打包）遇到组件里的 css import 会报「Cannot import … css into a JavaScript file without an output path」，
 * 所以 css 一律由 page.tsx / layout.tsx 引。白名单只拦新增，别往里加；每条写理由。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 找样式导入行, 是页面入口 } from "./helpers/css-import-scan";

const 根 = path.join(process.cwd(), "src");
/** 相对 src 的路径 -> 理由 */
const 白名单: Record<string, string> = {
  "packs/project-css.ts": "装配层：功能包给项目、客户详情页带的样式，只有两个 page.tsx 引它（T-1706）",
  "app/(app)/customers/[id]/DupeTrailCard.tsx": "定规矩前的老违例（#714 前就有），待迁到 page",
  "app/(app)/customers/[id]/HistoryChanges.tsx": "同上",
  "app/(app)/customers/[id]/MergeHost.tsx": "同上",
  "app/(app)/customers/dupes/DupesView.tsx": "同上",
  "app/(app)/customers/merge-requests/MergeRequestsView.tsx": "同上",
  "app/(app)/customers/merge-requests/ProjectMergeRequests.tsx": "同上",
  "app/(app)/projects/[id]/MergedIntoLine.tsx": "同上",
  "app/(app)/settings/ScenePackTab.tsx": "同上",
  "app/(app)/settings/SettingsView.tsx": "同上",
  "components/research/MailPaste.tsx": "1211A 扩范围后扫出的现存违例（引 research.css），待总控定迁到 page",
  "components/research/ResearchCard.tsx": "同上",
  "components/research/ResearchPerson.tsx": "同上",
};

function 走(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "generated" || e.name === "node_modules") continue;
      走(p, out);
    } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("css-import-page-only 守门", () => {
  it("组件 / 工具文件里不引样式（page / layout 除外，老违例在白名单）", () => {
    const 违例: string[] = [];
    for (const f of 走(根)) {
      const r = path.relative(根, f).split(path.sep).join("/");
      if (是页面入口(r) || r in 白名单) continue;
      for (const n of 找样式导入行(fs.readFileSync(f, "utf8"))) 违例.push(`${r}:${n}`);
    }
    expect(违例).toEqual([]);
  });

  it("白名单每条都写了理由，且文件仍存在并确实引样式（修好就删条目）", () => {
    for (const [r, why] of Object.entries(白名单)) {
      expect(why.length, r).toBeGreaterThan(0);
      const f = path.join(根, r);
      expect(fs.existsSync(f), `${r} 不存在，删掉白名单条目`).toBe(true);
      expect(找样式导入行(fs.readFileSync(f, "utf8")).length, `${r} 已不引样式，删掉白名单条目`).toBeGreaterThan(0);
    }
  });

  describe("扫描规则本身", () => {
    const 反例 = [
      `import "./a.css";`,
      `import './a.css'`,
      `import "./a.css?inline";`,
      `import styles from "./a.module.css";`,
      `import styles from './a.module.css?x=1'`,
      `import { x } from "./a.scss";`,
      `export * from "./a.css";`,
      `const m = await import("./a.css");`,
      `const m = () => import('./a.css?raw')`,
      `require("./a.css")`,
      `import\n  styles\n  from "./a.css";`,
    ];
    for (const s of 反例) it(`认出：${JSON.stringify(s)}`, () => expect(找样式导入行(s).length).toBeGreaterThan(0));

    const 正例 = [
      `import x from "./a.css.ts";`,
      `import { css } from "./css-utils";`,
      `// import "./a.css";`,
      `/* import "./a.css" */ const a = 1;`,
      `const s = "see a.css";`,
      `import data from "./a.json";`,
      `fetch("/x/a.css")`,
    ];
    for (const s of 正例) it(`放过：${JSON.stringify(s)}`, () => expect(找样式导入行(s)).toEqual([]));

    it("行号正确", () => expect(找样式导入行(`a;\n\nimport "./a.css";\nimport b from "./b.css";`)).toEqual([3, 4]));
    it("page / layout 识别", () => {
      expect(是页面入口("app/(app)/x/page.tsx")).toBe(true);
      expect(是页面入口("app/layout.tsx")).toBe(true);
      expect(是页面入口("components/page.ts")).toBe(false);
      expect(是页面入口("app/(app)/x/MyPage.tsx")).toBe(false);
    });
  });
});
