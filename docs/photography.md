# 从试跑到成片

[港湾取景](https://windscode.github.io/roadster-flight-lab/?view=photo&district=garden&weather=dusk&shot=tail&format=16:9) · [逐步复盘](replay-studio.md) · [试飞场](flight-range.md) · [整车制作](vehicle-art.md) · [机架制作](frame-art.md)

## 拍一张没有仪表的照片

1. 在车外视角驶到合适地点，按默认键 F8 或点摄影按钮。摄影暂停现场。镜头跟随车辆位置和水平航向，车辆本身保留侧倾与俯仰。可在按键设置中重新绑定。
2. 从前侧、尾部、侧影、低机位、俯瞰、街景开始构图。拖动画面环绕，滚轮或双指改变距离。方向键每次转 4°，按住 Shift 改为 1°，加减键改变距离。双击取景框可恢复机位。
3. 焦距按感光面长边 36 mm 折算，范围 18–100 mm。要弱化近大远小的透视，先拉远再增大焦距。拍高楼时先尽量保持相机水平，再用垂直移轴移动天际线。移轴范围为画幅宽高的 ±36%，相机倾斜 ±25°，曝光补偿 ±2 EV。这里只计算几何投影和曝光，未模拟光圈、快门和镜头畸变。
4. 打开三分线，选择横幅、方形、竖幅或 21∶9。画面上方是实际输出像素。渲染器在当前画质的像素预算内保留整数画幅，均衡、高、极高的长边上限分别为 1600、2048、2560 像素。狭窄街道会自动收近镜头，距离小于 1.1 m 时暂停保存，旋转镜头后可恢复。
5. 点「导出 PNG」或在取景框获得焦点时按回车。构图变化后会先更新反射等缓冲。输出只含三维画面，取景线、菜单和文字不会进入文件。按 Esc 或摄影快捷键退出。切换到其他窗口会中止驾驶输入。

[相机计算](../dist/photo-optics.js) · [交互与输出](../dist/photo-mode.js) · [实机检查](../tests/browser/photo.mjs)

## 带到 Blender

在[复盘](https://windscode.github.io/roadster-flight-lab/?view=review)选择「数据与导出 → 三维动画 · GLB」。默认截取当前曲线窗口靠近光标的一段。选择 A 或 B，核对各自的**源步号**。例如 72–528 包括两端共 457 个状态，时长 3.8 s。可直接写步号或在希望的位置设入点和出点。每段上限 60 s。跨复位、换装时分开导出，避免生成穿越街区或机构突然伸缩的假动作。

- **保留车辆位移**适合追车、飞越和落地。导出坐标减去首帧的世界 X 和 Z，保留世界 Y。若要让两次试验共用世界原点，把各自的 `origin` 加回根节点外层。取消勾选时根节点位置固定，保留世界姿态，适合观察转向、悬架和尾翼。当前工坊的漆色、涂装与录制时可能不同。
- **试飞场**在「导出」选择选中试飞的全程机构动画。使用甲板坐标，保留预载、飞行和着陆。动画时间减去 `zeroTimeS` 才是相对放飞的试验时间。四支脚和弹簧按各自的采样行程显示，超出机械范围的读数截断到行程上限。`source.peakStrokeM` 是物理子步峰值，`renderedPeakM` 是采样并限制行程后的峰值。两者可以不同。
- 两种导出均为单文件 [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.pdf#page=89)，单位为米、秒，+Y 向上，车辆无旋转时 +Z 向前、+X 向左。Blender 导入器自行换轴。把项目帧率设为 120 fps 再导入，时间线从第 0 帧开始。每五步取一帧得到 24 fps 实时播放。保留每一步并改用 24 fps 则得到 5 倍慢放。

### 可复查的信息

根节点的 `extras.motion` 中有构建标识、源记录、步号范围、时间基准和事件。Roadster 的车身四元数、车轮行程、转向、尾翼、摇臂与连杆来自逐步复算。高速轮轴在相邻步间补转角关键帧，避免四元数短弧表现为倒转。密封裙使用相对形变目标，权重由各柱的行程范围归一化，法线沿用基面。风扇相位从零开始，仪表与灯具材质保持首帧。城市、甲板、喷流、力箭头和碰撞体需在其他场景中处理。

动画只保留表现机构所需的数据。继续复算请保存原始 JSON，比较受力和资源请使用同一源步的 CSV。浏览器预览、不同渲染器的灯光与 PBR 外观可能有差异。

### 交叉检查

在仓库根目录，按[开发说明](DEVELOPMENT.md)安装浏览器测试依赖并启动服务。下面最后一步需要带 `bpy` 的 Python。也可以用 `blender --background --python scripts/verify-motion-glb.py -- roll.glb --all --blend roll.blend`。为避免覆盖工作，先指定一个全新的输出文件名。

```sh
node tests/motion.test.mjs
node tests/browser/motion.mjs
python scripts/verify-motion-glb.py roll.glb --all --blend roll.blend --report roll.json
```

[求解器对照](../tests/motion.test.mjs)重建机构并检查 GLB 轨道。[浏览器下载检查](../tests/browser/motion.mjs)用 Khronos 校验器核查文件和嵌入资源。[Blender 验证](../scripts/verify-motion-glb.py)比较换轴后每个受控节点的局部平移、线性变换和形变权重，并可把事件写成时间线标记。导入误差描述的是格式转换精度，与车辆动力学的建模误差分开评估。

## 重现三段离线镜头

[2.0.0 发布页](https://github.com/Windscode/roadster-flight-lab/releases/tag/v2.0.0)提供滚转、制动和机架落震三条无声 MP4。每张输出帧以一个实算步为中心。影片按 30 fps 播放，每 4 步取一帧为实时、每 2 步为半速、每步一帧为四分之一速。相机、场地和布光由 [Cycles 脚本](../art/render-motion.py)另建。车身、车轮与支脚沿用 GLB 动作。影片用于检查结构运动，不代表实时画面或帧率。

下载 `RFL-Motion-v2.0.0.zip` 并解压。`v2.0.0/` 中是正式部署后导出的四条动作和逐步核对结果。影片的制作时间早于最终轮胎修正，重现镜头请使用 `sources/` 里的原始动作，来自构建 `bbe0ce11`。每段的来源、关键事件和镜头时序见附件内的 `PRODUCTION.md` 与 `film-index.json`。

在解压目录内运行以下命令，先单独检查离地、倒置和接地姿态。完整影片可去掉 `--ticks`，改用新的输出目录，并准备带 libx264 的 FFmpeg。只需 PNG 序列时加 `--frames-only`。

```sh
blender --background --python art/render-motion.py -- sources/roll.glb --take roll --ticks 0,130,210,345,530,900 --width 800 --samples 6 --device CPU --output preview/roll
```

[Roadster 02 静态影棚](vehicle-art.md)使用工坊 GLB，并附带可直接打开的 Blender 工程。两种工作流都只在离线制作阶段依赖 Blender。
