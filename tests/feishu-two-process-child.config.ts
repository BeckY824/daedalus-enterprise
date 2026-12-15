import base from "../vitest.config";
/** 双进程用例的子进程配置：只跑 feishu-two-process-child.ts，不再起 globalSetup（库由父进程建好） */
export default { ...base, test: { ...(base as { test: object }).test, globalSetup: [], include: ["tests/feishu-two-process-child.ts"] } };
