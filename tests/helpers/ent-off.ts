/**
 * 按「没开企业版」跑的用例，第一行 import 这份：测试环境默认开着企业版（vitest.config.ts，T-1688），
 * 这些用例的造数和断言是照没开时写的。只在本文件里关，跑完还原；要开的那几条自己 stubEnv("CRM_ENTERPRISE", "1")。
 */
import { afterAll } from "vitest";

const 原 = process.env.CRM_ENTERPRISE;
delete process.env.CRM_ENTERPRISE;
afterAll(() => { process.env.CRM_ENTERPRISE = 原; });
