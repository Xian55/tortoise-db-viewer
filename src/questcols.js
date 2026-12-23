// The XP and Rewards columns, the last two of every table that lists quests.
//   regTable([...cols, ...rewardCols], await withRewards(query(Q.Q_ZONE_QUESTS, [id])))
import { query } from "./db.js";
import { qQuestRewards } from "./queries.js";
import { itemIcon } from "./render.js";

// Adds xp and rewards to quest rows (or to the promise of them), by their entry.
export async function withRewards(quests) {
  const rows = await quests;
  if (!rows.length) return rows;
  const by = Map.groupBy(await query(qQuestRewards(rows.map((r) => r.entry))), (r) => r.quest);
  for (const r of rows) {
    const got = by.get(r.entry) || [];
    r.xp = got[0]?.xp || 0;
    r.rewards = got.filter((i) => i.entry);
  }
  return rows;
}

// What the quest always gives, then what it lets you pick from.
function rewardIcons({ rewards }) {
  if (!rewards.length) return "";
  const of = (role) => rewards.filter((i) => i.role === role);
  const choice = of("choice"), sure = [...of("reward"), ...(choice.length === 1 ? choice : [])];
  const pick = choice.length > 1 ? `<span class="muted">${sure.length ? "+ " : ""}1 of</span>${choice.map(itemIcon).join("")}` : "";
  return `<div class="item-icons">${sure.map(itemIcon).join("")}${pick}</div>`;
}

export const rewardCols = [
  { key: "xp", label: "XP", num: true, cls: "muted", hideEmpty: true, cell: (r) => (r.xp > 0 ? r.xp.toLocaleString() : ""), value: (r) => r.xp || 0 },
  // Best quality first, then the longer list. All icons, so hideEmpty would see no text.
  { key: "rewards", label: "Rewards", num: true, group: false, hideIf: (all) => !all.some((r) => r.rewards.length), cell: rewardIcons,
    value: (r) => (r.rewards.length ? Math.max(...r.rewards.map((i) => i.quality)) * 100 + r.rewards.length : -1) },
];
