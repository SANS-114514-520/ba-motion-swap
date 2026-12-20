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
