import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = path.join(process.env.LOCALAPPDATA ?? "", "FoodCircle", "meal-preview-v1");
const state = path.join(fixture, "meal-preview");
const data = path.join(state, "pgdata");
const previous = path.join(os.tmpdir(), "foodcircle-local-db-tests", "meal-preview");
const pgBin = path.join(fixture, "node_modules", "@embedded-postgres", "windows-x64", "native", "bin");
const pgCtl = path.join(pgBin, "pg_ctl.exe");
const address = "127.0.0.1";
const entry = "http://127.0.0.1:3183/";

function run(program, args, stdio = "inherit") {
  const result = spawnSync(program, args, { cwd: repo, windowsHide: true, stdio });
  if (result.error || result.status !== 0) throw new Error(`启动失败，请检查 ${state} 里的日志。`);
}

function listening(port) {
  return new Promise(resolve => {
    const socket = net.connect({ host: address, port });
    const done = value => { socket.destroy(); resolve(value); };
    socket.setTimeout(400, () => done(false));
    socket.on("error", () => done(false));
    socket.once("connect", () => done(true));
  });
}

async function checkPages() {
  const options = { signal: AbortSignal.timeout(10000) };
  const account = await fetch(entry, options);
  if (!account.ok || !(await account.text()).includes("/as/friend")) throw new Error("测试账号入口不可用。");
  const site = await fetch("http://127.0.0.1:3181/login", options);
  if (!site.ok || !(await site.text()).includes("FoodCircle")) throw new Error("评分页面不可用。");
}

async function waitFor(port) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await listening(port)) return;
    await delay(250);
  }
  throw new Error(`本机端口 ${port} 启动超时，请查看 ${state} 里的日志。`);
}

async function checkDatabase() {
  const { restPass } = JSON.parse(fs.readFileSync(path.join(state, "config.json"), "utf8"));
  const { Client } = createRequire(path.join(fixture, "meal-accounts.cjs"))("pg");
  const db = new Client({ host: address, port: 35432, database: "foodcircle_questions_v1",
    user: "foodcircle_api", password: restPass, connectionTimeoutMillis: 3000, statement_timeout: 3000 });
  try {
    await db.connect();
    const result = await db.query("select to_regclass('public.meal_reviews') as meal_table");
    if (!result.rows[0]?.meal_table) throw new Error("测试评分表尚未就绪。");
  } finally { await db.end(); }
}

function importStoppedCluster() {
  if (fs.existsSync(path.join(data, "PG_VERSION"))) return;
  const source = path.join(previous, "pgdata");
  if (!fs.existsSync(path.join(source, "PG_VERSION"))) throw new Error("找不到原本的本地测试库，请先恢复测试库备份。");
  const sameConfig = fs.readFileSync(path.join(previous, "config.json")).equals(fs.readFileSync(path.join(state, "config.json")));
  if (!sameConfig || fs.realpathSync.native(source).toLowerCase() !== path.resolve(source).toLowerCase()) {
    throw new Error("原测试库路径或配置已变更，需要检查后才能导入。");
  }
  const status = spawnSync(pgCtl, ["-D", source, "status"], { windowsHide: true, stdio: "ignore" });
  if (status.status !== 3) throw new Error("请在原测试库关闭后再启动，这样可以完整保留测试评价。");
  const copy = path.join(state, "import-" + randomUUID());
  fs.cpSync(source, copy, { recursive: true, errorOnExist: true, force: false, filter: file => {
    if (fs.lstatSync(file).isSymbolicLink()) throw new Error("数据库含外部目录，无法自动迁移。");
    return true;
  } });
  fs.renameSync(copy, data);
}

async function start() {
  if (process.platform !== "win32" || !fs.existsSync(pgCtl)) throw new Error("请在已配置评分测试环境的 Windows 电脑上运行。");
  process.env.Path = pgBin + path.delimiter + (process.env.Path ?? "");
  const ports = [35432, 35433, 3183, 3181];
  if (process.argv.includes("--check")) {
    if (!(await Promise.all(ports.map(listening))).every(Boolean)) throw new Error("本地评分测试尚未全部启动。");
  } else {
    if (!await listening(35432)) {
      importStoppedCluster();
      run(pgCtl, ["-D", data, "-l", path.join(state, "pg.log"), "-o", "-h 127.0.0.1 -p 35432", "-w", "start"], "ignore");
      await waitFor(35432);
    }
    await checkDatabase();
    const runtime = path.join(fixture, "run-meal-runtime.cjs");
    for (const [service, port] of [["rest", 35433], ["accounts", 3183], ["site", 3181]]) {
      if (await listening(port)) continue;
      if (service === "site" && !fs.existsSync(path.join(repo, ".next", "meal-preview-site", ".next", "BUILD_ID"))) {
        run(process.execPath, [runtime, "build"]);
      }
      run(process.execPath, [runtime, service]);
      await waitFor(port);
    }
  }
  await checkPages();
  console.log("本地评分测试已就绪", entry);
}

// Serialize cold imports and double clicks. The OS releases the lock on exit.
const lock = net.createServer();
lock.once("error", error => { console.error(error.message); process.exitCode = 1; });
lock.listen(35434, address, async () => {
  try { await start(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { lock.close(); }
});
