# ObserverLauncher v12.1.0 Release Notes

**Player Inspector 3.0 Visual Polish: Armor Trims, Enchantment Glint, Zero Z-Fighting, and In-Game 3D Held Items & Shields**

v12.1.0 upgrades the 3D Player Inspector so armor, enchantments, tools, and shields look faithful to Minecraft in-game.

## What's New

- **Full Armor Trim Support:**
  - Armor pieces with trims (Minecraft 1.20+ and 1.20.5+ Data Components) now render their trim pattern and material color directly on the 3D model, supporting all vanilla trim patterns and all 11 materials (Quartz, Iron, Netherite, Redstone, Copper, Gold, Emerald, Diamond, Lapis, Amethyst, and Resin, including darker variants when trim and armor share the same material).
- **Animated Enchantment Glint:**
  - Enchanted armor, weapons, tools, shields, and innate-glint items (such as Enchanted Golden Apples and Nether Stars) now display a smooth animated purple shimmer masked strictly to opaque pixels.
- **Crisper Armor & Zero Z-Fighting:**
  - Fixed dark armor sets (like Netherite) appearing crushed black by matching armor texture lighting directly to the player skin renderer, and added proper dye tinting for leather armor.
  - Eliminated Z-fighting flicker across helmet, collar, shoulders, inner thighs, boots, and enchantment overlays.
- **In-Game 3D Held Items & Shields:**
  - Held tools, weapons, and items are now rendered as 1-pixel-thick 3D voxel models held at authentic third-person angles instead of flat 2D stickers.
  - Shields now feature a pixel-art oak-plank and iron-rim texture with a rear wooden handle mounted naturally along the forearm.

## Notes

- Existing worlds, instances, settings, and backups carry over automatically.
