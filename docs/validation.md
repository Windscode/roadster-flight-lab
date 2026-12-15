# 2.0 验收与复现

[发布说明](release-2.0.md) · [开发环境](DEVELOPMENT.md) · [运行时代码](../dist/model-build.js) · [素材清单](../dist/asset-manifest.json) · [线上构建](https://windscode.github.io/roadster-flight-lab/availability.html)

## 先看结果

| 要核实什么 | 原始资料 | 应关注的限制 |
| --- | --- | --- |
| 动力学、能量与操纵 | [守恒与独立积分](../qa/science-2.0/dynamics.json) · [接触能量](../qa/science-2.0/contact-energy.json) · [轮胎耦合](../qa/science-2.0/wheel-coupling-sweep.json) · [冲击](../qa/science-2.0/wheel-impacts-sweep.json) | 设定工况的误差和时步敏感性。未获得实测轮胎和整车标定 |
| 装配、测量与控制 | [惯量与有界配平](../qa/science-2.0/allocation.json) · [时延矩阵](../qa/science-2.0/hover.json) · [完整着陆](../qa/science-2.0/control-delays.json) · [辨识](../qa/science-2.0/identification-sweep.json) · [估计](../qa/science-2.0/frame-sensing.json) | 独立数值解可以查实现误差。线性化结论限于悬停附近，实际着陆还受饱和与接触影响 |
| 航线、挑战与试飞 | [有限短跳](../qa/science-2.0/short-hops.json) · [空地接力](../qa/science-2.0/jump-grid.json) · [塔门](../qa/science-2.0/tower-network.json) · [试飞矩阵](../qa/science-2.0/range-matrix.json) · [接地加密](../qa/science-2.0/arrivals.json) | 通过检查表示满足报告中的数值约束，数据中包含失败任务。比较资源前先核对工况和终止原因 |
| 浏览器实际体验 | [会话与截图索引](../qa/browser-2.0/acceptance.json) · [连续驾驶](../qa/browser-2.0/harbor-drive.json) · [城市几何](../qa/science-2.0/harbor-city.json) | 采集设备、图形驱动、窗口、输入方法和画质决定结果。窄视口与触控模拟不衡量手机功耗和发热 |
| 复算、兼容和仓库完整性 | [数值和界面回归](../dist/release-validation.json) · [实验清单](../qa/science-2.0/index.json) · [线上文件散列](https://windscode.github.io/roadster-flight-lab/evidence-manifest.json) | 构建指纹标识程序字节。相同版本号不足以证明实验可直接复现 |

## 可操作的验收路径

1. 打开[五步入门](https://windscode.github.io/roadster-flight-lab/?view=school)，在有遮挡的道路上核对净空提示。试一次 W 加速、空格停车、H/E 离地、松手保持和 L 降落。切换相机、暂停和继续。检查四轮是否重新承重、是否有意外模式切换。
2. 在[空地接力](https://windscode.github.io/roadster-flight-lab/?view=jump)完成干湿地各一轮，导出两次记录。[逐步复盘](https://windscode.github.io/roadster-flight-lab/?view=review)中按起飞或接地事件对齐，找出最先出现的差异。轴功、回收、气源和余气要分别核对。关闭复盘要回到原车。
3. 在[工坊](https://windscode.github.io/roadster-flight-lab/vehicle-inspection.html?view=clearance)运动悬架并扫查间隙，导出当前构型。按[模型说明](vehicle-art.md)检查 GLB 轴向、轮心和空腔。对有动作的 GLB 用[动画导入检查](photography.md)核对每个源步。
4. 在[机架](https://windscode.github.io/roadster-flight-lab/frame-studio.html)移动载荷并重算配平，带入[试飞场](https://windscode.github.io/roadster-flight-lab/flight-range.html)，比较落点和支脚速度。把试飞包线导出后重新打开，先独立重算，再看一致性。原始记录与 CSV 各有用途，保留 JSON 才能再运行。
5. 在[控制器](https://windscode.github.io/roadster-flight-lab/?view=control)改变延迟或增益，分别看小信号判断和实际结果。检查公式越界、取消、限幅和无法配平的提示。关闭 WebGL 复测数值流程。

## 在本机复现

使用 Node.js 22 或更新版本。普通运行无需 npm 安装。DOM 和浏览器测试依赖分别安装，使用本机 Edge，或为 Playwright 指定已安装的 Chromium 通道。跨版本试验要能读取 Git 中的 `4028dc8` 及旧记录。

```powershell
npm ci --prefix tests/dom --ignore-scripts --no-audit --no-fund
npm ci --prefix tests/browser --ignore-scripts --no-audit --no-fund
npm run model:build
npm test
npm run test:static
npm run test:extended
```

`npm test` 是快速核对。`test:release` 运行发布回归并包含正常、禁用图形和渲染初始化失败的 DOM 场景。`test:extended` 还会执行其余顶层 `.test.mjs`。失败时按 `.runtime/release-tests/validation.json` 中的顺序和命令定位同目录下的日志。普通回归不会覆盖已提交的发布报告。

### 浏览器与实驾

在第一个终端执行以下命令。变更源码并重建指纹后重新启动服务。

```powershell
$env:ROADSTER_PORT='8210'
npm run serve
```

另一个终端可以只跑受影响项目，或者执行[完整浏览器计划](../scripts/browser-plan.mjs)。采集性能时应关闭离线渲染、其他高负载任务，保持相同浏览器、显示设置和显卡。

```powershell
node scripts/validate-browser.mjs range-grid review-city motion
npm run test:browser
npm run test:long-drive
```

- `HOST_URL` 默认为 `http://127.0.0.1:8210/`。`RFL_QA_ROOT` 默认是 `.runtime/browser-acceptance`。`HARBOR_OUTPUT` 默认是 `.runtime/harbor-drive`。浏览器按顺序运行。中断后用 `npm run test:browser -- --resume` 复核并跳过仍然匹配的项目。`--inspect` 可离线核查已有结果。
- [版本对照](../tests/browser/compare.mjs)在同一回环内存服务上以 A/B/B/A 顺序运行 1.4.0 和当前版。各次使用新浏览器配置，记录首次就绪、响应体字节数、地面和腾空期间的全部动画帧间隔。`hostAtReady.bodyBytes` 累计服务端至观察到就绪时已发出的成功 GET 响应体，含首页和 Worker，同一路径多次请求分别计数。`uniqueBytes` 对请求路径去重。二者都不含协议头，未启用压缩。`resourceBodyBytes` 只统计主文档已完成的子资源，并[扩充时间条目缓冲区](https://developer.mozilla.org/en-US/docs/Web/API/Performance/setResourceTimingBufferSize)来避免漏计。这项试验隔离网络波动，图形驱动缓存会保留，结果不能代表公网速度或所有机器的帧率。
- [持续驾驶](../tests/browser/harbor-drive.mjs)默认 1280 × 720、流畅档、雨后夜景，记录实际键盘请求、转弯和采样路径。观测窗口至少 150 s。CPU、GPU 和显示回调的时间含义不同。浏览器可能不提供 GPU 计时。
- [浏览器归档](../scripts/record-browser.mjs)保存会话摘要、原始压缩记录与挑选的截图。`.json.gz` 解压后是 JSON。整套本地截图和临时 GLB 留在测试输出目录。手机尺寸使用桌面浏览器模拟，手柄以输入映射和注入测试为主。

### 生成正式报告

以下命令用于发布候选。先完成[开发指南](DEVELOPMENT.md)中的构建和完整浏览器采集。使用带 NumPy 与 SciPy 的 Python，参考版本为 2.5.2 与 1.18.1。可通过 `PYTHON` 指定解释器路径。Blender 和 CoolProp 仅在重做对应素材或物性表时使用。

```powershell
npm run release:science
npm run release:validate
npm run release:browser
```

`release:science` 从头独立运行选定实验与两个 Python 参照解，核对运行时代码和生成脚本，再写入 `qa/science-2.0/`。它与完整回归会使用相同的本地临时报告目录，请依次运行。`release:validate` 全部通过才更新 `dist/release-validation.json`。`release:browser` 检查浏览器会话、驱动文件和长途驾驶，再写入 `qa/browser-2.0/`。修改运行时、手册静态图片或测试驱动后要重新生成受影响的记录。

### 提交、部署与线上检查

1. 核查 `git diff --cached --check`、许可证、截图和各报告的构建编号。提交候选，保留旧版本标签和恢复清单。
2. 在干净的工作树运行 `npm run release:pages`。命令校验运行时、证据、相对链接和 Git 中已提交的字节，创建 `.pages-site/`。已有目录会保留，需要先移到明确的备份位置。
3. 快进更新 `main`。[Pages 工作流](../.github/workflows/pages.yml)先复跑发布回归，再从提交构建站点。部署完成后在同一提交执行 `npm run release:live`。该命令默认读取线上站点。如本机设置了 `HOST_URL`，先清除该环境变量或将其改为项目的线上根地址。
4. 查看 `.runtime/live-check.json`，核对提交、Git 树、运行时与证据清单中的每一个文件。设定线上 `HOST_URL` 后用 `node scripts/validate-browser.mjs school jump range-grid` 复核真实页面。为线上测试选择单独的 `RFL_QA_ROOT`，保留本地性能样本。最后核实 GitHub 版本标签、下载内容和说明。
