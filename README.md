# 探险模式 · WebPVE

在本目录用 Node 24.5 执行 `npm ci` 和 `npm run dev`，访问 [本机游戏](http://127.0.0.1:8080/)。`npm test` 运行逻辑测试。`npm run build` 重新打包资源，执行 lint、类型检查并生成 dist，可用 `npm run preview` 预览。浏览器需要 HTTP 服务。项目直接使用 public 内的配置和素材，可将整个 webpve 目录独立复制运行。

## EFF 特效编辑器

执行 `npm run dev` 后访问 [特效编辑器](http://127.0.0.1:8080/eff_editor.html)。独立页面支持 v9 格式，文件下拉框列出 `public/effect` 中的特效。新建时选择首个素材，上传文件由浏览器直接读取，下载只生成本地副本。开发和构建前会自动运行 `npm run pack:magic`，从 `public/data/object.idx` 和 `object.pkg` 生成 `public/atlas/magic/default.png` 及带帧偏移和文件清单的 `default.json`。

- 拖动左侧图层改变文件顺序。层级值越小越靠前，同层级时列表靠下的图层覆盖上方图层。眼睛只控制预览。
- 点击节点会暂停并定位。新增节点默认取当前时刻的插值，时间已占用时自动选取可用时间。修改时间后按回车或移开焦点自动排序。Z 坐标保留在文件中，二维预览使用 X 和 Y。
- 空格切换播放，左右方向键步进 10 ms。滚轮缩放，拖动画布平移。下方的速度、重复和单次只控制预览。上方播放方式写入首个全局标志，游戏将非零值视为循环。第二个标志保留原始数值。场景对象 `0` 依赖游戏中的地图素材，编辑器显示占位提示。

## 操作和配置

- 方向键移动。后按的方向立即优先，松开恢复之前仍按住的方向。空格放糖泡，3 秒引爆，可连锁。
- 顶部数字键或小键盘 1 至 7 使用道具，也可点击格子。悬停可看道具说明及玩家资料。P 或 Esc 暂停，M 切换全部声音，Enter 继续或重玩。首次输入开始开场动画，窗口失焦暂停。
- 进入当前战区后，清空敌人才可离开。依次清完各战区后前往出口，第 20 关有两区，出口在第 9 列第 0 行，第 16 关在第 39 列第 27 行，第 17 关在第 39 列第 32 行，坐标从 0 起算。
- 右下角仓库显示本局背包。离开后可重新进入，离线版没有账号仓库和联网大厅。

编辑 [src/config.ts](src/config.ts)。更换地图、角色、等级或道具后重启开发服务或重新构建。当前地图为 `pve23_4.map`，也可切换到 `pve16_4.map`、`pve17_4.map`。

| 字段 | 含义 |
|---|---|
| player.image | 1 读取 object/player/player1.ini，按 player_z.ini 合成 10101 等部件 |
| player.nickname、level、hp、speed | 昵称、徽章等级、最大体力和每秒像素，40 像素一格。玩家数值沿用显式配置，等级表保留在 battle.levels |
| player.spawn、capacity、range、fuseMs | 出生点序号从 0 起算，糖泡上限、爆炸格数、引爆毫秒。fuseMs 位于顶层 |
| slots | 从左到右绑定 1 至 7，icon 为 errorPPP.ini 的道具 ID。新效果需在 src/skills.ts 实现对应字段 |
| rules | 离线伤害、免伤时间、掉落概率、速度换算、爆炸时长。hitEffect 默认 flash2.eff 金色光圈，可改为 baohuzhao.eff 球形罩 |

## 本轮客户端核对

[第 18 关管道实测画面](docs/pve18-pipe.png)

* NPC 使用 005bae70、005bb1e1、005bb686、005bb9f1 选邻格并消耗路径，进入邻格可重新选方向。005bb7f6 检查糖泡及目标，005bb33a 在路径不可用时返回方向 9。追踪时按需求对齐转弯。005bb932 实际使用格内 10 至 30 像素的窗口，未证明原版每一步都精确经过格心。
* 005d2f2b、005d2f96 在角色坐标 (+10,-44) 使用 playerArrow.eff 的 magic0128 和 magic0127。第 18 关顶层 17105 至 17114 由 GridAttr 控制遮蔽和进出。入管侧移居中为新增行为。
* 005f96cd、005f9dc9 在释放时筛选目标，005fa260、005fc5c7 计算范围，005fad25 创建动画。005eb147 读取 Delay，005f9ba1 复制到 +0x10，005f95bb 到期后调用 005fa2ac。21064 准备 1000 ms，火球开始下落即确定目标，再等 600 ms 扣血。重复减速沿用单个减速值并刷新时间。005a8f29 的底层速度增量可相加，未确认不同减速来源的完整互斥条件。
* gameUI.dll 1002b42f 读取 uiGame.py 的 framescheme，10004321 处理按键，1002a16b 选择按下、悬浮、正常、禁用四组帧。
* 第 23 关 battlefield_map1623.dat 引用了 errorPPP.ini 缺少的 21102 和 21105。保留原技能表条目，在构建时警告，运行时跳过这两项。补齐同版本 errorPPP.ini 和 GameCFG.ini 后重新构建即可。

第 20 关的多格物体仅记录左上锚点，延伸位置为零，按 mapElem.prop 展开。第 16、17 关仍校验负标记。

* 首次点击或按键允许浏览器开启声音。005c87b0 在 (320,280) 播放 ready.eff 与 ReadyGo.wav，计时超过 2000 ms 隐藏动画，超过 3000 ms 开始操作和生成 NPC。开场使用 flash2.eff 金色光环。
* map/mapDesc.py 提供配乐。第 20 关使用 mine.ogg，第 16、17 关使用 field.ogg。00610ba0 放泡为 X09_01.wav，00606f28 每次爆炸通知为 X10_01.wav，00606606 的死亡分支分别为玩家 X12_01.wav 与 NPC X35_01.wav。技能按 errorPPP.ini 中 SoundRes、SceneSoundRes、AffectSoundRes 分阶段播放。没有填音频的阶段保持静音。20034 的 sound/jujue.wav 本地缺失。M 控制全部声音。
* 00606f28 将中心和每条射线的力量独立加入格子。005f6ec1 与 005f6ef3 将火焰寿命初始化为 500 ms。00607899 和 00607ddc 在爆炸批次后检测角色中心及水平、垂直各偏移 3 像素的四个角，至少四点覆盖才尝试命中。00607a23 把中心格仍存活的火焰力量相加，取无符号 16 位，NPC 防御在求和之后只扣一次。005ad175 检查免伤状态。单纯走进残火不会持续扣血。后续爆炸可以使尚未免伤的目标吃到前一批残火。已命中的 NPC 有 3000 ms 免伤。死亡时移除 NPC 和扣血文字。
* 005b7d1b 使用前沿两端各 19 像素检查碰撞，005cfc10 在被阻挡时检查侧格和斜前格。滑动保留原朝向。005f3810 经 005f47a9 的模式 0xc、00608f40 和虚表 007a429c 的偏移 0x2c 定位到 00608f56，边缘容差为 6 像素。005f3810 在尝试越出当前战区时遍历整个区域创建 0xff 号红网，005f6ec1 使用第 6 类素材 object/flame/flame255_stand，伤害为 0。
* 00487360 初始化帧间隔为 300 ms，糖泡通过 005c4893 和 0042a680 累加时间。角色的 00425d60、00426010 和 00425f10 会把动作间隔设为 200 ms，00425020 在动作 4 时将时间增量翻倍，004262f0 推进帧。行走每帧 100 ms，待机每帧 200 ms，糖泡每帧 300 ms。各自可在 src/config.ts 调节。

离线实现将同一 10 ms 步中的引爆合为一个批次，火焰按 005f6ef3 在剩余时间小于 0 时移除。原客户端由通知分批，服务端时间、所有虚函数覆盖值和实际帧顺序尚未用原版回放校准。

## 配置解码与战区

[tools/battle.mjs](tools/battle.mjs) 对照 QQTSection.dll 的 FUN_1001abac、1001a749、1001a3fc 及 Client.exe 的 005e7320、005e7a33、00602f9b。末字节先与首字节异或，再从倒数第二字节向前逐字节与恢复后的下一字节异或，解压 zlib 并按 GBK 读取 XML。按 config/GameCFG.ini 检查原文长度。第 16、17 关长度分别为 11091、11608 字节。现有 49 份战场文件都能解压，1650 文件的 2404 字节与声明 2403 相差一字节，读取时对此文件单独校验结尾。

可直接查看原文或完整阵容，不用运行游戏。

```powershell
node --input-type=module -e "import {loadXml} from './tools/battle.mjs'; console.log(loadXml('battlefield_map1616.dat'))"
node --input-type=module -e "import {loadBattle} from './tools/battle.mjs'; console.dir(loadBattle('pve17_4.map').actors,{depth:null})"
```

config/Continue.ini 第四组包含 1616、1617。按 XML 顺序区分重复的 NPCID，记录每个 NPC 的形象、名称、出生点、独立边界、视野、HP、防御、速度、策略、仇恨门限和技能。技能数量为各 NPC 的技能条目总数。

| 地图 | 各区出生数 | 形象 ID | 技能数 | 技能 ID |
|---|---|---|---:|---|
| pve16_4 | 4、4、3、4 | 109 冰泡、110 火泡 | 21 | 21062、21063、21064、21098 |
| pve17_4 | 4、3、4、4 | 109 冰泡、110 火泡、111 卡牌战士、112 毒泡、113 卡牌队长 | 23 | 21062 至 21069、21071 |
| pve20_4 | 1、1 | 117、124 | 7 | 21075 至 21077、21085 至 21088 |

[开场](docs/pve20-ready.png) · [战区边界](docs/pve20-boundary.png) · [爆炸](docs/pve20-blast.png)

## 实现依据

下列地址来自 _code/Client_exe_dec_* 或 _code/Client_exe_static_*。Ghidra 没有导出完整函数时对照了 instructions.jsonl。

| 文件 | 核对内容 |
|---|---|
| [map.ts](src/map.ts) | v4 地图三层和五组坐标表，mapElem.prop v2。005eee22、005eecaf、005ef1aa、005ef20f 对应耐久、多格索引、玩家与火焰方向掩码。碰撞合并中层与顶层遮蔽格 |
| [game.ts](src/game.ts) | 006162f6、005e80b9、005e818f、005fcfd3 选择当前战区尚未生成的 NPC，并换算格中心。005b7c16 约束区内移动。005b8ecc、005e8279、005e801b 推进战区。005e823c 和 00615d81 检查是否已全部生成及出口坐标 |
| [npc.ts](src/npc.ts) | 00616143、005bad0c、005bad90 先检查边界，再将两轴距离分别整除 40 与 View 比较。005bbbff、005bc67a、005bade5 更新仇恨、战斗计时与策略。005bb686 随机邻格。005bb33a、005bb7f6 追踪并校验路径。005f10d3、005f125b、005f1410、005f14f0 搜索最多展开 500 次 |
| [skills.ts](src/skills.ts) | 005bbafa、005bbd73 至 005bbe9f、005bbeea、005bc02e、005bbb23 对应战斗状态、时间、HP、仇恨过滤、选择及定点施法。errorPPP.ini 提供初始等待、Tier 冷却、准备、陷阱、释放、命中、延迟、持续与重复次数。实现第 16、17、20 关所用技能及配置中七个道具 |
| [effect.ts](src/effect.ts)、[view.ts](src/view.ts) | 读取 v9 多轨 .eff，按轨道采样起止时间、帧间隔、位置、旋转、比例、颜色、透明度、混合和层级。保留 zuhe2.eff 的 2115 ms 完整轨道。火焰按右、上、左、下依次选 flame2 至 5 中段、6 至 9 末端，1 用于中心。遇阻提前收口 |
| [hud.ts](src/hud.ts) | _code/res/uiRes/uiGame.py 第 608 至 725、897 至 1014 行，uiMain.py、levelCFG.py。按 800×600 布置头像、生命、等级徽章、昵称、计时、七格道具、遮罩和按钮。按钮正常、悬停、按下、禁用对应帧 3、2、0、1。005ac606 与 005abe96 给出红色 HP-%d、12 像素、偏移 (-5,-60)、900 ms |
| [input.ts](src/input.ts) | 0048e000 读取方向、putBomb、useItem0..6 键位。按最后按下优先切换，10 ms 逻辑步内短按也保留一步。玩家换向不回正，NPC 仍沿格子寻路 |

## 资源效率

[tools/images.mjs](tools/images.mjs) 优先读取 public/object 下独立 IMG，否则从 public/data/object.idx 定位 object.pkg 并按需解压 DIMG。角色配方在 object/player，属性表在 object/mapElem，独立图标在 object/icon 和 object/number。public/level 存放地图和 mapDesc.py，public/config 存放关卡、道具和等级配置，effect、music、sound 分别保存特效、音乐和音效。

[tools/pack.mjs](tools/pack.mjs) 输出 public/cache/atlas.png 和 frames.json。以角色 4 为例，第 18 关使用 179 个 IMG 生成 641 帧，图集大小 3252483 字节。第 23 关使用 108 个 IMG 生成 457 帧，图集大小 2100437 字节。浏览器仅加载图集、清单、地图、属性和关卡音频。构建 dist 只发布运行时所需文件。

## 一致性边界与所需资料

- 配置、出生点、技能表及 UI 坐标已有本地依据。gameUI、Core、GFX、GFXOld 的导出用于核对组件桥接和渲染路径。当前没有证据表明还缺某个指定 DLL 才能解码这两关。
- 单人仇恨初值、NPC 速度换算及思考频率、Harm 接触伤害、状态叠加冲突和掉落采用离线规则。玩家输入优先级与碰撞手感按需求实现。尚未对原客户端逐帧校准。
- 005b5202、005b5244 能确认 flash2.eff 的创建和更新。005af4d7 可见另一种护罩。原版扣血到调用光圈的完整路径未证实，当前按免伤期显示金色光圈。宋体由系统提供，浏览器光栅化、混合和节点遮挡可能与原渲染器有差异。火焰图序按实际图像判别。
- 离线用清场后踏入出口代替服务器切关确认，未模拟多人、原版联网仓库和大厅。要校准这些部分，最有用的是同版本第 16、17 关带时间的输入与战斗回放、受伤和爆炸逐帧画面，以及战斗结算和道具命中相关的完整代码或事件记录。
- 其他关卡没有逐关验证。当前 errorPPP.ini 缺少其他战场引用的 21092、21099 至 21107，需相匹配的技能表。第 1 关可打包，资源包没有 player33.ini 引用的 cladorn13301，已跳过该装饰。其他地图仍可能因多格物体属性不一致或缺资源而中止，缺失技能会报告并跳过，不生成替代技能。
