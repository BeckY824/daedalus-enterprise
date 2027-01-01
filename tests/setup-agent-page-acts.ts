/** 全局登记 X³ 写库用的页面动作（线上由 instrumentation-node 引入）。只登记取法、不加载页面代码，用例里 vi.mock 页面动作照旧生效 */
import "../src/flows-boot/agent-page-acts";
