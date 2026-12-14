// Everything on the level 60 Warlock checklist (WoW: Forever, Horde).
// ev: keys the Warlock Sixty addon records (see addon/WarlockSixty/WarlockSixty.lua). An item with
// ev ticks itself when every key has a time inside the item's period (today, this week, or ever).
// w: a shopping/turn-in list shown under the item, one entry per ev key in the same order.
// ah: Auctionator searches (plain item names). Any item that has them gets an "AH list" button in
//     the in-game checklist, which makes a shopping list called "JB: <title>". With w, they are the
//     names on that list in the same order; a plain name search also finds a writ named after the
//     item. tools/addon-data.mjs copies them into the addon.
// v: unconfirmed for Forever ("verify" tag). h: a suggested habit, not a game daily.

export const SECS=[
 {id:"once",name:"One-time",sub:"Do these once per character."},
 {id:"weekly",name:"Weekly",sub:"Clears every Tuesday at reset."},
 {id:"daily",name:"Daily",sub:"Clears every day at reset."}
];

export const GROUPS=["Class and mount","Attunements and keys","Gear and quests","Reputation","Professions and Legacy","PvP"];

export const ITEMS=[
 {id:"dreadsteed",ev:["spell:dreadsteed"],s:"once",g:0,t:"Dreadsteed epic mount",n:"Mor'zul Bloodbringer, then Scholomance, then the summoning ritual in Dire Maul West."},
 {id:"doomguard",ev:["spell:doom"],s:"once",g:0,t:"Ritual of Doom (Doomguard)",n:"Talk to Daio the Decrepit in the Blasted Lands. The chain ends with \"Suppression\": capture a Doomguard Commander in the Tainted Scar. The demons there are level 59–60 elites, so bring a group. A Forever guide lists \"Suppression\" as a level 60 quest, but the other steps come from Classic.",v:1},
 {id:"legacy",s:"once",g:4,t:"Reset and respend Legacy points",n:"At your class trainer, swap any leveling picks for level 60 ones."},
 {id:"dualspec",s:"once",g:0,t:"Set up raid and PvP/solo specs",n:"Dual spec costs 50g at your class trainer."},
 {id:"gold",s:"once",g:0,t:"Bank gold for epic riding",n:"Guides disagree on the cost: 900g or 1,000g for riding, plus 200g per mount. You may not need it if you have the Dreadsteed.",v:1},
 {id:"ony",ev:["has:drakefire"],s:"once",g:1,t:"Onyxia attunement (Drakefire Amulet)",n:"\"Warlord's Command\" from Warlord Goretooth in Kargath, Badlands."},
 {id:"ubrs",ev:["has:seal"],s:"once",g:1,t:"Seal of Ascension (Upper Blackrock Spire)",n:"Starts from an Unadorned Seal of Ascension, which drops at random in Lower Blackrock Spire."},
 {id:"crescent",ev:["has:crescent"],s:"once",g:1,t:"Crescent Key (Dire Maul)",n:"Opens Dire Maul's West and North wings."},
 {id:"brooch",ev:["has:brooch"],s:"once",g:1,t:"Brooch of the Wardens (Barrow Deeps)",n:"You need it for Barrow Deeps' last 3 bosses. Reforge it with Watchers reputation."},
 {id:"oldquests",s:"once",g:2,t:"Turn in quests you saved for 60",n:"Quest XP doesn't turn into gold at 60. Since November 10, though, many level 48+ quests pay gold directly."},
 {id:"t05",s:"once",g:2,t:"Tier 0.5 questline",n:"Ends with Lord Valthalak in Upper Blackrock Spire and awards a Legacy point.",v:1},
 {id:"blackmaw",s:"once",g:2,t:"First clear: Blackmaw Hold",n:"New dungeon in Azshara."},
 {id:"shaper",s:"once",g:2,t:"First clear: Shaper's Terrace",n:"New dungeon in Un'Goro Crater."},
 {id:"prebis",s:"once",g:2,t:"Pre-raid gear set",n:"Get spell hit first, then spell damage and crit. Pix Xizzix sells pre-raid pieces for Undermine Reals."},
 {id:"shardbag",s:"once",g:2,t:"Big Soul Shard bag",n:"Raids use a lot of shards on Soulstones, Healthstones and Shadowburn.",v:1},
 {id:"writ-gz",ev:["q94265","q94289","q94313","q94277"],s:"once",g:2,t:"Expert writs: Gadgetzan (4)",n:"Each writ can be turned in once per character. Fly to Gadgetzan. All four NPCs are in town, within a few steps of each other.",w:["Goblin Rocket Fuel: Alchemist Pestlezugg (50.9, 27.0)","Gyromatic Micro-Adjustor: Jhordy Lapforge (52.3, 26.9)","White Bandit Mask: Vizzklick (51.0, 27.4)","Truesilver Rod: Spigot Operator Luglunket (52.4, 28.4)"],ah:["Goblin Rocket Fuel","Gyromatic Micro-Adjustor","White Bandit Mask","Truesilver Rod"]},
 {id:"writ-dw",ev:["q94319","q94337","q94346","q94355","q94328"],s:"once",g:2,t:"Artisan writs: Deadwind Pass (5)",n:"Each writ can be turned in once per character. Fly to Stonard and ride west. Hastings (47.0, 75.3) takes four. Calliard (48.0, 68.2) is a short ride north. Buy each writ and its item on the AH first.",w:["Draught of Detect Demon: Hastings","Gnomish Alarm-O-Bot: Hastings","Runic Leather Headband: Hastings","Tuxedo Jacket: Hastings","Mithril Spurs: Calliard"],ah:["Draught of Detect Demon","Gnomish Alarm-O-Bot","Runic Leather Headband","Tuxedo Jacket","Mithril Spurs"]},
 {id:"writ-bl",ev:["q94317","q94326","q94353","q94335"],s:"once",g:2,t:"Artisan writs: Blasted Lands (4)",n:"Each writ can be turned in once per character. Kum'isha the Collector (51.9, 35.5) takes all four. Ride south from Stonard, right after Deadwind Pass.",w:["Dreamless Sleep Potion","Radiant Belt","Runecloth Bag","Green Lens: one source says Hillsbrad instead, so check before buying"],ah:["Dreamless Sleep Potion","Radiant Belt","Runecloth Bag","Green Lens"]},
 {id:"watchers",s:"once",g:3,t:"The Watchers",n:"They sell level 60 rings, and their reputation reforges the Brooch. Most of it comes from Barrow Deeps."},
 {id:"guardians",s:"once",g:3,t:"Guardians of Hyjal",n:"Rousing Seed Pod at Revered, tabard at Exalted."},
 {id:"hyjalzone",s:"once",g:3,t:"Finish the Mount Hyjal zone",n:"Includes \"Top of the Post\", which rewards a Hyjal Postal Satchel and Clasp."},
 {id:"durotar",s:"once",g:3,t:"Durotar Supply and Logistics",n:"Turn in loot crates west of the Crossroads for reputation and Merchant's Favor."},
 {id:"books",s:"once",g:3,t:"Turn in library books",n:"Give 35 books to Owen Thadd in Undercity."},
 {id:"frostwolf",s:"once",g:3,t:"Frostwolf Clan to Revered",n:"Unlocks the Frostwolf Howler mount horn (about 200g) from Jekyll Flandring.",v:1},
 {id:"profs",s:"once",g:4,t:"Professions to 300",n:"Skill 150, 225 and 300 each give a Legacy point."},
 {id:"camp",s:"once",g:4,t:"Set up camping",n:"Craft a Camp Feature for a shared campsite."},
 {id:"darkspear",s:"once",g:5,t:"Play Battle for the Darkspear Islands",n:"New 15v15 battleground. The Horde fights as the Darkspear Raiders."},
 {id:"rank3",s:"once",g:5,t:"Reach PvP rank 3",n:"Ranks 3, 7, 10, 13 and 14 each give a Legacy point.",v:1},
 {id:"indemand",ev:["indemand"],s:"weekly",t:"In Demand weekly (Pix Xizzix, Booty Bay)",n:"One quest a week for an Undermine Satchel. Its objective varies, for example Dire Maul or Blackrock Spire bosses. It drops from your log at reset. While you're there, spend Undermine Reals before you reach the 250 cap."},
 {id:"fieldhonor",ev:["fieldhonor"],s:"weekly",t:"Field of Honor PvP weekly",n:"Wizzik Dustfizz in Gadgetzan. Gives 300 Honor and 500 Rank Points, and some weeks a Legacy point. The objective changes each week."},
 {id:"barrow",ev:["raid:barrow"],s:"weekly",t:"Barrow Deeps",n:"10-player raid, 8 bosses."},
 {id:"hyjal",ev:["raid:hyjal"],s:"weekly",t:"Hyjal Summit",n:"20-player raid, 13 bosses."},
 {id:"onyraid",ev:["raid:onyxia"],s:"weekly",t:"Onyxia's Lair",n:"40-player raid. In Forever it resets weekly, not every 5 days."},
 {id:"mooncloth",s:"weekly",t:"Craft Mooncloth (4-day CD)",n:"Tailoring 250+ cooldown (4 days, not Tuesday reset). Pops up automatically when ready or within 4 hours of coming off cooldown."},
 {id:"rankcap",s:"weekly",t:"Hit the Rank Points cap",n:"Rank Points have a weekly cap.",v:1},
 {id:"dungeon",ev:["dungeon"],s:"daily",t:"Run a level 60 dungeon",n:"For Undermine Reals, pre-raid gear and Watchers or Legacy progress. You can reset dungeons at most 5 times an hour.",h:1},
 {id:"ubrs-run",ev:["kill:drakkisath"],s:"daily",t:"Upper Blackrock Spire run",n:"Farm pre-raid gear and General Drakkisath, who counts toward the Blackrock Legal Records version of the In Demand weekly. Someone in the group needs a Seal of Ascension.",h:1},
 {id:"bg",ev:["bg"],s:"daily",t:"Play a battleground",n:"Earns Honor and Rank Points toward the weekly cap and progresses the Field of Honor quest.",h:1},
 {id:"shards",s:"daily",t:"Restock Soul Shards and reagents",n:"Carry enough for a Soulstone, Healthstones and a night of raiding.",h:1},
 {id:"ah",s:"daily",t:"Check mail and the Auction House",n:"Collect sales and look for cheap pre-raid gear or materials.",h:1}
];

/** Done before this checklist moved to the hub, so a new board starts with them ticked. */
export const DEFAULT_DONE = { dreadsteed: true, ony: true, legacy: true, dualspec: true, gold: true, blackmaw: true, shaper: true, shardbag: true };
