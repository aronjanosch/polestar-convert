// The intermediate form every adapter (RXP, Journey, Zygor)
// produces and `emit.mjs` turns into Polestar `.guide` text. An adapter reads
// its source format and the Polestar data; the renderer knows only Polestar's
// DSL. Nothing here knows about RXP.
//
// Guide = {
//   name,                   // for report lines
//   title, faction?, classes?, races?, levels?, zone?, defaultMap?, category?, folder?, skills?,
//   next?                   // slug of the following guide, set by the CLI
//   steps: [Step],
// }
// Step = {
//   stepNo,                 // position in the source, for report lines
//   title?, only: {class?, race?, faction?}, whens: ["level>=5", ...],
//   goals: [Goal], tips: [text], notes: [text],
//   maps: [uiMapID],        // maps its goals sit on; the first becomes `zone map`
//   loop: [{x, y, live}],   // spawn area points of a grind step; [] when none
//   label?,                 // name other steps can wait for
//   completesWith?,         // "next" or a label: the step is optional until then
//   alongUntil?,            // label: the step is `along until` exactly it (not the step after)
//   skipto?: [{label, when}], // `skipto <label> when <when>` lines, before the goals
//   allAlong,               // its goals are all work done along the way
//   format,                 // lowest pack format its goals need
// }
// Goal = { kind, only: "Warrior,Priest" | "", optional?, ...fields } with `kind` one of
//   accept/turnin {quest, title?, at?, item? (accept: started from it)}   complete {quest, title?, at?}
//   kill {npc, quest?, oi?, text?} (no quest: `kill <npc>`)  talk {npc}  collect {item, itemName?, quest?, oi?, count?}
//   interact {object, quest?, oi?}  learn {spell, name?, npc?}  rep {faction, standing}  money {copper}  buy {item, itemName?, count, npc?}  (no npc: nearest)
//   vendor {npc?}  train {npc?|class|profession, rank?, comment?}  use {item}
//   level {level, xp?}  skill {skill, n}  task {text}  note {text}
//   abandon {quest}  destroy {item}  cast {spell, name}  wait {seconds, text?}  enter {place, at?}  goto {x, y, live, map?, r?, text?}
//   sethome {location?} (none: the nearest inn)  hearth {location}  getfp {location}  fly {location}
// Any goal may carry `group: N | true` (needs a group), `either: true` (one of the step's
// `either` goals is enough: pack format 11); talk, vendor and train `gossip: <optionID>`.
// `at` = {x, y, live, map?}: where the goal is, when the data does not know; `map`
// when it is not the step's zone.

export function q(text) { return `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`; }
export function bare(text) { return String(text).replace(/"/g, "'"); }

const atText = (at) => (at ? ` @${at.x},${at.y}${at.map != null ? " map " + at.map : ""}${at.live ? "" : " era"}` : "");
const nameText = (g) => (g.itemName ? ` ${q(g.itemName)}` : "");

// A goal's text without `only`/`optional`, and its trailing `-- comment`.
export function goalText(g) {
	switch (g.kind) {
		case "accept": case "turnin": case "complete":
			return `${g.kind} ${g.quest}${g.title ? " " + q(g.title) : ""}${atText(g.at)}${g.item ? " item " + g.item : ""}${g.direct ? " direct" : ""}`;
		case "talk": return `talk ${g.npc}${g.quest != null ? ` quest ${g.quest}.${g.oi}` : ""}${atText(g.at)}`;
		case "kill": return `kill ${g.npc}${g.quest != null ? ` quest ${g.quest}.${g.oi}` : ""}${g.text ? " " + q(g.text) : ""}${atText(g.at)}`;
		case "interact": return `interact ${g.object}${g.quest != null ? ` quest ${g.quest}.${g.oi}` : ""}${atText(g.at)}`;
		case "learn": return `learn ${g.spell}${g.name ? " " + q(g.name) : ""}${g.npc ? " npc " + g.npc : ""}`;
		case "rep": return `rep ${q(g.faction)} ${g.standing}`;
		case "buff": return `buff ${g.spell}${g.name ? " " + q(g.name) : ""}${g.off ? " off" : ""}`;
		case "money": return `money ${g.copper}`;
		case "collect":
			if (g.quest != null && g.oi != null) return `collect ${g.item}${nameText(g)} quest ${g.quest}.${g.oi}${atText(g.at)}`;
			return `collect ${g.item}${nameText(g)} x${g.count || 1}${g.anywhere ? " anywhere" : atText(g.at)}`;
		case "buy": return `buy ${g.item}${nameText(g)} x${g.count || 1} ${g.npc ? "npc " + g.npc : "nearest"}`;
		case "vendor": return g.npc ? `vendor ${g.npc}` : "vendor nearest";
		case "train":
			// With a rank Polestar reads the words up to the first modifier as profession and rank: no quotes.
			if (g.profession) return `train ${g.profession.includes(" ") && !g.rank ? q(g.profession) : g.profession}${g.rank ? " " + g.rank : ""}${g.npc ? " npc " + g.npc : ""}`;
			if (g.class) return "train class";
			return `train ${g.npc}`;
		// No quest and no place: used where the player stands (Polestar 0.4.4 `anywhere`), not an arrow to nowhere.
		case "use": return `use ${g.item}${g.quest != null ? ` quest ${g.quest}.${g.oi}` : ""}${g.quest == null && !g.at ? " anywhere" : atText(g.at)}`;
		case "level": return `level ${g.level}${g.xp != null ? "+" + g.xp : ""}`;
		case "skill": return `skill ${q(g.skill)} ${g.n}`;
		case "task": return `task ${q(g.text)}${atText(g.at)}`;
		case "note": return `note ${q(g.text)}`;
		case "abandon": return `abandon ${g.quest}`;
		case "destroy": return `destroy ${g.item}`;
		case "wait": return `wait ${g.seconds}${g.text ? " " + q(g.text) : ""}`;
		case "cast": return `cast ${g.spell} ${q(g.name)}`;
		case "enter": return `enter ${q(g.place)}${atText(g.at)}`;
		case "goto": return `goto ${g.x},${g.y}${g.text ? " " + q(g.text) : ""}${g.map != null ? " map " + g.map : ""}${g.r ? " r " + g.r : ""}${g.live ? "" : " era"}`;
		case "sethome": return g.location ? `sethome ${q(g.location)}` : "sethome nearest";
		case "hearth": case "getfp": case "fly": return `${g.kind} ${q(g.location)}`;
		default: throw new Error(`unknown goal kind ${g.kind}`);
	}
}

// The quest a goal depends on being in the log (turn-in, complete, objectives), or null.
export function questOf(g) {
	return ["turnin", "complete", "kill", "talk", "collect", "interact", "use"].includes(g.kind) && g.quest != null ? g.quest : null;
}

export class Report {
	constructor() { this.counts = new Map(); this.items = []; }
	count(key, n = 1) { this.counts.set(key, (this.counts.get(key) || 0) + n); }
	note(guide, stepNo, what, line) { this.items.push({ guide, stepNo, what, line }); }
}
