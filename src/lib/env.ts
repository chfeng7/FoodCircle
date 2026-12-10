/**
 * 统一读取环境变量的地方。
 * 如果忘了配置 .env.local，这里会给出清楚的中文报错，而不是莫名其妙的崩溃。
 *
 * 注意：NEXT_PUBLIC_ 变量必须写成 process.env.NEXT_PUBLIC_XXX 的完整形式，
 * Next.js 才能在打包时把值替换进浏览器代码，所以这里不能用动态 key。
 */

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `缺少环境变量 ${name}。请复制 .env.example 为 .env.local 并填写后重启 npm run dev。`,
    );
  }
  return value;
}

export const env = {
  get siteUrl() {
    return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  },
  get supabaseUrl() {
    return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
  },
  get supabaseKey() {
    return required(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    );
  },
};

export type MapProvider = "amap" | "google";

/**
 * 地图相关配置。都允许为空：没配置时地图区域显示提示，其余功能照常可用。
 *   Google：申请步骤见 docs/SETUP_MAPS.md
 *   高德：申请步骤见 docs/SETUP_AMAP.md（中国大陆的店、在中国大陆打不开 Google 时用）
 * 填了哪家的 key 就启用哪家；两家都填了就同时启用，页面上可以切换。
 * NEXT_PUBLIC_MAP_PROVIDER 决定两家都启用时默认先用哪家（google / amap），改完重启 npm run dev。
 */
export const mapsEnv = {
  /** 两家都启用时默认用哪家：默认 Google */
  get primary(): MapProvider {
    return process.env.NEXT_PUBLIC_MAP_PROVIDER === "amap" ? "amap" : "google";
  },
  /** 高德 Web端（JS API）Key */
  get amapKey() {
    return process.env.NEXT_PUBLIC_AMAP_KEY ?? "";
  },
  /**
   * 高德 Key 是否已开通"世界地图"（海外底图）权限：开通后才能改成 true。
   * 没开通就打开海外底图的话，高德连国内的地图都画不出来（一片灰色网格）。
   */
  get amapWorldMap() {
    return process.env.NEXT_PUBLIC_AMAP_WORLD_MAP === "true";
  },
  /**
   * 暂时不用 Google（只用高德）：.env.local 里写 GOOGLE_MAPS_ENABLED=false。key 可以继续留着。
   * 关掉后不加载 Google 地图和搜索；"所在城市"改成手动填写。恢复时删掉这一行或改成 true。
   * （这个开关只在服务器上读，所以不需要 NEXT_PUBLIC_ 前缀）
   */
  get googleEnabled() {
    return process.env.GOOGLE_MAPS_ENABLED !== "false";
  },
  /** 浏览器 key：显示地图、搜索地点（已在 Google 后台限制只能在我们的域名上用） */
  get browserKey() {
    return mapsEnv.googleEnabled ? (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "") : "";
  },
  /** 地图样式 ID。没填时用 Google 的测试 ID，开发阶段够用 */
  get mapId() {
    return process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || "DEMO_MAP_ID";
  },
  /** 服务器 key：只在服务器上核对餐厅资料，绝不能发到浏览器 */
  get serverKey() {
    return mapsEnv.googleEnabled ? (process.env.GOOGLE_PLACES_SERVER_KEY ?? "") : "";
  },
};

/** 是否已经填写了 Supabase 配置（用于在首页提示"还没配置"而不是直接报错） */
export function hasSupabaseEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}
