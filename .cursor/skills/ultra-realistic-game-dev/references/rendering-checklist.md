# Rendering checklist
1. Decide bake vs real-time per light/effect; document it.
2. Offline GI bake: geometry + simplified materials, N spp, up to 5 bounces; lightmaps + probe grid; direct/indirect stored separately; debug toggle.
3. Sun shadow map at runtime to know where direct sun lands; dynamic shadow map for movers.
4. Player light: real-time direct + 1 estimated bounce; check occlusion in all areas (light leaks through new partitions).
5. Materials: PBR, wet vs dry, glazing, texture variation, decals (graffiti, grime).
6. Reflections: planar for water/puddles; probes for glossy surfaces; check visibility through doors from the mirrored camera.
7. Participating media: per-room haze, ray distance through volumes consistent across thresholds.
8. HDR → exposure → tone map → bloom → AA → lens/grain.
9. Detail: instanced debris with culling; limit what feeds shadows/bakes.
10. Verify at 1080p and 4K; compare against reference images side by side.
