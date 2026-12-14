
WarlockSixtyDB = {
	["chars"] = {
		["Testlock - Forever"] = {
			["activeWeekly"] = {
			},
			["class"] = "WARLOCK",
			["ev"] = {
				["dungeon"] = 1797300121,
				["has:drakefire"] = 1797300000,
				["indemand"] = 1797300000,
				["kill:drakkisath"] = 1797300061,
				["q94265"] = 1797300000,
				["raid:onyxia"] = 1797300000,
				["spell:dreadsteed"] = 1797300000,
			},
			["level"] = 60,
			["log"] = {
				[1] = {
					["npc"] = "Alchemist Pestlezugg",
					["q"] = 95001,
					["t"] = 1797300000,
					["title"] = "In Demand - Blackrock Legal Records",
				},
				[2] = {
					["npc"] = "Alchemist Pestlezugg",
					["q"] = 94265,
					["t"] = 1797300000,
					["title"] = "Craftsman's Writ - Goblin Rocket Fuel",
				},
			},
			["profs"] = {
				[1] = {
					["max"] = 300,
					["name"] = "Engineering",
					["rank"] = 300,
				},
				[2] = {
					["max"] = 300,
					["name"] = "Tailoring",
					["rank"] = 265,
				},
			},
			["raids"] = {
				["barrow"] = {
					["locked"] = true,
					["progress"] = 2,
					["resetAt"] = 1797700219,
					["total"] = 5,
				},
				["onyraid"] = {
					["locked"] = true,
					["progress"] = 1,
					["resetAt"] = 1797700219,
					["total"] = 1,
				},
			},
			["reps"] = {
				["frostwolf"] = {
					["cur"] = 8000,
					["max"] = 21000,
					["name"] = "Frostwolf Clan",
					["standing"] = 7,
				},
				["guardians"] = {
					["cur"] = 1500,
					["max"] = 6000,
					["name"] = "Guardians of Hyjal",
					["standing"] = 5,
				},
				["watchers"] = {
					["cur"] = 4200,
					["max"] = 12000,
					["name"] = "The Watchers",
					["standing"] = 6,
				},
			},
			["seal"] = {
				["gem1"] = true,
				["gem2"] = false,
				["gem3"] = true,
				["unadorned"] = false,
			},
			["updated"] = 1797300121,
		},
	},
	["checks"] = {
		["ah"] = {
			["a"] = 1797300061000,
			["d"] = true,
		},
		["bg"] = {
			["a"] = 1797300151000,
			["d"] = false,
		},
		["dungeon"] = {
			["a"] = 1797300091000,
			["d"] = false,
		},
	},
	["diag"] = {
		["addon"] = "1.7.0",
		["build"] = "1.60.1.71346",
		["errs"] = {
			["QUEST_TURNED_IN: simulated API change"] = {
				["msg"] = "QUEST_TURNED_IN: simulated API change",
				["n"] = 1,
				["t"] = 1797300061,
			},
			["blocked by WoW: SimulatedProtectedCall() (last JB action: PLAYER_ENTERING_WORLD, 0s earlier)"] = {
				["msg"] = "blocked by WoW: SimulatedProtectedCall() (last JB action: PLAYER_ENTERING_WORLD, 0s earlier)",
				["n"] = 1,
				["t"] = 1797300061,
			},
		},
		["errsFor"] = "1.7.0",
		["features"] = "checklist on, revive on (2 picks)",
		["gamepad"] = "1",
		["iface"] = 16001,
		["spellbook"] = "GetSpellTabInfo: 2 spells",
		["toc"] = 16001,
	},
	["knownWeekly"] = {
		[95001] = "indemand",
		[95002] = "indemand",
	},
	["opt"] = {
		["checklist"] = true,
		["clClosed"] = {
		},
		["mm"] = 200,
		["raidBuffs"] = true,
		["revive"] = true,
	},
	["revive"] = {
		["Testlock - Forever"] = {
			[1] = {
				["icon"] = 141500,
				["id"] = 5500,
				["k"] = "spell",
				["name"] = "Sense Demons",
			},
			[2] = {
				["icon"] = 233001,
				["id"] = 99001,
				["k"] = "item",
				["name"] = "Mote Gatherer",
				["use"] = 99002,
			},
		},
	},
	["v"] = 1,
}
WarlockSixtyBoard = {
	["checks"] = {
		["bg"] = {
			["a"] = 1797299400000,
			["d"] = true,
		},
		["legacy"] = {
			["a"] = 1797127200000,
			["d"] = false,
		},
		["shards"] = "not a record",
	},
	["custom"] = {
		["m0sim00001"] = {
			["a"] = 5,
			["s"] = "weekly",
			["t"] = "Farm Major Healing Potions",
		},
		["m0sim00002"] = {
			["a"] = 6,
			["ah"] = {
				[1] = "Wicked Leather Bracers",
				[2] = "Gift of Arthas",
			},
			["ev"] = {
				[1] = "q94347",
				[2] = "q94320",
			},
			["n"] = "Added directly on the checklist page.",
			["s"] = "once",
			["t"] = "Custom AH writs (2)",
			["w"] = {
				[1] = "Wicked Leather Bracers: Miranda (EPL)",
				[2] = "Gift of Arthas: Adon (EPL)",
			},
		},
	},
}
