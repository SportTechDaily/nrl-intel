import express from "express";
import { TwitterApi } from "twitter-api-v2";
import * as cheerio from "cheerio";
import cron from "node-cron";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { readFileSync, writeFileSync, existsSync } from "fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());
app.use(express.static(join(__dirname, "public")));

const { X_BEARER_TOKEN="", TWILIO_SID="", TWILIO_AUTH="", TWILIO_FROM="", ALERT_PHONE="", TELEGRAM_TOKEN="", TELEGRAM_CHAT_ID="", WEBHOOK_URL="", PORT=3001 } = process.env;
const SYD_TZ = "Australia/Sydney";

const CONFIG_PATH = join(__dirname, "config.json");

const DEFAULT_CONFIG = {
  sources: [
    // Journos
    { handle: "baborlmao", name: "Brent Read", category: "journo", active: true },
    { handle: "Danny_Weidler", name: "Danny Weidler", category: "journo", active: true },
    { handle: "MichaelChammas", name: "Michael Chammas", category: "journo", active: true },
    { handle: "mrchrisnico", name: "Christian Nicolussi", category: "journo", active: true },
    { handle: "travismeyn", name: "Travis Meyn", category: "journo", active: true },
    { handle: "TheMoleNRL", name: "The Mole", category: "journo", active: true },
    { handle: "bartoohey", name: "Barry Toohey", category: "journo", active: true },
    { handle: "paulcrawley", name: "Paul Crawley", category: "journo", active: true },
    { handle: "phinnyrl", name: "Phil Rothfield", category: "journo", active: true },
    { handle: "adampengilly", name: "Adam Pengilly", category: "journo", active: true },
    { handle: "David_Riccio", name: "David Riccio", category: "journo", active: true },
    { handle: "Dean_Ritchie", name: "Dean Ritchie", category: "journo", active: true },
    { handle: "braithwaite_dan", name: "Dan Braithwaite", category: "journo", active: true },
    // Outlets
    { handle: "NRL", name: "NRL Official", category: "outlet", active: true },
    { handle: "FOXNRL", name: "Fox League", category: "outlet", active: true },
    { handle: "NRLonNine", name: "NRL on Nine", category: "outlet", active: true },
    { handle: "SENLeague", name: "SEN League", category: "outlet", active: true },
    { handle: "ESPNAusNZ", name: "ESPN Aus & NZ", category: "outlet", active: true },
    { handle: "LeagueUnlimited", name: "League Unlimited", category: "outlet", active: true },
    { handle: "ZeroTackle", name: "Zero Tackle", category: "outlet", active: true },
    { handle: "centralNRL", name: "NRL Central", category: "outlet", active: true },
    { handle: "WWOS", name: "Wide World of Sports", category: "outlet", active: true },
    { handle: "smh_sport", name: "SMH Sport", category: "outlet", active: true },
    // Fantasy / SC
    { handle: "nrlphysio", name: "NRL Physio", category: "fantasy", active: true },
    { handle: "nrlsupercoach", name: "NRL SuperCoach", category: "fantasy", active: true },
    { handle: "scsage", name: "SC Sage", category: "fantasy", active: true },
    { handle: "SCNewsNRL", name: "SuperCoach News", category: "fantasy", active: true },
    // Clubs
    { handle: "brisbanebroncos", name: "Brisbane Broncos", category: "club", active: true },
    { handle: "NRL_Bulldogs", name: "Canterbury Bulldogs", category: "club", active: true },
    { handle: "nthqldcowboys", name: "North Qld Cowboys", category: "club", active: true },
    { handle: "dolphinsnrl", name: "Dolphins NRL", category: "club", active: true },
    { handle: "NRL_Dragons", name: "St George Dragons", category: "club", active: true },
    { handle: "ParraEels", name: "Parramatta Eels", category: "club", active: true },
    { handle: "NRLKnights", name: "Newcastle Knights", category: "club", active: true },
    { handle: "PenrithPanthers", name: "Penrith Panthers", category: "club", active: true },
    { handle: "SSFCRABBITOHS", name: "South Sydney Rabbitohs", category: "club", active: true },
    { handle: "RaidersCanberra", name: "Canberra Raiders", category: "club", active: true },
    { handle: "sydneyroosters", name: "Sydney Roosters", category: "club", active: true },
    { handle: "SeaEagles", name: "Manly Sea Eagles", category: "club", active: true },
    { handle: "cronullasharks", name: "Cronulla Sharks", category: "club", active: true },
    { handle: "storm", name: "Melbourne Storm", category: "club", active: true },
    { handle: "GCTitans", name: "Gold Coast Titans", category: "club", active: true },
    { handle: "NZWarriors", name: "NZ Warriors", category: "club", active: true },
    { handle: "WestsTigers", name: "Wests Tigers", category: "club", active: true },
  ],
  keywords: [
    "ruled out", "won't play", "set to miss", "will miss", "sidelined", "withdrawn", "scratched",
    "suspended", "stood down", "banned for", "judiciary",
    "surgery", "going under the knife",
    "HIA", "head injury assessment", "concussion protocol", "failed HIA",
    "ACL", "MCL", "PCL", "ruptured", "torn ligament",
    "fractured", "broken leg", "broken arm", "broken jaw", "broken hand", "broken foot", "broken rib",
    "fitness test", "passed fit", "passes fit", "failed fitness",
    "scan results", "MRI", "scan confirmed",
    "cleared to play", "named to play", "named in",
    "team list", "team lists", "late mail", "late change",
    "Origin squad", "Origin team",
  ],
  notifications: { minImportance: "high", smsEnabled: false, telegramEnabled: false, webhookEnabled: false },
};

function loadConfig() { try { if (existsSync(CONFIG_PATH)) return JSON.parse(readFileSync(CONFIG_PATH, "utf8")); } catch (e) {} return { ...DEFAULT_CONFIG }; }
function saveConfig(cfg) { try { writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2)); } catch (e) {} }
let config = loadConfig();

let posts = [];
const MAX_POSTS = 500;

const IMP_KW = {
  critical: ["ruled out","season ending","ACL","MCL","PCL","surgery","suspended","stood down","banned","ruptured","fractured","broken","torn","withdrawn","scratched"],
  high: ["injury","injured","hamstring","concussion","HIA","scan","MRI","shoulder","knee","ankle","groin","calf","cheekbone","sidelined","blow","doubt","strain","fitness test"],
  medium: ["team list","late mail","cleared","passes fit","named","returns","starts at","moves to bench"],
};
const TEAMS = ["Broncos","Bulldogs","Cowboys","Dolphins","Dragons","Eels","Knights","Panthers","Rabbitohs","Raiders","Roosters","Sea Eagles","Sharks","Storm","Titans","Warriors","Wests Tigers"];

function analyze(text) {
  const lo = text.toLowerCase();
  let importance = "low", impScore = 20;
  const keywords = new Set(), teams = new Set();
  for (const [lv, ks] of Object.entries(IMP_KW))
    for (const k of ks) if (lo.includes(k.toLowerCase())) {
      keywords.add(k);
      if (lv === "critical" && impScore < 95) { importance = "critical"; impScore = 95; }
      else if (lv === "high" && impScore < 75) { importance = "high"; impScore = 75; }
      else if (lv === "medium" && impScore < 50) { importance = "medium"; impScore = 50; }
    }
  for (const t of TEAMS) if (lo.includes(t.toLowerCase())) teams.add(t);
  return { importance, impScore, keywords: [...keywords], teams: [...teams] };
}

function addPost(post) {
  if (posts.some(p => p.text === post.text)) return;
  const entry = { ...post, id: `p${Date.now()}-${Math.random().toString(36).slice(2,6)}`, time: post.time || Date.now(), analysis: post.analysis || analyze(post.text) };
  // Stream tweets already passed the keyword + quality filter, so they're relevant
  // by definition. Never let them fall to "low" (which the feed hides).
  if (entry.capture === "stream" && entry.analysis.importance === "low") {
    entry.analysis.importance = "medium";
    entry.analysis.impScore = 50;
  }
  posts.unshift(entry);
  if (posts.length > MAX_POSTS) posts = posts.slice(0, MAX_POSTS);
  notify(entry);
}

// Reject tweets that obviously aren't about player IN/OUT status
function passesQualityFilter(text, tweet) {
  if (!text) return false;
  const trimmed = text.trim();
  const lo = trimmed.toLowerCase();

  // Reject if it's a reply (X API field)
  if (tweet?.in_reply_to_user_id) return false;
  // Reject if text starts with @ (conversational reply that didn't have the field set)
  if (/^@[a-z0-9_]+/i.test(trimmed)) return false;
  // Reject mostly-question tweets (short + ends with ?)
  if (trimmed.endsWith("?") && trimmed.length < 220) return false;

  const blocklist = [
    "power ranking", "power rankings",
    "fact check", "factcheck", "fact-check", "ai-generated", "ai generated", "ai image", "false claim", "false report", "debunk",
    "broken rules", "broken record", "broken down", "broken system", "broken game",
    "tipping", "tips for", "predictions", "preview", "betting odds", "odds for",
    "fantasy nrl", "supercoach", "dream team",
    "press conference", "media conference",
    "officiating", "referee bashing", "bunker",
  ];
  for (const bad of blocklist) {
    if (lo.includes(bad)) return false;
  }

  // Reject hedging/opinion language
  const hedging = [
    "should go", "should be ", "should have ", "should've", "shouldn't",
    "would have ", "would've", "wouldn't",
    "could have ", "could've", "couldn't",
    "in my opinion", " imo ", " imo,", "imo:", "i think ", "i reckon", "if you ask me", "personally i", "you'd think", "you would think",
    "my pick", "my call",
  ];
  for (const h of hedging) {
    if (lo.includes(h)) return false;
  }

  // Must have actionable injury/status language
  const hasActionableVerb = /\b(ruled out|will miss|set to miss|sidelined|withdrawn|stood down|named|cleared|suspended|surgery|hia|failed|fractured|ruptured|torn acl|torn mcl|out for|returns|set to return|stood up|comeback|squad named|named in)\b/.test(lo);
  if (!hasActionableVerb) return false;

  return true;
}

// Build X API stream rules from SOURCES ONLY (keyword filtering happens server-side).
// This keeps each rule well under X's 512-char limit so rules are never rejected.
function buildStreamRules() {
  const activeSources = config.sources.filter(s => s.active);
  if (activeSources.length === 0) return [];
  const suffix = " -is:retweet";
  const MAX_LEN = 480;
  const rules = [];
  let chunk = [];
  let len = 0;

  function flush() {
    if (chunk.length === 0) return;
    rules.push({ value: `(${chunk.join(" OR ")})${suffix}`, tag: `sources-${rules.length + 1}` });
    chunk = [];
    len = 0;
  }

  for (const s of activeSources) {
    const part = `from:${s.handle}`;
    const addLen = (chunk.length === 0 ? part.length : part.length + 4);
    if (len + addLen + suffix.length + 4 > MAX_LEN) flush();
    chunk.push(part);
    len += addLen;
  }
  flush();
  return rules;
}

// A tweet must contain at least one configured keyword
function matchesKeywords(text) {
  if (!text) return false;
  const lo = text.toLowerCase();
  return (config.keywords || []).some(k => lo.includes(k.toLowerCase()));
}

// Backfill queries DO include core keywords in the search (search endpoint returns
// the 100 most-relevant matches over 7 days, so keywords surface real news across
// the whole week instead of just the last few hours of raw account activity).
const CORE_SEARCH_KEYWORDS = [
  "ruled out","won't play","set to miss","will miss","sidelined","withdrawn",
  "suspended","judiciary","surgery","HIA","concussion","ACL","MCL","ruptured",
  "fractured","injury","fitness test","scan","cleared","team list","late mail",
];
function buildBackfillQueries() {
  const activeSources = config.sources.filter(s => s.active);
  if (activeSources.length === 0) return [];
  const kwClause = `(${CORE_SEARCH_KEYWORDS.map(k => `"${k}"`).join(" OR ")})`;
  const suffix = ` ${kwClause} -is:retweet`;
  const MAX_LEN = 500;
  const rules = [];
  let chunk = [], len = 0;
  function flush() {
    if (!chunk.length) return;
    rules.push({ value: `(${chunk.join(" OR ")})${suffix}`, tag: `bf-${rules.length + 1}` });
    chunk = []; len = 0;
  }
  for (const s of activeSources) {
    const part = `from:${s.handle}`;
    const addLen = (chunk.length === 0 ? part.length : part.length + 4);
    if (len + addLen + suffix.length + 4 > MAX_LEN) flush();
    chunk.push(part); len += addLen;
  }
  flush();
  return rules;
}

let backfillStatus = { lastRun: null, lastError: null, lastCount: 0 };

async function backfillRecentTweets() {
  if (!X_BEARER_TOKEN) {
    backfillStatus.lastError = "No X_BEARER_TOKEN";
    return;
  }
  console.log("📥 Backfilling recent tweets...");
  const client = new TwitterApi(X_BEARER_TOKEN);
  const queries = buildBackfillQueries();
  let added = 0;
  const errors = [];

  for (const q of queries) {
    try {
      const results = await client.v2.search(q.value, {
        max_results: 100,
        "tweet.fields": ["created_at","author_id","public_metrics","in_reply_to_user_id","referenced_tweets"],
        "user.fields": ["name","username","verified","public_metrics"],
        expansions: ["author_id"],
      });
      const userMap = new Map();
      (results.includes?.users || []).forEach(u => userMap.set(u.id, u));
      const tweets = results.data?.data || results.tweets || [];
      for (const tweet of tweets) {
        if (!matchesKeywords(tweet.text)) continue;
        if (!passesQualityFilter(tweet.text, tweet)) continue;
        const u = userMap.get(tweet.author_id);
        const created = tweet.created_at ? new Date(tweet.created_at).getTime() : Date.now();
        if (posts.some(p => p.text === tweet.text)) continue;
        const a = analyze(tweet.text);
        if (a.importance === "low") { a.importance = "medium"; a.impScore = 50; }
        posts.push({
          id: `bf-${tweet.id}`,
          text: tweet.text,
          type: "tweet",
          capture: "stream",
          streamRule: q.tag,
          time: created,
          source: {
            handle: `@${u?.username||"unknown"}`,
            name: u?.name||"Unknown",
            followers: u?.public_metrics?.followers_count||0,
            verified: u?.verified||false,
            isReporter: true,  // all sources are vetted journos/outlets
          },
          analysis: a,
        });
        added++;
      }
      await new Promise(r => setTimeout(r, 1200));
    } catch (e) {
      errors.push(`${q.tag}: ${e.message}`);
      console.error(`Backfill ${q.tag}:`, e.message);
    }
  }
  posts.sort((a, b) => b.time - a.time);
  backfillStatus = { lastRun: Date.now(), lastError: errors.length ? errors.join(" | ") : null, lastCount: added };
  console.log(`✅ Backfill: ${added} tweets`);
}

// ── X API STREAM ──
let streamActive = false;
let currentStream = null;

async function startStream() {
  if (!X_BEARER_TOKEN) { console.log("⚠ No X_BEARER_TOKEN"); return; }
  try {
    if (currentStream) { try { currentStream.close(); } catch(e){} }
    const client = new TwitterApi(X_BEARER_TOKEN);
    const rules = await client.v2.streamRules();
    if (rules.data?.length) await client.v2.updateStreamRules({ delete: { ids: rules.data.map(r => r.id) } });
    const builtRules = buildStreamRules();
    if (builtRules.length === 0) { console.log("No sources configured"); return; }
    const addResult = await client.v2.updateStreamRules({ add: builtRules.map(r => ({ value: r.value, tag: r.tag })) });
    if (addResult.errors?.length) console.error("⚠ Rule errors:", JSON.stringify(addResult.errors).slice(0, 500));
    console.log(`✅ ${addResult.data?.length || 0}/${builtRules.length} stream rules accepted`);
    currentStream = await client.v2.searchStream({
      "tweet.fields": ["created_at","author_id","public_metrics","in_reply_to_user_id","referenced_tweets"],
      "user.fields": ["name","username","verified","public_metrics"],
      expansions: ["author_id"],
    });
    currentStream.autoReconnect = true;
    streamActive = true;
    currentStream.on("data", tweet => {
      const txt = tweet.data.text;
      if (!matchesKeywords(txt)) return;
      if (!passesQualityFilter(txt, tweet.data)) return;
      const u = tweet.includes?.users?.[0];
      const matchedTag = tweet.matching_rules?.[0]?.tag;
      if (Date.now() - lastStreamReset > 86400000) { streamTweetsToday = 0; ruleMatchCounts = {}; lastStreamReset = Date.now(); }
      streamTweetsToday++;
      if (matchedTag) ruleMatchCounts[matchedTag] = (ruleMatchCounts[matchedTag] || 0) + 1;
      addPost({
        text: tweet.data.text, type: "tweet", capture: "stream",
        streamRule: matchedTag,
        source: { handle: `@${u?.username||"unknown"}`, name: u?.name||"Unknown", followers: u?.public_metrics?.followers_count||0, verified: u?.verified||false, isReporter: true },
      });
    });
    currentStream.on("error", () => { streamActive = false; });
    console.log("🔴 Stream connected");
  } catch (err) { console.error("Stream:", err.message); streamActive = false; setTimeout(startStream, 30000); }
}

// ══════════════════════════════════════════════════════════════
// TEAM LIST MONITORING — Smart scheduling
// ══════════════════════════════════════════════════════════════
const TEAM_LIST_URL = "https://www.nrl.com/news/topic/team-lists/";
const HASHES_PATH = join(__dirname, "hashes.json");
let teamListHashes = {};
let gameSchedule = [];
let scheduledTimers = [];
let teamListChangesToday = 0;
let lastChangeReset = Date.now();
let streamTweetsToday = 0;
let lastStreamReset = Date.now();
let ruleMatchCounts = {};  // tag -> count

function loadHashes() { try { if (existsSync(HASHES_PATH)) teamListHashes = JSON.parse(readFileSync(HASHES_PATH, "utf8")); } catch (e) {} }
function persistHashes() { try { writeFileSync(HASHES_PATH, JSON.stringify(teamListHashes)); } catch (e) {} }
loadHashes();

// Only extract team-list articles published in the last 7 days (upcoming round)
async function fetchAndExtractGames() {
  try {
    const res = await fetch(TEAM_LIST_URL, { headers: { "User-Agent": "NRL-Intel/1.0" } });
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const games = [];
    const seen = new Set();
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;  // 7 days ago

    $("a").each((i, el) => {
      const title = $(el).text().trim();
      const href = $(el).attr("href") || "";

      const lower = title.toLowerCase();
      const looksLikeTeamList = lower.includes("team list") || lower.includes("team lists") || lower.includes("late mail");
      if (!looksLikeTeamList) return;
      if (seen.has(title)) return;
      if (title.length < 25 || title.length > 300) return;

      // Parse article date from URL pattern: /news/YYYY/MM/DD/...
      const dateMatch = href.match(/\/news\/(\d{4})\/(\d{2})\/(\d{2})\//);
      if (!dateMatch) return;  // skip articles without a parseable date
      
      const articleDate = new Date(
        parseInt(dateMatch[1]),
        parseInt(dateMatch[2]) - 1,
        parseInt(dateMatch[3])
      ).getTime();
      
      // Skip articles older than 7 days — those are archive entries
      if (articleDate < cutoff) return;

      seen.add(title);
      const fullUrl = href.startsWith("http") ? href : `https://www.nrl.com${href}`;
      
      // Estimate kickoff time: NRL team lists drop ~24-72h before game.
      // We'll schedule re-checks at +24h and +30h from the article publication time
      // (rough proxy for T-24h pre-game and T-92min final)
      games.push({ 
        title, 
        url: fullUrl, 
        articleDate,
        kickoff: articleDate + 48 * 60 * 60 * 1000,  // assume game is ~48h after article
      });
    });

    console.log(`📋 Found ${games.length} team list articles from last 7 days`);
    return games;
  } catch (e) { console.error("Game extract:", e.message); return []; }
}

// Scrape a single game's team list and compare hash
async function checkTeamListForGame(game, label) {
  try {
    const res = await fetch(game.url, { headers: { "User-Agent": "NRL-Intel/1.0" } });
    if (!res.ok) return;
    const html = await res.text();
    const $ = cheerio.load(html);
    
    // Strip dynamic page chrome that changes between visits
    $("script, style, nav, footer, header, aside, .ads, .ad, .related, .related-articles, .comments, .social, .newsletter, .promo").remove();
    
    // Get only the article body
    let content = $("article .article__body, article .content, .article-content, .article-body").text()
              || $("main article").text()
              || $("article").text();
    content = content.replace(/\s+/g, " ").trim();
    
    // Target the team list section specifically — looks for "1. Player ... 17. Player" pattern
    // This is the most stable signal in a team list article
    const teamSectionMatch = content.match(/1\.\s+[A-Z][\w\s'-]{2,40}[\s\S]{200,3000}?17\.\s+[A-Z][\w\s'-]{2,40}/);
    const toHash = teamSectionMatch ? teamSectionMatch[0] : content.slice(0, 4000);
    const hash = crypto.createHash("md5").update(toHash).digest("hex");
    
    const key = `game:${game.url}`;
    const prevHash = teamListHashes[key];
    
    if (prevHash && prevHash !== hash) {
      // ACTUAL CHANGE detected — alert
      teamListChangesToday++;
      addPost({
        text: `Team list changed for ${game.title}. Check the source for details.`,
        title: `${label}: ${game.title}`,
        type: "article", capture: "teamlist",
        source: { handle: "nrl.com", name: "NRL.com Team Lists" },
        url: game.url,
        analysis: { importance: "critical", impScore: 95, keywords: ["team list","late change"], teams: [] },
      });
    }
    // Silent baseline — never post just for "first time seen"
    teamListHashes[key] = hash;
    persistHashes();
  } catch (e) { console.error("Game check:", e.message); }
}

// Schedule per-game checks at T-24h and T-92min
function scheduleGameChecks() {
  scheduledTimers.forEach(t => clearTimeout(t));
  scheduledTimers = [];
  
  const now = Date.now();
  let scheduled = 0;
  
  for (const game of gameSchedule) {
    if (!game.kickoff) continue;
    
    const t24 = game.kickoff - 24 * 60 * 60 * 1000;
    const t92 = game.kickoff - 92 * 60 * 1000;
    
    if (t24 > now) {
      const ms = t24 - now;
      scheduledTimers.push(setTimeout(() => checkTeamListForGame(game, "T-24h"), ms));
      scheduled++;
    }
    if (t92 > now) {
      const ms = t92 - now;
      scheduledTimers.push(setTimeout(() => checkTeamListForGame(game, "T-92min"), ms));
      scheduled++;
    }
  }
  
  console.log(`📅 Scheduled ${scheduled} per-game checks for ${gameSchedule.length} games`);
}

// The Tuesday 4pm Sydney baseline scrape — and reschedule everything
async function tuesdayBaseline() {
  console.log("🏉 Tuesday 4pm Sydney — running team list baseline");
  
  // Reset 24h counter
  if (Date.now() - lastChangeReset > 86400000) { teamListChangesToday = 0; lastChangeReset = Date.now(); }
  
  // Fetch & extract games
  const games = await fetchAndExtractGames();
  gameSchedule = games;
  
  // Capture baseline for each game
  for (const game of games) {
    await checkTeamListForGame(game, "Tuesday 4pm baseline");
  }
  
  // Schedule the per-game checks
  scheduleGameChecks();
}

// ── NOTIFICATIONS ──
async function notify(post) {
  const levels = { critical: 3, high: 2, medium: 1, low: 0 };
  const postLevel = levels[post.analysis?.importance] || 0;
  const minLevel = levels[config.notifications.minImportance] || 2;
  if (postLevel < minLevel) return;
  const msg = `🏉 ${post.capture === "teamlist" ? "TEAM LIST UPDATE" : "NRL INTEL"} [${post.analysis.importance.toUpperCase()}]\n${post.title || post.source?.name || "Unknown"}: ${post.text.slice(0, 200)}${post.url ? `\n${post.url}` : ""}`;
  if (TWILIO_SID && ALERT_PHONE && config.notifications.smsEnabled) {
    try { const t = (await import("twilio")).default(TWILIO_SID, TWILIO_AUTH); await t.messages.create({ body: msg, from: TWILIO_FROM, to: ALERT_PHONE }); } catch (e) {}
  }
  if (TELEGRAM_TOKEN && TELEGRAM_CHAT_ID && config.notifications.telegramEnabled) {
    try { await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: msg }) }); } catch (e) {}
  }
  if (WEBHOOK_URL && config.notifications.webhookEnabled) {
    try { await fetch(WEBHOOK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(post) }); } catch (e) {}
  }
}

// ── API ──
app.get("/api/posts", (req, res) => {
  const { team, importance, capture, limit = 200 } = req.query;
  let r = [...posts];
  if (team) r = r.filter(p => p.analysis?.teams?.includes(team));
  if (importance) r = r.filter(p => p.analysis?.importance === importance);
  if (capture) r = r.filter(p => p.capture === capture);
  res.json({ posts: r.slice(0, parseInt(limit)), total: r.length });
});

app.get("/api/status", (_, res) => res.json({
  streamConnected: streamActive,
  totalPosts: posts.length,
  sourcesActive: config.sources.filter(s => s.active).length,
  sourcesTotal: config.sources.length,
  keywordsActive: (config.keywords || []).length,
  streamTweetsToday: streamTweetsToday,
  ruleMatchCounts: ruleMatchCounts,
  teamListMonitor: true,
  teamListChanges: teamListChangesToday,
  gamesScheduled: gameSchedule.length,
  backfill: backfillStatus,
  hasXToken: !!X_BEARER_TOKEN,
  hasTwilio: !!TWILIO_SID,
  hasTelegram: !!TELEGRAM_TOKEN,
  uptime: process.uptime(),
}));

app.get("/api/health", (_, res) => res.json({ ok: true }));
app.get("/api/admin/config", (_, res) => res.json(config));

// Extract X/Twitter handle from URL or input
function extractHandle(input) {
  if (!input) return null;
  let s = input.trim();
  // Match URL patterns: x.com/handle, twitter.com/handle
  const urlMatch = s.match(/(?:x|twitter)\.com\/([a-z0-9_]+)/i);
  if (urlMatch) return urlMatch[1];
  // Match @handle
  s = s.replace(/^@/, "");
  // Plain handle
  if (/^[a-z0-9_]{1,15}$/i.test(s)) return s;
  return null;
}

// ── SOURCES ──
app.post("/api/admin/sources", (req, res) => {
  const { input, name, category } = req.body;
  const handle = extractHandle(input);
  if (!handle) return res.status(400).json({ error: "Invalid X handle or URL" });
  if (config.sources.some(s => s.handle.toLowerCase() === handle.toLowerCase()))
    return res.status(400).json({ error: "Source already added" });
  config.sources.push({ handle, name: name || handle, category: category || "other", active: true });
  saveConfig(config);
  startStream();
  res.json({ ok: true, sources: config.sources });
});

app.put("/api/admin/sources/:handle", (req, res) => {
  const idx = config.sources.findIndex(s => s.handle.toLowerCase() === req.params.handle.toLowerCase());
  if (idx === -1) return res.status(404).json({ error: "Source not found" });
  Object.assign(config.sources[idx], req.body);
  saveConfig(config);
  startStream();
  res.json({ ok: true, sources: config.sources });
});

app.delete("/api/admin/sources/:handle", (req, res) => {
  config.sources = config.sources.filter(s => s.handle.toLowerCase() !== req.params.handle.toLowerCase());
  saveConfig(config);
  startStream();
  res.json({ ok: true, sources: config.sources });
});

// ── KEYWORDS ──
app.post("/api/admin/keywords", (req, res) => {
  const { keyword } = req.body;
  if (!keyword || typeof keyword !== "string") return res.status(400).json({ error: "keyword required" });
  const k = keyword.trim();
  if (config.keywords.includes(k)) return res.status(400).json({ error: "Keyword already exists" });
  config.keywords.push(k);
  saveConfig(config);
  startStream();
  res.json({ ok: true, keywords: config.keywords });
});

app.delete("/api/admin/keywords/:keyword", (req, res) => {
  const decoded = decodeURIComponent(req.params.keyword);
  config.keywords = config.keywords.filter(k => k !== decoded);
  saveConfig(config);
  startStream();
  res.json({ ok: true, keywords: config.keywords });
});

app.put("/api/admin/notifications", (req, res) => {
  Object.assign(config.notifications, req.body);
  saveConfig(config);
  res.json({ ok: true, notifications: config.notifications });
});
app.post("/api/admin/restart-stream", async (_, res) => { await startStream(); res.json({ ok: true }); });
app.post("/api/admin/scrape-now", async (_, res) => { await tuesdayBaseline(); res.json({ ok: true }); });
app.post("/api/admin/clear-posts", (_, res) => { posts = []; res.json({ ok: true }); });
app.post("/api/admin/backfill", async (_, res) => { await backfillRecentTweets(); res.json({ ok: true, status: backfillStatus, totalPosts: posts.length }); });

app.get("*", (_, res) => res.sendFile(join(__dirname, "public", "index.html")));

app.listen(PORT, () => {
  console.log(`\n🏉 NRL INTEL on port ${PORT}`);
  console.log(`   X API: ${X_BEARER_TOKEN ? "✅" : "⚠ Set X_BEARER_TOKEN"}`);
  startStream();
  
  cron.schedule("0 16 * * 2", tuesdayBaseline, { timezone: SYD_TZ });
  console.log(`📅 Scheduled: Tuesday 4pm ${SYD_TZ} baseline scrape`);
  
  // On startup: scrape team lists + backfill last 7 days of tweets
  setTimeout(tuesdayBaseline, 10000);
  setTimeout(backfillRecentTweets, 15000);
});
