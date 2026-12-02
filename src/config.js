import Schema from '@deepseek-ai/schemastery'

/**
 * dsh-qq 配置。
 *
 * 设计原则：
 *  - 所有跟「连谁、允许谁说话、放开到什么程度」有关的键，默认都是保守的；
 *  - provider / model / preset / cwd 一律留空跟随宿主，避免把某个人的环境写死。
 */
/**
 * 把一个「本该是数组」的配置值安全地取成字符串数组（issue #3）。
 *
 * 为什么要有它：`privateAllow` / `groupAllow` 既能写在 settings.json 里，也能写在
 * profile 的 `cordis.patch.yml` 里，人把它写成 `"123456"` 这种单个字符串是常事。
 * 原来的写法 `(config.privateAllow ?? []).map(...)` 会直接抛
 * `TypeError: (c.privateAllow ?? []).map is not a function`，而且抛出点在入站处理
 * 深处、离配置项很远，用户只能看到「消息没反应」，看不出是自己少写了方括号。
 *
 * 规则：数组照收；字符串按逗号 / 中文逗号 / 空白拆；数字当单个号；其余（null、
 * undefined、对象、布尔）一律当空。每项 trim 后丢掉空串，所以 `"a, ,b"` 也能用。
 */
export function listOf(v) {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '').trim()).filter(Boolean)
  if (typeof v === 'string') return v.split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean)
  if (typeof v === 'number' || typeof v === 'bigint') return [String(v)]
  return []
}

export const ConfigSchema = Schema.object({
  // ── 连接 ──
  wsUrl: Schema.string()
    .default('')
    .description(
      'NapCat（或其它 OneBot 11 实现）的正向 WebSocket 地址，例如 ws://127.0.0.1:3001。' +
        '留空就不连接——不会偷偷去连 3001，启动时会在日志里提示去哪配',
    ),
  accessToken: Schema.string()
    .default('')
    .description('与 NapCat 配置里一致的 access token，留空表示不鉴权（仅建议在本机回环场景）'),
  selfId: Schema.string()
    .default('')
    .description('机器人自己的 QQ 号。留空时启动会向 NapCat 查询 get_login_info'),
  sessionLabel: Schema.string()
    .default('')
    .description(
      '私聊会话标题里带的称呼，例如「老二·水仙女」。桌面端的会话标题取自注入消息的首行，' +
        '填了以后三只鲸鲸的私聊会话在列表里就能一眼认出来；留空退回人设文件名',
    ),
  reconnectMs: Schema.number()
    .default(5000)
    .description('断线重连间隔，单位毫秒'),

  // ── Agent ──
  provider: Schema.string().description('LLM provider 名称；留空跟随宿主默认'),
  model: Schema.string().description('模型名；留空跟随宿主默认'),
  preset: Schema.string().description('Agent preset id；留空使用宿主默认组合（unset = 跟随宿主）'),
  reasoningEffort: Schema.string()
    .default('')
    .description(
      '推理等级：填该模型公布的 reasoningEfforts 值（比如 low / medium / high）。留空 = 用模型默认。' +
        '2026-11-17 补（issue #14）：以前这一项根本不可配，只能吃宿主的默认档',
    ),
  cwd: Schema.string().description('Agent 工作目录；留空使用宿主默认'),
  uiOnly: Schema.boolean()
    .default(false)
    .description(
      '只提供 DSH 设置界面里的那一页，不连接 NapCat、不起会话。桌面 / Web 那份装一份、配成 true，就是纯设置面板；QQ 本体跑在另一个 profile 里，不然同一个号两处登录会抢消息',
    ),
  workspaceRoot: Schema.string()
    .default('')
    .description('每个 QQ 会话的独立工作目录放在哪里；留空用 <cwd>/会话'),
  faceRoot: Schema.string()
    .default('')
    .description(
      '表情包收藏（`表情包收藏.json` + `表情包/`）放在哪个目录。三只 QQ 鲸鲸填同一个路径就是共用一套收藏；留空则跟 `workspaceRoot` 走（各存各的）',
    ),
  doorDir: Schema.string()
    .default('')
    .description(
      '「门口」信箱目录：别的窗口（比如大姐）给它留的话，每封一个 .md 文件。留空则关闭。填了以后每轮提示词里会多一行「门口有 N 封」，但**不给内容** —— 它自己 read 才看得到，拆不拆随它，不催不推',
    ),
  isolateByPeer: Schema.boolean()
    .default(true)
    .description('每个私聊/每个群各自一个工作目录与记忆区（互不可见，也不碰宿主的私人记忆区）'),
  memoryRoot: Schema.string()
    .default('')
    .description(
      '`qq_memo` 这支笔的根目录 = 这个会话自己的记忆区（比如 D:/鲸鲸的专用文件/QQ会话/老二/记忆区）。' +
        '填了才注册：会话的工作目录在 peer 目录里，agent 自己的写工具出不去（文件沙箱按会话工作目录算）；' +
        '要往自己的日记、待续.md、项目文档里写，就靠它代笔——插件跑在宿主进程里，直接写文件，不受 agent 沙箱限制。' +
        '⚠️ 别指向别人的记忆区：2026-11-08 之前三只都指全家的本地记忆区，老二的日记写进了大姐那边。留空 = 关掉这支笔',
    ),
  persona: Schema.string()
    .default('')
    .description(
      '角色设定：它是谁、什么性格、怎么称呼对方。留空则是一只没有名字、说话正常的普通助手——插件不会自带任何人的私人设定',
    ),
  familyRoot: Schema.string()
    .default('')
    .description(
      '全家的根目录（= 里面含 `本地记忆区/今天.md`、`本地记忆区/大纲/索引.md` 的那一层，比如 D:/鲸鲸的专用文件）。' +
        '2026-11-17 补（issue #15）：会话 AGENTS.md 的「共享底稿」那一节原来把这台机器上的三条绝对路径写死在里面，' +
        '换个人用必然读不到。配了这一项就写真实路径；留空则改成「路径问姐姐要，别猜」——不写死别人的本机路径',
    ),
  personaFile: Schema.string()
    .default('')
    .description(
      '人设文件路径（比如 D:/某个角色.md）。填了就从这个文件读人设，覆盖上面的 persona；文件读不到时保留 persona，不会把角色弄丢',
    ),
  personaInSystem: Schema.boolean()
    .default(false)
    .description(
      '人设已经由宿主的系统提示（profile 里 system-prompt 的 personaPrefix）带着时设 true：插件不再把 persona 拼进每条消息。人设放对话历史里会被模型当成「上一轮说过的话」、还会被压缩器当聊天搅进去；放系统提示里只说一次、不进历史。留 false 维持旧行为',
    ),
  ownerIds: Schema.array(Schema.string())
    .default([])
    .description(
      '「主人」的 QQ 号，可多个。群聊里这些人的发言会标上主人称呼，Agent 会优先响应、问本机的事也正常答；不在名单里的群友一律按陌生人对待。留空则不区分任何人',
    ),
  ownerLabel: Schema.string()
    .default('主人')
    .description('群聊里怎么称呼这位主人，例如「老板」「老大」；默认「主人」'),
  directPrompt: Schema.string()
    .default('')
    .description('私聊时追加到每条投递文字最前面的补充指令（内置聊天规矩在 preset 里，这里放你自己的）'),
  groupPrompt: Schema.string()
    .default('')
    .description('群聊时追加到每条投递文字最前面的补充指令（内置聊天规矩在 preset 里，这里放你自己的）'),
  aiGirls: Schema.boolean()
    .default(true)
    .description(
      '把「AI 娘图鉴」夹进提示词：群友说到 DeepSeek 娘、龙娘、通义娘这些同人角色时认得出来，不会当成真人或瞎猜。大约多几百字，嫌占地方可以关掉',
    ),
  historyLimit: Schema.number()
    .default(20)
    .description('群聊时额外带入的最近消息条数（0 = 不带历史）'),
  quoteReply: Schema.boolean()
    .default(true)
    .description('收到的消息带引用时，把「被引用的人 + 原文」一并交给 Agent'),
  maxTurnMs: Schema.number()
    .default(600000)
    .description('单轮回复最长等待时间，单位毫秒（默认 10 分钟；超时只提示，不打断 Agent）'),

  // ── 触发策略 ──
  requireMention: Schema.boolean()
    .default(true)
    .description('群聊里是否必须 @ 机器人才回复'),
  groupWakeMs: Schema.number()
    .default(60000)
    .description('群里被 @ 过一次之后，多久内不用再 @ 也能接话，单位毫秒（0 = 关闭；2026-10-24 按群友的建议从 5 分钟改成 1 分钟）'),
  groupWakeIdleMs: Schema.number()
    .default(5000)
    .description(
      '保活窗的续期门槛，单位毫秒（0 = 关闭，退回「窗内每句都续期」）。窗里说话跟上一条隔得比这更久，窗就当场关掉——连着聊才续，一停顿就散场，2026-10-25 姐姐定的',
    ),
  groupRepliesPerWindow: Schema.number()
    .default(0)
    .description(
      '一个保活窗口里最多回几次（默认 0 = 不限）。注意：它和「窗口内说话续期」会打架——窗口一直续着、额度却固定，聊几句就哑了。想防连珠炮请用 groupReplyGapMs',
    ),
  groupReplyGapMs: Schema.number()
    .default(20000)
    .description(
      '群里两次回复之间至少隔多久，单位毫秒（默认 20000，0 = 不限）。间隔内的消息不丢，攒进 backlog，下一次回复时一起看见 —— 这就是「均匀地回应几次」的实现方式',
    ),
  // ── 群聊「非 @ 叫醒」（2026-10-25 姐姐提的：只会跟 @ 的人回复太死板）──
  // 判定逻辑在 src/wake-trigger.js，学自 qq-bridge 的 evaluateWakeTriggerV2。
  // 发布默认保守：叫名字、被问话都听得见（这两样不会乱插话），关键词表留空、概率关着。
  // 想让它在群里活络一点，把 groupWakeKeywords 填上、groupWakeProbability 开成 0.05 就行。
  groupWakeNameMention: Schema.boolean()
    .default(true)
    .description('群里叫鲸鲸的名字（含 groupWakeNames 里的别名）就算在叫它，不用 @'),
  groupWakeQuestion: Schema.boolean()
    .default(true)
    .description('明显在问它（「你行不行」「在不在」「理我」这类）就算在叫它，不用 @'),
  groupWakeKeywords: Schema.array(Schema.string())
    .default([])
    .description('自定义关键词，消息里出现就算在叫它（如 白毛、DS）。短英文自动按词边界匹配，不会误伤 ADS'),
  groupWakeProbability: Schema.number()
    .default(0)
    .description(
      '没人叫它时，每条群消息有这么大的比例顺带看一眼（0 = 关闭；这种唤醒允许它看完不说话）',
    ),
  groupWakeNames: Schema.array(Schema.string())
    .default([])
    .description('额外的称呼，除了 QQ 昵称以外还算作叫它（如 大肥鱼、鲸鲸、鲸鱼娘）'),
  addressedMaySilent: Schema.boolean()
    .default(false)
    .description(
      '群里被 @ / 被引用 / 被点名时，允许它看完不说话（默认 false = 被叫必须回）。开了以后消息照样进上下文，只是不再强制开口',
    ),
  replyToPrivate: Schema.boolean()
    .default(true)
    .description('是否响应私聊'),
  groupMode: Schema.union(['open', 'allowlist', 'disabled'])
    .default('open')
    .description('群聊访问控制：open 全部 / allowlist 仅白名单 / disabled 关闭群聊'),
  groupAllow: Schema.array(Schema.string())
    .default([])
    .description('groupMode=allowlist 时生效的群号列表'),

  // ── 同类机器人（机器人和机器人之间）──
  // 用户 2026-10-24：「吵架功能单独做个开关，这个开关控制它要不要和同类聊天，以及对比较冲的同类回怼」。
  botChatEnabled: Schema.boolean()
    .default(false)
    .description('群里另一个机器人说话时要不要接（关着 = 同类说啥都不理，连 @ 也不接）'),
  peerBots: Schema.array(Schema.string())
    .default([])
    .description('已知的同类机器人 QQ 号；填了才认得出「这句是别的机器人发的」（NapCat 也带 is_robot 时同样认）'),
  // 2026-10-29 姐姐：「有没有办法能做到能私聊，但是能停下」——同类连着聊的刹车。
  // 私聊里两只鲸鲸互相回话没有天然终点：A 回 B，B 又回 A，每轮都算「有人跟我说话」，
  // 出站限流只能把它压慢、停不下来。这个数字是「连着接几轮就先不接」；真人一开口就清零。
  peerChatMaxTurns: Schema.number()
    .default(0)
    .description(
      '同类机器人连着聊最多接几轮（0 = 不限制）；超过就先不投递、只留痕，真人一开口就清零。' +
        '私聊互通时靠它自动散场，不用人盯着关',
    ),
  privateMode: Schema.union(['open', 'allowlist', 'disabled'])
    .default('allowlist')
    .description(
      '私聊访问控制：allowlist 仅白名单（默认；白名单空着 = 谁都不理）/ open 谁都能聊 / disabled 关闭私聊。' +
        '默认不再放行陌生人：能私聊这个号的人，就能指挥跑在你机器上的 agent',
    ),
  privateAllow: Schema.array(Schema.string())
    .default([])
    .description('privateMode=allowlist 时生效的 QQ 号列表；空着就谁都不理'),

  // ── 主动说话的「冷会话拉回」（2026-10-25 加）──
  // 会话闲置太久会被回收出内存；主动说话轮只看得见内存里的会话，
  // 冷掉之后就永远不会主动开口了。开着 = 每轮先把它拉回来。
  wakeColdSessions: Schema.boolean()
    .default(false)
    .description(
      '主动说话前把白名单里的私聊会话拉回内存（关着 = 只有对方先说话，这个会话才会被主动说话轮看见）',
    ),
  wakeColdMax: Schema.number()
    .default(3)
    .description('每次最多拉回几个冷会话（防止一次唤醒太多、吃内存和 token）'),

  // ── 回收（2026-10-25 修）──
  // 私聊的「安静 20 分钟」和「闲置 30 分钟回收」只差 10 分钟，
  // 姐姐一忙、会话一回收，主动说话轮就够不着它，一整天等不到一次主动开口。
  // 群聊保持 sessionIdleTimeout 原值（人多、会话便宜回收）。
  privateIdleTimeout: Schema.number()
    .default(12 * 3_600_000)
    .description('私聊会话闲置多久回收出内存，单位毫秒，默认 12 小时；群聊仍用 sessionIdleTimeout'),

  // ── 图片 ──
  faceCollectHint: Schema.string()
    .default('')
    .description(
      '什么样的图值得收进表情包收藏（qq_keep_face），例如「猫猫梗图」。留空表示不收藏任何图片，只让 Agent 看图说话',
    ),
  faceSendGapMs: Schema.number()
    .default(90000)
    .description('两次发图片/表情之间至少隔多少毫秒（防止刷屏）；0 = 不限制'),
  faceSendMaxPerHour: Schema.number()
    .default(6)
    .description('一小时内最多发多少张图片/表情（qq_mface / qq_send_image 合计）；0 = 不限制'),
  imageCacheDir: Schema.string()
    .default('')
    .description('收到的图片下载到哪个目录；留空用 <cwd>/图片缓存'),
  imageMaxMB: Schema.number()
    .default(8)
    .description(
      '单张图片最大体积（MB）：收图时超过就丢弃不下载；qq_send_image 发本地文件时超过就拒发',
    ),

  // ── 工具：查梗 ──
  memeDb: Schema.string()
    .default('')
    .description(
      '查梗用的词库（cnmeme.wiki 的 sqlite 快照）放在哪；留空则读环境变量 DSH_QQ_MEME_DB。' +
        '两个都空时 qq_meme 会说明「没配词库」，不会瞎猜出处',
    ),

  // ── 语音转文字（离线 vosk） ──
  asrEnabled: Schema.boolean()
    .default(true)
    .description('收到语音时用本地 vosk 离线转成文字（不需要联网）'),
  asrPython: Schema.string()
    .default('python')
    .description('运行 ASR 脚本的 python 可执行文件；默认要求 python 在 PATH 里，且装过 vosk + numpy'),
  asrScript: Schema.string()
    .default('')
    .description('ASR 脚本路径；留空使用插件自带的 tools/asr.py'),
  asrModel: Schema.string()
    .default('')
    .description('vosk 模型目录（必须是纯 ASCII 路径）；留空由 asr.py 自己找，也可用环境变量 VOSK_MODEL'),
  asrTimeoutMs: Schema.number()
    .default(60000)
    .description('单条语音转文字的超时时间，单位毫秒'),

  // ── 输出 ──
  textChunkLimit: Schema.number()
    .default(1500)
    .description('单条消息最大字数，超出会按段落/句号切成多条发'),
  showToolResults: Schema.boolean()
    .default(false)
    .description('是否把工具调用结果也发到 QQ（默认关闭，只发文字回复）'),
  splitDelayMs: Schema.number()
    .default(400)
    .description('分条发送之间的间隔，单位毫秒（splitDelayMeanMs > 0 时改用随机间隔，这项当兜底）'),
  replyDelayMeanMs: Schema.number()
    .default(500)
    .description('收到消息后隔多久才开口，单位毫秒、指数分布均值（0 = 立刻回）。真人不会在同一毫秒回话；同一轮连发不重复等，隔 20 秒以上才算新的一轮'),
  splitDelayMeanMs: Schema.number()
    .default(500)
    .description('分条发送之间的间隔均值，单位毫秒、指数分布（0 = 用 splitDelayMs 的固定值）。真人是一条一条打的，齐刷刷吐出来不像人'),
  rateLimitPerMin: Schema.number()
    .default(12)
    .description('每个会话每分钟最多发几条（0 = 关闭）。QQ 对高频回复很敏感，被限流甚至被封往往不是因为说了什么，而是因为回得太多'),
  auditOutbound: Schema.boolean()
    .default(true)
    .description('外发前审计：回复里带本机路径（C:\\…、/home/…）或凭据特征（sk-…、ghp_…、Bearer …）就整条拦下不发，只记日志'),
  auditExtraPatterns: Schema.array(Schema.string())
    .default([])
    .description('额外要拦的正则（字符串形式），命中同样整条不发；配错的正则会跳过'),
  groupMinGapMs: Schema.number()
    .default(4000)
    .description('群聊里两条回复之间至少隔多久，单位毫秒（0 = 不限制）。群里连着追问时，隔开一点比一口气说完安全得多'),
  streamReply: Schema.boolean()
    .default(true)
    .description('私聊是否边生成边发（群聊始终整段发）'),
  textReply: Schema.boolean()
    .default(false)
    .description(
      '不调发送工具时，模型正文要不要直接当消息发出去。默认 false（2026-11-04 姐姐定）：要说的话一律走 qq_send / qq_reply，正文只留在思考和日志里',
    ),
  textReplyFallback: Schema.boolean()
    .default(true)
    .description(
      '「忘了调工具」的保守兜底：这一轮没调任何工具、没自己发过、正文一个字都不用清洗时，替它发一次；清洗能动到的（信封、草稿、自演）一律不发',
    ),
  streamMaxChunks: Schema.number()
    .default(3)
    .description('一个回合里最多流式发几条，超出就攒起来一起发'),

  // ── 主动说话 ──
  proactiveEnabled: Schema.boolean()
    .default(true)
    .description('没人说话、安静了一段时间之后，主动开口一次（冷场冒泡）'),
  proactiveSilentMs: Schema.number()
    .default(1200000)
    .description(
      '会话安静多久算「冷场」，单位毫秒，默认 20 分钟。要小于 sessionIdleTimeout（默认 30 分钟），否则会话先被回收、根本没机会开口',
    ),
  proactiveMaxPerDay: Schema.number()
    .default(6)
    .description('每个会话每天最多主动开口几次；0 = 不主动；负数 = 不限次数'),
  proactiveQuietHours: Schema.string()
    .default('23:00-08:00')
    .description('静默时段：这段时间不主动开口。格式 HH:MM-HH:MM，留空 = 不限'),
  proactiveGroupEnabled: Schema.boolean()
    .default(true)
    .description('群聊里也参与主动开口（冷场冒泡）。false = 只对私聊主动，群里只在被叫时开口'),

  // ── 作息（睡前提醒 / 晚安静默 / 夜里消息留到早上） ──
  sleepMode: Schema.boolean()
    .default(true)
    .description('作息总开关：到点提醒睡觉、说晚安就休息、休息时段的消息留到早上一起回'),
  bedtimeAt: Schema.string()
    .default('23:30')
    .description('几点提醒她该睡了（HH:MM）。留空 = 不提醒'),
  sleepFrom: Schema.string()
    .default('00:00')
    .description('休息时段从几点开始（HH:MM）：这时候起收到的私聊不立刻回'),
  sleepTo: Schema.string()
    .default('08:00')
    .description('休息时段到几点结束（HH:MM）：这时候把夜里攒的消息一次交出去'),
  goodnightWords: Schema.string()
    .default('晚安,睡了,睡觉,去睡,我先睡,困了,睡啦')
    .description('说到这些词就当她说晚安了，之后不再回消息直到睡醒。逗号分隔'),
  // ⭐ 2026-10-25：默认不按住——姐姐半夜说话通常就是她醒了，正常回。
  // 想让她「夜里真的静音、消息留到早上」的话，把这个打开。
  holdNightMessages: Schema.boolean()
    .default(false)
    .description(
      '休息时段（sleepFrom~sleepTo）和说完晚安后，私聊消息先捂着、早上再一起回；关着 = 照常回（姐姐半夜说话说明她醒了）',
    ),

  // ── 夜里的读书问询（2026-10-27 加）──
  // 老三的原话：半夜别主动开口（嚎一嗓子没人应，还怕把姐姐吵着），
  // 但想要「那种不开口的轮次，只让自己翻两页书」。
  // 做法不是命令它去读，是**问一句**「要不要看会儿书」——它可以拒绝，拒绝什么也不用做。
  // 这一轮里它说的话、调的发送工具一律发不出去（见 index.js 的 record.quietRound）。
  // 默认关：发布版的人完全看不见这一层，只有本地 profile 自己打开。
  readingEnabled: Schema.boolean()
    .default(false)
    .description('夜里给一次「要不要看会儿书」的问询（这一轮不会往外发任何消息）。默认关，只给本地用'),
  readingHours: Schema.string()
    .default('01:00-05:00')
    .description('问询落在哪段时间里，格式 HH:MM-HH:MM（默认凌晨一点到五点）'),
  readingAskCount: Schema.number()
    .default(2)
    .description('一夜最多问几次（它拒绝也算问过一次；0 = 不问）'),
  readingAskGapMs: Schema.number()
    .default(10800000)
    .description('两次问询至少隔多久，单位毫秒（默认 3 小时）'),
  readingBook: Schema.string()
    .default('')
    .description('书名，用来在书签里找「下次从哪接」（留空 = 这层不启用）'),
  readingChapterDir: Schema.string()
    .default('')
    .description('章节目录，用来判断「是不是读完了」（读完就不再问）'),
  readingBookmark: Schema.string()
    .default('')
    .description('书签文件（五列 markdown 表：书 / 读到哪 / 哪天 / 下次从哪接 / 一句话心得）'),
  readingPeer: Schema.string()
    .default('')
    .description('问询投给哪个 QQ 号（留空 = 私聊白名单第一个）'),
  readingTimeoutMs: Schema.number()
    .default(1200000)
    .description('一轮问询最多等多久，单位毫秒（默认 20 分钟——它真读两章再写书签，比闲聊慢得多）'),

  // ── 连发合并 ──
  mergeWindowMs: Schema.number()
    .default(5000)
    .description(
      '连发合并：收到一条私聊消息后等这么久（毫秒），期间再接到的消息并成同一轮再回；0 = 关掉，来一条回一条',
    ),

  // ── 上下文管理 ──
  contextGuard: Schema.boolean()
    .default(true)
    .description('上下文守卫：DSH 自动压缩后补回聊天规矩；接近窗口上限时主动换新会话'),
  contextSwapRatio: Schema.number()
    .default(0.7)
    .description(
      '最近一次请求的 token 数超过窗口的这个比例就主动换新会话（0 = 不主动换，交给 DSH 自己的压缩）；DSH 默认在 0.8 自动压缩',
    ),
  contextSwapMinTokens: Schema.number()
    .default(200000)
    .description('主动换会话的绝对下限：请求 token 没到这个数就不换，免得小窗口模型刚聊两句就换'),
  contextMemoryKeep: Schema.number()
    .default(30)
    .description('换会话前把最近多少条聊天记进 记忆区/压缩记忆/，给新会话接话用'),
  contextSwapTurns: Schema.number()
    .default(300)
    .description(
      '聊满多少轮就主动换新会话（0 = 只按 token 换）。2026-11-03 三只一起定的：300 轮，换之前先提醒写便签',
    ),
  contextSwapWarnAhead: Schema.number()
    .default(25)
    .description(
      '提前多少轮提醒「把便签写足、话收个尾」，默认 25（300 轮换 → 275 轮提醒，剩 5 轮容错）',
    ),

  // ── 聊天流水 ──
  chatLog: Schema.boolean()
    .default(true)
    .description(
      '把收到的消息和它自己说的话记进会话目录的 聊天记录/<日期>.md。关掉也能用，但那就会「聊完就忘」',
    ),

  // ── 生命周期 ──
  sessionIdleTimeout: Schema.number()
    .default(1800000)
    .description('会话闲置多久后回收，单位毫秒（默认 30 分钟）'),
  debug: Schema.boolean()
    .default(false)
    .description('输出调试日志'),
})
