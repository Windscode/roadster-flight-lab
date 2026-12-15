# Roadster Flight Lab

[中文](README.md) · **[Drive in Vesper](https://windscode.github.io/roadster-flight-lab/)** · [First flight](https://windscode.github.io/roadster-flight-lab/?view=school) · [Interactive handbook](https://windscode.github.io/roadster-flight-lab/handbook.html) · [Release and downloads](https://github.com/Windscode/roadster-flight-lab/releases/tag/v2.0.0)

Drive an electric roadster through a coastal city, lift off on cold gas and land on four wheels. Change the jet layout or write a height controller, then repeat the flight with the same wind and compare the outcomes. Driving, challenges and experiments use a fixed-step simulation. The interface and handbook are available in English and Chinese.

[![Roadster 02 at sunset, captured in the browser](qa/browser-2.0/photo/garden.png)](https://windscode.github.io/roadster-flight-lab/?view=photo&district=garden&weather=dusk&shot=tail)

*Select the image to open the same camera in photo mode. The screenshots below also come from the running application.*

## Your first drive

1. Start [First flight](https://windscode.github.io/roadster-flight-lab/?view=school) or enter the city. **W / S** drive forward or reverse, **A / D** steer and **Space** brakes. Press **C** to change camera.
2. Find open sky and press **H** for assisted flight. **E / Q** climb or descend, **W / S** move forward or back and **Z / B** move sideways. Release the climb key and watch the height settle. **L** commands a level landing. Brake if you still have speed on the ground.
3. **M** opens routes, **P** pauses, **F8** opens photo mode and **Esc** returns to the menu. The controls can be rebound. Touch and gamepads are supported. Free driving starts on an external pressure supply. Finite runs require enough air to land.

| Try a route | What to look for |
| --- | --- |
| [Weave Quarter traffic](https://windscode.github.io/roadster-flight-lab/?view=traffic) | Follow a commuter vehicle through the shopping district. Switch to the cockpit to see the rear camera, brake lights and wiper. The regular Weave start keeps the roads empty. |
| [Jump and stop](https://windscode.github.io/roadster-flight-lab/?view=jump) · [Wet surface](https://windscode.github.io/roadster-flight-lab/?view=jump&surface=wet) | Launch near the yellow line, command landing after the first gate and stop in the box at 180 m. Times are kept separately for each surface. |
| [Tower trial](https://windscode.github.io/roadster-flight-lab/?view=tower) · [Flight planning](https://windscode.github.io/roadster-flight-lab/?view=gates) | Fly a gate by hand. Ask the autopilot to route through the same opening, preview clearance and take over in flight. |
| [10 m short hop](https://windscode.github.io/roadster-flight-lab/?view=short-hop) | Change supply or valve timing. Compare actual airtime, landing error and remaining air. |

[![Rainy streets in Weave Quarter](qa/browser-2.0/streets/night-rain.jpg)](docs/city-art.md) | [![Hand-flying between towers toward gate G04](qa/browser-2.0/tower/crossing.jpg)](https://windscode.github.io/roadster-flight-lab/?view=tower&gate=G04)
--- | ---

## Questions you can test

**How much earlier should braking start on wet pavement?** In [Replay](https://windscode.github.io/roadster-flight-lab/?view=review), choose the dry and wet braking example. Align the runs at the pedal input. Both start braking at a forward speed of about 97.23 km/h. The car travels 31.01 m on dry pavement and 58.23 m on wet pavement. Scrub through slip and speed to see the difference build up. These distances apply to the simulated car, inputs and stopping rule in [this example](docs/replay-studio.md).

**Will the jets fit?** Change payload, moment arms or cant angles in [Car setup](https://windscode.github.io/roadster-flight-lab/?view=design). Sweep the steering and suspension range in the [Workshop](https://windscode.github.io/roadster-flight-lab/vehicle-inspection.html?view=clearance) to look for wheel interference. Try a livery, inspect the linkages or export a GLB.

**Can a balanced frame still land hard?** Take an assembly from [Airframe studio](https://windscode.github.io/roadster-flight-lab/frame-studio.html) to the [Flight range](https://windscode.github.io/roadster-flight-lab/flight-range.html). The [flight envelope](https://windscode.github.io/roadster-flight-lab/flight-range.html?study=envelope) sweeps two inputs. Choose neighboring pass and fail points. Compare sink speed, foot slip and strut travel, then repeat at a finer contact step.

[![Airframe assembly](qa/browser-2.0/airframe/assembly.jpg)](docs/airframe.md) | [![Side-by-side flight trials](qa/browser-2.0/range/evening.jpg)](docs/flight-range.md)
--- | ---

**How much delay can a controller tolerate?** Estimate valve response and delay in [Identification](https://windscode.github.io/roadster-flight-lab/?view=identify). Check the fit on a separate input. In [Height control](https://windscode.github.io/roadster-flight-lab/?view=control), write a bounded expression and compare landings under different sample rates, crosswinds and faults. Fly by hand in the [Wind lab](https://windscode.github.io/roadster-flight-lab/?view=lab) or run a batch in [Experiments](https://windscode.github.io/roadster-flight-lab/?view=study).

## Run locally

Use Node.js 22 or later. From the repository root, run the command below and open the printed URL. On Windows, `启动试验场.cmd` starts the server and opens the browser.

```sh
npm run serve
```

No build or package install is needed to play. The 3D views require WebGL 2. Numerical experiments, the projected flight range and data review remain available without it. Records stay in the browser. Export important trials before clearing site data.

The runtime is the hand-edited `dist/` tree. After runtime changes, run `npm run model:build` and `npm test`. The [development guide](docs/DEVELOPMENT.md) and [validation procedure](docs/validation.md) cover test-only dependencies and publishing.

## Scope and evidence

Roadster 02 is an original simulation concept. Public material informed its appearance and features. Geometry, mass, tire parameters, jet characteristics and control laws are modeling choices. There is no factory CAD or vehicle calibration. The simulation uses SI units, 120 Hz control and smaller integration steps when needed. Detailed engineering notes are in Chinese.

| Area | Technical notes |
| --- | --- |
| Vehicle | [Dynamics and impacts](docs/physics.md) · [Aerodynamics](docs/aerodynamics.md) · [Thermodynamics](docs/thermodynamics.md) · [Vehicle art](docs/vehicle-art.md) |
| City | [City art](docs/city-art.md) · [Traffic](docs/traffic.md) · [Road pilot](docs/road-pilot.md) · [Photography and animation](docs/photography.md) |
| Flight | [Air routes](docs/air-routes.md) · [Jump and stop](docs/jump-run.md) · [Tower trial](docs/tower-trial.md) · [Control](docs/height-control.md) · [Identification](docs/identification.md) |
| Assembly | [Frame dynamics](docs/airframe.md) · [Estimation](docs/estimation.md) · [Landing gear](docs/frame-art.md) · [Flight range](docs/flight-range.md) |

[2.0 release notes](docs/release-2.0.md) · [Models, Blender studios and films](https://github.com/Windscode/roadster-flight-lab/releases/tag/v2.0.0) · [Roadmap](docs/development-plan.md) · [Experiment results](qa/science-2.0/index.json) · [Browser checks](qa/browser-2.0/acceptance.json) · [Live build](https://windscode.github.io/roadster-flight-lab/availability.html) · [MIT license](LICENSE) · [Third-party credits](THIRD-PARTY-NOTICES.md)
