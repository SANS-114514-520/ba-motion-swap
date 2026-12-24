// 动画名与家具名的中文显示层。
// 只负责「显示」：option 的 value、clip 查找、GLB 里的 track 名仍然用原始英文串。
// 由 app.js import，避免在两千多行里散落翻译。

// 动画名分词词典（键统一小写；查表时按 "_" 和空格切开）
const CLIP_WORDS = {
  normal: "常态", cafe: "咖啡厅", formation: "编队", victory: "胜利", vital: "受创",
  kneel: "跪姿", stand: "站姿", move: "移动", idle: "待机", walk: "走动", run: "奔跑",
  jump: "跳跃", attack: "攻击", reload: "换弹", callsign: "待命", start: "开始",
  end: "结束", ing: "进行", delay: "收招", pickup: "拾取", random: "随机",
  death: "倒地", dying: "濒死", panic: "惊慌", retreat: "撤退", exs: "技能",
  ex: "技能", cutin: "特写", public: "展示", recorded: "收录", appear: "登场",
  appearance: "登场", riding: "骑乘", destroy: "摧毁", root: "根", rootmotion: "根位移",
  nonweapon: "无武器", tactical: "战术", ready: "准备", readystart: "准备开始",
  readyend: "准备结束", mesh: "网格", tsa: "互动", tss: "互动", original: "原始",
  special: "特殊", shoot: "射击", hit: "受击", smash: "击碎", spawn: "生成",
  summon: "召唤", open: "打开", close: "关闭", loop: "循环", fast: "快速",
  short: "短", long: "长", fx: "特效", bass: "贝斯", globefish: "河豚",
  formrelease: "解除形态", rearrange: "重新排列", reaction: "反应", order: "指令",
  readyend2: "准备结束", part: "第", op: "片头", skillprop: "技能道具",
  battle: "临战", dice: "骰子", race: "赛跑", finish: "结束", anim: "动画",
  drone: "无人机", travelpack: "背包", yukata: "浴衣", street: "街头",
  ghostes: "鬼怪", ghosts: "鬼怪", rl: "往复",
  battleready: "临战准备", scenario: "剧情", swimsuit: "泳装", azusa: "梓",
  asuna: "明日奈", yukata: "浴衣",
  stretching: "伸展", interaction: "互动", senario: "剧情",
  computerbench: "电脑工作台", racinggame: "赛车游戏", newyearpath: "新年小路",
  newyear: "新年", computer: "电脑", bench: "工作台", racing: "赛车", game: "游戏",
  fish: "鱼", destory: "摧毁", destroy: "摧毁", extra: "额外",
  table: "桌子", motion: "位移", keyboard: "键盘", study: "学习",
  desserttable: "甜点桌", fishprint: "鱼拓", icepool: "冰池",
  dicerace: "骰子赛跑", fomation: "编队",
  sprint: "冲刺", dash: "冲刺", wait: "等待", sit: "坐下", standup: "起身",
  look: "张望", talk: "交谈", eat: "进食", drink: "饮用", sleep: "睡眠",
  swim: "游泳", fly: "飞行", fall: "落下", land: "落地", hurt: "受击",
  stun: "眩晕", heal: "治疗", buff: "增益", down: "倒下", up: "起身",
  shoot2: "射击", aim: "瞄准", throw: "投掷", cast: "施法", passive: "被动",
  photo: "拍照", selfie: "自拍", dance: "跳舞", cheer: "应援", clap: "鼓掌",
  bow: "鞠躬", wave: "挥手", nod: "点头", greet: "打招呼", thinking: "思考",
  carrier: "载具", izuna: "泉奈", midori: "绿", momoi: "桃井", shuriken: "手里剑",
  muffler: "围巾", gearpublic: "装备展示", gear: "装备", off: "关", on: "开",
};

// 整名特例（分词打不准的）
const CLIP_EXACT = {
  exs: "技能",
  "exs_cutin": "技能特写",
  "tss_interaction01": "互动 1",
  "tsainteraction": "互动",
  "rabbitofcaerbannog_part2_op": "虎兔 OP（第二段）",
  "public01_globefish": "展示 1·河豚",
  "nonweapon_idle": "无武器·待机",
  "nonweapon_bass": "无武器·贝斯",
  "normal02_formrelease": "常态 2·解除形态",
  "move_end_root_motion_normal": "移动结束·根位移·常态",
  "move_end_normal_rootmotion": "移动结束·常态·根位移",
  "carrier 2": "载具 2",
};

const ZH_NUM = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

function wordFor(token) {
  const t = token.toLowerCase();
  if (CLIP_WORDS[t]) return CLIP_WORDS[t];
  // Attack01 / Normal02 这种：拆成「攻击」+「01」
  const m = t.match(/^([a-z]+?)(\d{1,2})$/);
  if (m && CLIP_WORDS[m[1]]) return CLIP_WORDS[m[1]] + m[2];
  return null;
}

/**
 * 动画名 → 中文显示名。
 * @param {string} name GLB 里的原始 clip 名
 * @param {Record<string,string>} [furnitureZh] 家具 id → 中文名（处理 my_xxx_Idle 这类家具动画）
 */
export function zhClip(name, furnitureZh = {}) {
  if (!name) return "";
  const exact = CLIP_EXACT[name.toLowerCase()];
  if (exact) return exact;

  // 叠加动作来源后 clip 会变成 "Cafe_Idle (爱莉)" 这类带括号的形式；
  // 合并模型追加的 "(Carrier)" "(Scenario)" 等英文后缀也要翻成中文
  const wrapped = name.match(/^(.+?)\s*[(（](.+)[)）]$/);
  if (wrapped) {
    const raw = wrapped[2].trim();
    const tag = /[\u3400-\u9fff]/.test(raw) ? raw : zhClip(raw, furnitureZh);
    return tag ? `${zhClip(wrapped[1], furnitureZh)}·${tag}` : zhClip(wrapped[1], furnitureZh);
  }

  // CH0137_ / NP0144_ 这类资源前缀：去掉前缀再翻
  const pref = name.match(/^[A-Z]{2}\d{4}_(.+)$/);
  if (pref) return zhClip(pref[1], furnitureZh);

  // 家具动画：my_cafe_01_b_table_01_Idle / Cafe_my_event094_sandbath_01 → 家具中文名 + 后缀
  const rest = name.replace(/^Cafe_/i, "");
  if (rest.startsWith("my_") && Object.keys(furnitureZh).length) {
    let best = "";
    for (const key of Object.keys(furnitureZh)) {
      if (key.length <= best.length || !rest.startsWith(key)) continue;
      const tail = rest.slice(key.length);
      if (/^(?:_?\d+)?(?:_?(?:Idle|Appearance|Interaction|Loop))?(?:_?\d+)?$/i.test(tail)) best = key;
    }
    if (best) {
      const tail = rest.slice(best.length).replace(/^_/, "");
      const zhTail = tail
        ? tail.split("_").map((p) => (/^\d+$/.test(p) ? p : wordFor(p) ?? p)).join("·")
        : "";
      return zhTail ? `${furnitureZh[best]}·${zhTail}` : furnitureZh[best];
    }
  }

  const parts = name.split(/[_\s]+/).filter(Boolean);
  const out = [];
  let unknown = 0;
  for (const p of parts) {
    if (/^\d+$/.test(p)) { out.push(p); continue; }
    // my_ / event097 / EN0186 这类 id 噪音直接丢掉，不算「翻不出来」
    if (/^(?:my|ev|event\d+|en\d+)$/i.test(p)) continue;
    const zh = wordFor(p);
    if (zh == null) unknown += 1;
    out.push(zh ?? p);
  }
  // 太多没收录的英文就保留原名，免得出现「Aru·新年·咖啡厅·My·table·01」这种半截翻译
  return unknown >= 2 || !out.length ? name : out.join("·");
}

// 剧情地图道具（field-interactions.json 的 name 是英文）的中文名
const FIELD_NAMES_ZH = {
  "Gym Ball": "健身球",
  "Microphone": "麦克风",
  "Cabinet": "储物柜",
  "Vending Machine": "自动售货机",
  "Vending Machine (2)": "自动售货机（2）",
  "Riding Rio's Bot": "骑乘莉音的机器人",
  "Bookshelf": "书架",
  "Piano": "钢琴",
  "Table": "桌子",
  "Window Sofa": "窗边沙发",
  "Bed": "床",
  "Cat": "猫",
  "Bench": "长椅",
};

// 胜利互动里需要单独说明的分组名
const VICTORY_VARIANTS_ZH = { "_02 clips": "02 版动作" };

/**
 * 互动 / 家具名 → 中文显示名。
 * @param {{furnitureId?: string|null, name?: string}} it
 * @param {Record<string,string>} furnitureZh 家具 id → 中文名（furniture-zh.json）
 * @param {Record<string,string>} [furnitureNames] 家具 id → 英文名（furniture-names.json，中文缺项时兜底）
 */
export function zhInteractionName(it, furnitureZh = {}, furnitureNames = {}) {
  // 剧情道具按剧情里的名字走（同一件道具可能出现两段，如 "Vending Machine (2)"）
  if (it?.kind === "field" && FIELD_NAMES_ZH[it.name]) return FIELD_NAMES_ZH[it.name];
  const id = it?.furnitureId;
  if (id && furnitureZh[id]) return furnitureZh[id];
  const en = it?.name ?? (id ? furnitureNames[id] ?? id.replace(/^my_/, "").replace(/_/g, " ") : "");
  return FIELD_NAMES_ZH[en] ?? en ?? "";
}

export function zhVictoryVariant(variant) {
  if (!variant) return "";
  return VICTORY_VARIANTS_ZH[variant] ?? variant;
}


// ---------- 环境模型（Boss / 背景 NPC / 召唤物）名 ----------
// 上游 models.json 的 environments 用内部 id 当 name（binah_colour / droid_helmet_ar …）。
// 只翻译认得出的词；只要有一个词不认识就保留原 id，避免出现半中半英。
const ENV_WORDS = {
  binah: "比纳", chesed: "切赛德", hod: "霍德", kuro: "黑", shiro: "白", goz: "果滋",
  hieronymus: "希罗尼穆斯", kether: "凯特尔", labor: "拉博尔", kaiten: "回转", kaitenfx: "回转特效",
  kaitenranger: "回转战队", goliath: "歌利亚", hovercraft: "气垫船", flavia: "弗拉维亚",
  perorozilla: "佩洛洛吉拉", peroro: "佩洛洛", meca: "机械", crocodile: "鳄鱼", usagibot: "兔子机器人",
  kumabotpapa: "熊爸爸机器人", atrahasisark: "阿特拉哈西斯方舟", unnamedguardian: "无名的守护者",
  decagram: "十芒星", guardtower: "警戒塔", temporarytower: "临时塔", tower: "塔", guard: "守卫",
  guardian: "守护者", cannon: "加农炮", railgun: "电磁炮", vulcan: "机枪", emp: "电磁脉冲",
  core: "核心", subcore: "副核心", phase: "阶段", drone: "无人机", droid: "机械兵", tank: "坦克",
  heavytank: "重型坦克", lighttank: "轻型坦克", sweeper: "清扫者", turret: "炮塔", twins: "双子",
  heli: "直升机", armorcar: "装甲车", armoredcar: "装甲车", police: "警察", valkyrie: "女武神",
  helmet: "头盔团", blackmarket: "黑市", kaiserpmc: "凯撒 PMC", yoheki: "黄泉", millennium: "千年",
  millenium: "千年", highlander: "海兰德", redwinter: "红冬", trinity: "三一", gehenna: "格黑娜",
  arius: "阿里乌斯", decagram_guard: "十芒星守卫", soldier: "士兵", gang: "帮派", thug: "恶徒",
  guard_hg: "守卫·手枪", guard_ar: "守卫·步枪", guard_rl: "守卫·火箭筒", guard_sg: "守卫·霰弹枪",
  "ar": "步枪", "hg": "手枪", "mg": "机枪", "sg": "霰弹枪", "smg": "冲锋枪", "sr": "狙击步枪",
  "rl": "火箭筒", "ft": "火焰喷射器", "gl": "榴弹发射器", "cannon2": "加农炮",
  original: "原版", colour: "色彩", color: "色彩", street: "街头", indoor: "室内", outdoor: "室外",
  insane: "疯狂", event: "活动", tails: "尾巴", steel: "钢铁", choir: "唱诗班", soldier2: "士兵",
  obelisk: "方尖碑", object: "物体", heater: "加热器", subcore_blue: "副核心（蓝）", supportdrone: "支援无人机",
  righthand: "右手", variation: "变体", brakelever: "刹车杆", monkey: "猴子", monkeybomb: "猴子炸弹",
  haunted: "幽灵", daruma: "达摩", doll: "玩偶", king: "之王", snake: "蛇", umbrella: "伞", lantern: "灯笼",
  eyes: "之眼", guardian2: "守护者", black: "黑", green: "绿", pink: "粉", red: "红", yellow: "黄",
  white: "白", blue: "蓝", gray: "灰", darkblue: "深蓝", brown: "棕", mint: "薄荷", neon: "霓虹",
  lightarmor: "轻甲", machine: "机械", terror: "恐怖", final: "最终", start: "开始", unarmed: "无武装",
  taser: "电击枪", sweeper2: "清扫者", boxcat: "箱猫", hippie: "嬉皮士", thin: "瘦身", sportsfesta: "运动会",
  bgnpc: "背景 NPC", cheerup: "应援", flag: "旗帜", idle: "待机", talking: "交谈", stand: "站立",
  cheerup2: "应援", "01": "01", "02": "02", "03": "03", "04": "04", "05": "05", "06": "06",
  mimesis: "拟态", powerloader: "动力装载机", crusader: "十字军", aparche: "阿帕奇", story: "剧情",
  cat: "猫", highlander2: "海兰德", turret2: "炮塔", statue: "雕像", sentrygun: "哨戒炮", totem: "图腾",
  timeattack: "限时", utaha: "歌原", "a": "A", "b": "B", "c": "C", "d": "D", "e": "E",
  yustuinaswim: "尤斯缇娜（泳装）", summoned: "召唤物", "kaitenfx01": "回转特效 01",
  kaitenfx_mk0: "回转特效 Mk0", "kaitenfx_mk0_street": "回转特效 Mk0·街头",
  // 第二批（v4 环境模型）：
  icepprop: "冰道具", bluecore: "蓝核心", redcore: "红核心", blackcore: "黑核心", graycore: "灰核心",
  ekibendrone: "便当无人机", hallucination: "幻觉", missile: "导弹", guideddevice: "制导装置",
  mk0: "Mk0", slumpia: "斯兰皮亚", protect: "护盾保护", selfdest: "自爆",
  lore: "怪谈", kunekune: "扭扭怪", nonepotal: "无入口", potal: "入口",
  middlesize: "中号", smallsize: "小号", thecolors: "色彩",
  ambrosius: "安布罗修斯", communio: "圣餐", staff: "法杖",
  back: "后", front: "前", middle: "中", aev: "装甲车", wakamo: "若藻", avantgardekun: "前卫君",
  balltank: "球形坦克", shield: "盾", helmetboss: "头盔团首领", kurokame: "黑龟",
  enemytss: "敌方战车", ghosttales: "怪谈", katashiro: "形代", grenade: "手榴弹",
  guardturret: "守卫炮塔", grenede: "手榴弹", harbor: "港口", controlpanel: "控制面板",
  enemy: "敌方", uh1: "UH-1", rg: "游骑兵", clour: "色彩", techsoldier: "技术兵",
  twinsturret: "双联炮塔", whiterabbit: "白兔", yukata: "浴衣", streetghostes: "街头幽灵",
  yukatahanya: "浴衣·般若", battle: "战斗", public: "公开", deds: "戴德斯", amas: "阿玛斯",
  peroro: "佩洛洛", "1phase": "一阶段", "2phase": "二阶段",
  droidthin: "瘦身无人机", pmc: "PMC",
};

export function zhEnvName(e) {
  const raw = e?.name ?? e?.id ?? "";
  if (!raw) return "";
  const parts = String(raw).split(/[_\s]+/).filter(Boolean);
  const out = [];
  for (const p of parts) {
    if (ENV_WORDS[p]) { out.push(ENV_WORDS[p]); continue; }
    const m = p.match(/^([a-z]+?)(\d{1,2})$/);
    if (m && ENV_WORDS[m[1]]) { out.push(ENV_WORDS[m[1]] + m[2]); continue; }
    const en = p.match(/^en(\d+)$/i);
    if (en) { out.push("敌方" + en[1]); continue; }
    const ph = p.match(/^(\d)phase$/i);
    if (ph) { out.push(["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"][+ph[1]] + "阶段"); continue; }
    const ch = p.match(/^ch(\d+)$/i);
    if (ch) { out.push("角色" + ch[1]); continue; }
    const sm = p.match(/^sm(\d+)$/i);
    if (sm) { out.push("特殊" + sm[1]); continue; }
    return raw;
  }
  return out.join("·");
}
