// A quest's XP where the source has no RewXP column (both cmangos world DBs): the server
// works it out from the gold a max-level player gets instead, and so do we. The rate climbs
// with the quest level from 60 to 65. Quest::XPValue in cmangos' QuestDef.cpp, which gives
// a quest without a level of its own no XP.
export function questXp(level, moneyMaxLevel) {
  if (!(moneyMaxLevel > 0) || !(level > 0)) return null;
  const tenths = level <= 60 ? 6 : 12 * (Math.min(level, 65) - 60); // copper per 10 XP
  return Math.round((moneyMaxLevel * 10) / tenths);
}
