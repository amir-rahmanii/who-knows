// Builds a question pack from the official AnimeThemes GraphQL API (https://api-docs.animethemes.moe).
// Terms: non-commercial use only; streaming allowed while traffic stays low. Media is hotlinked, never stored.
// usage: node scripts/import-animethemes.mts [out.json] [--verify]   (--verify needs ffmpeg)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { lintPack, normalize } from "../lib/content/pack.ts";

const api = "https://graphql.animethemes.moe/";
const headers = { "content-type": "application/json", "user-agent": "content-importer" };

// Popular titles, one entry per franchise so wrong anime options stay unambiguous.
const slugs = [
  "shingeki_no_kyojin",
  "death_note",
  "cowboy_bebop",
  "fullmetal_alchemist_brotherhood",
  "naruto",
  "one_piece",
  "bleach",
  "hunter_x_hunter_2011",
  "steinsgate",
  "code_geass_hangyaku_no_lelouch",
  "neon_genesis_evangelion",
  "tokyo_ghoul",
  "sword_art_online",
  "one_punch_man",
  "boku_no_hero_academia",
  "kimetsu_no_yaiba",
  "jujutsu_kaisen",
  "chainsaw_man",
  "spy_x_family",
  "haikyuu",
  "kuroko_no_basket",
  "fairy_tail",
  "soul_eater",
  "toradora",
  "angel_beats",
  "shigatsu_wa_kimi_no_uso",
  "kono_subarashii_sekai_ni_shukufuku_wo",
  "rezero_kara_hajimeru_isekai_seikatsu",
  "no_game_no_life",
  "overlord",
  "noragami",
  "parasyte_sei_no_kakuritsu",
  "akame_ga_kill",
  "mirai_nikki",
  "durarara",
  "samurai_champloo",
  "trigun",
  "inuyasha",
  "yuuyuu_hakusho",
  "slam_dunk",
  "gintama",
  "mob_psycho_100",
  "dr_stone",
  "vinland_saga",
  "yakusoku_no_neverland",
  "sousou_no_frieren",
  "oshi_no_ko",
  "bocchi_the_rock",
  "cyberpunk_edgerunners",
  "kaguyasama_wa_kokurasetai_tensaitachi_no_renai_zunousen",
  "horimiya",
  "tengen_toppa_gurren_lagann",
  "mahou_shoujo_madokamagica",
  "kon",
  "clannad",
  "black_clover",
  "fire_force",
  "enen_no_shouboutai",
  "dungeon_meshi",
  "dandadan",
  "blue_lock",
  "tokyo_revengers",
  "psychopass",
  "made_in_abyss",
  "monogatari",
];

type Theme = {
  id: number;
  type: string;
  sequence: number | null;
  group: { slug: string } | null;
  song: {
    title: { romaji: string | null; native: string | null };
    staff: { role: string; as: string | null; artist: { name: { main: string } } }[];
  } | null;
  entries: {
    nsfw: boolean;
    spoiler: boolean;
    videos: {
      nodes: {
        link: string;
        resolution: number | null;
        mimetype: string;
        nc: boolean;
        overlap: string;
        audio: { link: string; mimetype: string } | null;
      }[];
    };
  }[];
};
type Anime = {
  title: { romaji: string | null; english: string | null; native: string | null };
  slug: string;
  year: number | null;
  season: string | null;
  siteUrl: string;
  synonyms: { text: string | null }[];
  themes: Theme[];
};

const fields = `title{romaji english native} slug year season siteUrl synonyms{text}
 themes{id type sequence group{slug} song{title{romaji native} staff{role as artist{name{main}}}}
 entries{nsfw spoiler videos{nodes{link resolution mimetype nc overlap audio{link mimetype}}}}}`;

async function fetchAnime(batch: string[]): Promise<(Anime | null)[]> {
  const query = `{${batch.map((s, i) => `a${i}: anime(slug:${JSON.stringify(s)}){${fields}}`).join(" ")}}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(api, {
      method: "POST",
      headers,
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 1000 * Number(res.headers.get("retry-after") ?? 60)));
      continue;
    }
    const body = await res.json();
    if (body.errors) throw new Error(JSON.stringify(body.errors).slice(0, 500));
    return batch.map((_, i) => body.data[`a${i}`]);
  }
  throw new Error("rate limited");
}

/** Original-run themes only (no dub or re-release groups), sequence 1, clean audio. */
function pickTheme(anime: Anime, type: "OP" | "ED") {
  const theme = anime.themes.find(
    (t) => t.type === type && !t.group && (t.sequence ?? 1) === 1 && t.song?.title.romaji,
  );
  const entry = theme?.entries.find((e) => !e.nsfw && !e.spoiler && e.videos.nodes.some((v) => v.audio));
  // Prefer creditless video without episode dialogue mixed into the audio.
  const video = entry?.videos.nodes
    .filter((v) => v.audio)
    .sort((a, b) => Number(a.overlap !== "NONE") - Number(b.overlap !== "NONE") || Number(b.nc) - Number(a.nc))[0];
  return theme && video?.audio ? { anime, theme, video, audio: video.audio, type } : null;
}
type Picked = NonNullable<ReturnType<typeof pickTheme>>;

const animeTitle = (a: Anime) => a.title.english || a.title.romaji!;
const songTitle = (p: Picked) => p.theme.song!.title.romaji!;
const artists = (p: Picked) =>
  [...new Set(p.theme.song!.staff.filter((s) => s.role === "Performance").map((s) => s.as || s.artist.name.main))].join(
    ", ",
  );
const premiere = (a: Anime) => (a.season && a.year ? `${a.season[0]}${a.season.slice(1).toLowerCase()} ${a.year}` : "");

// Deterministic order, so a rerun on unchanged data gives an identical pack.
const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

function wrongOptions(correct: string, pool: string[], seed: string): string[] | null {
  const taken = normalize(correct);
  const unique = new Map(pool.filter(Boolean).map((v) => [normalize(v), v]));
  unique.delete(taken);
  // Drop near-matches ("X" versus "X, Y") that could also be argued correct.
  const safe = [...unique].filter(([n]) => !n.includes(taken) && !taken.includes(n)).map(([, v]) => v);
  safe.sort((a, b) => hash(seed + a) - hash(seed + b));
  return safe.length >= 3 ? safe.slice(0, 3) : null;
}

const args = process.argv.slice(2);
const out = args.find((a) => a.endsWith(".json")) ?? "content/packs/animethemes.json";

const found: Anime[] = [];
const missing: string[] = [];
for (let i = 0; i < slugs.length; i += 5) {
  const batch = slugs.slice(i, i + 5);
  (await fetchAnime(batch)).forEach((a, j) => (a ? found.push(a) : missing.push(batch[j])));
}
if (missing.length) console.warn(`not found on AnimeThemes: ${missing.join(", ")}`);

// One question per theme: two questions on one song would reveal each other's answer.
const picked = found.flatMap((a, i) => {
  const first: "OP" | "ED" = i % 3 === 2 ? "ED" : "OP";
  const p = pickTheme(a, first) ?? pickTheme(a, first === "OP" ? "ED" : "OP");
  return p ? [p] : [];
});

if (args.includes("--verify")) {
  for (let i = picked.length - 1; i >= 0; i--) {
    const { audio, video, anime } = picked[i];
    try {
      // Decodes the clip the game plays and rejects silence.
      const log = execFileSync(
        "sh",
        [
          "-c",
          'ffmpeg -nostdin -hide_banner -rw_timeout 20000000 -t 20 -i "$1" -vn -af volumedetect -f null - 2>&1',
          "sh",
          audio.link,
        ],
        { encoding: "utf8", timeout: 90_000 },
      );
      const max = Number(/max_volume: (-?[\d.]+) dB/.exec(log)?.[1] ?? -Infinity);
      if (!(max > -30)) throw new Error(`silent audio (${max} dB)`);
      const res = await fetch(video.link, {
        headers: { "user-agent": "content-importer", range: "bytes=0-100" },
        signal: AbortSignal.timeout(30_000),
      });
      await res.body?.cancel();
      if (!res.ok) throw new Error(`video HTTP ${res.status}`);
    } catch (error) {
      console.warn(`dropped ${anime.slug}: ${String(error).slice(0, 200)}`);
      picked.splice(i, 1);
    }
  }
}

// The last Ogg page holds the total sample count; Opus always counts at 48 kHz. One small ranged request.
async function trackSeconds(url: string): Promise<number> {
  const res = await fetch(url, {
    headers: { "user-agent": "content-importer", range: "bytes=-65536" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  const tail = Buffer.from(await res.arrayBuffer());
  const page = tail.lastIndexOf("OggS");
  if (page < 0) throw new Error(`no Ogg page at the end of ${url}`);
  return Math.floor(Number(tail.readBigUInt64LE(page + 6)) / 48) / 1000;
}
const durations: number[] = [];
for (const p of picked) durations.push(await trackSeconds(p.audio.link));

const kinds = ["anime", "anime", "anime", "song", "artist", "season"] as const;
const rightsId = "animethemes-stream";

const media = picked.map((p, i) => ({
  key: `at/${p.theme.id}`,
  url: p.audio.link,
  mime: p.audio.mimetype,
  videoUrl: p.video.link,
  videoMime: p.video.mimetype,
  videoResolution: p.video.resolution,
  sourceUrl: p.anime.siteUrl,
  durationSeconds: durations[i],
  rightsId,
}));

const questions = picked.map((p, i) => {
  const themeType = p.type === "OP" ? "opening" : "ending";
  const seed = `${p.anime.slug}-${p.type}`;
  const build = (kind: (typeof kinds)[number]) => {
    const spec = {
      anime: {
        prompt: `Which anime does this ${themeType} belong to?`,
        correct: animeTitle(p.anime),
        pool: picked.map((x) => animeTitle(x.anime)),
        difficulty: p.type === "OP" ? "easy" : "medium",
      },
      song: {
        prompt: `What is the name of this ${themeType} song?`,
        correct: songTitle(p),
        pool: picked.map(songTitle),
        difficulty: "medium",
      },
      artist: {
        prompt: `Which artist performed this ${themeType}?`,
        correct: artists(p),
        pool: picked.map(artists),
        difficulty: "hard",
      },
      season: {
        prompt: `This is an ${themeType} from an anime. When did that anime premiere?`,
        correct: premiere(p.anime),
        pool: picked.map((x) => premiere(x.anime)),
        difficulty: "hard",
      },
    }[kind];
    const wrong = spec.correct ? wrongOptions(spec.correct, spec.pool, seed) : null;
    return wrong ? { kind, ...spec, wrong } : null;
  };
  const q = build(kinds[i % kinds.length]) ?? build("anime")!;
  const options = q.wrong.map((label) => ({ label, correct: false }));
  options.splice(i % 4, 0, { label: q.correct, correct: true });
  const number = p.theme.sequence ?? 1;
  const title = animeTitle(p.anime);
  return {
    key: `at-${p.theme.id}-${q.kind}`,
    work: {
      title,
      aliases: [
        ...new Set(
          [p.anime.title.romaji, p.anime.title.native, ...p.anime.synonyms.map((s) => s.text)].filter(
            (v): v is string => Boolean(v) && v !== title,
          ),
        ),
      ],
      kind: "anime",
    },
    language: "en",
    spoilerLevel: "none",
    source: p.anime.siteUrl,
    rightsId,
    mode: "audio",
    prompt: q.prompt,
    mediaKey: `at/${p.theme.id}`,
    mediaProvider: "external",
    themeType,
    difficulty: q.difficulty,
    metadata: { themeNumber: number, song: songTitle(p), artists: artists(p), premiere: premiere(p.anime) },
    options,
    verificationNote: `${title} ${p.type}${number} "${songTitle(p)}" per AnimeThemes API`,
  };
});

const pack = {
  packVersion: 1,
  name: "AnimeThemes openings and endings",
  rights: [
    {
      id: rightsId,
      owner: "Respective anime and music rights holders",
      provenance: "third-party-stream",
      evidence:
        "No license held. AnimeThemes API guidelines allow low-traffic, non-commercial streaming only: https://api-docs.animethemes.moe/graphql/intro/guidelines/",
      permittedUses: ["non-commercial gameplay streaming"],
      territories: ["unverified"],
      credit: "Audio streamed from AnimeThemes.moe",
      reviewedAt: new Date().toISOString().slice(0, 10),
      reviewExpiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10),
    },
  ],
  media,
  questions,
};

const issues = lintPack(pack);
for (const i of issues) console.error(`${i.where}: ${i.message}`);
if (issues.length || questions.length < 50) {
  console.error(`rejected: ${questions.length} questions, ${issues.length} issues`);
  process.exit(1);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(pack, null, 1)}\n`);
console.log(`${out}: ${questions.length} questions`);
