/* The pools of saved holds, "pool" (hands) and "beats" (heartbeats), and everybody's diary. */
import { MONTH, parse } from "./redis.ts";
import { mark } from "./server.ts";
import type { Echo, News } from "./rules.ts";

/* score offset of holds a stranger has already matched, so they sort after every hold still waiting */
export const MATCHED = 1e13;

/* a hold straight from a pool, if this person left it */
export const theirs = (raw: string, uid: string): Echo | null => { const e = parse<Echo>(raw); return e && e.m === mark(e.id, uid) ? e : null; };

/* commands that add lines to someone's diary, the last one on top */
export const write = (uid: string, ...lines: News[]) => (lines.length ? [["LPUSH", `held:${uid}`, ...lines.map((l) => JSON.stringify(l))], ["EXPIRE", `held:${uid}`, MONTH]] : []);
