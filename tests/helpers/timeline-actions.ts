/**
 * 时间线（projects/[id]/Timeline.tsx）引的 "../actions" 是项目动作（T-0727）。
 * 客户页、建档向导这些界面用例自己也有一条 ^\.\.\/actions$ 的桩（顶的是客户动作，或只手写了向导用到的几个名字），会把时间线这条一起截走，
 * 打包就报 No matching export …「改项目下一步时间」。在用例的 setup 里**最先**调它（先登记的先认），只接时间线发出的这一条，用例原来的桩不受影响。
 * project-process-actions、follow-contact-actions 走 setup-ui-server-actions 的全局兜底，这里不用管。
 */
import type { PluginBuild } from "esbuild";
import { 补全动作桩 } from "./action-stubs";

export function 时间线动作桩(b: PluginBuild) {
  b.onResolve({ filter: /^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/ }, (a) => (/projects[\\/]\[id\][\\/]Timeline\.tsx$/.test(a.importer) ? { path: a.path, namespace: "timeline-actions" } : undefined));
  b.onLoad({ filter: /.*/, namespace: "timeline-actions" }, () => ({ contents: 补全动作桩("src/app/(app)/projects/actions.ts"), loader: "js" }));
}
