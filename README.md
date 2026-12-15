# Roadster Flight Lab

[English](README.en.md) · **[进入城市](https://windscode.github.io/roadster-flight-lab/)** · [第一次飞行](https://windscode.github.io/roadster-flight-lab/?view=school) · [飞行手册](https://windscode.github.io/roadster-flight-lab/handbook.html) · [2.0 发布与下载](https://github.com/Windscode/roadster-flight-lab/releases/tag/v2.0.0)

一辆电动跑车，一座能从街面开到港口、也能飞越楼顶的城市。在 Vesper 练习起飞、翻转和着陆，或者换一组喷口，看看在同样的横风下还能不能停回目标圈。驾驶、挑战和控制实验共用固定步长的仿真，结果可以逐步回看。

[![Roadster 02 停在暮色下的滨海花园，来自游戏内摄影模式](qa/browser-2.0/photo/garden.png)](https://windscode.github.io/roadster-flight-lab/?view=photo&district=garden&weather=dusk&shot=tail)

*点击上图可在浏览器里打开同一机位。下方图片也来自实时场景。*

## 第一趟怎么飞

1. 打开[五步入门](https://windscode.github.io/roadster-flight-lab/?view=school)，或在首页点「进入城市」。用 **W / S** 前进、倒车，**A / D** 转向，**空格**制动。按 **C** 切换座舱与外部视角。
2. 到上方开阔处，按 **H** 启用飞行辅助。**E / Q** 升降，**W / S** 前后移动，**Z / B** 横移。松开升降键后观察高度如何稳定。按 **L** 回平并着陆，仍有水平速度时继续制动。
3. **M** 打开路线，**P** 暂停，**F8** 摄影，**Esc** 返回菜单。可用触控或手柄，按键可以重设。自由驾驶默认外接恒压供气，有限气源任务要预留落地和制动余量。

| 选一条路线 | 试试看 |
| --- | --- |
| [织桥街通勤](https://windscode.github.io/roadster-flight-lab/?view=traffic) | 跟车通过商街和高架，切进驾驶舱看雨刷、后视和制动灯。普通织桥街保留无车流环境。 |
| [180 m 空地接力](https://windscode.github.io/roadster-flight-lab/?view=jump) · [湿地](https://windscode.github.io/roadster-flight-lab/?view=jump&surface=wet) | 在黄线附近按 H 并松开 W，过第一道门后按 L，最后刹入停车框。两种路面独立计时。 |
| [手飞穿楼](https://windscode.github.io/roadster-flight-lab/?view=tower) · [自动选路](https://windscode.github.io/roadster-flight-lab/?view=gates) | 在同一批塔门练习净空与速度控制。给自动驾驶指定必经点，预演后再起飞，途中可以接管。 |
| [10 m 限气短跳](https://windscode.github.io/roadster-flight-lab/?view=short-hop) | 换气源、调整起飞控制，再看实际离地时间、落点和余气。 |

[![雨夜织桥街](qa/browser-2.0/streets/night-rain.jpg)](docs/city-art.md) | [![白天手动飞越楼间，接近第四座塔门](qa/browser-2.0/tower/crossing.jpg)](https://windscode.github.io/roadster-flight-lab/?view=tower&gate=G04)
--- | ---

## 拿一个问题做实验

**湿地需要提前多少米刹车？** 打开[逐步复盘](https://windscode.github.io/roadster-flight-lab/?view=review)，选「同速干湿地制动」，按制动时刻对齐。在这个示例里，制动时两车的纵向速度同为约 97.23 km/h，干地走了约 31.01 m，湿地约 58.23 m。移到踏板前沿，查看纵速、滑移和累计水平路程，再把记录导出。这是特定初态、输入和停车判据下的仿真值。[实验条件与复算](docs/replay-studio.md)

**喷口位置合适吗？** 在[车辆改装](https://windscode.github.io/roadster-flight-lab/?view=design)里调整配重、力臂或斜置角。用[车辆工坊](https://windscode.github.io/roadster-flight-lab/vehicle-inspection.html?view=clearance)扫查转向和悬架行程，检查喷口与轮组的间隙。还可以试涂装、分解机构并下载 GLB。

**为什么配平成功却会重着陆？** 从[机架工坊](https://windscode.github.io/roadster-flight-lab/frame-studio.html)带一套装配到[港区试飞场](https://windscode.github.io/roadster-flight-lab/flight-range.html)。[试飞包线](https://windscode.github.io/roadster-flight-lab/flight-range.html?study=envelope)能同时扫描两个参数。选择一对相邻的成功与失败样本，查看每只脚的下沉、滑速和行程，复算时再加密接触积分。

[![双喷口组与载荷装配](qa/browser-2.0/airframe/assembly.jpg)](docs/airframe.md) | [![港区试飞与着陆比较](qa/browser-2.0/range/evening.jpg)](docs/flight-range.md)
--- | ---

**控制器能承受多少延迟？** 在[系统辨识](https://windscode.github.io/roadster-flight-lab/?view=identify)里估计阀门时间常数和延迟，用另一组输入检验。到[高度控制器](https://windscode.github.io/roadster-flight-lab/?view=control)编写有界公式，比较不同采样率、横风与故障下的着陆。还可在[风场实验室](https://windscode.github.io/roadster-flight-lab/?view=lab)亲自操纵，或从[对照实验](https://windscode.github.io/roadster-flight-lab/?view=study)运行批次。

## 在本机运行

使用 Node.js 22 或更新版本。在仓库根目录执行下方命令，打开终端给出的地址。Windows 也可以双击 `启动试验场.cmd`。

```sh
npm run serve
```

网页运行无需安装依赖或打包。三维视景需要 WebGL 2，无法启用时仍可使用数值实验、正投影试飞和数据复盘。记录保存在当前浏览器，重要试验请导出。模型和页面变更后先运行 `npm run model:build`。快速验证用 `npm test`，完整步骤见[开发指南](docs/DEVELOPMENT.md)和[验收指南](docs/validation.md)。

## 模型与依据

Roadster 02 为本项目独立制作的概念车。公开资料用于形态与功能参考。轴距、质量、轮胎参数、喷口性能和控制律均为实验模型的选择，未取得厂方 CAD 或实车标定。模拟器使用 SI 单位、120 Hz 控制与按工况细分的刚体积分。逐项假设、失败案例和误差见下列文档。

| 方向 | 文档 |
| --- | --- |
| 车辆与推进 | [动力学与碰撞](docs/physics.md) · [气动](docs/aerodynamics.md) · [储气和热力学](docs/thermodynamics.md) · [车辆与工坊](docs/vehicle-art.md) |
| 城市与驾驶 | [城市制作](docs/city-art.md) · [车流](docs/traffic.md) · [道路驾驶器](docs/road-pilot.md) · [摄影与动画](docs/photography.md) |
| 飞行与控制 | [空中航线](docs/air-routes.md) · [空地接力](docs/jump-run.md) · [穿楼](docs/tower-trial.md) · [控制律](docs/height-control.md) · [辨识](docs/identification.md) |
| 装配与研究 | [机架动力学](docs/airframe.md) · [惯量与测点](docs/estimation.md) · [起落架](docs/frame-art.md) · [试飞与落震](docs/flight-range.md) |

[2.0 版本说明](docs/release-2.0.md) · [模型、Blender 影棚和影片下载](https://github.com/Windscode/roadster-flight-lab/releases/tag/v2.0.0) · [长期计划](docs/development-plan.md) · [发布验证](docs/validation.md) · [线上构建](https://windscode.github.io/roadster-flight-lab/availability.html) · [MIT 许可](LICENSE) · [第三方声明及音乐署名](THIRD-PARTY-NOTICES.md)
