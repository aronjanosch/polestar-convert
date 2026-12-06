// A new pack made without Polestar's `new` (the web page): its id and pack.json.

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{1,31}$/;
const RESERVED_IDS = ["guides", "forever", "lookup", "draft", "polestar", "imported"];

// Why Polestar would refuse `id` as a pack id, or null.
export function packIdProblem(id) {
	if (!PACK_ID_RE.test(id)) return "2 to 32 lowercase letters, digits and dashes, starting with a letter or digit";
	if (RESERVED_IDS.includes(id)) return `"${id}" is reserved for Polestar`;
	return null;
}

// A new pack's pack.json, with the key order Polestar's `new` writes. The guides are
// their authors' work, so no open licence: for the player's own use. A converted pack
// runs to tens of megabytes, so it loads on demand (Polestar 0.4.4): each faction's
// guides in a part of their own, every guide's steps read when it is opened.
export function packJson({ id, title, author, version = "0.1.0" }) {
	return JSON.stringify({ id, title, author, version, license: "Personal use: converted from guides you own", load: "on-demand" }, null, "\t") + "\n";
}
