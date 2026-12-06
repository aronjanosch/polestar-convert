// The RXP adapter's helpers that need no Polestar data, and a translated run on invented data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGuide } from "../src/rxp/parse.mjs";
import { skillWhen, questcountWhens, spellNames, moneyWhen, cooldownWhen, convertGuide, friendlyKillText, headerRaces, guideShown } from "../src/rxp/convert.mjs";
import { goalText, Report } from "../src/ir.mjs";
import { innNamed } from "../src/data.mjs";
import { alignFile, pairLanguage } from "../src/rxp/locale.mjs";
import { expandIncludes } from "../src/rxp/chain.mjs";
import { pairRendered } from "../src/i18n/pair.mjs";

test("RXP's skill skip form becomes a when skill", () => {
	assert.equal(skillWhen("cooking,50,1"), "!skill Cooking 50");
	assert.equal(skillWhen("firstaid,<1,1"), 'skill "First Aid" 1');
	assert.equal(skillWhen("herbalism, <75, 1"), "skill Herbalism 75");
	assert.equal(skillWhen("riding,75,1"), null);
	assert.equal(skillWhen("cooking,50"), null);
	assert.equal(skillWhen("cooking,50,0"), null);
});

test("spell names come from the lines that cast them", () => {
	const g = parseGuide([
		"step",
		"    .cast 18960 >>|cRXP_WARN_Cast|r |T135758:0|t[Teleport: Moonglade]",
		"    .cast 818 >>Cast Basic Campfire.",
		"    .usespell 1308247 >>Eat |T1:0|t[|cRXP_LOOT_Odd Flesh|r]",
		"    .usespell 2550",
		"    .cast 1,2 >>|T1:0|t[Two Spells]",
	].join("\n"));
	const names = spellNames([g]);
	assert.equal(names.get(18960), "Teleport: Moonglade");
	assert.equal(names.get(818), "Basic Campfire");
	assert.equal(names.get(1308247), "Odd Flesh");
	assert.equal(names.has(2550), false);
	assert.equal(names.has(1), false);
	assert.equal(goalText({ kind: "cast", spell: 818, name: "Basic Campfire" }), 'cast 818 "Basic Campfire"');
});

test("RXP's money skip form becomes a when money, in copper", () => {
	assert.equal(moneyWhen("<0.1"), "money>=1000");
	assert.equal(moneyWhen(">1.5"), "money<15000");
	assert.equal(moneyWhen(" <2 "), "money>=20000");
	assert.equal(moneyWhen("5"), null);
});

test("RXP's cooldown skip form becomes a when cooldown up to RXP's 2 seconds", () => {
	assert.equal(cooldownWhen("item,6948,>0,1"), "!cooldown item 6948");
	assert.equal(cooldownWhen("item,6948,<0"), "cooldown item 6948");
	assert.equal(cooldownWhen("item,6948,>2,1"), "!cooldown item 6948");
	assert.equal(cooldownWhen("spell,1259416,>0,1"), "!cooldown spell 1259416");
	assert.equal(cooldownWhen("item,6948,<600"), null);
});

// A translated guide through the whole RXP run, on invented text and data.
const data = {
	quests: { 1: { title: "A Thing", start: { npc: [201] }, end: { npc: [201] }, level: 2, minLevel: 1, objectives: [] } },
	npcs: { 201: { name: "Bob", spawns: { 1: { pts: [[10, 10]] } }, rank: 0 } },
	items: {}, objects: {}, zones: { 1: { name: "Testville" } },
	frames: { forever: { 1: { left: 100, right: 0, top: 100, bottom: 0 } }, era: {} },
	races: null, inns: [], flights: [], journal: new Map(), hasProfessions: false,
	npcByName: new Map([["bob", [{ id: 201, name: "Bob", spawns: { 1: { pts: [[10, 10]] } }, rank: 0 }]]]),
};
const EN = `#name 1-6 Testville
step
    >>Talk to Bob by the well
    .accept 1 >> Accept A Thing
    .target Bob
step
    >>Walk to the old mill
    .goto 1,10,10
`;
const TR = EN.replace("1-6 Testville", "1-6级 测试镇").replace("Talk to Bob by the well", "在井边与鲍勃对话")
	.replace("Accept A Thing", "接受任务 一件事").replace(".target Bob", ".target 鲍勃").replace("Walk to the old mill", "走到老磨坊");
const render = (g) => convertGuide(g, data, { report: new Report(), slug: "testville", packId: "mine", next: [], before: new Set() }).text;

test("a translated guide pairs through convert", () => {
	const en = parseGuide(EN);
	const [aligned] = alignFile([en], [parseGuide(TR)], new Report());
	const pairs = pairRendered(render(en), render(aligned.guide), new Report());
	assert.equal(pairs.get("Talk to Bob by the well"), "在井边与鲍勃对话");
	assert.equal(pairs.get("Walk to the old mill"), "走到老磨坊");
	assert.equal(aligned.names.get("Bob"), "鲍勃");
	const run = pairLanguage([[en]], [[parseGuide(TR)]], [{ at: 0, slug: "testville", text: render(en) }], render);
	assert.equal(run.pairs.get("Talk to Bob by the well"), "在井边与鲍勃对话");
	assert.equal(run.names.get("Bob"), "鲍勃");
});

test("a translated guide is converted by its English words: same goals, translated texts", () => {
	const en = parseGuide(`#name 1-6 Testville
step
    .hs >>Hearth to Testville
step
    .xp 4 >>Grind to level 4
`);
	const tr = parseGuide(`#name 1-6级 测试镇
step
    .hs >>使用炉石回到测试镇
step
    .xp 4 >>刷怪升级到 4 级
`);
	const withInn = { ...data, inns: [{ location: "Testville", names: [], map: 1, c: 0, x: 10, y: 10 }] };
	const conv = (g) => convertGuide(g, withInn, { report: new Report(), slug: "testville", packId: "mine", next: [], before: new Set() }).text;
	const [aligned] = alignFile([en], [tr], new Report());
	const report = new Report();
	pairRendered(conv(en), conv(aligned.guide), report);
	assert.equal(report.counts.size, 0, [...report.counts.keys()].join(", "));
	assert.match(conv(aligned.guide), /levels 1-6/);
});

test("a missing translation file leaves the guide English", () => {
	const en = parseGuide(EN);
	assert.deepEqual(alignFile([en], [], new Report()), [null]);
	const run = pairLanguage([[en]], [[]], [{ at: 0, slug: "testville", text: render(en) }], () => { throw new Error("not rendered"); });
	assert.equal(run.pairs.size, 0);
	assert.equal(run.guides.get("testville").counts.get("locale: guide not paired"), 1);
});

test("an included guide's steps come from the translated file too", () => {
	const inc = `#group G\n#name Part\nstep\n    >>Walk to the old mill\n    .goto 1,10,10\n`;
	const main = `#group G\n#name Whole\nstep\n    #include G\\Part\n`;
	const tr = inc.replace("Walk to the old mill", "走到老磨坊").replace("#name Part", "#name 部分");
	const en = [parseGuide(inc), parseGuide(main)];
	const expanded = expandIncludes(en, new Report());
	const run = pairLanguage([en], [[parseGuide(tr), parseGuide(main)]], [{ at: 1, slug: "whole", text: render(expanded[1]) }], render);
	assert.equal(run.pairs.get("Walk to the old mill"), "走到老磨坊");
});

// A small world: two weapon masters, a smith who sells and does not train, a vendor named by first name.
function fakeData() {
	const npcs = {
		1: { id: 1, name: "Bixi", roles: ["trainer"], spawns: {} },
		2: { id: 2, name: "Buliwyf", roles: ["trainer"], spawns: {} },
		3: { id: 3, name: "Grundel", roles: ["vendor"], spawns: {} },
		4: { id: 4, name: "Oliver Dwor", roles: ["vendor"], spawns: { 1: { pts: [[1, 1]] } } },
		5: { id: 5, name: "Oliver", spawns: {} },
	};
	const items = { 10: { id: 10, name: "Stiletto", vendors: [4] } };
	const npcByName = new Map();
	for (const n of Object.values(npcs)) npcByName.set(n.name.toLowerCase(), [...(npcByName.get(n.name.toLowerCase()) || []), n]);
	return { quests: {}, npcs, zones: {}, frames: {}, items, races: {}, objects: {}, journal: new Map(), inns: [], flights: [], hasProfessions: false, npcByName };
}
const guideText = (body) => convertGuide(parseGuide("#name T\n" + body), fakeData(), { report: new Report(), slug: "t", packId: "chk" });
const goalsOf = (out) => String(out.text || out).split("\n").map((l) => l.trim()).filter((l) => /^(train|buy|vendor|task|note|when)\b/.test(l));

test("two trainers: each .train takes the target written beside it", () => {
	const out = guideText(["step", "    .train 1,1 >> Train Thrown", "    .target +Bixi", "    .train 2,1 >> Train 2h Maces", "    .target +Buliwyf"].join("\n"));
	assert.deepEqual(goalsOf(out), ["train 1 -- Train Thrown", "train 2 -- Train 2h Maces"]);
});

test("a target without the trainer role is no trainer: train class", () => {
	const out = guideText(["step << Warrior", "    .train 6673 >> Train Battle Shout", "    .target Grundel"].join("\n"));
	assert.deepEqual(goalsOf(out), ["train class only Warrior -- Train Battle Shout"]);
});

test(".trainer is a train goal at the step's trainer", () => {
	const out = guideText(["step", "    .trainer >> Train your class spells", "    .target Bixi"].join("\n"));
	assert.deepEqual(goalsOf(out), ["train 1 -- Train your class spells"]);
});

test(".trainer with one target per class: each class trains at its own trainer", () => {
	const out = guideText(["step << Warlock/Paladin", "    .trainer >> Train your class spells", "    .target Bixi << Warlock", "    .target Buliwyf << Paladin"].join("\n"));
	assert.deepEqual(goalsOf(out), ["train 1 only Warlock -- Train your class spells", "train 2 only Paladin -- Train your class spells"]);
});

test("a group step about several quests holds on its turn-ins; only the group work is optional", () => {
	const out = String(guideText(["step", "    .group", "    .turnin 11 >> Turn in A", "    .accept 12 >> Accept B", "    .complete 12,1"].join("\n")).text || "");
	const goals = out.split("\n").map((l) => l.trim()).filter((l) => /^(turnin|accept|complete)\b/.test(l));
	assert.deepEqual(goals.map((l) => /\boptional\b/.test(l)), [false, false, true]);
});

test("a buy takes the vendor the text names by first name, and .vendor <id> with a buy text buys", () => {
	const out = guideText(["step", ">>|cRXP_BUY_Talk to|r |cRXP_FRIENDLY_Oliver|r|cRXP_BUY_. Buy a|r [Stiletto]", "    .collect 10,1,5,1 --Stiletto (1)"].join("\n"));
	assert.deepEqual(goalsOf(out), ["buy 10 x1 npc 4"]);
	const out2 = guideText(["step", "    .vendor 4 >> |cRXP_BUY_Buy a|r [Stiletto]", "    .collect 10,1"].join("\n"));
	assert.deepEqual(goalsOf(out2), ["buy 10 x1 npc 4"]);
	const out3 = guideText(["step", "    .vendor >> |cRXP_BUY_Buy a|r [Thing] from someone"].join("\n"));
	assert.deepEqual(goalsOf(out3), ["vendor nearest -- Buy a [Thing] from someone"]);
});

test("a profession spell is a profession train; a text-less check is a when skill; a pet spell is no trainer visit", () => {
	const out = guideText(["step", "    .train 2575,3 --Mining Trained", "    .train 2981 >>|cRXP_WARN_Attack mobs with it to learn|r [Claw (Rank 2)]"].join("\n"));
	assert.deepEqual(goalsOf(out), ["when skill Mining 1", 'task "Attack mobs with it to learn [Claw (Rank 2)]"']);
});

test("a kill objective on a friendly NPC reads as talking, not killing", () => {
	const data = { npcs: { 1: { name: "Sentinel Shaya", faction: "A" }, 2: { name: "Dashel", faction: "A" }, 3: { name: "Grell", faction: "H" } } };
	const line = (text, comment) => ({ text, comment });
	const q = (objectiveText) => ({ objectiveText });
	assert.equal(friendlyKillText({ id: 1, count: 1 }, q("Listen to Shaya."), "Alliance", line(null, null), data), "Talk to Sentinel Shaya");
	assert.equal(friendlyKillText({ id: 1, count: 1 }, q("Heal her."), "Alliance", line(null, "Heal and fortify Sentinel Shaya"), data), "Heal and fortify Sentinel Shaya");
	assert.equal(friendlyKillText({ id: 1, count: 1 }, q("Find Shaya."), "Alliance", line(null, "Shaya (1)"), data), "Find Sentinel Shaya");
	assert.equal(friendlyKillText({ id: 2, count: null }, q("Defeat Dashel in Stormwind."), "Alliance", line(null, null), data), undefined);
	assert.equal(friendlyKillText({ id: 3, count: 1 }, q("Speak."), "Alliance", line(null, null), data), undefined);
});

test("an #optional hand-in that waits for its quest to be complete holds; one that only waits for the quest stays optional", () => {
	const d = fakeData();
	d.quests[11] = { id: 11, title: "A", start: { npc: [4] }, end: { npc: [4] }, objectives: [{ type: "item", id: 10, count: 1 }] };
	const text = (body) => String(convertGuide(parseGuide("#name T\nstep\n    .accept 11\n" + body), d, { report: new Report(), slug: "t", packId: "chk" }).text);
	const turnin = (t) => t.split("\n").map((l) => l.trim()).find((l) => l.startsWith("turnin 11"));
	assert.equal(turnin(text("step\n    #optional\n    .turnin 11 >> Turn in A\n    .isQuestComplete 11\n")), "turnin 11");
	assert.match(turnin(text("step\n    #optional\n    .turnin 11 >> Turn in A\n    .isOnQuest 11\n")), /\boptional\b/);
});

test("RXP's subzone by AreaTable id: .subzone is an enter, .subzoneskip a when on the subzone or, for a zone, the zone", () => {
	const d = fakeData();
	d.areas = new Map([[254, { name: "Blackrock Mountain", parent: 46 }], [1, { name: "Dun Morogh", parent: 0 }], [2257, { name: "Deeprun Tram", parent: 0 }]]);
	d.zones = { 1426: { name: "Dun Morogh" } };
	const lines = (body) => String(convertGuide(parseGuide("#name T\nstep\n" + body), d, { report: new Report(), slug: "t", packId: "chk" }).text)
		.split("\n").map((l) => l.trim()).filter((l) => /^(enter|when|train)\b/.test(l));
	assert.deepEqual(lines("    .subzone 254 >>Travel to Blackrock Mountain\n"), ['enter "Blackrock Mountain"']);
	assert.deepEqual(lines("    .subzone 254,1 >>Leave Blackrock Mountain\n    .train 1,1 >> Train Thrown\n    .target Bixi\n"), ["train 1 -- Train Thrown"]);
	const skip = (args) => lines(`    .subzoneskip ${args}\n    .train 1,1 >> Train Thrown\n    .target Bixi\n`);
	assert.deepEqual(skip("254"), ['when !subzone "Blackrock Mountain"', "train 1 -- Train Thrown"]);
	assert.deepEqual(skip("254,1"), ['when subzone "Blackrock Mountain"', "train 1 -- Train Thrown"]);
	assert.deepEqual(skip("1"), ['when !zone "Dun Morogh"', "train 1 -- Train Thrown"]);
	assert.deepEqual(skip("254,2"), ["train 1 -- Train Thrown"]);
	assert.deepEqual(skip("999"), ["train 1 -- Train Thrown"]);
	assert.deepEqual(skip("2257"), ["train 1 -- Train Thrown"]);
});

test(".stable is a task to tick, with RXP's text or its default", () => {
	assert.deepEqual(goalsOf(guideText("step << Hunter\n    .stable >> Withdraw your pet\n")), ['task "Withdraw your pet"']);
	assert.deepEqual(goalsOf(guideText("step << Hunter\n    .stable\n")), ['task "Stable your pet"']);
});

test("a tag with its own condition holds only for those characters: the step splits", () => {
	const d = fakeData();
	d.quests[11] = { id: 11, title: "A", start: { npc: [4] }, end: { npc: [4] }, objectives: [{ type: "kill", id: 4, count: 3, text: "Oliver Dwor" }] };
	const out = String(convertGuide(parseGuide("#name T\nstep\n    .accept 11\nstep\n    #completewith next << Warrior\n    .complete 11,1\nstep\n    .turnin 11\n"), d, { report: new Report(), slug: "t", packId: "chk" }).text);
	const steps = out.split(/\n(?=step)/).filter((s) => /quest 11\.1/.test(s));
	assert.equal(steps.length, 2);
	const warrior = steps.find((s) => /only Warrior\b/.test(s));
	const others = steps.find((s) => s !== warrior);
	assert.match(warrior, /\balong\b/);
	assert.doesNotMatch(others, /\balong\b/);
	assert.doesNotMatch(others, /only Warrior\b/);
});

test("a header naming races of one side only is that side's guide", () => {
	const header = (cond) => String(guideText(`<< ${cond}\nstep\n    .train 1,1 >> Train Thrown\n    .target Bixi\n`).text).split("\n").filter((l) => /^(faction|race|class) /.test(l));
	assert.deepEqual(header("Gnome Mage"), ["faction Alliance", "class Mage", "race Gnome"]);
	assert.deepEqual(header("Orc/Troll"), ["faction Horde", "race Orc, Troll"]);
	assert.deepEqual(header("Skyborne"), ["race Skyborne"]);
});

test("a negative quest id on an optional hand-in is read as the quest", () => {
	assert.equal(goalText({ kind: "turnin", quest: 214 }), "turnin 214");
});

test("RXP's objective number is the fallback when no name fits, and is checked against the data", async () => {
	const { resolveObjective } = await import("../src/objective.mjs");
	const three = { objectives: [{ type: "kill", id: 1, text: "Firegut Ogre Mage" }, { type: "kill", id: 2, text: "Firegut Ogre" }, { type: "kill", id: 3, text: "Firegut Brute" }] };
	assert.equal(resolveObjective(three, "", null, { index: 2 }).index, 2);
	assert.equal(resolveObjective(three, "", null, { index: 4 }), null);
	assert.equal(resolveObjective(three, "", null), null);
	// the name wins over the number when it fits
	assert.equal(resolveObjective(three, "Firegut Brute slain (7)", null, { index: 1 }).index, 3);
	// a loose name hit that the number contradicts is no match
	const two = { objectives: [{ type: "kill", id: 1, text: "Fillion Flamebreeze" }, { type: "object", id: 2, text: "Dusty Bedroll" }] };
	assert.equal(resolveObjective(two, "Carry Fillion Flamebreeze to safety while avoiding enemies", null, { index: 2 }), null);
	// two names that fit: the longer one
	const murlocs = { objectives: [{ type: "kill", id: 1, text: "Murloc Streamrunner" }, { type: "kill", id: 2, text: "Murloc" }] };
	assert.equal(resolveObjective(murlocs, "Murloc Streamrunners slain (4)", null, { index: 1 }).index, 1);
	// an item that is not the quest's objective is no hit
	assert.equal(resolveObjective({ objectives: [{ type: "item", id: 5, text: "Ore" }] }, "", 9, { strictItem: true }), null);
});

test("a header's race limit keeps the guide's own side only", () => {
	const all = ["Human", "Dwarf", "Gnome", "NightElf", "Orc", "Troll", "Tauren", "Undead", "Skyborne"];
	assert.deepEqual(headerRaces(all.filter((r) => r !== "NightElf"), "Alliance"), ["Human", "Dwarf", "Gnome", "Skyborne"]);
	assert.deepEqual(headerRaces(["Human", "Dwarf", "Gnome", "NightElf", "Skyborne"], "Alliance"), []);
	assert.deepEqual(headerRaces(["Orc", "Troll"], "Horde"), ["Orc", "Troll"]);
	assert.deepEqual(headerRaces(undefined, "Horde"), []);
});

test("an inn named by zone is one of the guide's own side, the bound one first", () => {
	const data = {
		zones: { 1444: { name: "Feralas" } },
		inns: [
			{ location: "Camp Mojache", names: [], map: 1444, c: 1, x: 75, y: 45 },
			{ location: "Feathermoon Stronghold", names: [], map: 1444, c: 0, x: 31, y: 43 },
			{ location: "Theramore", names: [], map: 1, c: 0, x: 1, y: 1 },
			{ location: "Booty Bay", names: [], map: 2, c: 0, x: 1, y: 1 },
		],
	};
	assert.equal(innNamed(data, "Feralas", null, "Alliance").location, "Feathermoon Stronghold");
	assert.equal(innNamed(data, "Feralas", null, "Horde").location, "Camp Mojache");
	assert.equal(innNamed(data, "Feralas", null, "Horde", "Camp Mojache").location, "Camp Mojache");
	assert.equal(innNamed(data, "Booty Bay", null, "Horde").location, "Booty Bay");
});

const stepsOf = (body) => String(guideText(body).text || "");

test("#completewith a label no step defines is a bare along; a label only earlier is an ordinary step", () => {
	const none = stepsOf(["step", "    #completewith Nowhere", "    .collect 10,3 >> Collect things", "step", "    .goto 1,10,10"].join("\n"));
	assert.match(none, /^  along$/m);
	assert.doesNotMatch(none, /along until/);
	const earlier = stepsOf(["step", "    #label Back", "    .goto 1,10,10", "step", "    #completewith Back", "    .collect 10,3 >> Collect things"].join("\n"));
	assert.doesNotMatch(earlier, /^  along/m);
});

test("a label survives its dropped step: a #completewith step finds its target", () => {
	const out = stepsOf(["step", "    #completewith Spot", "    .collect 10,3 >> Collect things", "step", "    #label Spot", "    #completewith Fin", "    .goto 1,10,10", "step", "    .accept 1 >> Accept A", "step", "    #label Fin", "    .accept 2 >> Accept B"].join("\n"));
	assert.match(out, /along until \S+/);
	const m = out.match(/along until (\S+)/)[1];
	assert.match(out, new RegExp(`label ${m}\\b`));
});

test("a use without quest beside countable goals of a #completewith step stays along", () => {
	const out = stepsOf(["step", "    #completewith next", "    .use 10 >> Use the thing", "    .collect 10,3 >> Collect things", "step", "    .accept 1 >> Accept A"].join("\n"));
	assert.match(out, /^  along/m);
	assert.match(out, /^  use /m);
});

test("a per-quest split keeps the along and the label sits on the last part", () => {
	const out = stepsOf(["step", "    #completewith Done", "    #label Mid", "    .complete 901,1 >> Do A", "    .complete 902,1 >> Do B", "step", "    #label Done", "    .accept 1 >> Accept A", "step", "    .accept 2 >> Accept B"].join("\n"));
	const parts = out.split(/^step/m).slice(1);
	const onq = parts.filter((p) => /when onquest/.test(p));
	assert.ok(onq.length >= 2, out);
	assert.ok(onq.every((p) => /along until/.test(p)), out);
});

// Carried gotos: a small map with a vendor, to see which points of a `#completewith` step reach the next one.
const mapText = (body, extra = {}) => String(convertGuide(parseGuide("#name T\n" + body), { ...fakeData(), zones: { 1: { name: "Testville" } }, frames: { forever: {}, era: { 1: { left: 100, right: 0, top: 100, bottom: 0 } } }, ...extra }, { report: new Report(), slug: "t", packId: "chk" }).text);
const gotosOf = (text) => text.split("\n").map((l) => l.trim()).filter((l) => /^goto\b/.test(l));
const WALK = ["step", "    >>Walk to the mill", "    .goto 1,70,70"];

test("a goto naming its map by number is a point on that map", () => {
	assert.deepEqual(gotosOf(mapText(WALK.join("\n"))), ['goto 70,70 "Walk to the mill" era']);
});

test("a world point off its map is left out, not written outside 0-100", () => {
	const text = mapText(["step", "    #completewith next", "    .goto 1/0,150,30", "    .goto 1/0,30,30", "    >>Go east", "step", "    >>Talk", "    .goto 1/0,20,20"].join("\n"));
	assert.deepEqual(gotosOf(text).map((l) => l.split(" ")[1]), ["70,70", "80,80"]);
});

test("a #completewith step with a goal of its own carries no points on", () => {
	const text = mapText(["step", "    #completewith next", "    .goto 1,20,20", "    .goto 1,30,30", "    >>Buy water", "    .vendor 4", ...WALK].join("\n"));
	assert.equal(gotosOf(text).some((l) => /^goto (20|30),/.test(l)), false);
});

test("a #completewith walk carries its points into the next step", () => {
	const text = mapText(["step", "    #completewith next", "    .goto 1,20,20", "    >>Go east", ...WALK].join("\n"));
	assert.equal(gotosOf(text).some((l) => /^goto 20,20/.test(l)), true);
});

test("a deathskip, hearth or teleport step carries no points and ends a way that waited", () => {
	for (const line of ["    .deathskip >>Die and respawn", "    .hs >>Hearth to Testville", "    .cast 18960 >>Cast [Teleport: Moonglade]"]) {
		const text = mapText(["step", "    #completewith next", "    .goto 1,20,20", "    >>Go east", "step", "    #completewith next", "    .goto 1,30,30", line, ...WALK].join("\n"));
		assert.deepEqual(gotosOf(text).filter((l) => /^goto (20|30),/.test(l)), [], line);
	}
});

test("a #completewith step that is no walk ends the way waiting before it", () => {
	const text = mapText(["step", "    #completewith next", "    .goto 1,20,20", "    >>Go east", "step", "    #completewith next", "    .goto 1,40,40", "    .mob Boar", "    >>Kill boars", ...WALK].join("\n"));
	assert.deepEqual(gotosOf(text).filter((l) => /^goto (20|40),/.test(l)), []);
});

test("a point for other classes is not the way into a step of another class", () => {
	const text = mapText(["step", "    #completewith next", "    .goto 1,20,20 << Warrior", "    >>Go east", "step << Mage", "    >>Walk to the mill", "    .goto 1,70,70"].join("\n"));
	assert.equal(gotosOf(text).some((l) => /^goto 20,20/.test(l)), false);
});

test("a goal's place is not the guide's last place on a dungeon detour", () => {
	const body = ["step", "    >>Walk to the cave", "    .goto 1,70,70", "step", "    .dungeon WC", "    .complete 99,1 >>Kill Boss"].join("\n");
	assert.equal(/complete 99[^\n]*@70,70/.test(mapText(body)), false);
});

test("RXP's .timer is Polestar's wait, after the goals before it", () => {
	const g = parseGuide(`#name 1-6 Testville
step
    .turnin 1 >> Turn in A Thing
    .timer 20,Example RP
    .goto 1,10,10
step
    .timer 9000,Too Long
    .goto 1,10,10
`);
	const text = convertGuide(g, data, { report: new Report(), slug: "testville", packId: "mine", next: [], before: new Set() }).text;
	// The countdown follows the turn-in, in its step or the next.
	assert.match(text, /turnin 1\n(\nstep\n)?  wait 20 "Example RP"/);
	assert.doesNotMatch(text, /wait 9000/);
	assert.equal(goalText({ kind: "wait", seconds: 30 }), "wait 30");
});

test("a use beside a goal that ends the step is its tool: optional, as RXP's .use only shows the item", () => {
	const out = stepsOf(["step", "    .accept 12 >> Accept B", "step", "    .complete 12,1 >> Do B", "    .use 10 >> Use the thing", "step", "    .turnin 12 >> Turn in B"].join("\n"));
	assert.match(out, /^  use 10\b.*\boptional\b/m, out);
	const alone = stepsOf(["step", "    .use 10 >> Use the thing", "step", "    .accept 1 >> Accept A"].join("\n"));
	assert.match(alone, /^  use 10\b/m);
	assert.doesNotMatch(alone, /^  use 10\b.*\boptional\b/m, alone);
});

test("a use beside the goal of a quest taken elsewhere goes with it into the quest's own step", () => {
	const out = stepsOf(["step", "    .complete 901,1 >> Do A", "    .use 10 >> Use the thing", "step", "    .accept 1 >> Accept A"].join("\n"));
	const parts = out.split(/^step/m).slice(1);
	const withUse = parts.filter((p) => /^  use 10\b/m.test(p));
	assert.equal(withUse.length, 1, out);
	assert.match(withUse[0], /when onquest 901/, out);
	assert.match(withUse[0], /^  complete 901\b/m, out);
});

test("a use beside a goal that holds a #completewith step is its tool too; beside countable goals it stays along", () => {
	const out = stepsOf(["step", "    #completewith next", "    .accept 12 >> Accept B", "    .use 10 >> Use the thing", "step", "    .turnin 12 >> Turn in B"].join("\n"));
	assert.match(out, /^  use 10\b.*\boptional\b/m, out);
	const along = stepsOf(["step", "    #completewith next", "    .use 10 >> Use the thing", "    .collect 10,3 >> Collect things", "step", "    .accept 1 >> Accept A"].join("\n"));
	assert.doesNotMatch(along, /^  use 10\b.*\boptional\b/m, along);
});

test("a guide RXP does not list on Forever (another season, XP rate or phase, SoM) is not shown", () => {
	const header = (...lines) => parseGuide(["#name T", ...lines, "step", "    .accept 1"].join("\n")).header;
	assert.equal(guideShown(header("#classic", "#season 0,1")), true);
	assert.equal(guideShown(header("#season 1")), false);
	assert.equal(guideShown(header("#season 2")), false);
	assert.equal(guideShown(header("#xprate >1.59")), false);
	assert.equal(guideShown(header("#xprate <1.59")), true);
	assert.equal(guideShown(header("#phase 1-2")), false);
	// RXP sets Forever to phase 5 (pre-Naxxramas): phase 6 alone is hidden, up to 5 is shown.
	assert.equal(guideShown(header("#phase 6")), false);
	assert.equal(guideShown(header("#phase 1-5")), true);
	assert.equal(guideShown(header("#phase 4-6")), true);
	assert.equal(guideShown(header("#som")), false);
	assert.equal(guideShown(header("#era/som")), true);
	// RXP keeps the first of a tag; a line for some characters only does not hide the guide.
	assert.equal(guideShown(header("#season 0", "#season 2")), true);
	assert.equal(guideShown(header("#season 2 << Druid")), true);
	// A header condition nobody on Forever meets hides the guide, as RXP skips it.
	assert.equal(guideShown(header("<<sod")), false);
	assert.equal(guideShown(header("<< Horde")), true);
});

test("an endgame guide without quests to tell its levels is for level 60", () => {
	const out = String(convertGuide(parseGuide(["#group RestedXP Endgame Guides", "#name Example Key", "step", "    .collect 10,1 >> Get the key"].join("\n")), fakeData(), { report: new Report(), slug: "t", packId: "chk" }).text);
	assert.match(out, /^levels 60-60$/m);
});

test("an .xp L+N past Polestar's XP for the level is the next level", () => {
	const conv = (line) => String(convertGuide(parseGuide("#name T\nstep\n    " + line), fakeData(), { report: new Report(), slug: "t", packId: "chk", levelXp: (l) => ({ 29: 44300 })[l] ?? null }).text);
	assert.match(conv(".xp 29+44350 >> Grind"), /^  level 30$/m);
	assert.match(conv(".xp 29+44300 >> Grind"), /^  level 30$/m);
	assert.match(conv(".xp 29+31100 >> Grind"), /^  level 29\+31100$/m);
});

test("a quest the data closes to a step's faction is left out of that step in a guide for both", () => {
	const data = fakeData();
	data.races = { Human: { Alliance: { bit: 1 } }, Orc: { Horde: { bit: 2 } } };
	data.quests[50] = { id: 50, title: "Example Errand", races: 1, level: 60 };
	const out = String(convertGuide(parseGuide(["#name T", "step << Alliance", "    .accept 50 >> Accept it", "step << Horde", "    .accept 50 >> Accept it", "    .accept 1 >> Accept A"].join("\n")), data, { report: new Report(), slug: "t", packId: "chk" }).text);
	assert.equal((out.match(/^  accept 50\b/gm) || []).length, 1, out);
});

test("an objective that is speaking with someone becomes `talk <npc> quest Q.O`", () => {
	const d = fakeData();
	d.quests[12] = { id: 12, title: "B", start: { npc: [4] }, end: { npc: [4] }, objectives: [{ type: "talk", id: 5, count: 1, text: "Oliver" }] };
	const out = String(convertGuide(parseGuide("#name T\nstep\n    .accept 12\nstep\n    .complete 12,1 --Speak with Oliver\nstep\n    .turnin 12\n"), d, { report: new Report(), slug: "t", packId: "chk" }).text);
	assert.match(out, /^  talk 5 quest 12\.1$/m);
	assert.doesNotMatch(out, /complete 12/);
});

// Polestar 0.4.1's goals: an aura, a standing, a gossip option, a daily hand-in.
const newGoals = (body) => convertGuide(parseGuide("#name T\n" + body), {
	...fakeData(),
	quests: { 7: { title: "Daily", start: { npc: [4] }, end: { npc: [4] }, level: 50, minLevel: 50, objectives: [{ type: "item", id: 10, count: 6, text: "Stiletto" }] } },
	factions: { 576: { id: 576, name: "Timbermaw Hold" } },
}, { report: new Report(), slug: "t", packId: "chk", spellName: (id) => ({ 5697: "Unending Breath", 9991: "Some Aura" })[id] || null }).text;

test(".aura with text is a buff goal named by the client's table; without text it skips the step while the aura is on", () => {
	assert.match(newGoals("step\n    .aura 5697 >> Buff yourself with |T136148:0|t[Unending Breath]"), /^  buff 5697 "Unending Breath"$/m);
	assert.match(newGoals("step\n    .aura -5697 >> Click it off"), /^  buff 5697 "Unending Breath" off$/m);
	assert.match(newGoals("step\n    .aura 5697\n    .accept 7 >> Accept Daily"), /^  when !buff 5697$/m);
	assert.match(newGoals("step\n    .aura -9991\n    .accept 7 >> Accept Daily"), /^  when buff 9991$/m);
	// A spell the table does not name: no goal (the compiler would refuse the guide).
	assert.doesNotMatch(newGoals("step\n    .aura 7178 >> Use your [Draught of Water Breathing]"), /buff/);
});

test(".reputation is a rep goal, or with its skip flag a rep condition", () => {
	assert.match(newGoals("step\n    .reputation 576,unfriendly"), /^  rep "Timbermaw Hold" Unfriendly$/m);
	assert.match(newGoals("step\n    .reputation 576,neutral,1500"), /^  rep "Timbermaw Hold" Neutral\+1500$/m);
	// Skipped unless at least Friendly (`<0`, skip flag): shown to those who are.
	assert.match(newGoals("step\n    .reputation 576,friendly,<0,1\n    .accept 7 >> Accept Daily"), /^  when rep "Timbermaw Hold" Friendly$/m);
	// Skipped once Friendly: shown to those below.
	assert.match(newGoals("step\n    .reputation 576,friendly,0,1\n    .accept 7 >> Accept Daily"), /^  when !rep "Timbermaw Hold" Friendly$/m);
	assert.doesNotMatch(newGoals("step\n    .reputation 999,friendly"), /rep /);
});

test(".gossipoption picks the option at the step's target; .dailyturnin is a hand-in", () => {
	assert.match(newGoals("step\n    .gossipoption 95406 >> Talk to Oliver Dwor to start the escort\n    .target Oliver Dwor"), /^  talk 4[^\n]* gossip 95406$/m);
	const daily = newGoals("step\n    .dailyturnin 7 >> Turn in Daily");
	assert.match(daily, /^  turnin 7 direct\b/m);
	assert.doesNotMatch(daily, /when onquest 7/);
	assert.match(daily, /^  when has 10 x6$/m);
});

const convWith = (extra, body) => convertGuide(parseGuide("#name 1-6 Testville\n" + body), { ...data, ...extra }, { report: new Report(), slug: "t", packId: "mine", next: [], before: new Set() }).text;

test("a hearth names the inn without RXP's words after it, by the start of its name, or a starting area by being there", () => {
	const inns = [{ location: "Gadgetzan", names: [], map: 1, c: 1, x: 10, y: 10 }, { location: "Deepwater Tavern", names: ["Menethil Harbor"], map: 1, c: 0, x: 10, y: 10 }];
	const areas = new Map([[132, { name: "Coldridge Valley", parent: 1 }]]);
	const hs = (line) => convWith({ inns, areas }, ["step", "    .goto 1,10,10", "    >>Walk", "step", `    .hs >>${line}`, "step", "    .accept 1 >> Accept A Thing"].join("\n"));
	assert.match(hs("Hearth to Gadgetzan. Buy level 45 drink if needed"), /^  hearth "Gadgetzan"$/m);
	assert.match(hs("Hearth to Menethil if you wish to travel"), /^  hearth "Deepwater Tavern"$/m);
	const start = hs("Hearth to Coldridge Valley");
	assert.match(start, /^  enter "Coldridge Valley"$/m, start);
	assert.doesNotMatch(start, /^  hearth/m);
});

test("a #completewith reminder is a note in the next step; one under a when is a step of its own to tick", () => {
	const plain = convWith({}, ["step", "    #completewith next", "    +Be careful of the guards", "step", "    .accept 1 >> Accept A Thing"].join("\n"));
	assert.doesNotMatch(plain, /^  along/m, plain);
	assert.match(plain, /accept 1[^\n]*\n(  [^\n]*\n)*  note "Be careful of the guards"/, plain);
	const gated = convWith({}, ["step", "    #completewith next", "    .xp <5,1", "    +Start looking for a group", "step", "    .accept 1 >> Accept A Thing"].join("\n"));
	assert.doesNotMatch(gated, /^  along/m, gated);
	assert.match(gated, /^  task "Start looking for a group"$/m, gated);
});

test("a use beside the one objective of an along step is bound to it", () => {
	const quests = { ...data.quests, 2: { title: "Bears", start: { npc: [201] }, end: { npc: [201] }, level: 2, minLevel: 1, objectives: [{ type: "kill", id: 202, count: 1, text: "Bear" }] } };
	const npcs = { ...data.npcs, 202: { name: "Bear", spawns: { 1: { pts: [[20, 20]] } }, rank: 0 } };
	const items = { 10: { name: "Trap" } };
	const out = convWith({ quests, npcs, items }, ["step", "    .accept 2 >> Accept Bears", "step", "    #completewith Done", "    .complete 2,1 >> Trap a bear", "    .use 10 >> Use the trap", "step", "    .goto 1,30,30", "    >>Walk", "step", "    #label Done", "    .turnin 2 >> Turn in Bears"].join("\n"));
	assert.match(out, /^  along/m, out);
	assert.match(out, /^  use 10 quest 2\.1\b/m, out);
});

test("a bag count with no source on the step's map is counted anywhere; one sourced there keeps its arrow", () => {
	const items = { 30: { name: "Wool Cloth", drops: { npc: { 202: 20 } } }, 31: { name: "Boar Meat", drops: { npc: { 201: 30 } } } };
	const npcs = { ...data.npcs, 202: { name: "Far Away", spawns: { 9: { pts: [[1, 1]] } }, rank: 0 } };
	const out = convWith({ items, npcs }, ["step", "    .goto 1,10,10", "    >>Save your cloth", "    .collect 30,20", "    .collect 31,5"].join("\n"));
	assert.match(out, /^  collect 30 x20 anywhere$/m, out);
	assert.match(out, /^  collect 31 x5$/m, out);
});

test("ordinary text-only and note-only steps without a goto (such as inside a dungeon) become tasks instead of being dropped", () => {
	const boss = convWith({}, ["step", "    >>Climb the spiral ramp", "    >>Ring the bell three times and defeat the Warden", "    .mob Cave Warden"].join("\n"));
	assert.match(boss, /^step Climb the spiral ramp$/m, boss);
	assert.match(boss, /^  tip Ring the bell three times and defeat the Warden$/m, boss);
	assert.match(boss, /^  task "Climb the spiral ramp"$/m, boss);

	const checked = convWith({}, ["step", "    >>Inside the crypt", "    +Defeat the Crypt Lord", "step", "    .goto 1,25,30", "    +Farm silver here"].join("\n"));
	assert.match(checked, /^  task "Defeat the Crypt Lord"$/m, checked);
	assert.match(checked, /^  task "Farm silver here" @25,30$/m, checked);

	const mixed = convWith({}, ["step", "    >>Defeat the Warden", "    >>Interrupt the frost cast << Warrior"].join("\n"));
	assert.match(mixed, /^  task "Defeat the Warden"$/m, mixed);
	assert.match(mixed, /^  task "Interrupt the frost cast" only Warrior$/m, mixed);

	// A step whose only goal command was dropped by its condition does not leave a stray task.
	const sod = convWith({}, ["step", "    >>Pick up the seasonal rune", "    .accept 1 << sod"].join("\n"));
	assert.doesNotMatch(sod, /^step /m, sod);
});

test("text on an ignored .subzone or on a .goto line is kept as step text", () => {
	const d = { areas: new Map([[722, { name: "Test Crypt", parent: 0 }]]) };
	const entrance = convWith(d, ["step", "    .goto 1,45,88", "    .subzone 722,2 >>Enter the Test Crypt instance"].join("\n"));
	assert.match(entrance, /^step Enter the Test Crypt instance$/m, entrance);
	assert.match(entrance, /^  goto 45,88 "Enter the Test Crypt instance"$/m, entrance);

	const alone = convWith(d, ["step", "    .subzone 722,2 >>Enter the Test Crypt instance"].join("\n"));
	assert.match(alone, /^  task "Enter the Test Crypt instance"$/m, alone);

	const inlineGoto = convWith({}, ["step", "    .goto 1,45,88 >>Head into the cave"].join("\n"));
	assert.match(inlineGoto, /^step Head into the cave$/m, inlineGoto);
	assert.match(inlineGoto, /^  goto 45,88 "Head into the cave"$/m, inlineGoto);

	// A `#completewith` waypoint's own `.goto ... >>...` stays a way, not a note or task.
	const alongGoto = convWith({}, ["step", "    #completewith next", "    .goto 1,45,88 >>Travel to Bob", "step", "    .accept 1 >> Accept A Thing"].join("\n"));
	assert.doesNotMatch(alongGoto, /note "Travel to Bob"|task "Travel to Bob"/, alongGoto);
});

test("an auction-house buy targeting an auctioneer or banker becomes collect, not buy", () => {
	const d = {
		npcs: {
			201: { id: 201, name: "Bob", spawns: { 1: { pts: [[10, 10]] } } },
			401: { id: 401, name: "Auctioneer Penn", roles: ["auctioneer"], spawns: { 1: { pts: [[20, 20]] } } },
			402: { id: 402, name: "Banker Reed", roles: ["banker"], spawns: { 1: { pts: [[20, 20]] } } },
		},
		items: { 30: { id: 30, name: "Bright Scale", vendors: [] } },
	};
	const out = convWith(d, [
		"step",
		"    #ah",
		"    .goto 1,20,20",
		"    >>Talk to |cRXP_FRIENDLY_Banker Reed|r",
		"    >>|cRXP_BUY_Buy some|r [Bright Scale] |cRXP_BUY_from the Auction House|r",
		"    .collect 30,10",
		"    .target Auctioneer Penn",
	].join("\n"));
	assert.doesNotMatch(out, /^  buy /m, out);
	assert.match(out, /^  collect 30 x10/m, out);
});

// Quests 11 and 12 (one quest's variants by giver), 21 (Alliance only) and 22 (its Horde id).
function questData() {
	const d = fakeData();
	const q = (id, races) => ({ id, title: "Q" + id, races, start: { npc: [4] }, end: { npc: [4] }, objectives: [{ type: "item", id: 10, count: 1 }] });
	d.races = { Human: { Alliance: { bit: 1 } }, Orc: { Horde: { bit: 2 } } };
	Object.assign(d.quests, { 11: q(11), 12: q(12), 21: q(21, 1), 22: q(22, 2) });
	return d;
}
const convertWith = (d, body, report = new Report()) => ({ report, text: String(convertGuide(parseGuide("#name T\n" + body), d, { report, slug: "t", packId: "chk" }).text) });
const linesOf = (text, re) => text.split("\n").map((l) => l.trim()).filter((l) => re.test(l));

test("an accept or hand-in of several quests takes whichever the character has: each is `either`", () => {
	const { text } = convertWith(questData(), "step\n    .acceptmultiple 11,12 >> Accept the hunt\nstep\n    .turninmultiple 11,12 >> Hand in the hunt\n");
	assert.deepEqual(linesOf(text, /^accept\b/), ["accept 11 either", "accept 12 either"]);
	assert.ok(linesOf(text, /^turnin\b/).every((l) => !/\bdirect\b/.test(l)));
	// A daily of one quest is an accept.
	assert.deepEqual(linesOf(convertWith(questData(), "step\n    .daily 11 >> Accept it\n").text, /^accept\b/), ["accept 11"]);
});

test("a guide's .convertquest gives a goal the other side's id where the data closes the first to them", () => {
	const body = "step << Horde\n    .convertquest 21,22\nstep << Horde\n    .accept 21 >> Accept it\nstep << Alliance\n    .accept 21 >> Accept it\n";
	const { text, report } = convertWith(questData(), body);
	assert.deepEqual(linesOf(text, /^accept\b/), ["accept 22", "accept 21"]);
	assert.equal(report.items.length, 0);
});

test("RXP's skip checks without a goal of their own: .istrained, .bronzetube; .xpto60 is a task, .pin and .showwhiledead go", () => {
	const { text, report } = convertWith(fakeData(), [
		"step", "    .istrained 100,200", "    .bronzetube", "    .pin Somewhere,1,2", "    .train 1,1 >> Train Thrown", "    .target Bixi",
		"step", "    .showwhiledead", "    .xpto60 >> Grind until the quests you carry take you to 60",
	].join("\n") + "\n");
	assert.deepEqual(linesOf(text, /^(when|task)\b/), ["when !knows 100", "when !knows 200", "when !has 4371", "when !turnedin 174", 'task "Grind until the quests you carry take you to 60"']);
	assert.equal(report.items.length, 0);
});

test("a condition word RXP does not know hides the step as in RXP, counted, not listed to look at", () => {
	const { text, report } = convertWith(fakeData(), "step << fRogue\n    .train 1,1 >> Train Thrown\n    .target Bixi\n");
	assert.doesNotMatch(text, /train 1/);
	assert.equal(report.items.length, 0);
	assert.equal(report.counts.get("condition word RXP does not know (false, as in RXP)"), 1);
});

test("RXP's .questcount becomes a when onquest, or !onquest and !turnedin when reversed", () => {
	assert.deepEqual(questcountWhens("1,12"), { whens: ["onquest 12"], exact: false });
	assert.deepEqual(questcountWhens("1*,12,13"), { whens: ["onquest 12,13"], exact: true });
	assert.deepEqual(questcountWhens("<1,12,13"), { whens: ["!onquest 12,13", "!turnedin 12", "!turnedin 13"], exact: true });
	assert.deepEqual(questcountWhens("<1*,12"), { whens: ["!onquest 12"], exact: true });
	assert.equal(questcountWhens("2,12,13"), null);
	assert.equal(questcountWhens("1"), null);
});

test("RXP's .skipto options are a step each; the step after a ticked one jumps to its label", () => {
	const body = [
		"step", "    .accept 11 >> Accept A",
		"step", "    +Go east.", "    .skipto step,East", "    +Go west.", "    .skipto step,West",
		"step", "    .accept 12 >> Accept B",
		"step", "    #label East", "    .turnin 11 >> Turn in A",
		"step", "    #label West", "    .turnin 12 >> Turn in B",
	].join("\n") + "\n";
	const { text, report } = convertWith(questData(), body);
	const steps = text.split("\n\n").filter((s) => s.startsWith("step"));
	assert.equal(steps.length, 6, text);
	assert.match(steps[1], /label (\S+)\n  task "Go east\."/);
	assert.match(steps[2], /skipto East when done jump-2-1\n  task "Go west\."/);
	assert.match(steps[3], /skipto West when done jump-2-2\n  accept 12/);
	assert.equal(report.items.length, 0);
	assert.equal(report.counts.get(".skipto options -> a step per option, tick one and skip the others"), 2);
});

test("RXP's .skipto after a goal jumps once the step is done; a backward one or one to another guide is dropped", () => {
	const body = [
		"step", "    #label Start", "    .accept 11 >> Accept A", "    .skipto step,End",
		"step", "    .accept 12 >> Accept B", "    .skipto step,Start",
		"step", "    .turnin 12 >> Turn in B", "    .skipto guide,Other",
		"step", "    #label End", "    .turnin 11 >> Turn in A",
	].join("\n") + "\n";
	const { text, report } = convertWith(questData(), body);
	assert.deepEqual(linesOf(text, /^(skipto|label)\b/), ["label Start", "skipto End when done Start", "label End"]);
	assert.equal(report.counts.get(".skipto backward or to a label no later step has (dropped)"), 1);
	assert.equal(report.counts.get(".skipto guide (dropped)"), 1);
	assert.equal(report.items.length, 0);
});
