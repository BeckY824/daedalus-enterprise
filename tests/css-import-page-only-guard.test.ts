/**
 * 守门：src/app 下非 page / layout 的 .tsx 不许 import "*.css"。
 * 界面用例（esbuild 打包）遇到组件里的 css import 会报「Cannot import … css into a JavaScript file without an output path」，
 * 所以 css 一律由 page.tsx / layout.tsx 引。白名单是定规矩前就有的老违例，只拦新增，别往里加。
 */
import { expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.join(process.cwd(), "src/app");
const 白名单 = new Set([
  "(app)/customers/[id]/DupeTrailCard.tsx",
  "(app)/customers/[id]/HistoryChanges.tsx",
  "(app)/customers/[id]/MergeHost.tsx",
  "(app)/customers/dupes/DupesView.tsx",
  "(app)/customers/merge-requests/MergeRequestsView.tsx",
  "(app)/customers/merge-requests/ProjectMergeRequests.tsx",
  "(app)/projects/[id]/MergedIntoLine.tsx",
  "(app)/settings/ScenePackTab.tsx",
  "(app)/settings/SettingsView.tsx",
]);

function 走(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) 走(p, out);
    else if (e.name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

it("组件里不 import css（page / layout 除外，老违例在白名单）", () => {
  const 违例 = 走(根)
    .map((f) => path.relative(根, f).split(path.sep).join("/"))
    .filter((r) => !/(^|\/)(page|layout)\.tsx$/.test(r))
    .filter((r) => /^\s*import\s+["'][^"']+\.css["']/m.test(fs.readFileSync(path.join(根, r), "utf8")))
    .filter((r) => !白名单.has(r));
  expect(违例).toEqual([]);
});
