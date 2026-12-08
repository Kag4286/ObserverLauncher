# ObserverLauncher v12.0.0 Release Notes

**Player Inspector 3.0, Mod & Plugin Skin Support, Faster & Safer Backups, Cleaner UI, and Smarter Conflict Detection**

v12.0.0 is a major release focused on reliability, real-world modded/plugin server compatibility, and a redesigned Player Inspector 3D experience.

## What's New for Players & Hosts

- **Player Inspector 3.0 (Portrait 3D Stage & Armor Preview):**
  - Switched the 3D player preview to a taller portrait frame where the character model displays much larger and clearer, with **Idle / Walk / Run / Fly / Crouch / Wave / Hit / Swim** pose animations, **Outer** layer toggle, cape & Elytra support, and held items (including 3D shields).
  - Fixed 3D armor UV mapping, left-limb mirroring, and dark material lighting so vanilla and standard humanoid mod armor (including Netherite) render accurately.
  - Added **Inventory Snapshots** so you can capture and inspect player inventory/equipment states over time.
- **Multi-Mod & Plugin Skin Support:**
  - Automatically resolves custom skins and capes in priority order: **FabricTailor** (`fabrictailor:skin_data` in player `.dat`), **SkinsRestorer** (both Bukkit/Paper plugin and Fabric/Forge mod formats, including `.playerskin`, `.urlskin`, and `.customskin`), **Suiranoil SkinRestorer**, and **Mojang API**, with a source badge in the 3D preview.
- **Accurate Datapack & Mod Conflict Detection:**
  - Datapack duplicate warnings now compare actual non-tag data file overlap (`>= 50%`) instead of just top-level namespaces, eliminating false-positive warnings on add-on packs like *Dungeons and Taverns Overhaul*.
  - Content conflict banners are now scoped to the active sub-tab (**Plugins**, **Mods**, or **Datapacks**) and include clearer modpack/mod dependency UX.
- **Faster Archives, Configs & Leaner App:**
  - Upgraded ZIP/JAR reading & backup creation to streaming `yauzl`/`yazl` (lower memory usage on large worlds), TOML/YAML parsing to `smol-toml` and `yaml`, and curated the Local MCP Server to **30 core tools**.
  - Removed discontinued **Horizon** engine support (`horizon-rust/horizon` upstream offline).

## Notes & Compatibility

- Existing worlds, instances, settings, and backups upgrade automatically with no manual migration required.
- Prebuilt packages target Windows 10/11 (64-bit) and Linux `x86_64` (`.AppImage`).
