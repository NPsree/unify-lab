# Glass Lab refactor — 14 November 2026

## Files

- `glass-clean.frag`: 145-line readability-only baseline. Removes dead/commented experiments; retains optical equations, sample ordering, uniforms, tint, and loop behaviour. Use this first to check visual equivalence.
- `glass-optimized.frag`: safe-first optimisation: one texture sample in the undistorted centre, skip fragments outside the shape, hoist wavelength-invariant work out of the spectral loop, hoist UV scale, preserve the optical equations with a slightly different function interface, clamp asin arguments for numerical robustness.
- `glass-fast.frag`: same as `glass-optimized.frag`, but additionally computes the Snell-angle differences with sine/cosine identities and square roots, avoiding per-wavelength `asin`, `sin`, `cos` and `tan`. May behave a little differently near geometric singularities due to floating-point rounding.

## Using the files

1. Keep your currently working file as a backup, e.g. `cp shaders/glass.frag shaders/glass-original.frag`.
2. Copy ONE of the supplied files over `shaders/glass.frag`.
3. Run your existing `./run.sh` (which should call `qsb` before Quickshell).
4. Compare at identical values of `cornerRadius`, `mu`, `thickness`, `b`, `colours`, `blendWidth`, `contrast`, `tintParams`, and identical background.

No change to `shell.qml` should be needed: the uniform names and order were preserved, including the unused `blurRadius` property.

## Important limitations

- The GPU-side compiled result has NOT been tested in this environment: `qsb`/`glslangValidator` are not installed here. The refactor was numerically checked with a CPU implementation; the optical expressions were mathematically matched across representative rays.
- Use an integer-like value `colours >= 2`. The optimized versions explicitly convert it to an integer.
- The `asin()` input is clamped near the boundary for stability; the fast version also clamps the Snell ratio. This avoids undefined results outside the physical domain, but it cannot repair a physically invalid ray model.
- Both optimized variants retain the original model's `tan(2*(theta-beta))` singularity (in `glass-fast.frag`, the equivalent `cos(2*delta)` denominator). Ray crossings/inversion can still occur.
- Per-wavelength texture lookup still scales with `colours` across the refractive edge region. Achieving a large additional speedup may require reducing/adapting the wavelength sample count or precomputing a mapping LUT.

## Benchmarks on YOUR machine

Benchmark with identical settings (preferably a moving background) and compare screenshot plus GPU/frame timing. Try `colours` of 16, 32, 64, 128. The different shaders may have different register pressure and GPU cache behaviour. Fewer arithmetic instructions does not automatically guarantee a proportionate FPS improvement.
