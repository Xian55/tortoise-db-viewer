// The client tables the WoW: Forever dataset is built from: what fetch-forever.mjs downloads
// and where extract-forever-cache.mjs looks for hotfixes.
export const TABLES = [
  // items
  "Item", "ItemSparse", "ItemEffect", "ItemXItemEffect", "ItemSet", "ItemSetSpell",
  "ItemModifiedAppearance", "ItemAppearance", "ItemLimitCategory",
  "ItemXBonusTree", "ItemBonusTreeNode", "ItemBonus", "ItemNameDescription", // "of the Bear" and the like
  // what an item's budget comes to (lib/forever-items.mjs)
  "RandPropPoints", "ItemArmorQuality", "ItemArmorTotal", "ItemArmorShield", "ArmorLocation",
  "ItemDamageOneHand", "ItemDamageOneHandCaster", "ItemDamageTwoHand", "ItemDamageTwoHandCaster",
  "ItemDamageRanged", "ItemDamageThrown", "ItemDamageWand", "ItemDamageAmmo",
  // spells
  "Spell", "SpellName", "SpellMisc", "SpellEffect", "SpellLevels", "SpellPower", "SpellCooldowns",
  "SpellAuraOptions", "SpellCategories", "SpellShapeshift", "SpellTargetRestrictions", "SpellReagents",
  "SpellCastTimes", "SpellDuration", "SpellRange", "SpellRadius", "SpellItemEnchantment",
  "SkillLine", "SkillLineAbility", "Talent", "TalentTab", "SpellDescriptionVariables", "SpellXDescriptionVariables",
  // the world
  "AreaTable", "Map", "UiMap", "UiMapAssignment", "Faction", "FactionTemplate", "Creature", "GameObjects", "Lock",
  "CreatureDisplayInfo", "ChrRaces", "ChrClasses", "CharBaseInfo", "QuestXP",
  // file ids -> names (icons), and the client's own words for the stats
  "ManifestInterfaceData", "GlobalStrings",
];
