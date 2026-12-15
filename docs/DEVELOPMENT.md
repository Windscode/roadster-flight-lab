# 开发指南

工作目录是仓库根。运行时源码在 `dist/`，普通 HTTP 服务器就能运行。Node.js 22 或更新版本用于开发服务、离线研究和验证。不要先清空 `dist/`。版本与部署分别看 [package.json](../package.json)、[模型元数据](../dist/vehicle-models.js) 和 [线上身份](https://windscode.github.io/roadster-flight-lab/deployment.json)。

## 本地开始

```powershell
npm run serve
```

默认打开 [127.0.0.1 的 8080 端口](http://127.0.0.1:8080/)。PowerShell 中可提前设置 `$env:ROADSTER_PORT='8210'`。端口设为 `0` 时由系统分配并在终端显示。Windows 下 `npm start` 或双击 `启动试验场.cmd` 可同时打开浏览器。前台运行按 Ctrl+C 停止。另一终端运行 `npm run stop` 时会先检查脚本路径、进程和实例标识。

直接打开 HTML 文件会影响模块、Worker 和资源读取。静态站点可放在子目录。运行所需的脚本、车身和场景生成器、字体、音乐及许可均随项目提供。浏览器使用 WebGL 2。无法获得图形上下文时保留数值工具、已有记录和导出。

## 从用户动作找代码

| 入口 | 状态与数据流 | 主要验证 |
| --- | --- | --- |
| [app.js](../dist/app.js)、[应用外壳](../dist/app-shell.js) | 先启动语言、物理、记录与研究，再异步载入 [实时视图](../dist/main.js)。场景切换保留各自车辆与相机。界面层处理暂停、焦点、渲染资源和异步任务 | 启动、返回、图形丢失、无显卡、语言切换 |
| [输入映射](../dist/semantic-input.js)、[浏览器输入](../dist/browser-input.js) | 键盘、触屏和手柄映射到控制意图。物理按固定步读取，焦点变化或接管时释放按键状态 | 重绑定、组合按键、暂停与恢复、同一输入重放 |
| [物理入口](../dist/physics.js)、[内核](../dist/physics-kernel-319.js) | 入口完成参数、装配、能源与重置。内核负责固定步、控制器、受力和刚体推进。历史文件名中的 319 不是模型版本 | [模型说明](physics.md)、碰撞反例、守恒、控制交接 |
| [车辆](../dist/vehicle.js)、[街区](../dist/harbor/scene.js)、[风场](../dist/wind-room.js) | 各自创建场景资源，车辆消费遥测。碰撞布局、着色器细节、可见状态与灯光分开维护 | [车辆](vehicle-art.md)、[城市](city-art.md)、真实浏览器实驾 |
| [设计](../dist/design-study.js)、[包装体积](../dist/packaging-envelope.js) | 草稿先验证并推导干质量，装配只在初始化时提交。预览、配平、试验、工坊和驾驶共用 [安装定义](../dist/assembly.js) | 控件步距、反例、气源、方向、截面、GLB 和快照 |
| [上城推演](../dist/flight-planner.js)、[挑战](../dist/city-flight-challenge.js) | 在独立初态运行真实任务判据，练习复用普通输入。关闭练习恢复进入前状态 | 失败结局、触地速度、停车误差、余气、回放与恢复 |
| [研究面板](../dist/research-lab.js)、[执行器](../dist/experiment-worker.js)、[控制程序](../dist/flight-programs.js) | 从标准试验或操纵序列生成独立工况，批量执行放到 Worker。新增研究避免在渲染循环中长时间运算 | CLI 与浏览器结果一致，取消时丢弃迟到响应 |
| [高度控制图](../dist/bounded-height-controller.js)、[着陆任务](../dist/landing-challenge.js)、[系统辨识](../dist/identification.js) | 控制图只替换高度外环，受变量、运算和输出限幅约束。辨识把采集、拟合与留出验证分开 | 基准算法、扰动种子、退化工况、未见数据 |
| [实验记录](../dist/experiment-records.js)、[快照](../dist/simulation-snapshot.js)、[复现判定](../dist/experiment-reproduction.js) | 记录初态、参数、实际输入、事件、环境和版本。仅同模型、同构建、同几何的合格记录可做复现判定 | 完整性、损坏输入、过期结果、历史显式重算 |

### 机架、试飞与复盘

| 流程 | 源码与边界 | 重点复查 |
| --- | --- | --- |
| [机架试验台](../dist/frame-studio.js) | [质量与惯量](../dist/airframe-mass.js)、[控制分配](../dist/airframe-allocation.js)、[自由飞行](../dist/airframe-lab.js) 与 [观测器](../dist/airframe-observer.js) 共用 [装配](../dist/airframe-design.js)。台架没有地面 | [质心与配平](airframe.md)、[传感延迟](estimation.md)、[几何与喷流方向](frame-art.md) |
| [港区试飞场](../dist/flight-range.js) | 以上述装配加四脚起落架。[飞行](../dist/range-flight.js)、[支柱耦合](../dist/range-coupling.js) 与 [初次触地](../dist/range-arrival.js) 共用载荷。批量 [工况网格](../dist/range-grid.js) 调用同一求解路径 | [操纵与重演](flight-range.md)、着陆前速度、同刻多脚触地、步长加密、损坏文件 |
| [逐步复盘](../dist/review-panel.js) | [复算](../dist/review-solver.js) 恢复原始初态并重放输入。[时间轴](../dist/review-tape.js)、[实景](../dist/review-city.js) 与 [动效导出](../dist/review-motion.js) 只读复算结果 | [事件与采样](replay-studio.md)、复位、末态命令、曲线缺值、下载及 Blender 回读 |

### 修改物理模型

1. 写出能失败的短工况，声明 SI 单位、符号、质量口径、初始条件、适用域和预期量。车辆为右手坐标，X 向左，Y 向上，Z 向前。UI 标明角度、压力与车速采用的显示单位。
2. 通过实际轮端、接触面、气动力、风扇或喷口施加作用量。整车状态只在初始化或显式恢复时可替换。控制器、场景动画和摄像机不能为车辆供应未记账的力或位移。
3. 固定步 120 Hz。影响碰撞的子步要按时间积分，不用最后一个微步代表整步。[资源增量](../dist/step-resources.js)给驾驶、任务、留存记录和图表提供同一口径。把传感器观测和仿真真值分开。
4. 同步检查 [参数边界](../dist/assembly.js)、材料或设备质量、初态、执行器列、能量、遥测、记录恢复和文档。新增状态需要明确历史来源。无法推断的初态应拒绝重算并说明缺口。
5. 从解析值、独立积分或独立求解器建立交叉检查。重复运行同段代码只能测可重复性。对碰撞等敏感问题同时给出失败样本、输入扰动和步长趋势。

### 修改界面、城市或车型

- 先确定入口、空状态、失败后的返回路径、键盘焦点和触屏手势。关闭、切换场景、取消任务、窗口失焦后不能保留控制输出。移动端检查竖屏与横屏。图形不可用时只禁用有真实图形依赖的操作。
- 保持中文和英文。固定文案可在 [本版词典](../dist/i18n-release-200-en.js) 登记，动态组件可显式读取 `getLanguage()`。原始数据、协议键、记录名和哈希不经过翻译。
- 批处理重复构件，把每帧动作限制在必要的部件。驱动视野、灯光、相机遮挡和碰撞几何分别检查。视觉天气与轮胎附着独立，改变二者的任务要显式列出两项配置。
- 新的资产要有来源、单位、授权与复现方式，更新 [许可表](../THIRD-PARTY-NOTICES.md)。保留生成脚本和需要在线读取的紧凑文件。离线 Cycles 场景、导出中间件、录屏放 `.runtime/` 或正式发布附件。不要把真实截图和离线渲染混标。
- 性能应同时看首启、长时间运动中的帧间隔、GPU 开销、渲染像素与内存。装载时的编译尖峰单列。固定画面截图不能证明持续驾驶流畅。

## 离线实验

```powershell
npm run research -- --preset coast --out .runtime/coast.json
npm run research -- --preset dry-air --out .runtime/gas.json
npm run research -- --plan .runtime/gas.json --out .runtime/recomputed.json
```

`brake` 扫描抓地参数。`brake-regen`、`coast`、`attitude`、`hover` 分别做回收、松油制动、姿态稳定和供给方式对照。`dry-air` 比较同为 50 bar 截止的理想气体与 HEOS。`tank-systems` 同时改变热交换和截止策略，不能把差异全归为状态方程。详见 [热力学](thermodynamics.md)。`--plan` 接受标准研究包，现场轨迹、装配方案、辨识档案各有独立的导入入口。

## 检查与交付

```powershell
npm run model:build
npm test
npm run test:static
npm ci --prefix tests/dom --ignore-scripts --no-audit --no-fund
npm ci --prefix tests/browser --ignore-scripts --no-audit --no-fund
npm run test:release
```

构建脚本更新 [运行时代码指纹](../dist/model-build.js) 与 [本地资产清单](../dist/asset-manifest.json)。源码校验使用原始字节。重建后需重启本地服务以刷新 `/health` 和开发预览标识。发布前运行扩展验证、真机浏览器和已提交文件核对，完整流程见 [验收与证据](validation.md)。

- `scripts/` 包含静态服务、研究 CLI、构建、验证、离线资产和发布工具。
- `tests/` 按功能保留回归。旧编号说明反例的引入时间，实际运行版本由报告声明。DOM 测试默认查找 `tests/dom/node_modules/jsdom/lib/api.js`，也可用绝对路径环境变量 `JSDOM_MODULE_PATH`。
- `qa/fixtures/`、`tests/fixtures/` 和 `publication/` 是受控输入。`qa/browser-2.0/` 为审核后的浏览器报告及抽样证据。`qa/science-2.0/` 留存匹配构建的独立实验结果与来源散列。临时输出由 `.gitignore` 隔离。历史比较需要完整 Git 历史，浅克隆可用 `git fetch --unshallow --tags`。
- `art/` 中有手册取景、训练场画面和离线制作脚本。静态资产和动效分别用 [车型检查](../scripts/verify-roadster-glb.py) 和 [逐帧回读](../scripts/verify-motion-glb.py) 验证，详见 [制作流程](vehicle-art.md)。
- `.runtime/` 为本地可再生输出。`.pages-site/` 为从提交生成的站点，开发无需改它。已存在的站点目录会被保留，需移至明确的备份位置后再生成。
