# Third-party notices

The [runtime credits](dist/CREDITS.md) list the packaged libraries, fonts and radio recordings. [The project MIT licence](LICENSE) covers the original code, authored geometry, atlases and documentation. Each bundled dependency keeps its own terms.

- Three.js r180, including local ES module imports and examples, retains [the authors' licence](dist/vendor/THREE-LICENSE.txt). The SMAA pass and shader also retain [the SMAA notice](dist/vendor/SMAA-LICENSE.txt) and [upstream hashes](dist/vendor/smaa-source.json).
- The vendored cannon-es module retains [its original licence](dist/vendor/CANNON-LICENSE.txt).
- [Barlow Condensed](https://github.com/jpt/barlow) and [Orbitron](https://github.com/theleagueof/orbitron) are local WOFF2 fonts. The respective OFL texts accompany [Barlow](dist/assets/fonts/barlow-LICENSE.txt) and [Orbitron](dist/assets/fonts/orbitron-LICENSE.txt).
- Ten audio recordings have [individual credits](dist/assets/music/CREDITS.txt) and [source links, modifications, checksums and recording licences](dist/assets/music/manifest.json). Retain the recording-specific CC BY notices when redistributing attributed tracks, including in captured footage. The credits preserve the creator's disclosure for 《岁月的痕迹》.
- The numerical air tables come from offline calls to [CoolProp](https://coolprop.org/fluid_properties/fluids/Air.html). See the [model notes](docs/thermodynamics.md) for references and reproducible generators. Blender, CoolProp, jsdom, Playwright and Khronos glTF Validator are authoring or verification tools. No separate installation of these tools is needed for playing.

Version 2.0 ships original vehicle, city, environment and wind-lab artwork. For historical files removed from this release, follow the [1.4.0 notices](https://github.com/Windscode/roadster-flight-lab/blob/v1.4.0/THIRD-PARTY-NOTICES.md) and each historical asset's original manifest.
