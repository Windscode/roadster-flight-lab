# Roadster Flight Lab

Read the current task, working tree, [development guide](docs/DEVELOPMENT.md) and [roadmap](docs/development-plan.md). Check the actual running build and relevant tests when historical notes disagree. Preserve unrelated edits, historical tags, recovery manifests and licenses.

## Development

- `dist/` contains hand-edited runtime source. Serve it with `npm run serve` on Node 22 or newer. No front-end build or runtime package installation is needed. Keep URLs relative for GitHub Pages.
- Make the smallest coherent change that solves the problem. When replacing a workflow, remove superseded entry points and adjust its users. Keep public text in Chinese and English. Check keyboard, touch and the numerical path when applicable.
- Use metres, seconds, kg, newtons and radians internally. The right-handed vehicle axes are +X left, +Y up, +Z forward. UI and data exports must identify units. The authoritative driver, simulations and replay run at 120 Hz. Do not use hidden pose correction, undeclared thrust or resource credit.
- Physical state drives the renderers. Keep model assumptions, unmeasured parameters, collision approximations and limits visible. Attribute new third-party content. Asset recipes belong in `art/` or `scripts/`, working renders and large intermediate files in `.runtime/`.
- Add a small reproducible case for regressions. Refresh runtime identity with `npm run model:build` after changing runtime code, styles, markup or assets. Use focused tests plus `npm test` and `npm run test:static`. Real graphics, audio, touch, performance and platform claims need corresponding native runs.
- `.gitattributes` preserves exact bytes. Avoid unrelated line-ending or encoding rewrites. Keep pinned test dependencies out of runtime. Historical test filenames identify where a regression originated.

## Publication

For a release, follow [the validation guide](docs/validation.md). Full numerical and DOM checks, browser evidence and committed static contents must match the same build. Versioned QA is regenerated deliberately. Earlier archives remain at their tags. The Pages workflow verifies the committed bytes. Publish only when authorized, use fast-forward updates, and compare the live deployment identity and runtime to the intended commit.
