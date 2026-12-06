// Parsed RXP guide -> the intermediate form (src/ir.mjs) plus a report of
// everything that was not carried over one to one. Nothing is guessed: an id the
// data does not know is quoted by name or the line becomes a `task`/`note`, and
// the report says so.

import { parseCondition, andOnly, onlyText, condsMeet, onlyMeet, CLASSES, playersOf, condFor } from "../cond.mjs";
import { plain, parseName } from "./parse.mjs";
import { baseItemSoldBy, goalPlaced, worldToZone, zoneName, areaOf, zoneIdNamed, findNpc, questOpenTo, questEndPlaced, journalPlace, eliteOf, innNamed, areaNamed, flightNamed, itemSourcedOn } from "../data.mjs";
import { render, shorten } from "../emit.mjs";
import { bare, questOf } from "../ir.mjs";
import { resolveObjective } from "../objective.mjs";

const IGNORED = new Set([
	"target", "mob", "unitscan", "itemcount", "macro",
	"skipgossip", "skipgossipid", "disablecheckbox", "is", "item", "addquestitem",
	"itemStat", "zone", "link", "line", "solo", "enabledungeon",
	// A map pin without an arrow; a deathskip step's "done once alive again" (Polestar's
	// `die` ends there anyway); a button that opens another guide; a guide's quest-id swap
	// (read before the steps, `conversions` in convertGuide).
	"pin", "showwhiledead", "clicknext", "convertquest",
]);
// `.xpto60`: done once the XP held plus the XP of the quests ready to hand in reach level
// 60, which Polestar cannot count: the player ticks it.
const XPTO = ["xpto60", "xpto60hc", "xpto60alliance", "xpto60horde"];
const TASKS = new Set(["hs", "home", "fp", "fly", "deathskip", "abandon", "destroy", "cast", "equip", "bankdeposit", "bankwithdraw", "stable", ...XPTO]);
// What RXP shows for a task command written without text.
const TASK_TEXT = { stable: "Stable your pet", ...Object.fromEntries(XPTO.map((n) => [n, "Get enough XP to reach level 60"])) };
// `.blastedLands`: the items the five Blasted Lands collection quests take together
// (RXP counts down for the quests already handed in; Polestar cannot, so the full set).
const BLASTED_LANDS = [[8396, 14], [8394, 11], [8392, 6], [8393, 6], [8391, 5]];
// RXP's commands that accept (`.daily`, `.acceptmultiple`) or hand in (`.dailyturnin`,
// `.turninmultiple`) several quests: one `.accept` / `.dailyturnin` line each.
const MULTI = { daily: "accept", acceptmultiple: "accept", dailyturnin: "dailyturnin", turninmultiple: "dailyturnin" };
// What a line says in English: a translated guide (locale.mjs) keeps it in `en`, so
// every decision on words reads the English and only the shown text is translated.
const enText = (l) => (l.en ?? l.text) || "";
// A label as Polestar takes it: letters, digits, `-` and `_`.
// "Gadgetzan. Buy level 45 drink if needed", "the Undercity", "Southshore if you are far
// away" -> the place alone.
const placeOf = (text) => String(text || "").replace(/(?:[.,;:!(]|\s+(?:if|after|when|once|unless|otherwise|or|and|to|for)\s).*$/i, "").replace(/^the\s+/i, "").trim() || null;
const labelOf = (text) => String(text || "").trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || null;
// RXP's quest conditions on a step -> Polestar's `when` predicate and its `!`.
// RXP skips the step unless one of the quests named holds.
const WHEN_OF = {
	isOnQuest: ["onquest", false], isNotOnQuest: ["onquest", true],
	isQuestTurnedIn: ["turnedin", false], isQuestComplete: ["complete", false],
	isQuestNotComplete: ["complete", true], isQuestAvailable: ["available", false],
};
// Goals Polestar checks off in an `along` step (not tasks, gotos or visits). Not
// accepts or hand-ins: the route passes an along step at once, and a quest not
// taken then would hold its later goals.
const ALONG_KINDS = new Set(["kill", "collect", "complete", "buy", "note"]);
const PLACE_KINDS = new Set(["kill", "collect", "interact", "use", "complete"]);
const GROUP_KINDS = new Set(["accept", "turnin", "complete", "kill", "collect", "interact", "use"]);
// Every rank's spell of each profession, by id; Anti-Venom is a First Aid recipe.
const PROFESSION_SPELLS = {};
for (const [prof, ids] of Object.entries({
	"Alchemy": [2259, 3101, 3464, 11611], "Blacksmithing": [2018, 3100, 3538, 9785], "Enchanting": [7411, 7412, 7413, 13920],
	"Engineering": [4036, 4037, 4038, 12656], "Herbalism": [2366, 2368, 3570, 11993], "Leatherworking": [2108, 3104, 3811, 10662],
	"Mining": [2575, 2576, 3564, 10248], "Skinning": [8613, 8617, 8618, 10768], "Tailoring": [3908, 3909, 3910, 12180],
	"First Aid": [3273, 3274, 7924, 10846, 7934, 7928, 7929, 10840, 10841, 18629, 18630, 3275, 3276, 3277, 3278],
	"Cooking": [2550, 3102, 3413, 18260], "Fishing": [7620, 7731, 7732, 18248],
})) for (const id of ids) PROFESSION_SPELLS[id] = prof;
const PROFESSION_BASE = new Set([2259, 2018, 7411, 4036, 2366, 2108, 2575, 8613, 3908, 3273, 2550, 7620]);
const PROFESSIONS = new Set(["Mining", "Herbalism", "Skinning", "Alchemy", "Blacksmithing", "Enchanting", "Engineering", "Leatherworking", "Tailoring", "First Aid", "Cooking", "Fishing"]);
const GAME_TAGS = new Set(["classic", "tbc", "wotlk", "cata", "mop", "df", "retail", "forever"]);
// Whether RXP lists the guide on Forever (GuideWindow's IsGuideActive & GuideLoader):
// compatible with Forever (`#forever` or `#classic`, when any game tag is present), its
// header's `#season`, `#phase` and `#xprate` as variantShown reads them, no `#som`, and a
// header `<<` some character meets (RXP skips the guide otherwise: `<<sod`). RXP keeps
// the first line of a tag; a line with `<<` holds for some characters only and hides nothing here.
export function guideShown(header) {
	if (header.faction && parseCondition(header.faction).never) return false;
	const seen = new Set();
	let hasGameTag = false, gameOk = false;
	for (const flag of header.flags || []) {
		const [, name, args] = flag.match(/^(\S+)\s*(.*)$/) || [];
		if (!name || args.includes("<<")) continue;
		const low = name.toLowerCase();
		if (GAME_TAGS.has(low)) {
			hasGameTag = true;
			if (low === "forever" || low === "classic") gameOk = true;
		}
		if (seen.has(low)) continue;
		seen.add(low);
		if (low === "som" || !variantShown({ name: low, args })) return false;
	}
	return !hasGameTag || gameOk;
}

// RXP's variant tags: `#hardcore` steps only in hardcore mode; `#ssf` (buy at a
// vendor) or `#ah` (look at the auction house) by RXP's self-found setting, off
// by default, as here unless `selfFound`.
const dropTags = (selfFound) => new Set(["hardcore", "hardcoreserver", "som", selfFound ? "ah" : "ssf"]);
// RXP's client variants as it reads them on Forever: season 0, phase 5 (RXP's
// PhaseCheck sets Forever to the phase before Naxxramas), XP rate 1.
const FOREVER_PHASE = 5;
function variantShown(tag) {
	const arg = String(tag.args || "").replace(/<<.*$/, "").trim();
	if (tag.name === "season") return arg.split(/[,;\s]+/).map(Number).includes(0);
	if (tag.name === "phase") {
		const m = arg.match(/^(\d+)(?:-(\d+))?$/);
		return !m || (FOREVER_PHASE >= Number(m[1]) && (m[2] == null || FOREVER_PHASE <= Number(m[2])));
	}
	if (tag.name === "xprate") {
		const m = arg.match(/^([<>]?)\s*(\d+\.?\d*)(?:-(\d+\.?\d*))?/);
		if (!m) return true;
		const a = Number(m[2]);
		if (m[1] === "<") return 1 < a;
		if (m[1] === ">") return 1 > a;
		return m[3] == null ? true : a <= 1 && 1 <= Number(m[3]);
	}
	return true;
}
// RXP's dungeon tags (DB/forever/db.lua) -> the dungeon as Polestar names it.
const DUNGEONS = {
	RFC: "Ragefire Chasm", DM: "Deadmines", DEADMINES: "Deadmines", VC: "Deadmines", WC: "Wailing Caverns", SFK: "Shadowfang Keep",
	BFD: "Blackfathom Deeps", STOCKS: "Stormwind Stockade", STOCKADES: "Stormwind Stockade", GNOMER: "Gnomeregan", RFK: "Razorfen Kraul",
	SM: "Scarlet Monastery", RFD: "Razorfen Downs", ULDA: "Uldaman", ZF: "Zul'Farrak", MARA: "Maraudon", ST: "Sunken Temple",
	BRD: "Blackrock Depths", DME: "Dire Maul", DMW: "Dire Maul", DMN: "Dire Maul", SCHOLO: "Scholomance", STRAT: "Stratholme",
	LBRS: "Blackrock Spire", HOT: "The Hall of Thanes", ROL: "Ruins of Lordaeron", ES: "Excavation Site: Wetlands", COD: "City of Dalaran",
};


function parseGoto(args, data, ctx) {
	// "1420/0,1234.56,2345.67[,r[,flag]]" or "Invented Vale,50.0,50.0[,r]"
	const parts = args.split(",").map((s) => s.trim());
	if (parts.length < 3) return null;
	let uiMap = null, x = parseFloat(parts[1]), y = parseFloat(parts[2]);
	const mapPart = parts[0];
	const world = mapPart.match(/^(\d+)\/\d+$/);
	if (world) {
		uiMap = Number(world[1]);
		const z = worldToZone(data, uiMap, x, y);
		if (!z) { ctx.report.count("goto: map without frame"); return null; }
		// A point off its map (RXP gives the same place on the neighbouring map next): no percentages.
		if (z.x < 0 || z.x > 100 || z.y < 0 || z.y > 100) { ctx.report.count("goto: world point off its map (dropped)"); return null; }
		return { uiMap, x: z.x, y: z.y, live: z.live, r: parts[3] != null ? parseFloat(parts[3]) : null, noArrow: parts[3] === "0" || parts[4] === "0" };
	}
	// Zone percentages on the map RXP names (or numbers), in the Era frame RXP writes them in.
	const numbered = /^\d+$/.test(mapPart) && data.zones[Number(mapPart)] ? Number(mapPart) : null;
	const map = numbered ?? zoneIdNamed(data, mapPart);
	// A map Era never had (Zephras Isle) has one frame: Forever's.
	const eraless = map != null && data.frames && data.frames.era && !data.frames.era[map] && data.frames.forever && data.frames.forever[map];
	return { uiMap: map, x, y, live: !!eraless, r: parts[3] != null ? parseFloat(parts[3]) : null, noArrow: parts[3] === "0" || parts[4] === "0", zoneText: mapPart };
}

// RXP's standings, 1-8 (addon.repStandingID).
const STANDINGS = ["Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted"];

// `.reputation <faction>,<standing>[,<value>[,<skip>]]` -> { faction (the data's name), standing
// ("Friendly", "Neutral+1500"), reached (true: at least that; false: RXP's `<`), skip }, or null
// when Polestar cannot say it: a faction the data lacks, a share of the bar (0 < value < 1) or a
// distance below the standing (value < 0).
function repOf(args, data) {
	const [fid, str, value, skip] = String(args || "").split(",").map((x) => x.trim());
	const faction = data.factions && data.factions[Number(fid)];
	const sm = String(str || "").replace(/\s/g, "").match(/^(<?)([a-z]+|[1-8])([+]\d+)?$/i);
	if (!faction || !faction.name || !sm) return null;
	const idx = /^\d$/.test(sm[2]) ? Number(sm[2]) : STANDINGS.findIndex((x) => x.toLowerCase() === sm[2].toLowerCase()) + 1;
	if (!(idx >= 1)) return null;
	let reached = sm[1] !== "<", points = sm[3] ? Number(sm[3]) : 0;
	if (value != null && value !== "") {
		const vm = value.replace(/\s/g, "").match(/^(<?)(-?\d+(?:\.\d+)?)$/);
		if (!vm) return null;
		reached = vm[1] !== "<";
		points = Number(vm[2]);
	}
	if (points !== 0 && !(points >= 1 && Number.isInteger(points))) return null;
	return { faction: faction.name, standing: STANDINGS[idx - 1] + (points ? `+${points}` : ""), reached, skip: skip != null && skip !== "" };
}

// `.abandon <quest>`, `.destroy <item>[,count]`, `.cast <spell>` and `.usespell <spell>`
// as Polestar goals (pack format 5), or null when Polestar cannot check it: a quest or
// item not in its data, a spell no RXP line names (the caller then falls back to a task).
// RXP's `.cast a,b` is done by any of the spells; Polestar's `cast` takes one, the first.
function nativeGoal(n, l, data, spells) {
	const id = Number(String(l.args).split(",")[0]);
	if (!(id > 0)) return null;
	if (n === "abandon" && data.quests && data.quests[id]) return { kind: "abandon", quest: id };
	if (n === "destroy" && data.items && data.items[id]) return { kind: "destroy", item: id };
	// `.usespell` is a button beside the step in RXP, done or not: it never holds the step.
	if ((n === "cast" || n === "usespell") && spells.has(id)) return { kind: "cast", spell: id, name: spells.get(id), optional: n === "usespell" || undefined };
	return null;
}

// A spell's name from RXP's lines that cast it: the `[Name]` of its icon link, or
// "Cast <Name>". Polestar wants the name for a spell that is not a recipe.
export function spellNames(guides) {
	const names = new Map();
	for (const g of guides) for (const s of g.steps) for (const l of s.lines) {
		if (l.kind !== "cmd" || (l.name !== "cast" && l.name !== "usespell") || !/^\d+$/.test(l.args.trim())) continue;
		const id = Number(l.args.trim());
		const raw = l.text || "";
		const name = (raw.match(/\|t\[([^\]]+)\]/) || [])[1] || (plain(raw).match(/^Cast ([^.(]+?)\.?$/i) || [])[1];
		if (name && plain(name) && !names.has(id)) names.set(id, plain(name));
	}
	return names;
}

// RXP's `.questcount <N>,<quest>,...` skips the step while fewer than N of the quests are in
// the log or handed in (`<N`: while N or more are; `N*`: in the log only). Polestar's `when`
// takes "any of them in the log" (`onquest a,b`) and "none of them in the log or handed in"
// (`!onquest`, a `!turnedin` each); "in the log or handed in" has no form, so it reads
// `onquest` (exact: false). null for counts other than "at least one" or "none".
export function questcountWhens(args) {
	const [count, ...rest] = String(args || "").split(",").map((x) => x.trim());
	const m = /^([<>]?)\s*(\d+)(\*?)$/.exec(count || "");
	const ids = rest.map(Number).filter((x) => x > 0);
	if (!m || !ids.length || ids.length !== rest.length || Number(m[2]) !== 1) return null;
	const logOnly = m[3] === "*";
	if (m[1] === "<") return { whens: [`!onquest ${ids.join(",")}`, ...(logOnly ? [] : ids.map((id) => `!turnedin ${id}`))], exact: true };
	return { whens: [`onquest ${ids.join(",")}`], exact: logOnly };
}

// RXP's `.skill <profession>,<N>,1` skips the step from rank N on (`<N`: below N): the
// step is Polestar's `when !skill <Profession> N` (`when skill`). Riding is no profession
// in Polestar. null when the line is not that form.
const SKILLS = { firstaid: "First Aid", cooking: "Cooking", fishing: "Fishing", mining: "Mining", herbalism: "Herbalism", skinning: "Skinning", alchemy: "Alchemy", blacksmithing: "Blacksmithing", enchanting: "Enchanting", engineering: "Engineering", leatherworking: "Leatherworking", tailoring: "Tailoring" };
export function skillWhen(args) {
	const m = String(args).replace(/\s/g, "").match(/^([a-z]+),(<?)(\d+),(\d+)/i);
	const name = m && SKILLS[m[1].toLowerCase()];
	if (!name || Number(m[4]) === 0 || Number(m[3]) < 1) return null;
	return `${m[2] ? "" : "!"}skill ${name.includes(" ") ? JSON.stringify(name) : name} ${m[3]}`;
}

// RXP's `.cooldown item|spell,<id>,>N` skips the step while more than N seconds of
// cooldown are left (at least 2), `<N` while fewer: with N up to 2, Polestar's
// `when !cooldown` / `when cooldown`. A longer threshold has no Polestar form: null.
export function cooldownWhen(args) {
	const m = String(args).replace(/\s/g, "").match(/^(item|spell),(\d+),([<>]?)(\d+(?:\.\d+)?)(m?)/);
	if (!m || Number(m[4]) * (m[5] ? 60 : 1) > 2) return null;
	return `${m[3] === "<" ? "" : "!"}cooldown ${m[1]} ${m[2]}`;
}

// RXP's `.money <N` / `>N` (gold) -> the `when money` that shows the step, or null.
export function moneyWhen(args) {
	const m = String(args).replace(/\s/g, "").match(/^([<>])(\d+(?:\.\d+)?)/);
	if (!m) return null;
	const copper = Math.round(Number(m[2]) * 1e4);
	return m[1] === "<" ? `money>=${copper}` : `money<${copper}`;
}

// The one item a ".vendor <id> >> Buy ..." line buys, or null: the step's `.collect`,
// else the one bracketed name the data knows as sold by that NPC.
function boughtItem(step, line, npc, data) {
	const sold = (id) => data.items[id] && (data.items[id].vendors || []).includes(npc.id);
	for (const c of step.lines) {
		if (c.kind !== "cmd" || c.name !== "collect" || !condsMeet(c.cond, line.cond)) continue;
		const [id, count] = c.args.split(",").map(Number);
		if (sold(id)) return { id, count: count || 1, line: step.lines.indexOf(c) };
	}
	const names = [...enText(line).matchAll(/\[(?:\|c[0-9A-Fa-f]{8})?([^\]|]+?)(?:\|r)?\]/g)].map((m) => m[1].toLowerCase());
	if (names.length !== 1) return null;
	const hits = Object.values(data.items).filter((it) => it.name && it.name.toLowerCase() === names[0] && sold(it.id));
	return hits.length === 1 ? { id: hits[0].id, count: 1 } : null;
}

// A condition RXP never meets (`skip`, `sod`): the step is switched off. One that is no
// product of class x race x faction splits into one step per disjoint product, unless
// the step is a label's target (the copies would share it).
// Questie encodes "listen to X", "heal X", "escort X" as a kill objective on a friendly
// NPC. The quest log counts it, so the goal stays a `kill ... quest Q.O`, but the player
// must not read "Kill <friendly>": its text is what RXP writes, else "Talk to <name>".
// A fight with a friendly (the quest says defeat, beat, subdue) stays a kill. Polestar's
// own test of friendly: the NPC's side, or both.
const TALK_WORDS = /^(talk|speak|listen|heal|escort|find|show|lead|keep|defend|view|check|observe|perform|wait|follow|watch|help|protect|free|use|wake|resurrect|give|ask|take|rescue)\b/i;
const FIGHT_WORDS = /\b(kill|slay|defeat|beat|subdue|face)\b/i;
export function friendlyKillText(obj, quest, faction, l, data) {
	const npc = data.npcs && data.npcs[obj.id];
	if (!npc || !(npc.faction === "AH" || (faction && npc.faction === faction[0]))) return undefined;
	if (FIGHT_WORDS.test(quest.objectiveText || "")) return undefined;
	const clean = (t) => plain(t || l.comment || "").replace(/^\|?\d+\/\d+\s*/, "").replace(/\s*\(\d+\)$/, "").trim();
	const said = clean(l.text);
	if (TALK_WORDS.test(clean(enText(l)))) return said;
	if ((obj.count || 1) > 1) return said || undefined;
	if (!npc.name) return undefined;
	return `${/^find\b/i.test(quest.objectiveText || "") ? "Find" : "Talk to"} ${npc.name}`;
}

// Tags RXP reads per character when they carry their own `<<`.
const COND_TAGS = new Set(["completewith", "label", "optional"]);

// A condition word RXP does not know is false there too (a typo, `fRogue`, hides its step in
// RXP as here); a level is read as met. Neither needs a look.
const countWord = (report, u) => report.count(/^!?\d+$/.test(u) ? "level in a condition (read as met)" : "condition word RXP does not know (false, as in RXP)");

function buildStep(step, stepNo, data, ctx) {
	const { report } = ctx;
	// `#completewith X << Warrior`: the tag holds for Warriors only. The step splits
	// by which of its conditioned tags hold, unless an unconditioned label would be
	// written twice.
	const condTags = step.tags.filter((t) => t.cond && COND_TAGS.has(t.name));
	if (condTags.length) {
		const plain = step.tags.filter((t) => !condTags.includes(t));
		if (plain.some((t) => t.name === "label")) report.count("conditioned tag on a labelled step (read for everyone)");
		else {
			const tagSets = condTags.map((t) => new Set(playersOf(t.cond)));
			const parts = new Map();
			for (const p of playersOf(step.cond)) {
				const mask = tagSets.map((set) => (set.has(p) ? 1 : 0)).join("");
				parts.set(mask, [...(parts.get(mask) || []), p]);
			}
			report.count("step: conditioned tag split", parts.size);
			return [...parts].flatMap(([mask, players]) => {
				const tags = [...plain, ...condTags.filter((_, i) => mask[i] === "1").map((t) => ({ ...t, cond: null }))];
				return buildStep({ ...step, cond: condFor(players), tags }, stepNo, data, ctx) || [];
			});
		}
	}
	const cond = parseCondition(step.cond, ctx.scope);
	cond.unknown.forEach((u) => countWord(report, u));
	if (cond.never) {
		report.count(cond.anywhere ? "step: for characters the guide is not for (dropped)" : "step: condition true for nobody (dropped)");
		return null;
	}
	const labelled = step.tags.some((t) => t.name === "label");
	if (cond.inexact && cond.groups.length > 1 && !labelled) {
		report.count(`step: condition split into ${cond.groups.length} steps`);
		return cond.groups.flatMap((only) => buildOne(step, stepNo, data, ctx, { ...cond, only }) || []);
	}
	if (cond.inexact) {
		report.count("inexact condition (step shown to a few more characters)");
	}
	return buildOne(step, stepNo, data, ctx, cond);
}

function buildOne(step, stepNo, data, ctx, cond) {
	const { report } = ctx;
	// A race the guide is not for never shows the step.
	if (ctx.races.length && cond.only.race && !cond.only.race.some((r) => ctx.races.includes(r))) { report.count("step: for races the guide is not for (dropped)"); return null; }
	// Lines whose condition nobody meets, or no one who gets this step: gone, as in RXP.
	let droppedCmd = 0;
	const isGoalCmd = (l) => l.kind === "cmd" && !IGNORED.has(l.name) && l.name !== "goto" && l.name !== "waypoint";
	const lines = [];
	for (const l of step.lines) {
		if (l.cond) {
			const lc = parseCondition(l.cond, ctx.scope);
			lc.unknown.forEach((u) => countWord(report, u));
			if (lc.never) {
				if (isGoalCmd(l)) droppedCmd++;
				report.count(lc.anywhere ? "line: for characters the guide is not for (dropped)" : "line: condition true for nobody (dropped)");
				continue;
			}
			if (!lc.groups.some((g) => onlyMeet(g, cond.only))) {
				if (isGoalCmd(l)) droppedCmd++;
				report.count("line: condition excludes the step's characters (dropped)");
				continue;
			}
		}
		lines.push(l);
	}
	step = { ...step, lines };

	for (const t of step.tags) {
		if (ctx.drop.has(t.name) || !variantShown(t)) { report.count(`step: #${t.name} variant (dropped)`); return null; }
	}
	const tag = (n) => step.tags.find((t) => t.name === n);
	const completewith = tag("completewith");
	const isLoop = !!tag("loop");
	const sticky = !!tag("sticky");
	const optionalStep = !!tag("optional");
	const labelDef = tag("label") ? labelOf(tag("label").args) : null;
	for (const t of step.tags) {
		if (!["completewith", "label", "loop", "softcore", "optional", "sticky", "season", "phase", "xprate", "era", "era/som", "softcoreserver", "ah", "ssf"].includes(t.name)) report.count(`tag #${t.name} (ignored)`);
	}

	// Pass 1: places, names.
	const gotos = [];
	const targets = [];
	let buyText = false;
	const friendly = [];
	for (const [li, l] of step.lines.entries()) {
		if (l.kind === "cmd" && (l.name === "goto" || l.name === "waypoint")) {
			const g = parseGoto(l.args, data, ctx);
			if (g) { g.cond = l.cond; gotos.push(g); }
		} else if (l.kind === "cmd" && l.name === "target") {
			// "Name::id" names the NPC by id; the id may be one the data lacks (Skyborne), then the name decides.
			const [, name, id] = l.args.replace(/^\+/, "").trim().match(/^(.*?)(?:::(\d+))?$/);
			targets.push({ name: name.trim(), id: id ? Number(id) : null, cond: l.cond, idx: li });
		}
		for (const m of enText(l).matchAll(/\|cRXP_FRIENDLY_([^|]+)\|r/g)) friendly.push({ name: m[1].replace(/::\d+$/, "").trim(), cond: l.cond, idx: li });
		if (enText(l).includes("RXP_BUY")) buyText = true;
	}
	const mapId = (gotos.find((g) => g.uiMap) || {}).uiMap || null;
	// The guide's last place before this step: where the player stands when nothing better is known.
	const prevPlace = ctx.lastPlace;
	const dungeonWork = step.lines.some((l) => l.kind === "cmd" && l.name === "dungeon" && !l.cond && !String(l.args).trim().startsWith("!"));
	ctx.seq = (ctx.seq || 0) + 1;
	ctx.lastPlace = [...gotos].reverse().find((g) => g.uiMap) || prevPlace;
	// preAll: every one done; else pre: one of them. Only accepts written earlier
	// in this guide count, and not optional ones: a player may start the guide
	// straight from the menu, and a chain is as firm as its first quest.
	const taken = (p) => ctx.ownSeen.has(p) && !ctx.loose.has(p);
	const preTaken = (quest) => {
		const all = quest.preAll || [];
		if (all.length) return all.every(taken);
		const any = quest.pre || [];
		return !any.length || any.some(taken);
	};
	const firstPt = gotos.length ? gotos[gotos.length - 1] : null;
	// Only the targets the line's own condition can meet: "Talk to Frang << Warrior",
	// "Talk to Shikrik << Shaman" in one step are two trainers, one per class.
	// opt.idx: the line's place in the step, to pair it with the target beside it when several fit.
	// opt.item: a buy; a named NPC the item's vendor list holds counts as a vendor, role or not.
	// opt.names: also the NPCs the step's text names ("Talk to |cRXP_FRIENDLY_Joshua|r").
	const npcFor = (role, lineCond = null, opt = {}) => {
		const sells = (n) => opt.item != null && (((data.items[opt.item] || {}).vendors) || []).includes(n.id);
		const cands = [];
		const push = (npc, idx, named) => { if (npc && !cands.some((c) => c.npc === npc)) cands.push({ npc, idx, named }); };
		for (const { name, id, cond: tcond, idx } of targets) {
			if (!condsMeet(tcond, lineCond)) continue;
			push((id && data.npcs[id]) || findNpc(data, name, mapId, firstPt).npc, idx);
		}
		if (opt.names) for (const { name, cond: tcond, idx } of friendly) {
			if (!condsMeet(tcond, lineCond)) continue;
			let npc = findNpc(data, name, mapId, firstPt).npc;
			// RXP names a vendor by first name ("Oliver" for Oliver Dwor): the one here who sells the item.
			if (opt.item != null && !(npc && sells(npc))) {
				const first = name.toLowerCase() + " ";
				const hits = [];
				for (const [key, list] of data.npcByName) if (key.startsWith(first)) hits.push(...list);
				const here = hits.filter((n) => ((data.items[opt.item] || {}).vendors || []).includes(n.id) && (!mapId || (n.spawns || {})[mapId]));
				if (here.length === 1) npc = here[0];
			}
			push(npc, idx, true);
		}
		let pool = cands.filter((c) => (c.npc.roles || []).includes(role) || sells(c.npc));
		if (opt.item != null && pool.some((c) => sells(c.npc))) pool = pool.filter((c) => sells(c.npc));
		// Only a vendor may be taken without its role (the data lists few of them); never a trainer, auctioneer or banker.
		if (!pool.length && role === "vendor" && cands.length === 1 && !cands[0].named && !(cands[0].npc.roles || []).some((r) => r === "auctioneer" || r === "banker")) pool = cands;
		if (pool.length < 2) return pool.length ? pool[0].npc : null;
		// Several fit: the one the line's own text names, else the target RXP wrote beside it
		// (after the line, before the next of its kind; else before it), else the line's turn.
		const text = (opt.text || "").toLowerCase();
		const said = pool.filter((c) => text.includes(c.npc.name.toLowerCase())).sort((a, b) => text.indexOf(a.npc.name.toLowerCase()) - text.indexOf(b.npc.name.toLowerCase()));
		if (said.length) return said[0].npc;
		if (opt.idx == null) return pool[0].npc;
		const same = step.lines.map((x, i) => (x.kind === "cmd" && (opt.kinds || []).includes(x.name) ? i : -1)).filter((i) => i >= 0);
		const prev = Math.max(-1, ...same.filter((i) => i < opt.idx));
		const next = Math.min(Infinity, ...same.filter((i) => i > opt.idx));
		const after = pool.filter((c) => c.idx > opt.idx && c.idx < next).sort((a, b) => a.idx - b.idx);
		if (after.length) return after[0].npc;
		const before = pool.filter((c) => c.idx < opt.idx && c.idx > prev).sort((a, b) => b.idx - a.idx);
		if (before.length) return before[0].npc;
		return pool[Math.min(Math.max(same.indexOf(opt.idx), 0), pool.length - 1)].npc;
	};

	// RXP lists a .goto after the giver's lines or before them; for a quest the
	// data does not know, take the first .goto after the line, else the last before.
	const placeFor = (lineIdx) => {
		const here = (i) => step.lines[i].kind === "cmd" && step.lines[i].name === "goto";
		for (let i = lineIdx + 1; i < step.lines.length; i++) {
			const c = step.lines[i];
			if (c.kind === "cmd" && (c.name === "accept" || c.name === "turnin")) break;
			if (here(i)) { const g = parseGoto(c.args, data, ctx); if (g) return g; }
		}
		for (let i = lineIdx - 1; i >= 0; i--) if (here(i)) { const g = parseGoto(step.lines[i].args, data, ctx); if (g) return g; }
		// Last resort: the step's first place, else the guide's last: where RXP's arrow points too.
		const first = gotos.find((g) => g.uiMap);
		if (first) report.count("place of a goal taken from the step's first .goto");
		if (dungeonWork) return first || null;
		if (!first && prevPlace) report.count("place of a goal taken from the guide's last .goto before the step");
		return first || prevPlace || null;
	};
	// The item a `.collect` or `.use` before the line in this step names, or null.
	const starterItem = (lineIdx) => {
		for (let i = lineIdx - 1; i >= 0; i--) {
			const c = step.lines[i];
			if (c.kind === "cmd" && (c.name === "collect" || c.name === "use")) {
				const id = Number(String(c.args).split(",")[0]);
				if (data.items[id]) return id;
			}
		}
		return null;
	};
	// The flight point a `.fp` or `.fly` line names: its argument, else what its text says
	// ("Get the Crossroads flight path", "Fly to Redridge Mountains").
	const flightOf = (l) => {
		const named = (t) => flightNamed(data, t, ctx.faction, firstPt);
		const text = plain(enText(l));
		return named(String(l.args || "").trim()) || named((text.match(/Get the (.+?) flight path/i) || [])[1]) || named((text.match(/^Fly to (.+?)\.?$/i) || [])[1]);
	};
	const usedMaps = [];
	const at = (g) => { if (g && g.uiMap) usedMaps.push(g.uiMap); return g ? { x: g.x, y: g.y, live: g.live } : undefined; };

	// Pass 2: goals.
	const goals = [];
	const whens = [];
	const tips = [];
	const eliteTips = [];
	// RXP's text lines belong to the command lines after them: the tips each goal brings.
	const ownTips = new Map();
	const ownElite = new Map();
	const goalTitle = new Map();
	let pendingTips = [];
	let titleGoal = null;
	const notes = [];
	let title = null;
	let formatNeeds = 4;
	let closed = 0;
	let group = null;
	let groupForSome = false;
	let enterZone = null;
	let info = false;
	// `.skipto`: the options a player picks between, each with where it jumps, and the jump
	// once the step's work is done (see the menus in convertGuide).
	const options = [];
	let jumpWhenDone = null;
	// The `only` of each disjoint product a line's condition is, those the step reaches.
	const groupsOf = (lineCond) => parseCondition(lineCond, ctx.scope).groups.filter((g) => onlyMeet(g, cond.only));
	let negLine = false;
	const negGoals = new Set();
	const add = (goal, lineCond) => {
		for (const mine of groupsOf(lineCond)) addFor(goal, mine);
	};
	const addFor = (goal, mine) => {
		let quest = goal.quest != null ? data.quests[goal.quest] : null;
		const races = mine.race || cond.only.race || (ctx.races.length ? ctx.races : null);
		{
			// The guide's `.convertquest`: the other side's id, where the data opens that one to them.
			const sides = mine.faction || cond.only.faction;
			const side = ctx.faction || (sides && sides.length === 1 ? sides[0] : null);
			const dst = quest && ctx.conversions.get(goal.quest), other = dst && data.quests[dst];
			const sameObjective = (g) => g.oi == null || ((quest.objectives || [])[g.oi - 1] || {}).text === ((other.objectives || [])[g.oi - 1] || {}).text;
			if (other && !questOpenTo(data, quest, side, races) && questOpenTo(data, other, side, races) && sameObjective(goal)) {
				goal = { ...goal, quest: dst };
				if (goal.kind === "kill" || goal.kind === "collect" || goal.kind === "interact" || goal.kind === "talk") {
					const o = (other.objectives || [])[goal.oi - 1];
					if (o && o.id != null && o.type === goal.kind.replace("collect", "item").replace("interact", "object")) goal[goal.kind === "collect" ? "item" : goal.kind === "interact" ? "object" : "npc"] = o.id;
				}
				if (goal.kind === "accept") { ctx.seen.add(dst); ctx.ownSeen.add(dst); ctx.accepted.add(dst); }
				quest = other;
				report.count(`.convertquest: ${goal.kind} on the other side's quest id`);
			}
		}
		if (goal.kind !== "accept" && ctx.races.length && mine.race && !mine.race.some((r) => ctx.races.includes(r))) { report.count("goal for races the guide is not for (dropped)"); return; }
		// A guide for both sides: the faction of the step or the line, when it names one.
		const sides = mine.faction || cond.only.faction;
		const faction = ctx.faction || (sides && sides.length === 1 ? sides[0] : null);
		if (quest && !questOpenTo(data, quest, faction, races)) {
			closed++;
			report.count("goal for a quest the data closes to these races (dropped)");
			return;
		}
		// A quest whose prerequisites this guide does not take before: the game may
		// not offer it, so its later goals wait for it (when onquest).
		if (quest && goal.kind === "accept" && !preTaken(quest)) {
			ctx.loose.add(goal.quest);
			report.count("accept whose prerequisite the guide never takes -> later goals wait for the quest");
		}
		// Where the data knows no place for it, the arrow points where RXP sends the player.
		// Not on a dungeon detour or a dungeon quest's goal: the last place is outside, the work is inside.
		const here = firstPt && firstPt.uiMap ? firstPt : dungeonWork || (goal.quest != null && data.journal && data.journal.has(goal.quest)) ? null : prevPlace;
		if (PLACE_KINDS.has(goal.kind) && !goal.at && !isLoop && here && !goalPlaced(data, goal)) {
			goal = { ...goal, at: at(here) };
			report.count(`${goal.kind} without a place in the data -> RXP's goto`);
		}
		const elite = eliteOf(data, goal);
		if (elite) {
			const tip = `${elite} is elite: grouping up is advised.`;
			if (!eliteTips.includes(tip)) eliteTips.push(tip);
			report.count(`${goal.kind} of elite work -> optional`);
		}
		goals.push({ ...goal, only: onlyText(mine), optional: elite || optionalStep || goal.optional || negLine ? true : undefined });
		ownTips.set(goals[goals.length - 1], pendingTips);
		if (negLine) negGoals.add(goals[goals.length - 1]);
		if (elite) ownElite.set(goals[goals.length - 1], `${elite} is elite: grouping up is advised.`);
		pendingTips = [];
		// After the guide drops a quest, its later goals wait for it to be taken again.
		if (goal.kind === "abandon") { ctx.maybeTaken.add(goal.quest); ctx.surelyTaken.delete(goal.quest); }
	};

	const addTip = (l) => {
		if (l.cond || (l.text || "").includes("chatbubble")) return;
		const t = bare(plain(l.text));
		if (t && !tips.includes(t)) { tips.push(t); pendingTips.push(t); }
	};
	const consumed = new Set();
	for (let li = 0; li < step.lines.length; li++) {
		if (consumed.has(li)) continue;
		const l = step.lines[li];
		if (l.kind === "text") {
			const t = plain(l.text);
			if (!t) continue;
			if ((l.text || "").includes("chatbubble")) continue; // "Talk to X": accept/turnin say it
			if (!l.cond) { tips.push(bare(t)); pendingTips.push(bare(t)); }
			else {
				for (const g of groupsOf(l.cond)) {
					const o = onlyText(g);
					if (o) { goals.push({ kind: "note", text: t, only: o }); report.count("class-specific text -> note only"); }
				}
			}
			continue;
		}
		if (l.kind === "note") {
			const t = plain(l.text);
			// "+1" only keeps a hidden step from being empty in RXP; it says nothing.
			if (/^\d*$/.test(t)) { report.count("+N placeholder line (dropped)"); continue; }
			if (t && !l.cond) notes.push(bare(t));
			else if (t) {
				for (const g of groupsOf(l.cond)) {
					const o = onlyText(g);
					if (o) { goals.push({ kind: "note", text: t, only: o }); report.count("class-specific text -> note only"); }
				}
			}
			continue;
		}
		// `.dailyturnin Q` hands in a repeatable quest as `.turnin` does (several quests: left as unknown).
		const n = l.name === "dailyturnin" && /^\s*\d+\s*$/.test(l.args) ? "turnin" : l.name;
		if (l.name === "dailyturnin" && n === "turnin") report.count(".dailyturnin -> turnin direct");
		// RXP's `.turnin -214`: the line is skipped while the quest is not in the log
		// (`skipIfMissing`), so it never holds the step: its goals are optional.
		negLine = /^-\d/.test(l.args);
		const lineQuestId = Number((l.args.match(/^-?(\d+)/) || [])[1]);
		if ((n === "accept" || n === "turnin") && !lineQuestId) { report.count(`.${n} (no quest id, ignored)`); continue; }
		if (n === "accept" || n === "turnin") {
			const goalsBefore = goals.length;
			const known = data.quests[lineQuestId];
			if (n === "accept") { ctx.seen.add(lineQuestId); ctx.ownSeen.add(lineQuestId); }
			if (known && questEndPlaced(data, n === "accept" ? known.start : known.end)) add({ kind: n, quest: lineQuestId }, l.cond);
			else if (known && n === "accept" && starterItem(li)) {
				// Started from an item the step picks up or uses first.
				add({ kind: n, quest: lineQuestId, item: starterItem(li) }, l.cond);
				report.count("accept: started by the item before it in the step");
			} else if (known) {
				// The giver is somewhere the data has no spawn (inside a dungeon): RXP's own
				// place, else the codex's (the dungeon's entrance for a giver inside).
				const place = placeFor(li);
				const listed = place ? null : journalPlace(data, lineQuestId, n === "accept" ? "start" : "finish");
				add({ kind: n, quest: lineQuestId, at: place ? at(place) : listed || undefined }, l.cond);
				report.count(place ? `${n}: giver without a spawn, placed at RXP's goto` : listed ? `${n}: giver without a spawn, placed by the codex` : `${n}: giver without a spawn, no place`);
			} else {
				const title = plain(l.text).replace(/^(accept|turn in)\s+/i, "");
				add({ kind: n, quest: lineQuestId, title, at: at(placeFor(li)) }, l.cond);
				report.note(ctx.name, stepNo, `quest ${lineQuestId} unknown to the data; quoted by name`, l.text);
			}
			// A daily hand-in never enters the log: handed in straight from the giver's window.
			// Not one the chain accepts before (`.daily`), nor one of several: those are in the log.
			if (l.name === "dailyturnin" && goals.length > goalsBefore && !l.multi && !ctx.seen.has(lineQuestId)) goals[goals.length - 1].direct = true;
			if (l.multi && goals.length > goalsBefore) { for (const g of goals.slice(goalsBefore)) g.either = true; formatNeeds = Math.max(formatNeeds, 11); }
			const said = plain(l.text).replace(/^(accept|turn in)\s+/i, "");
			if (goals.length > goalsBefore) goalTitle.set(goals[goals.length - 1], said);
			if (!title) { title = said; titleGoal = goals[goals.length - 1]; }
		} else if (n === "complete") {
			const m = l.args.match(/^-?(\d+)(?:,(\d+))?/);
			if (!m) { report.count(".complete (unparsed, ignored)"); report.note(ctx.name, stepNo, "unparsed .complete", l.args); continue; }
			const quest = data.quests[Number(m[1])];
			if (!quest) { add({ kind: "complete", quest: Number(m[1]), title: ctx.titles.get(Number(m[1])) || plain(l.text) || "quest " + m[1], at: at(placeFor(li)) }, l.cond); report.note(ctx.name, stepNo, `quest ${m[1]} unknown to the data`, l.args); continue; }
			if (m[2] == null) {
				// A quest without objectives completes by the turn-in; a `complete` would only warn.
				if ((quest.objectives || []).length === 0) { report.count("complete on a quest without objectives (dropped)"); continue; }
				add({ kind: "complete", quest: Number(m[1]) }, l.cond); continue;
			}
			const hit = resolveObjective(quest, l.comment || enText(l), null, { index: Number(m[2]) });
			if (hit && hit.obj.type === "kill") add({ kind: "kill", npc: hit.obj.id, quest: Number(m[1]), oi: hit.index, text: friendlyKillText(hit.obj, quest, ctx.faction, l, data) }, l.cond);
			else if (hit && hit.obj.type === "item") add({ kind: "collect", item: hit.obj.id, quest: Number(m[1]), oi: hit.index }, l.cond);
			else if (hit && hit.obj.type === "object") add({ kind: "interact", object: hit.obj.id, quest: Number(m[1]), oi: hit.index }, l.cond);
			else if (hit && hit.obj.type === "talk") add({ kind: "talk", npc: hit.obj.id, quest: Number(m[1]), oi: hit.index }, l.cond);
			else {
				// An objective no goal names (an area to explore, an escort, an event) or one the
				// data lists otherwise: the quest's `complete`, which lists its objective lines.
				const own = (quest.objectives || [])[Number(m[2]) - 1];
				add({ kind: "complete", quest: Number(m[1]) }, l.cond);
				report.count(own && own.type === "event" ? "objective that is an event (explore, escort) -> complete" : !(quest.objectives || []).length ? "objective of a quest the data lists none for -> complete" : "objective not matched by name -> complete");
			}
		} else if (n === "collect") {
			const [item, count, qid] = l.args.split(",").map((s) => s.trim());
			const itemId = Number(item);
			const known = data.items[itemId];
			const itemName = known ? undefined : plain(l.comment || l.text || "item " + itemId);
			if (buyText) {
				const npc = npcFor("vendor", l.cond, { item: itemId, names: true, idx: li, kinds: ["collect"], text: l.comment || enText(l) });
				if (!npc && (step.tags.some((t) => t.name === "ah") || !((known || {}).vendors || []).length)) {
					// No vendor sells it (or an auction-house step with no vendor): the bag counts.
					add({ kind: "collect", item: itemId, itemName, count: count || 1 }, l.cond);
					report.count("buy without a vendor (auction house) -> collect");
				} else {
					const base = npc && baseItemSoldBy(data, itemId, npc.id);
					if (base) report.count("buy of a made item -> buy of the item it is made from");
					add({ kind: "buy", item: base || itemId, itemName: base ? undefined : itemName, count: count || 1, npc: npc ? npc.id : undefined }, l.cond);
					if (!npc) report.count("buy: vendor not resolved -> nearest");
				}
			} else if (qid && data.quests[Number(qid)]) {
				const hit = resolveObjective(data.quests[Number(qid)], "", itemId, { strictItem: true });
				// RXP often collects ahead of the accept; Polestar wants the accept first,
				// so an early pick-up counts the bag instead of the quest objective.
				const early = !ctx.seen.has(Number(qid)) && ctx.accepted.has(Number(qid));
				// The quest taken later in this step, or by no guide here (an item bought ahead
				// at the auction house, cooking material): the bags count, there is no quest to wait for.
				const takenLater = step.lines.slice(li + 1).some((c) => c.kind === "cmd" && c.name === "accept" && Number((c.args.match(/^-?(\d+)/) || [])[1]) === Number(qid));
				if (takenLater || !ctx.accepted.has(Number(qid))) {
					add({ kind: "collect", item: itemId, itemName, count: count || (hit && hit.obj.count) || 1 }, l.cond);
					report.count(takenLater ? "collect before accept in the step -> bag count" : "collect for a quest no guide takes -> bag count");
				} else if (early) { add({ kind: "collect", item: itemId, itemName, count: count || (hit && hit.obj.count) || 1 }, l.cond); report.count("collect before accept -> bag count"); }
				else if (hit) add({ kind: "collect", item: itemId, itemName, quest: Number(qid), oi: hit.index }, l.cond);
				else add({ kind: "collect", item: itemId, itemName, count: count || 1 }, l.cond);
			} else add({ kind: "collect", item: itemId, itemName, count: count || 1 }, l.cond);
		} else if (n === "vendor") {
			// ".vendor <id>" names the NPC itself.
			const said = /^\d+$/.test(l.args.trim()) ? data.npcs[Number(l.args)] : null;
			const npc = said || npcFor("vendor", l.cond);
			const text = plain(l.text);
			// "Buy [Dirk]" under .vendor: one item the data knows is a buy, not a junk sale.
			const buyItem = npc && /\bbuy\b/i.test(plain(enText(l))) ? boughtItem(step, l, npc, data) : null;
			if (buyItem && buyItem.line != null && (buyItem.line < li || (step.lines[buyItem.line].cond || "") !== (l.cond || ""))) {
				// The step's own .collect, written before or for other classes, already is the buy (or the bag count).
				report.count(".vendor <id> with a buy text, the .collect before it covers it (dropped)");
			} else if (buyItem) {
				// A .collect of the item after it would only repeat the buy.
				if (buyItem.line != null) consumed.add(buyItem.line);
				add({ kind: "buy", item: buyItem.id, count: buyItem.count, npc: npc.id }, l.cond);
				report.count(".vendor <id> with a buy text -> buy");
			} else {
				add({ kind: "vendor", npc: npc ? npc.id : undefined, comment: npc ? undefined : text || undefined }, l.cond);
				if (!npc) report.count("vendor not resolved -> nearest");
			}
		} else if (n === "train" || n === "trainer") {
			const note = plain(l.text), said = plain(enText(l));
			const opt = { idx: li, kinds: ["train", "trainer"], text: said };
			// Spells the pet learns by fighting, not at a trainer.
			if (n === "train" && /\b(attack mobs with it to learn|tame beast)\b/i.test(said)) {
				add({ kind: "note", text: note }, l.cond);
				report.count(".train pet spell learned by fighting -> note");
				continue;
			}
			// A profession by spell id (".train 2018,3") or in the text; Anti-Venom is First Aid.
			const [spell, flags] = n === "train" ? l.args.split(",").map((x) => Number(x.trim())) : [];
			const prof = PROFESSION_SPELLS[spell] || (said.match(/\[([^\]]+)\]/) || [])[1] || (said.match(/\btrain\s+(Mining|Herbalism|Skinning|Alchemy|Blacksmithing|Enchanting|Engineering|Leatherworking|Tailoring|First Aid|Cooking|Fishing)\b/i) || [])[1];
			const profName = prof && [...PROFESSIONS].find((p) => p.toLowerCase() === prof.toLowerCase());
			if (profName) {
				// ".train <id>,1|3" without text is RXP's skip check ("Mining Trained"): the step
				// shows only while the skill is known (3) or not yet known (1), no trainer visit.
				if (!note && flags) {
					// Only the first rank's spell says "has the profession"; a recipe or later rank cannot be told by skill.
					if (PROFESSION_SPELLS[spell] && PROFESSION_BASE.has(spell)) whens.push(`${flags & 2 ? "" : "!"}skill ${profName.includes(" ") ? JSON.stringify(profName) : profName} 1`);
					if (PROFESSION_BASE.has(spell)) { formatNeeds = Math.max(formatNeeds, 5); report.count(".train profession check -> when skill"); }
					else report.count(".train recipe check without text (dropped)");
					continue;
				}
				// Polestar finds a profession's trainer by its own data; without that, the one RXP targets.
				const pnpc = (npcFor("trainer", l.cond, opt) || npcFor("trainer", l.cond, { ...opt, names: true }));
				if (pnpc || data.hasProfessions) add({ kind: "train", profession: profName, npc: pnpc ? pnpc.id : undefined }, l.cond);
				else { add({ kind: "task", text: note || `Train ${profName}` }, l.cond); formatNeeds = 5; }
				report.count(pnpc || data.hasProfessions ? ".train profession -> train <Profession>" : ".train profession, trainer unknown -> task");
				continue;
			}
			// Pets, mounts: not the class trainer's lesson.
			if (n === "trainer" && /\bmount\b/i.test(said)) { report.count(".trainer for a mount (ignored)"); continue; }
			// RXP writes ".train <spell>" and ".trainer" together at one trainer: one goal is enough.
			if (n === "trainer" && step.lines.some((x) => x.kind === "cmd" && x.name === "train" && condsMeet(x.cond, l.cond))) { report.count(".trainer beside .train (covered)"); continue; }
			// ".trainer" for all, ".target Briarthorn << Warlock", ".target Brandur << Paladin": each class at its own trainer.
			const targetConds = [...new Set(targets.filter((t) => t.cond).map((t) => t.cond))];
			if (n === "trainer" && !l.cond && targetConds.length > 1) {
				for (const tc of targetConds) {
					const tn = npcFor("trainer", tc);
					add(tn ? { kind: "train", npc: tn.id, comment: note || undefined } : { kind: "train", class: true, comment: note || undefined }, tc);
				}
				report.count(".trainer with a target per class -> one train per class");
				continue;
			}
			const npc = (npcFor("trainer", l.cond, opt) || npcFor("trainer", l.cond, { ...opt, names: true }));
			// A class guide's own class counts too: "train class" for a Mage guide is the Mage's.
			const ownClasses = parseCondition(l.cond, ctx.scope).only.class || cond.only.class || null;
			const lineClasses = ownClasses || (ctx.classes.length ? ctx.classes : CLASSES);
			if (npc) add({ kind: "train", npc: npc.id, comment: note || undefined }, l.cond);
			else {
				// Data gap: Polestar has no Horde Paladin class trainer (lint/playtest say so).
				const rest = lineClasses.filter((c) => c !== "Paladin");
				if (lineClasses.includes("Paladin")) {
					add({ kind: "task", text: note || "Train at your class trainer" }, "Paladin"); formatNeeds = 5;
					report.count("train (Paladin, no trainer in data) -> task");
				}
				if (rest.length) {
					add({ kind: "train", class: true, comment: note || undefined }, ownClasses && rest.length < CLASSES.length ? rest.join("/") : null);
					report.count("class trainer not named -> train class (the nearest)");
				}
			}
		} else if (n === "use") {
			const id = Number(l.args.split(",")[0]);
			if (data.items[id]) add({ kind: "use", item: id }, l.cond);
			else { add({ kind: "task", text: plain(l.text) || "Use item " + id }, l.cond); formatNeeds = 5; }
		} else if (n === "xp") {
			// RXP: ".xp <12,1" skips the step while below level 12 (second number = skip);
			// ".xp 16,1" / ".xp >16,1" skips it from level 16 on; ".xp 3+895" and ".xp 48.5"
			// (a share of the level) are grind goals, and so is a bare ".xp 8".
			const m = l.args.match(/^([<>]?)\s*(\d+)(?:\.(\d+)|\+(\d+))?(?:,\s*(-?\d+))?$/);
			if (!m) report.count(".xp (unparsed)");
			else if (m[5] && Number(m[5]) !== 0 && !l.cond) {
				const lv = m[3] ? `${m[2]}.${m[3]}` : m[4] ? `${m[2]}+${m[4]}` : m[2];
				whens.push(m[1] === "<" ? `level>=${lv}` : `level<${lv}`);
				report.count(".xp skip form -> when level");
			} else if (!m[5] && m[1] === "" && (!completewith || m[4])) {
				// "level 48.5": whole percent only; one that rounds to 0 or 100 is a plain level.
				const share = m[3] ? Math.round(Number(`0.${m[3]}`) * 100) : 0;
				const level = m[3] && share >= 1 && share <= 99 ? Number(`${m[2]}.${m[3]}`) : Number(m[2]) + (share >= 100 ? 1 : 0);
				// RXP may count XP by another table than Polestar's: an amount the level does not
				// hold there is the next level.
				const xp = m[4] ? Number(m[4]) : undefined, need = ctx.levelXp(Math.floor(level));
				if (xp != null && need != null && xp >= need) { add({ kind: "level", level: Math.floor(level) + 1 }, l.cond); report.count(".xp L+N past Polestar's XP for the level -> next level"); }
				else add({ kind: "level", level, xp }, l.cond);
				// What the line says besides the level it names is the grind's text.
				const said = plain(l.text);
				if (said && !l.cond && !/^grind (to|until) (level )?[\d\s+\/.,]*(xp)?\.?$/i.test(plain(enText(l)))) tips.push(bare(said));
				report.count(m[3] ? ".xp N.F -> level" : m[4] ? ".xp L+N -> level" : ".xp N -> level");
			} else report.count(completewith && !m[5] ? ".xp target in a step beside the route (farm signal only)" : ".xp (ignored)");
		} else if (n === "skill") {
			const m = l.args.match(/^([a-z]+),\s*(\d+)$/i);
			const w = skillWhen(l.args);
			if (m && SKILLS[m[1].toLowerCase()]) { add({ kind: "skill", skill: SKILLS[m[1].toLowerCase()], n: Number(m[2]) }, l.cond); report.count(".skill -> skill"); }
			else if (w && !l.cond) { whens.push(w); formatNeeds = Math.max(formatNeeds, 5); report.count(".skill skip form -> when skill"); }
			else report.count(".skill (ignored)");
		} else if (n === "cooldown") {
			const w = cooldownWhen(l.args);
			if (w && !l.cond) { whens.push(w); formatNeeds = Math.max(formatNeeds, 5); report.count(".cooldown -> when cooldown"); }
			else report.count(".cooldown not expressible (ignored)");
		} else if (n === "money") {
			// RXP's `.money <N` (N in gold) skips the step while the character has less, `>N`
			// while they have that much or more: Polestar's `when money`, in copper.
			const w = moneyWhen(l.args);
			if (w && !l.cond) { whens.push(w); formatNeeds = Math.max(formatNeeds, 5); report.count(".money -> when money"); }
			else report.count(".money not expressible (ignored)");
		} else if (n === "fp" && flightOf(l)) {
			add({ kind: "getfp", location: flightOf(l) }, l.cond);
			report.count(".fp -> getfp");
		} else if (n === "dungeon") {
			const arg = String(l.args || "").trim();
			const name = DUNGEONS[arg.replace(/^!/, "").toUpperCase()];
			if (!name || l.cond) report.count(`.dungeon ${name ? "on a class line" : "unknown"} (ignored)`);
			else { whens.push(`${arg.startsWith("!") ? "!" : ""}dungeon ${JSON.stringify(name)}`); formatNeeds = Math.max(formatNeeds, 5); report.count(".dungeon -> when dungeon"); }
		} else if (n === "zoneskip" || n === "subzoneskip") {
			// Skipped while in that zone (flag 1: while not in it).
			// A subzone by AreaTable id; one that is a zone (no parent) is read as the zone.
			// Flag 2 (only where the map is unavailable, in dungeons) has no Polestar form.
			const [zones, flags] = String(l.args || "").split(",").map((x) => x.trim());
			// A top area Polestar knows no zone for (Deeprun Tram) is never the zone text it compares.
			const known = (a) => (a && a.parent === 0 && !Object.values(data.zones).some((z) => z.name === a.name) ? null : a);
			const areas = (zones || "").split(/[+/]/).map((z) => (!/^\d+$/.test(z) ? z : n === "zoneskip" ? zoneName(data, Number(z)) : known(areaOf(data, z))));
			const names = areas.filter(Boolean).map((a) => (typeof a === "string" ? a : a.name));
			const kind = n === "zoneskip" || (areas.length === 1 && areas[0] && areas[0].parent === 0) ? "zone" : "subzone";
			const reverse = (Number(flags) || 0) & 1;
			if (!names.length || names.length < areas.length || l.cond || (Number(flags) || 0) & 2 || (reverse && names.length > 1)) report.count(`.${n} not expressible (ignored)`);
			else { for (const z of names) whens.push(`${reverse ? "" : "!"}${kind} ${JSON.stringify(z)}`); report.count(`.${n} -> when ${reverse ? "" : "!"}${kind}`); }
		} else if (n === "itemcount") {
			// Shown while the bags hold that many (RXP: >= N by default, <N, >N, =N).
			const [ids, rule] = String(l.args || "").split(",").map((x) => x.trim());
			const m = String(rule || "").replace(/\s/g, "").match(/^([<>]?)(=?)(\d+)$/);
			const id = /^\d+$/.test(ids || "") ? Number(ids) : null;
			if (!m || !id || l.cond || (m[2] && !m[1])) report.count(".itemcount not expressible (ignored)");
			else {
				const total = Number(m[3]);
				const neg = m[1] === "<";
				const x = neg ? (m[2] ? total + 1 : total) : m[1] === ">" ? (m[2] ? total : total + 1) : total;
				// "at least 0" always holds, "fewer than 0" never: no predicate for either.
				if (x < 1) report.count(".itemcount of 0 (no condition)");
				else { whens.push(`${neg ? "!" : ""}has ${id} x${x}`); report.count(".itemcount -> when has"); }
			}
		} else if (n === "bindlocation") {
			// Skipped while the hearth is bound there (flag 1: while it is not).
			const [area, flags] = String(l.args || "").split(",").map((x) => x.trim());
			const inn = data.inns.find((i) => i.area === Number(area));
			if (!inn || l.cond) report.count(".bindlocation not expressible (ignored)");
			else { whens.push(`${(Number(flags) || 0) & 1 ? "" : "!"}bound ${JSON.stringify(inn.location)}`); report.count(".bindlocation -> when bound"); }
		} else if (n === "maxlevel") {
			const m = String(l.args || "").match(/^\s*(\d+)/);
			if (!m || l.cond) report.count(".maxlevel not expressible (ignored)");
			else { whens.push(`level<${Number(m[1]) + 1}`); report.count(".maxlevel -> when level"); }
		} else if (WHEN_OF[n]) {
			const [kind, neg] = WHEN_OF[n];
			const ids = String(l.args).split(",").map((x) => Number(x.trim())).filter((x) => x > 0);
			if (l.cond || !ids.length) report.count(`.${n} on a class line or without ids (ignored)`);
			else if (kind === "onquest" || ids.length === 1) { whens.push(`${neg ? "!" : ""}${kind} ${ids.join(",")}`); report.count(`.${n} -> when ${neg ? "!" : ""}${kind}`); }
			else report.count(`.${n} with several quests (Polestar takes one; ignored)`);
		} else if (n === "fly" && flightOf(l)) {
			add({ kind: "fly", location: flightOf(l) }, l.cond);
			report.count(".fly -> fly");
		} else if (n === "group") {
			// The step needs a group (of N): shown on its quest work.
			group = Number(l.args) >= 2 ? Number(l.args) : true;
			if (l.cond) groupForSome = true;
		} else if (n === "home") {
			const inn = innNamed(data, (plain(enText(l)).match(/Hearthstone to (.+?)\.?$/i) || [])[1] || String(l.args || "").trim(), firstPt, ctx.faction);
			add({ kind: "sethome", location: inn ? inn.location : undefined }, l.cond);
			ctx.bind = inn ? inn.location : null;
			report.count(inn ? ".home -> sethome" : ".home -> sethome nearest");
		} else if (n === "hs" && ((plain(enText(l)).match(/Hearth(?:stone)? to (.+?)\.?$/i) || [])[1] || ctx.bind)) {
			const name = placeOf((plain(enText(l)).match(/Hearth(?:stone)? to (.+?)\.?$/i) || [])[1]);
			const inn = name ? innNamed(data, name, null, ctx.faction, ctx.bind) : null;
			const area = !inn && name ? areaNamed(data, name) : null;
			if (area) {
				// A starting area: a new character's hearth is bound there, and no inn stands
				// there for `hearth` to know. Being there is what the step asks.
				add({ kind: "enter", place: area, only: "" }, l.cond);
				formatNeeds = Math.max(formatNeeds, 5);
				report.count(".hs to an area without an inn -> enter");
			} else {
				add({ kind: "hearth", location: inn ? inn.location : name || ctx.bind }, l.cond);
				report.count(".hs -> hearth");
			}
		} else if (n === "usespell" && goals.some((g) => g.kind === "cast" && g.spell === Number(l.args.split(",")[0]))) {
			report.count(".usespell beside its .cast (dropped)");
		} else if (nativeGoal(n, l, data, ctx.spells)) {
			// A goal that checks itself instead of a tick.
			const g = nativeGoal(n, l, data, ctx.spells);
			add(g, l.cond);
			formatNeeds = Math.max(formatNeeds, 5);
			report.count(`.${n} -> ${g.kind}`);
		} else if (n === "usespell") {
			report.count(".usespell without a spell name (dropped: a button in RXP)");
		} else if (TASKS.has(n)) {
			const t = plain(l.text) || TASK_TEXT[n] || n;
			if (n === "destroy") { const id = Number(l.args.split(",")[0]); if (data.items[id] && !l.cond) whens.push(`has ${id}`); }
			add({ kind: "task", text: t }, l.cond);
			formatNeeds = 5;
			report.count(`.${n} -> task`);
		} else if (n === "zone" && !completewith && !l.cond) {
			// RXP's step is done once the player is in the zone: Polestar's `enter`, the
			// arrow at RXP's last point. A step beside the route stays a way (below).
			const arg = String(l.args || "").trim();
			const name = /^\d+$/.test(arg) ? zoneName(data, Number(arg)) : arg;
			if (name) { enterZone = name; report.count(".zone -> enter"); }
			else { addTip(l); report.count(".zone unknown map (ignored)"); }
		} else if (n === "subzone") {
			// Done once the zone or subzone text reads the area's name (flag 0); flag 1
			// (done once out of it) and flag 2 (dungeons) have no Polestar form.
			const [id, flags] = String(l.args || "").split(",").map((x) => x.trim());
			const area = /^\d+$/.test(id || "") ? areaOf(data, id) : null;
			if (area && !completewith && !l.cond && !Number(flags)) { enterZone = enterZone || area.name; report.count(".subzone -> enter"); }
			else { if (!completewith) addTip(l); report.count(".subzone (ignored)"); }
		} else if (n === "timer") {
			// `.timer 20,Example RP`: a countdown to sit through (Polestar 0.3.1's `wait`); it
			// starts once the goals before it in the step are done.
			const m = /^\s*(\d+)\s*(?:,\s*(.*))?$/.exec(String(l.args || ""));
			const secs = m ? Number(m[1]) : 0;
			if (secs >= 1 && secs <= 3600 && !completewith) {
				add({ kind: "wait", seconds: secs, text: (m[2] || "").trim() || null }, l.cond);
				report.count(".timer -> wait");
			} else report.count(".timer (ignored)");
		} else if (n === "aura") {
			// `.aura <spell> >> text`: have the aura (a negative id: be rid of it), Polestar's `buff`.
			// Without text RXP skips the step once that holds: `when !buff`. A duration, stack
			// count or another unit has no Polestar form.
			const m = String(l.args || "").trim().match(/^(-?)(\d+)$/);
			const id = m ? Number(m[2]) : 0, off = !!(m && m[1]);
			if (!id) report.count(".aura with a duration, stacks or unit (ignored)");
			else if (plain(l.text)) {
				// The aura's name from the client's table: the line's `[Name]` may be the item that gives it.
				const name = ctx.spellName && ctx.spellName(id);
				if (!name) report.count(".aura of a spell the client's table does not name (ignored)");
				else { add({ kind: "buff", spell: id, name, off: off || undefined }, l.cond); formatNeeds = Math.max(formatNeeds, 11); report.count(".aura -> buff"); }
			} else if (l.cond) report.count(".aura skip form on a class line (ignored)");
			else { whens.push(`${off ? "" : "!"}buff ${id}`); formatNeeds = Math.max(formatNeeds, 11); report.count(".aura skip form -> when !buff"); }
		} else if (n === "reputation") {
			const r = repOf(l.args, data);
			if (!r) report.count(".reputation not expressible (ignored)");
			else if (r.skip) {
				// Skipped once the standing is (operator) or is not (`<`) reached: shown to the others.
				if (l.cond) report.count(".reputation skip form on a class line (ignored)");
				else { whens.push(`${r.reached ? "!" : ""}rep ${JSON.stringify(r.faction)} ${r.standing}`); formatNeeds = Math.max(formatNeeds, 11); report.count(".reputation skip form -> when rep"); }
			} else if (!r.reached) report.count(".reputation below a standing (ignored)");
			else { add({ kind: "rep", faction: r.faction, standing: r.standing }, l.cond); formatNeeds = Math.max(formatNeeds, r.standing.includes("+") ? 11 : 5); report.count(".reputation -> rep"); }
		} else if (n === "gossipoption") {
			// Pick the gossip option at the step's target: a `talk` to it that picks the option.
			const gossip = Number(String(l.args || "").split(",")[0]);
			const t = targets.find((x) => condsMeet(x.cond, l.cond));
			const npc = t && ((t.id && data.npcs[t.id]) || findNpc(data, t.name, mapId, firstPt).npc);
			const same = npc && goals.find((g) => ["talk", "vendor", "train"].includes(g.kind) && g.npc === npc.id && !g.gossip);
			if (!(gossip > 0) || !npc) report.count(".gossipoption without a known target (ignored)");
			else if (same) { same.gossip = gossip; report.count(".gossipoption -> gossip on the step's talk"); }
			else { add({ kind: "talk", npc: npc.id, gossip }, l.cond); report.count(".gossipoption -> talk, gossip"); }
		} else if (n === "goto" || n === "waypoint") {
			if (!completewith) addTip(l);
			// handled below
		} else if (n === "istrained") {
			// RXP skips the step once any of the spells is known: shown while none is.
			const ids = String(l.args).split(",").map((x) => Number(x.trim())).filter((x) => x > 0);
			if (l.cond || !ids.length) report.count(".istrained on a class line or without ids (ignored)");
			else { for (const id of ids) whens.push(`!knows ${id}`); formatNeeds = Math.max(formatNeeds, 5); report.count(".istrained -> when !knows"); }
		} else if (n === "bronzetube") {
			// Done once the bags hold a Bronze Tube, or at once after the quest that takes it (174)
			// is handed in: shown while neither holds. The reversed form has no Polestar form.
			if (l.cond || String(l.args || "").trim()) report.count(".bronzetube reversed or on a class line (ignored)");
			else { whens.push("!has 4371", "!turnedin 174"); report.count(".bronzetube -> when !has, !turnedin"); }
		} else if (n === "blastedLands") {
			for (const [item, count] of BLASTED_LANDS) add({ kind: "collect", item, count }, l.cond);
			report.count(".blastedLands -> collect the five items");
		} else if (n === "countdown") {
			const seconds = Math.round(Number(String(l.args || "").split(",")[0]));
			if (!(seconds >= 1 && seconds <= 3600)) report.count(".countdown out of range (ignored)");
			else { add({ kind: "wait", seconds, text: plain(l.text) || undefined }, l.cond); report.count(".countdown -> wait"); }
		} else if (n === "questcount") {
			const w = questcountWhens(l.args);
			if (l.cond || !w) report.count(".questcount on a class line or not expressible (ignored)");
			else { whens.push(...w.whens); report.count(w.exact ? ".questcount -> when onquest/turnedin" : ".questcount (in the log or handed in) -> when onquest"); }
		} else if (n === "skipto") {
			// `.skipto step,<label>` acts on the line before it: a `+` line is an option the player
			// picks (the jump once it is ticked), any other line the step's work (once it is done).
			const [kind, target] = String(l.args || "").split(",").map((x) => x.trim());
			const prev = step.lines[li - 1];
			if (kind !== "step" || !labelOf(target)) report.count(`.skipto ${kind || "without a target"} (dropped)`);
			else if (prev && prev.kind === "note" && !prev.cond && plain(prev.text) && notes.at(-1) === bare(plain(prev.text))) {
				options.push({ text: notes.pop(), target: labelOf(target) });
			} else if (prev && prev.kind === "cmd") jumpWhenDone = labelOf(target);
			else report.count(".skipto after a line that is no option or work (dropped)");
		} else if (IGNORED.has(n)) {
			report.count(`.${n} (ignored)`);
		} else {
			report.count(`.${n} (unknown)`);
			report.note(ctx.name, stepNo, `unknown command .${n}`, l.args);
		}
	}

	if (enterZone) {
		const last = [...gotos].reverse().find((g) => g.uiMap);
		goals.push({ kind: "enter", place: enterZone, at: at(last), only: "" });
		formatNeeds = Math.max(formatNeeds, 5);
	}
	const onlyNoteGoals = !completewith && goals.length && goals.every((g) => g.kind === "note");
	if (onlyNoteGoals) {
		for (const g of goals) g.kind = "task";
		formatNeeds = 5;
		report.count("instruction-only step -> task");
	}
	// Loop points in one map frame, as Polestar wants them.
	const placeable = gotos.filter((g) => (g.r !== 0 || gotos.length === 1) && g.live === (gotos[0] || {}).live);

	if (!goals.length && closed) {
		report.count("step: every goal closed to these races (dropped)");
		return null;
	}
	// A step done along the way (`#completewith`), sorted by what RXP's step holds:
	// - text and a farming signal (.mob, .money, .itemcount <N, an .xp target):
	//   work here first, a step of its own with a task to tick, in the middle of
	//   RXP's points;
	// - text and arrow points only: the way to the next step, the text a note there;
	// - text alone: a reminder beside the steps up to its target, as a task in
	//   Along the way (Polestar lists no notes there);
	// - goals: along as they are. Only arrow points of steps that neither farm nor
	//   fight are a way to walk; the rest are rounds Polestar finds spots for itself.
	if (completewith) {
		const only = onlyText(cond.only);
		const farm = step.lines.some((l) => l.kind === "cmd" && (l.name === "mob" || l.name === "money"
			|| (l.name === "itemcount" && l.args.includes("<")) || (l.name === "xp" && !/,\s*1\s*$/.test(l.args))));
		const fights = goals.some((g) => ["kill", "collect", "complete", "interact"].includes(g.kind));
		const way = gotos.filter((g) => g.uiMap && !g.noArrow);
		if (!goals.length && (tips.length || notes.length)) {
			for (const t of [...tips, ...notes]) goals.push({ kind: "note", text: t, only: "" });
			if (!title) title = tips[0] || notes[0];
			tips.length = 0;
			notes.length = 0;
		}
		const textOnly = goals.every((g) => g.kind === "note");
		// A step with a goal of its own (a vendor, a hand-in, a flight, an inn, a task) has an
		// arrow of its own to where it is done: its points are the walk there, not the way
		// into the step after it. Text alone is no goal.
		const selfPlaced = goals.some((g) => g.kind !== "note");
		// The player respawns or arrives elsewhere: the points before it lead nowhere.
		const travel = step.lines.some((l) => l.kind === "cmd" && (["deathskip", "hs", "fly"].includes(l.name)
			|| (l.name === "cast" && /teleport|portal/i.test(enText(l)))
			|| (l.name === "zone" && /boat|zeppelin|ship|portal|tram|ferry/i.test(enText(l)))));
		if (!farm && !fights && !selfPlaced && !travel) {
			for (const g of way) {
				// A point of one class line is that class's way.
				const o = g.cond ? andOnly(cond.only, parseCondition(g.cond, ctx.scope).only) : cond.only;
				if (Object.values(o).some((a) => !a.length)) continue;
				ctx.path.push({ ...g, only: onlyText(o), onlyObj: o, seq: ctx.seq });
			}
		}
		else {
			if (selfPlaced && way.length) report.count("waypoints of a step with a goal of its own (the goal's own arrow leads there; not carried on)", way.length);
			if (travel && way.length) report.count("waypoints of a deathskip/hearth/flight/teleport/boat step (not carried on)", way.length);
			// A step that is more than a walk, passing, ends the way waiting: points never hop over it.
			ctx.path = [];
		}
		if (goals.length && textOnly) {
			if (farm) {
				const placed = gotos.filter((g) => g.uiMap);
				const spot = at(placed[Math.floor((placed.length - 1) / 2)]);
				for (const g of goals) { g.kind = "task"; g.at = spot; }
				info = true;
				report.count("along text: work here first -> task step");
			} else if (way.length) {
				ctx.pendingNotes.push(...goals.map((g) => ({ ...g, only: g.only || only })));
				goals.length = 0;
				report.count("along text: way -> note in the next step");
			} else if (!whens.length) {
				// Polestar lists no notes under Along the way, and a task there never checks off:
				// the reminder is read where the route goes next.
				ctx.pendingNotes.push(...goals.map((g) => ({ ...g, only: g.only || only })));
				goals.length = 0;
				report.count("along text: reminder -> note in the next step");
			} else {
				// A note cannot carry the step's `when`: the reminder for the characters it is
				// for is a step of its own, held until ticked, as RXP shows it until then.
				for (const g of goals) g.kind = "task";
				report.count("along text: reminder for some characters -> task step");
			}
			formatNeeds = 5;
		}
	}
	// The options of a `.skipto` menu: a task each, a step each in convertGuide.
	if (options.length && !completewith) {
		for (const o of options) goals.push({ kind: "task", text: o.text, only: "", _option: o.target });
		formatNeeds = Math.max(formatNeeds, 5);
	} else if (options.length) report.count(".skipto option on a step done along the way (dropped)", options.length);
	// An ordinary step with instructions (`+` notes, or `>>` text with no `.goto`, as
	// inside a dungeon) holds as a `task` to tick: without one, Polestar would pass it
	// unseen or the converter would drop it.
	if (!completewith && (!goals.length || (onlyNoteGoals && goals.every((g) => g.only)))) {
		const hasMob = step.lines.some((l) => l.kind === "cmd" && l.name === "mob");
		if (notes.length) {
			const placed = gotos.filter((g) => g.uiMap);
			const spot = placed.length ? at(placed[placed.length - 1]) : undefined;
			if (!title) title = tips[0] || notes[0];
			goals.unshift(...notes.map((t) => ({ kind: "task", text: t, at: spot, only: "" })));
			notes.length = 0;
			formatNeeds = Math.max(formatNeeds, 5);
			report.count("instruction-only step -> task");
		} else if (!gotos.length && tips.length && (!droppedCmd || hasMob)) {
			const first = tips.shift();
			if (!title) title = first;
			goals.unshift({ kind: "task", text: first, only: "" });
			formatNeeds = Math.max(formatNeeds, 5);
			report.count("instruction-only step -> task");
		}
	}
	if (!goals.length && (completewith || !gotos.length)) {
		if (gotos.length || tips.length || notes.length) report.count("step: waypoints only (kept as the way into the next step)");
		return null;
	}
	// A grind step (`level` goals only) keeps RXP's last point as the place to go to.
	const grindOnly = goals.length > 0 && goals.every((g) => g.kind === "level") && !completewith;
	if ((!goals.length || grindOnly) && gotos.length) {
		const g = gotos[gotos.length - 1];
		if (g.uiMap) usedMaps.push(g.uiMap);
		goals.unshift({ kind: "goto", x: g.x, y: g.y, live: g.live, text: tips[0] && !grindOnly ? shorten(tips[0], 80) : undefined, only: "" });
	}

	// Group work about one quest: the player says whether they do it with a group
	// (`when group`, asked once per quest, on every step of it as in RXP). Else it
	// holds no solo player: optional, as Polestar does with elites.
	if (group) {
		const groupQuests = new Set(goals.filter((g) => GROUP_KINDS.has(g.kind)).map((g) => g.quest).filter((q) => q != null));
		const [q] = groupQuests;
		const ask = groupQuests.size === 1 && !groupForSome && data.quests[q];
		// Taking and handing in hold, as in RXP: a quest the player never took drops its turn-in by itself.
		for (const g of goals) if (GROUP_KINDS.has(g.kind)) { g.group = group; if (!ask && g.kind !== "accept" && g.kind !== "turnin") g.optional = true; }
		if (ask) { whens.push(`group ${q}`); formatNeeds = Math.max(formatNeeds, 5); report.count(".group, one quest -> when group"); }
		else report.count(".group -> group, optional");
	}
	// RXP's `.use` beside the quest objective it serves (the trap for the bear, the
	// bramble for the corpses): bound to that objective, it is done with it, in an along
	// step too, where a bare use never checks off. The step's one objective, or the one
	// right after the use. Elsewhere only a use right before its objective's collect: beside
	// other goals that end the step a use is their optional tool (below).
	const objectives = goals.filter((g) => ["kill", "collect", "interact", "talk"].includes(g.kind) && g.quest != null && g.oi != null);
	const oneObjective = new Set(objectives.map((g) => `${g.quest}.${g.oi}`)).size === 1;
	goals.forEach((g, i) => {
		if (g.kind !== "use" || g.quest != null || g.optional || !objectives.length) return;
		const next = goals.slice(i + 1).find((x) => x.kind !== "goto" && x.kind !== "note" && x.kind !== "use");
		const target = !completewith ? (next && next.kind === "collect" && objectives.includes(next) ? next : null)
			: oneObjective ? objectives[0] : objectives.includes(next) ? next : null;
		if (!target) return;
		g.quest = target.quest;
		g.oi = target.oi;
		report.count(".use beside a quest objective -> use quest Q.O");
	});
	// A `use` without a quest beside countable goals of a step beside the route (kill, collect,
	// complete) is the tool for them, not a goal that checks itself: the step stays along.
	const alongOf = (gs) => {
		const countable = completewith && gs.some((g) => ["kill", "collect", "complete"].includes(g.kind));
		return gs.length > 0 && gs.every((g) => ALONG_KINDS.has(g.kind) || ((g.kind === "use" || g.kind === "interact") && g.quest != null) || (countable && g.kind === "use"));
	};
	const allAlong = alongOf(goals);
	// RXP's `.use` only puts the item on a button (textOnly): beside a goal that ends the step it
	// is that goal's tool, optional, so the step ends with the goal, not with the item used.
	// Alone it holds, as in RXP, where such a step waits for the player's tick; in an along step
	// it stays the countable goals' tool (above).
	const holders = goals.filter((g) => !g.optional && !["goto", "use", "note"].includes(g.kind));
	const tools = new Set(!allAlong && holders.length ? goals.filter((g) => g.kind === "use" && g.quest == null && !g.optional) : []);
	for (const g of tools) { g.optional = true; g.tool = true; }
	if (tools.size) report.count(".use beside a goal that ends the step -> use, optional", tools.size);
	// The way here: the waypoints of the steps done along the way before this one.
	// Of the way, a goal with a place of its own keeps the last point and those on
	// other maps (leaving a city); one without keeps every point. Repeats go.
	if (!completewith && !isLoop && ctx.path.length) {
		const seenAt = new Set();
		let way = ctx.path.filter((p) => { const k = `${p.uiMap}:${p.x}:${p.y}`; return !seenAt.has(k) && seenAt.add(k); });
		// A point for other characters is not this step's way.
		const kept = way.filter((p) => !p.onlyObj || onlyMeet(p.onlyObj, cond.only));
		if (kept.length < way.length) report.count("waypoint for other classes (not carried into this step)", way.length - kept.length);
		way = kept;
		const placedGoal = goals.some((g) => g.at || ["accept", "turnin", "vendor", "train", "buy", "complete", "kill", "collect", "interact"].includes(g.kind));
		const here = mapId || (ctx.lastPlace || {}).uiMap;
		if (placedGoal) way = way.filter((p, i) => i === way.length - 1 || (here && p.uiMap !== here));
		// Leaving a city or zone: only the step right before leads out of it.
		const near = way.filter((p) => !here || p.uiMap === here || p.seq === ctx.seq - 1);
		if (near.length < way.length) report.count("waypoint on another map from further back (not carried on)", way.length - near.length);
		way = near;
		// A point where a goal of the step already leads the arrow is no way there.
		way = way.filter((p) => !goals.some((g) => g.at && g.at.x === p.x && g.at.y === p.y));
		goals.unshift(...way.map((p) => ({ kind: "goto", x: p.x, y: p.y, live: p.live, map: p.uiMap, r: p.r > 0 ? p.r : undefined, only: p.only, optional: true })));
		report.count("waypoints -> path into the next step", way.length);
		ctx.path = [];
	} else if (isLoop && !completewith) ctx.path = [];
	if (!completewith && ctx.pendingNotes.length) {
		goals.push(...ctx.pendingNotes);
		ctx.pendingNotes = [];
	}
	// An #optional step's hand-in under `.isQuestComplete` is RXP's "turn it in if you
	// finished it": `when complete` already says so, and an optional turn-in the
	// player passes leaves the quest for a later abandon, which sends Polestar's
	// route back to the quest's goals.
	if (optionalStep) for (const g of goals) {
		if (g.kind === "turnin" && g.optional && !negGoals.has(g) && !ownElite.has(g) && whens.includes(`complete ${g.quest}`)) {
			delete g.optional;
			report.count("#optional turn-in of a complete quest -> required");
		}
	}
	// A goal the data places (giver, vendor, trainer) sits where RXP's own .goto points.
	if (!usedMaps.length && mapId && goals.some((g) => ["accept", "turnin", "vendor", "train", "buy", "complete"].includes(g.kind))) usedMaps.push(mapId);
	// Accepts in a step with `when` may not happen: their quests' later goals wait
	// for the quest, like those of quests taken in an earlier guide.
	for (const g of goals) if (g.kind === "accept") (whens.length || g.optional || g.either || ctx.loose.has(g.quest) ? ctx.maybeTaken : ctx.surelyTaken).add(g.quest);
	// An abandon applies only while the quest is in the log, as in RXP: a step that
	// drops a quest the character never had, or took again later, would hold the
	// route (Polestar 0.3.0 loops on it).
	// A tool goes with the goals it serves: into their quest's own step when they all have one.
	const orphanOf = (g) => {
		if (!tools.has(g)) return questOrphan(g);
		const ids = new Set(holders.map(questOrphan));
		return ids.size === 1 ? [...ids][0] : null;
	};
	const questOrphan = (g) => {
		if (g.kind === "abandon") return g.quest;
		if (g.direct) return null; // never in the log: nothing to wait for
		const id = questOf(g);
		if (id == null) return null;
		// RXP shows a `.turnin -Q` only while Q is in the log: unless this guide takes Q, so does Polestar.
		if (negGoals.has(g) && !ctx.ownSeen.has(id)) return id;
		// A dungeon detour (`when dungeon`) works quests its dungeon guide hands out: unless this guide takes them, they wait for the quest.
		if (g.kind !== "accept" && whens.some((w) => w.startsWith("dungeon ")) && !ctx.ownSeen.has(id)) return id;
		const unsure = ctx.maybeTaken.has(id) && !ctx.surelyTaken.has(id) && !goals.some((a) => a.kind === "accept" && a.quest === id);
		return !ctx.seen.has(id) || unsure ? id : null;
	};
	// A daily hand-in takes its items from the bags: a step that does nothing else is for the
	// players who carry them (RXP: "if you don't have any, skip this step").
	if (goals.every((g) => g.direct || ["note", "task", "goto"].includes(g.kind))) {
		for (const g of goals.filter((x) => x.direct)) {
			for (const o of ((data.quests[g.quest] || {}).objectives || []).filter((x) => x.type === "item" && x.id)) {
				if (whens.some((w) => new RegExp(`^has ${o.id}\\b`).test(w))) continue;
				whens.push(`has ${o.id} x${o.count || 1}`);
				report.count("daily hand-in: shown while the bags hold its items");
			}
		}
	}
	// A bag count with no place of its own and no source on this map (cloth to save up, a
	// material to buy): RXP shows no arrow for it, and Polestar's would lead to some source
	// far away. It is counted wherever the player is.
	const stepMap = mapId || (ctx.lastPlace || {}).uiMap;
	if (stepMap && !isLoop) for (const g of goals) {
		if (g.kind !== "collect" || g.quest != null || g.at || itemSourcedOn(data, g.item, stepMap)) continue;
		g.anywhere = true;
		report.count("bag count with no source on this map -> collect anywhere");
	}
	const orphanGoals = goals.filter((g) => orphanOf(g));
	const base = {
		stepNo, title: title || tips[0] || notes[0] || null, only: cond.only, goals, tips: [...eliteTips, ...tips], notes, whens, maps: usedMaps, loop: isLoop ? placeable : [],
		completesWith: completewith ? (completewith.args.trim() === "next" ? "next" : ctx.labels && !ctx.labels.has(labelOf(completewith.args)) ? "open" : labelOf(completewith.args)) : null, sticky, label: labelDef, format: formatNeeds, allAlong, info: info && !whens.length,
		jumpTo: completewith ? null : jumpWhenDone,
	};
	if (completewith && jumpWhenDone) report.count(".skipto on a step done along the way (dropped)");
	if (!orphanGoals.length) return [base];
	// A quest taken up in an earlier file (or left out of this one): its goals go
	// in their own step that only applies while the quest is in the log.
	// One step per quest: a player holding one of them must not wait on another's goals.
	const ids = [...new Set(orphanGoals.map(orphanOf))];
	report.count(`goals for quests accepted elsewhere or abandoned -> when onquest (${orphanGoals.length})`);
	const rest = goals.filter((g) => !orphanOf(g));
	// Each goal brings the text lines before its command: a split step shows its own goals'
	// tips and a title of their own (an accept's or turn-in's, else its first tip), not the
	// heading of the neighbouring quest.
	const tipsOf = (gs) => [...new Set(gs.flatMap((g) => ownTips.get(g) || []))];
	const eliteTipsOf = (gs) => [...new Set(gs.map((g) => ownElite.get(g)).filter(Boolean))];
	const titleOf = (gs) => gs.map((g) => goalTitle.get(g)).find(Boolean) || tipsOf(gs)[0] || null;
	const orphanTips = new Set(tipsOf(orphanGoals));
	const orphanElite = new Set(eliteTipsOf(orphanGoals));
	const loose = base.tips.filter((t) => !orphanTips.has(t) && !orphanElite.has(t));
	// A part about goals done along the way stays along (and sticky) with its `when onquest`;
	// the label is only on the step's last part: what waits for the step waits for all of it.
	const partOf = (gs) => ({ completesWith: alongOf(gs) ? base.completesWith : null, allAlong: alongOf(gs) });
	const orphanSteps = ids.map((id) => {
		const own = orphanGoals.filter((g) => orphanOf(g) === id);
		return { ...base, title: own.includes(titleGoal) ? base.title : titleOf(own), maps: [], goals: own, tips: [...eliteTipsOf(own), ...tipsOf(own)], notes: [], whens: [...new Set([...whens, `onquest ${id}`])], label: null, ...partOf(own), loop: [] };
	});
	// An accept written after the hand-in of its prerequisite must stay after it: the
	// steps follow the source's order, and a way point goes with the goal it leads to.
	const acceptAfterOrphan = goals.some((g, i) => g.kind === "accept" && !orphanOf(g) && goals.slice(0, i).some(orphanOf));
	if (!acceptAfterOrphan) {
		if (!rest.length) {
			orphanSteps[0] = { ...orphanSteps[0], tips: [...orphanSteps[0].tips, ...loose], notes };
			orphanSteps[orphanSteps.length - 1].label = base.label;
			return orphanSteps;
		}
		// In the source's order: a hand-in written before an accept comes first.
		const restStep = { ...base, goals: rest, tips: loose, title: orphanGoals.includes(titleGoal) ? rest.map((g) => goalTitle.get(g)).find(Boolean) || loose[0] || null : base.title, ...partOf(rest), label: null };
		const parts = goals.indexOf(orphanGoals[0]) < goals.indexOf(rest[0]) ? [...orphanSteps, restStep] : [restStep, ...orphanSteps];
		parts[parts.length - 1].label = base.label;
		return parts;
	}
	const keyOf = goals.map((g) => orphanOf(g));
	for (let i = goals.length - 1; i >= 0; i--) if (goals[i].kind === "goto") keyOf[i] = i + 1 < goals.length ? keyOf[i + 1] : keyOf[i - 1] ?? null;
	const runs = [];
	goals.forEach((g, i) => {
		const last = runs[runs.length - 1];
		if (last && last.key === keyOf[i]) last.goals.push(g);
		else runs.push({ key: keyOf[i], goals: [g] });
	});
	const firstRest = runs.findIndex((r) => r.key == null);
	const out = runs.map((r, i) => {
		const title = r.goals.includes(titleGoal) ? base.title : titleOf(r.goals);
		const tips = [...eliteTipsOf(r.goals), ...tipsOf(r.goals)];
		if (r.key == null) return i === firstRest ? { ...base, title, goals: r.goals, tips: [...tips, ...loose], label: null, ...partOf(r.goals) } : { ...base, title, goals: r.goals, tips, notes: [], label: null, ...partOf(r.goals), loop: [] };
		// The first step keeps the zone its way points are in.
		return { ...base, title, maps: i === 0 ? base.maps : [], goals: r.goals, tips, notes: [], whens: [...new Set([...whens, `onquest ${r.key}`])], label: null, ...partOf(r.goals), loop: [] };
	});
	if (firstRest < 0) out[0] = { ...out[0], tips: [...out[0].tips, ...loose], notes };
	// What waits for this step waits for all of it: the label sits on its last part.
	out[out.length - 1].label = base.label;
	return out;
}

// A step with `.skipto` options (`+Quest in the east` `.skipto step,East`, `+Quest in the
// west` `.skipto step,West`): RXP jumps to the one the player ticks. One step per option,
// each a task with its jump; the player ticks the one they want and skips the others. The
// step's own work (if any) comes first, with its own jump; its label and text go with the
// first step.
function splitMenu(b, report) {
	const opts = b.goals.filter((g) => g._option);
	if (!opts.length) return [b];
	const work = b.goals.filter((g) => !g._option);
	const hasWork = work.some((g) => g.kind !== "note");
	if (!hasWork && b.jumpTo) report.count(".skipto after a line with no goal beside options (dropped)");
	report.count(".skipto options -> a step per option, tick one and skip the others", opts.length);
	const parts = [];
	if (hasWork) parts.push({ ...b, goals: work });
	for (const { _option, ...task } of opts) {
		// Without work of its own, the step's notes go with the first option.
		const first = !parts.length;
		parts.push({ ...b, title: task.text, goals: [...(first ? work : []), task], jumpTo: _option, completesWith: null, info: false });
	}
	return parts.map((p, i) => (i ? { ...p, label: null, tips: [], notes: [], maps: [], loop: [] } : p));
}

// A guide whose name gives no levels (dungeon quest guides): from the level at
// which every quest it takes can be taken to the highest quest. It is run once,
// with all its quests at hand, not levelled through.
// A guide with each multi-quest accept or hand-in as one line per quest (MULTI), the
// line's text on the first only: the others take their title from the data.
function expandMulti(parsed, report) {
	if (!parsed.steps.some((s) => s.lines.some((l) => l.kind === "cmd" && MULTI[l.name]))) return parsed;
	const steps = parsed.steps.map((s) => ({ ...s, lines: s.lines.flatMap((l) => {
		if (l.kind !== "cmd" || !MULTI[l.name]) return [l];
		const ids = String(l.args).split(",").map((x) => x.trim()).filter((x) => /^\d+$/.test(x));
		if (!ids.length) return [l];
		if (ids.length > 1 || l.name !== MULTI[l.name]) report.count(`.${l.name} -> ${MULTI[l.name] === "accept" ? "accept" : "turnin"} each quest`);
		// Several quests: RXP takes or hands in whichever the character is offered or has (one
		// quest's variants by giver): Polestar's `either`, done with any one of them.
		return ids.map((id, i) => ({ ...l, name: MULTI[l.name], args: id, text: i ? null : l.text, multi: ids.length > 1 || undefined, ...(l.en !== undefined ? { en: i ? null : l.en } : {}) }));
	}) }));
	return { ...parsed, steps };
}

function levelsOf(quests, data) {
	let lo = 0, hi = 0;
	for (const id of quests) {
		const q = data.quests[id];
		if (!q || !(q.level > 0)) continue;
		lo = Math.max(lo, q.minLevel > 0 ? q.minLevel : q.level);
		hi = Math.max(hi, q.level);
	}
	return hi ? `${lo}-${Math.max(lo, hi)}` : null;
}

// Where the guide sits in Polestar's menu: RXP's dungeon quest guides under
// Dungeons, each other RXP group in a folder of its own ("RXP Forever Dungeon Guide").
function menuPlace(group, subgroup) {
	const sub = String(subgroup || "").replace(/<<.*$/, "").trim();
	const name = String(group || "").replace(/<<.*$/, "").replace(/\(([AH])\)/g, "").replace(/^(RestedXP|RXP)\s+/i, "").replace(/\s+/g, " ").trim();
	if (!name) return { category: "Leveling" };
	if (/dungeon quest/i.test(name)) return { category: "Dungeons" };
	return { category: "Leveling", folder: `RXP ${name}${sub ? " · " + sub : ""}` };
}

// The races a header's `<<` line limits a guide to. "<< Alliance !NightElf" names every
// race but one: those of the other side go, and all of the side's races limit nothing.
const SIDE_RACES = { Alliance: ["Human", "Dwarf", "Gnome", "NightElf", "Skyborne"], Horde: ["Orc", "Troll", "Tauren", "Undead", "Skyborne"] };
export function headerRaces(races, faction) {
	const side = SIDE_RACES[faction];
	if (!races) return [];
	if (!side) return races;
	const own = races.filter((r) => side.includes(r));
	return own.length === side.length ? [] : own;
}

export function convertGuide(parsed, data, opts) {
	const { report, slug, packId } = opts;
	parsed = expandMulti(parsed, report);
	if (parsed.header.runIn) report.count("line run into `Forever` (Foreverstep): read as the step", parsed.header.runIn);
	// RXP's `#displayname` is the name it shows (the name itself can be an internal key).
	// One with a condition ("<< Paladin") names it for some characters only: not the title.
	// A translated guide's English header (`en`) gives the zone and levels.
	const nameOf = (h) => parseName(((h.flags || []).find((f) => f.startsWith("displayname ") && !f.includes("<<")) || "").slice("displayname ".length).trim() || h.name);
	const info = nameOf(parsed.header), enInfo = parsed.header.en ? nameOf(parsed.header.en) : info;
	const titles = new Map();
	for (const s of parsed.steps) for (const l of s.lines) {
		if (l.kind === "cmd" && (l.name === "accept" || l.name === "turnin") && l.text) {
			const id = Number((l.args.match(/^-?(\d+)/) || [])[1]);
			if (id && !titles.has(id)) titles.set(id, plain(l.text).replace(/^(accept|turn in)\s+/i, ""));
		}
	}
	// `before`: quests accepted in the guides that hand off into this one.
	// `seen` grows with this guide's accepts in route order; a goal for a quest
	// not seen yet goes in a step of its own that waits for the quest.
	const before = opts.before || new Set();
	const accepted = new Set(before);
	for (const s of parsed.steps) for (const l of s.lines) {
		if (l.kind === "cmd" && l.name === "accept") accepted.add(Number((l.args.match(/^-?(\d+)/) || [])[1]));
	}
	const hc = parseCondition(parsed.header.faction).only;
	// A header naming races of one side only (`<< Gnome Mage`) is that side's guide.
	const sideOf = (r) => Object.keys(SIDE_RACES).filter((f) => SIDE_RACES[f].includes(r));
	const sides = [...new Set((hc.race || []).flatMap((r) => (sideOf(r).length === 1 ? sideOf(r) : ["both"])))];
	const faction = hc.faction ? hc.faction[0] : sides.length === 1 && sides[0] !== "both" ? sides[0] : null;
	// Only a `<<` line of the header limits the guide; `#defaultfor` just picks which guide
	// RXP offers first, every character may still run the others.
	const races = headerRaces(hc.race, faction);
	// What the guide is for: inside it a condition counts as exact when it is a product there.
	const scope = { class: hc.class || null, race: races.length ? races : null, faction: hc.faction || null };
	const ctx = { report, name: parsed.header.name || slug, titles, accepted, ownSeen: new Set(), seen: new Set(before), spells: opts.spells || spellNames([parsed]), spellName: opts.spellName || null, faction, races, scope, classes: hc.class || [], loose: new Set(), maybeTaken: new Set(), surelyTaken: new Set(), lastPlace: null, path: [], pendingNotes: [], bind: null, drop: dropTags(opts.selfFound), levelXp: opts.levelXp || (() => null) };
	// `.convertquest A,B`: in this guide RXP reads quest A as B (the same quest under the other
	// side's id). A goal on A the data closes to its characters takes B when B is open to them.
	ctx.conversions = new Map();
	for (const s of parsed.steps) for (const l of s.lines) {
		if (l.kind !== "cmd" || l.name !== "convertquest") continue;
		const [src, dst] = String(l.args).split(",").map((x) => Number(x.trim()));
		if (src > 0 && dst > 0) ctx.conversions.set(src, dst);
	}
	// A label no step of the guide defines: RXP never ends that step beside the route.
	ctx.labels = new Set(parsed.steps.flatMap((s) => s.tags.filter((t) => t.name === "label").map((t) => labelOf(t.args))));
	const steps = [];
	// A label survives its step: one dropped (no goals, a condition nobody meets) moves to the
	// next step emitted, so a `#completewith` step still finds its target. A target that
	// has a label of its own is reached by that one.
	let lost = [];
	const alias = new Map();
	parsed.steps.forEach((s, i) => {
		const built = buildStep(s, i + 1, data, ctx) || [];
		const own = s.tags.filter((t) => t.name === "label").map((t) => labelOf(t.args));
		if (!built.length) { lost.push(...own); return; }
		if (lost.length) {
			const head = built.find((b) => b.label) || built[0];
			if (!head.label) head.label = lost[0];
			for (const l of lost) if (l !== head.label) alias.set(l, head.label);
			report.count("label of a dropped step moved to the next step", lost.length);
			lost = [];
		}
		// The step's jump once done (`.skipto` after its work) goes with its last part.
		built.forEach((b, j) => { if (j < built.length - 1) b.jumpTo = null; });
		steps.push(...built.flatMap((b) => splitMenu(b, report)));
	});
	for (const s of steps) if (alias.has(s.completesWith)) s.completesWith = alias.get(s.completesWith);
	// `.skipto`: RXP jumps once the option is ticked or the work done, so the step after it
	// jumps when it is done (`skipto <label> when done <this step>`). Forward only.
	steps.forEach((s, p) => {
		if (!s.jumpTo) return;
		const target = alias.get(s.jumpTo) || s.jumpTo;
		const j = steps.findIndex((t, k) => k > p && t.label === target);
		if (j < 0) { report.count(".skipto backward or to a label no later step has (dropped)"); return; }
		if (j === p + 1) { report.count(".skipto to the next step (no jump)"); return; }
		if (!s.label) s.label = `jump-${s.stepNo}-${p}`;
		const next = steps[p + 1];
		next.skipto = [...(next.skipto || []), { label: target, when: `done ${s.label}` }];
		report.count(".skipto -> skipto on the next step when done");
	});
	for (const s of steps) delete s.jumpTo;

	// A step of text alone holds as a task of its own (merging it into later steps read badly).
	for (const s of steps) if (s.info) s.completesWith = null;

	let defaultMap = null;
	const zone = (() => {
		for (const s of parsed.steps) for (const l of s.lines) if (l.kind === "cmd" && l.name === "goto") {
			const m = l.args.match(/^(\d+)\//);
			if (m) { defaultMap = Number(m[1]); return zoneName(data, defaultMap); }
		}
		const named = zoneIdNamed(data, enInfo.zone);
		if (named) defaultMap = named;
		if (named) return zoneName(data, named);
		// Else the zone of the first step that is somewhere.
		const first = steps.find((s) => (s.maps || []).length);
		if (first) defaultMap = first.maps[0];
		return first ? zoneName(data, first.maps[0]) : null;
	})();
	const guide = {
		name: parsed.header.name || slug,
		title: info.zone || parsed.header.name,
		faction,
		classes: hc.class || null,
		races,
		levels: enInfo.levels || levelsOf([...accepted].filter((id) => !before.has(id)), data) || (String(parsed.header.subgroup || "").match(/\b(\d+-\d+)\b/) || [])[1]
			// RXP's endgame guides (keys, attunements, gear sets) without a quest that tells: the level cap.
			|| (/\bEndgame\b/i.test(String(parsed.header.group || "")) ? "60-60" : null),
		zone,
		defaultMap,
		...menuPlace(parsed.header.group, parsed.header.subgroup),
		sourceSteps: parsed.steps.length,
		steps,
	};
	return render(guide, { report, slug, packId, next: opts.next || [] });
}
