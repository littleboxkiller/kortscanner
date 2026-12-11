/* Kortscanner – mobil web-app
   Kortdata, billeder og priser: TCGdex (https://tcgdex.dev).
   Login, samling, venner og kvitteringer: Supabase (regler i databasen beskytter data). */
(() => {
'use strict';
const APIS = {en:'https://api.tcgdex.net/v2/en', ja:'https://api.tcgdex.net/v2/ja'};
const APP_VERSION = '36';
const EUR_DKK = 7.46; // kronen er bundet til euroen (centralkurs 7,46038)
const COLLS = {binder:'Binder', sale:'Til salg', wish:'Ønskeliste'};
// alle samlinger: de faste + dem man selv har oprettet (gemt i meta-rækken)
const collMap = () => { const o = {binder:'Binder', sale:'Til salg'}; ((S.data.meta && S.data.meta.colls) || []).forEach(c => o[c.id] = c.name); o.wish = 'Ønskeliste'; return o; };
const collName = k => collMap()[k] || 'Binder';
const CONDS = ['Mint','Near Mint','Let brugt','Brugt','Slidt','Gradet (PSA/BGS/CGC)'];
const LANGS = ['Engelsk','Japansk','Tysk','Dansk','Andet'];
const VARIANTS = {normal:'Normal', holo:'Holo', reverse:'Reverse holo', firstEdition:'1. udgave', wPromo:'Promo'};
const GRADERS = ['PSA','BGS','CGC','SGC'];
const GRADES = ['10','9.5','9','8.5','8','7','6','5','4','3','2','1'];
// karakterer man kan vælge i filteret (nøglerne følger PokemonPriceTracker: psa10, bgs9_5 ...)
const GRADE_OPTS = [['raw','Ikke gradet'],['psa10','PSA 10'],['psa9','PSA 9'],['psa8','PSA 8'],['bgs9_5','BGS 9.5'],['cgc10','CGC 10']];
const gradeLabel = k => (GRADE_OPTS.find(o => o[0] === k) || [k, String(k).toUpperCase().replace(/(\D+)(\d)/, '$1 $2').replace('_', '.')])[1];
const gradeKey = g => g && g.co ? (g.co + g.g).toLowerCase().replace('.', '_') : null;
const SERIES = [['all','Alle serier'],['me','Mega Evolution'],['sv','Scarlet & Violet'],['swsh','Sword & Shield'],['sm','Sun & Moon'],['xy','XY'],['old','Ældre']];
// prisfiltre i den valgte valuta (grænserne passer til valutaen)
const BAND_LIMITS = {DKK:[100, 500, 2000], EUR:[15, 75, 300], USD:[15, 75, 300]};
const PRICE_BANDS_FN = () => { const [a, b, c] = BAND_LIMITS[CUR] || BAND_LIMITS.DKK, f = x => CUR === 'DKK' ? x.toLocaleString(loc()) + ' kr' : curSym() + x.toLocaleString(loc());
  return [['all','Alle priser',0,Infinity],['u100','Under ' + f(a),0,a],['m500',(CUR === 'DKK' ? a.toLocaleString(loc()) : curSym() + a) + '–' + f(b),a,b],['m2000',(CUR === 'DKK' ? b.toLocaleString(loc()) : curSym() + b) + '–' + f(c),b,c],['o2000','Over ' + f(c),c,Infinity]]; };
const COLORS = ['#FFCB3D','#FF7A59','#3DD68C','#5AA9FF','#B28DFF','#FF6FB5','#2EC4B6','#C0C6D0'];
const STORE_KEY = 'kortscanner.v1';
// Korttyper (spil). Nye spil tilføjes her – sæt ready:true, når appen kan finde kort og priser til det.
const GAMES = [
  {id:'pokemon', name:'Pokémon', ready:true, color:'#FFCB05', ink:'#1a1a1a', note:'Kort, priser og AI-scanning'},
  {id:'yugioh', name:'Yu-Gi-Oh!', ready:false, color:'#8B5CF6', ink:'#fff'},
  {id:'mtg', name:'Magic: The Gathering', ready:false, color:'#F97316', ink:'#fff'},
  {id:'onepiece', name:'One Piece', ready:false, color:'#EF4444', ink:'#fff'},
  {id:'lorcana', name:'Disney Lorcana', ready:false, color:'#3B82F6', ink:'#fff'},
  {id:'digimon', name:'Digimon', ready:false, color:'#06B6D4', ink:'#fff'},
  {id:'fab', name:'Flesh and Blood', ready:false, color:'#B91C1C', ink:'#fff'},
];
const GAME_KEY = 'kortscanner.game';
const gameById = id => GAMES.find(g => g.id === id) || GAMES[0];
const curGame = () => { let g = ''; try { g = localStorage.getItem(GAME_KEY) || ''; } catch(e){} const x = GAMES.find(y => y.id === g && y.ready); return x || GAMES.find(y => y.ready); };
const gameOf = e => (e && e.game) || 'pokemon'; // gamle kort uden spil er Pokémon

/* ---------- state ---------- */
const S = {
  tab:'home', view:null, home:{loading:false, data:null, err:'', mode:'value'},
  data:{entries:[], sold:[]},
  coll:'all', sort:'value', filter:'', lang:'en',
  search:{q:'', results:null, busy:false, err:''},
  scan:{phase:'idle'},
  cardCache:{}, setCache:{}, sets:{},
  delArm:false, refreshing:false, sell:null,
  profile:null, profiles:{}, friends:[], receipts:[], notes:[],
  fq:'', fhits:[], friendView:null, rcFilter:'all', syncErr:false,
  bmode:(() => { try { return localStorage.getItem('kortscanner.bmode') || 'grid'; } catch(e){ return 'grid'; } })(), bpage:{}, setsAll:false, setq:'', collEdit:null, fcolls:{}, rank:'value', multi:null, multiGrid:9, grade:null, trade:null, newBooster:null, scanModes:[],
  sf:{serie:'all', rarity:'', price:'all', sort:'rel', grade:'raw'}, hf:{serie:'all', price:'all', hot:true, pop:true, sets:true, mine:true, grade:'raw'}, sheet:null, rarities:{}, sp:{}, tcg:{},
};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Valuta: alle beløb gemmes i danske kroner og regnes om, når de vises. Valutaen vælges i menuen øverst (uafhængigt af sproget).
const CURS = [
  {id:'DKK', name:'Danske kroner', sym:'kr'},
  {id:'EUR', name:'Euro', sym:'€'},
  {id:'USD', name:'US dollar', sym:'$'},
];
const CUR_KEY = 'kortscanner.cur';
let CUR = (() => { let v = ''; try { v = localStorage.getItem(CUR_KEY) || ''; } catch(e){} return CURS.some(c => c.id === v) ? v : 'DKK'; })();
const curInfo = () => CURS.find(c => c.id === CUR) || CURS[0];
const curSym = () => curInfo().sym;
const curRate = () => CUR === 'EUR' ? EUR_DKK : CUR === 'USD' ? USD_DKK : 1; // kroner pr. 1 enhed
const toCur = dkk => (+dkk || 0) / curRate();
const fromCur = v => Math.round((+v || 0) * curRate());
const krDK = n => Math.round(+n || 0).toLocaleString(loc()) + ' kr'; // altid kroner (kvitteringer)
const kr = n => { if (CUR === 'DKK') return krDK(n); const v = toCur(n), a = Math.abs(v); return curSym() + v.toLocaleString(loc(), {minimumFractionDigits:a < 100 && a > 0 ? 2 : 0, maximumFractionDigits:a < 100 ? 2 : 0}); };
const curIn = dkk => (+dkk > 0 ? Math.round(toCur(dkk) * 100) / 100 : ''); // beløb i et inputfelt
const eur = n => (+n).toLocaleString(loc(),{minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
const usd = n => '$' + (+n).toLocaleString('en-US',{minimumFractionDigits:2, maximumFractionDigits:2});
const sgn = n => (n >= 0 ? '+' : '−') + kr(Math.abs(n));
const sgnDK = n => (n >= 0 ? '+' : '−') + krDK(Math.abs(n));
const pct = n => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(1).replace('.', ',') + ' %';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const isoDay = () => new Date().toISOString().slice(0, 10);
const initials = n => String(n || '?').trim().split(/[\s._]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';
/* ---------- sprog (dansk, engelsk, japansk) ----------
   Appen er skrevet på dansk. Når et andet sprog er valgt, oversættes al tekst på skærmen automatisk
   ud fra ordbogen i i18n.js. Tal i teksten (priser, antal, datoer) bevares. Nyt sprog = ny ordbog + linje i UI_LANGS. */
const UI_LANGS = [
  {id:'da', name:'Dansk', flag:'🇩🇰', loc:'da-DK'},
  {id:'en', name:'English', flag:'🇬🇧', loc:'en-GB'},
  {id:'ja', name:'日本語', flag:'🇯🇵', loc:'ja-JP'},
];
const UI_KEY = 'kortscanner.ui';
let UI = (() => { let v = ''; try { v = localStorage.getItem(UI_KEY) || ''; } catch(e){} if (UI_LANGS.some(l => l.id === v)) return v; const n = (navigator.language || 'da').slice(0, 2); return n === 'ja' ? 'ja' : n === 'da' || n === 'nb' || n === 'sv' ? 'da' : 'en'; })();
const uiLang = () => UI_LANGS.find(l => l.id === UI) || UI_LANGS[0];
const loc = () => uiLang().loc;
const DICT = () => (window.I18N && window.I18N[UI]) || null;
const NUM_RE = /[-−+]?\d[\d.,:\/]*/g;
const MISS = window.__i18nMiss = new Set(); // tekster uden oversættelse (bruges til at finde manglende ord)
// oversæt én tekst; tal erstattes af {0}, {1} … så "Du har 3 stk." finder "Du har {0} stk."
function tr(text){
  const d = DICT(); if (!d || !text) return text;
  const m = String(text).match(/^(\s*)([\s\S]*?)(\s*)$/); const core = m[2]; if (!core || !/[A-Za-zÆØÅæøå]/.test(core)) return text;
  if (d[core] != null) return m[1] + d[core] + m[3];
  const nums = []; const key = core.replace(NUM_RE, x => '{' + (nums.push(x) - 1) + '}');
  const put = v => v.replace(/\{(\d+)\}/g, (_, i) => nums[+i] ?? '');
  if (nums.length && d[key] != null) return m[1] + put(d[key]) + m[3];
  // tekster med et navn i, f.eks. "Hej kristian" → nøglen "Hej {s}"
  for (const [re, v, order] of wild(d)){ const w = key.match(re); if (w){ const map = {}, ss = []; order.forEach((t, i) => t === 's' ? ss.push(w[i + 1]) : map[t] = w[i + 1]); let si = 0; return m[1] + put(v.replace(/\{(s|\d+)\}/g, (_, t) => t === 's' ? (ss[si++] ?? '') : (map[t] ?? ''))) + m[3]; } }
  // flere sætninger i én tekst: oversæt hver sætning for sig
  const parts = core.split(/(?<=[.!?])\s+(?=[A-ZÆØÅ"])/);
  if (parts.length > 1){ const out = parts.map(p => tr(p)); if (out.some((o, i) => o !== parts[i])){ return m[1] + out.join(UI === 'ja' ? '' : ' ') + m[3]; } }
  if (core.length < 400) MISS.add(nums.length ? key : core);
  return text;
}
let WILD = null, WILD_FOR = '';
// nøgler med {s} (et navn eller en tekst) laves om til mønstre én gang pr. sprog
function wild(d){
  if (WILD && WILD_FOR === UI) return WILD;
  WILD_FOR = UI;
  WILD = Object.keys(d).filter(k => k.includes('{s}')).map(k => {
    const order = []; // rækkefølgen af {s} og {0}, {1} … i nøglen
    const src = k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(s|\d+)\}/g, (_, t) => { order.push(t); return t === 's' ? '(.+?)' : '(\\{\\d+\\})'; });
    return [new RegExp('^' + src + '$'), d[k], order];
  });
  return WILD;
}
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE']);
function trNode(root){
  if (UI === 'da' || !DICT()) return;
  if (root.nodeType === 3){ const p = root.parentElement; if (p && !SKIP_TAGS.has(p.tagName) && !p.closest('.notr')){ const t = tr(root.nodeValue); if (t !== root.nodeValue) root.nodeValue = t; } return; }
  if (root.nodeType !== 1 || SKIP_TAGS.has(root.tagName) || root.closest && root.closest('.notr')) return;
  const els = [root, ...root.querySelectorAll('[placeholder],[aria-label],[title],[alt]')];
  for (const el of els) for (const a of ['placeholder', 'aria-label', 'title', 'alt']){ const v = el.getAttribute && el.getAttribute(a); if (v){ const t = tr(v); if (t !== v) el.setAttribute(a, t); } }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())){ const p = n.parentElement; if (!p || SKIP_TAGS.has(p.tagName) || p.closest('.notr')) continue; const t = tr(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; }
}
let trObs = null;
function startTranslator(){
  document.documentElement.lang = UI;
  trNode(document.body);
  if (trObs) return;
  trObs = new MutationObserver(list => { if (UI === 'da') return; for (const m of list){ if (m.type === 'characterData') trNode(m.target); else if (m.type === 'attributes') trNode(m.target); else m.addedNodes.forEach(trNode); } });
  trObs.observe(document.body, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['placeholder', 'aria-label', 'title', 'alt']});
}
function setUiLang(id){
  if (!UI_LANGS.some(l => l.id === id)) return;
  const was = UI; UI = id; try { localStorage.setItem(UI_KEY, id); } catch(e){}
  closeLangMenu(); updateLangBtn();
  if (was !== 'da' && id !== was){ location.reload(); return; } // tilbage fra et oversat sprog: genindlæs, så teksterne er friske
  startTranslator();
  if (typeof user !== 'undefined' && user) render(); else trNode(document.body);
}
function updateLangBtn(){ const b = document.getElementById('langBtn'); if (b){ const c = typeof curSym === 'function' ? curSym() : 'kr'; b.innerHTML = `<span class="flag" aria-hidden="true">${uiLang().flag}</span><span class="cur" aria-hidden="true">${c}</span>`; b.setAttribute('aria-label', 'Sprog og valuta: ' + uiLang().name + ', ' + (typeof curInfo === 'function' ? curInfo().name : '')); } }
function setCur(id){
  if (!CURS.some(c => c.id === id)) return;
  CUR = id; try { localStorage.setItem(CUR_KEY, id); } catch(e){}
  closeLangMenu(); updateLangBtn();
  if (typeof user !== 'undefined' && user) render();
}
function openLangMenu(){
  closeLangMenu();
  const m = document.createElement('div'); m.id = 'langMenu'; m.className = 'langmenu notr'; m.setAttribute('role', 'menu');
  const T = {da:['Sprog', 'Valuta'], en:['Language', 'Currency'], ja:['言語', '通貨']}[UI] || ['Sprog', 'Valuta'];
  const CN = {da:{DKK:'Danske kroner', EUR:'Euro', USD:'US dollar'}, en:{DKK:'Danish kroner', EUR:'Euro', USD:'US dollar'}, ja:{DKK:'デンマーク・クローネ', EUR:'ユーロ', USD:'米ドル'}}[UI];
  m.innerHTML = `<div class="mh">${T[0]}</div>` + UI_LANGS.map(l => `<button role="menuitemradio" aria-checked="${l.id === UI}" data-lang="${l.id}"><span class="flag" aria-hidden="true">${l.flag}</span>${l.name}${l.id === UI ? '<span class="ok" aria-hidden="true">✓</span>' : ''}</button>`).join('')
    + `<div class="mh">${T[1]}</div>` + CURS.map(c => `<button role="menuitemradio" aria-checked="${c.id === CUR}" data-cur="${c.id}"><span class="sym" aria-hidden="true">${c.sym}</span>${(CN && CN[c.id]) || c.name}${c.id === CUR ? '<span class="ok" aria-hidden="true">✓</span>' : ''}</button>`).join('');
  document.body.appendChild(m);
  m.querySelectorAll('[data-lang]').forEach(b => b.onclick = ev => { ev.stopPropagation(); setUiLang(b.dataset.lang); });
  m.querySelectorAll('[data-cur]').forEach(b => b.onclick = ev => { ev.stopPropagation(); setCur(b.dataset.cur); });
  setTimeout(() => document.addEventListener('click', closeLangMenu, {once:true}), 0);
}
function closeLangMenu(){ const m = document.getElementById('langMenu'); if (m) m.remove(); }
document.addEventListener('DOMContentLoaded', () => {});
(function initLang(){ const b = document.getElementById('langBtn'); if (b){ b.onclick = ev => { ev.stopPropagation(); document.getElementById('langMenu') ? closeLangMenu() : openLangMenu(); }; } updateLangBtn(); startTranslator(); })();

let toastT;
function toast(m){ const t = $('#toast'); t.textContent = tr(m); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 3400); }

/* ---------- storage + sky (Supabase) ---------- */
const SUPA_URL = 'https://yxqwgfgpszquvbqauiup.supabase.co';
const SUPA_KEY = 'sb_publishable_nDW0EKIep6M-ahKcA_Y3oQ_Di62KLUf'; // offentlig nøgle – data er beskyttet af regler i databasen
let sb = null, user = null;
const synced = {entries:{}, sales:{}};
let prevSynced = {entries:[], sales:[]};
const cacheKey = () => STORE_KEY + (user ? ':' + user.id : '');
function load(){
  S.data = {entries:[], sold:[], meta:null}; prevSynced = {entries:[], sales:[]}; S.notes = [];
  try { const raw = localStorage.getItem(cacheKey()); if (raw){ const d = JSON.parse(raw); S.data = {entries: (d.entries || []).filter(x => x && !x.meta), sold: d.sold || [], meta: d.meta || (d.entries || []).find(x => x && x.meta) || null}; prevSynced = d.synced || prevSynced; S.notes = d.notes || []; } } catch(e){}
  S.data.entries.forEach(e => { if (!e.api) e.api = 'en'; });
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch(e){}
}
let syncT = null, syncing = false, syncAgain = false;
function persistLocal(){
  try { localStorage.setItem(cacheKey(), JSON.stringify({...S.data, notes:S.notes.slice(-50), synced:{entries:Object.keys(synced.entries), sales:Object.keys(synced.sales)}})); }
  catch(e){ toast('Kunne ikke gemme på telefonen.'); }
}
let badgeCheckT = null;
function save(){ persistLocal(); if (sb && user){ clearTimeout(syncT); syncT = setTimeout(syncUp, 700); } clearTimeout(badgeCheckT); badgeCheckT = setTimeout(checkBadges, 900); }
async function syncTable(table, list, key){
  const now = {}; list.forEach(x => now[x.id] = JSON.stringify(x));
  const up = list.filter(x => synced[key][x.id] !== now[x.id]).map(x => ({id:x.id, user_id:user.id, data:x}));
  const del = Object.keys(synced[key]).filter(id => !(id in now));
  for (let i = 0; i < up.length; i += 400){ const part = up.slice(i, i + 400); const {error} = await sb.from(table).upsert(part); if (error) throw error; part.forEach(r => synced[key][r.id] = now[r.id]); }
  for (let i = 0; i < del.length; i += 200){ const part = del.slice(i, i + 200); const {error} = await sb.from(table).delete().in('id', part); if (error) throw error; part.forEach(id => delete synced[key][id]); }
}
async function syncUp(){
  if (!sb || !user) return;
  if (syncing){ syncAgain = true; return; }
  syncing = true;
  try { await syncTable('entries', S.data.entries.concat(S.data.meta ? [S.data.meta] : []), 'entries'); await syncTable('sales', S.data.sold, 'sales'); S.syncErr = false; persistLocal(); }
  catch(e){ S.syncErr = true; }
  syncing = false;
  if (syncAgain){ syncAgain = false; syncUp(); }
}
async function syncDown(){
  const [a, b] = await Promise.all([sb.from('entries').select('id,data'), sb.from('sales').select('id,data')]);
  if (a.error || b.error) throw (a.error || b.error);
  const allE = a.data.map(r => r.data), cloudS = b.data.map(r => r.data);
  synced.entries = {}; allE.forEach(x => synced.entries[x.id] = JSON.stringify(x));
  const cloudMeta = allE.find(x => x && x.meta) || null, cloudE = allE.filter(x => x && !x.meta);
  synced.sales = {}; cloudS.forEach(x => synced.sales[x.id] = JSON.stringify(x));
  // kort på telefonen, som aldrig har været i skyen, lægges op (første login / offline). Kort, der er slettet på en anden enhed, kommer ikke tilbage.
  const wasE = new Set(prevSynced.entries || []), wasS = new Set(prevSynced.sales || []);
  const ids = new Set(cloudE.map(x => x.id)), sids = new Set(cloudS.map(x => x.id));
  let legacy = {entries:[], sold:[]}; try { const raw = localStorage.getItem(STORE_KEY); if (raw) legacy = JSON.parse(raw); } catch(e){}
  const extraE = S.data.entries.concat(legacy.entries || []).filter(x => x && x.id && !ids.has(x.id) && !wasE.has(x.id) && (ids.add(x.id), true));
  const extraS = S.data.sold.concat(legacy.sold || []).filter(x => x && x.id && !sids.has(x.id) && !wasS.has(x.id) && (sids.add(x.id), true));
  S.data = {entries: cloudE.concat(extraE.filter(x => !x.meta)), sold: cloudS.concat(extraS), meta: cloudMeta || S.data.meta || null};
  S.data.entries.forEach(e => { if (!e.api) e.api = 'en'; });
  try { localStorage.removeItem(STORE_KEY); } catch(e){}
  save();
}
const entry = id => S.data.entries.find(e => e.id === id);

/* ---------- kortdata (TCGdex) ---------- */
async function api(path, lang){
  const r = await fetch((APIS[lang] || APIS.en) + path);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const ck = (id, lang) => (lang || 'en') + ':' + id;
const cached = (id, lang) => S.cardCache[ck(id, lang)];
async function getCard(id, lang){
  const k = ck(id, lang); if (S.cardCache[k]) return S.cardCache[k];
  const c = await api('/cards/' + encodeURIComponent(id), lang);
  if (c) S.cardCache[k] = c;
  return c;
}
async function getSets(lang){
  lang = lang || 'en';
  if (S.sets[lang]) return S.sets[lang];
  const key = 'kortscanner.sets.' + lang;
  try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && Date.now() - c.t < 3*864e5){ S.sets[lang] = c.sets; return c.sets; } } catch(e){}
  const sets = await api('/sets', lang);
  S.sets[lang] = (sets || []).map(s => ({id:s.id, name:s.name, official:s.cardCount && s.cardCount.official, total:s.cardCount && s.cardCount.total}));
  try { localStorage.setItem(key, JSON.stringify({t:Date.now(), sets:S.sets[lang]})); } catch(e){}
  return S.sets[lang];
}
async function getSet(id, lang){
  const k = ck(id, lang); if (S.setCache[k]) return S.setCache[k];
  const s = await api('/sets/' + encodeURIComponent(id), lang);
  if (s) S.setCache[k] = s;
  return s;
}
const img = (base, q) => base ? esc(base + '/' + (q || 'low') + '.webp') : '';
const setOf = id => String(id).slice(0, String(id).lastIndexOf('-'));
function serieOf(id){ const x = String(id).slice(0, String(id).lastIndexOf('-')).toLowerCase(); if (/^me/.test(x)) return 'me'; if (/^sv/.test(x)) return 'sv'; if (/^swsh|^s\d/.test(x)) return 'swsh'; if (/^sm/.test(x)) return 'sm'; if (/^xy/.test(x)) return 'xy'; return 'old'; }
const band = k => PRICE_BANDS_FN().find(b => b[0] === k) || PRICE_BANDS_FN()[0];
const inBand = (dkk, k) => { const b = band(k), v = toCur(dkk); return k === 'all' || (dkk > 0 && v >= b[2] && v < b[3]); };
const gradeText = g => g && g.co ? g.co + ' ' + g.g : '';
const isPocket = id => /^(A\d+[a-z]?|B\d+[a-z]?|P-[AB])-/i.test(String(id));

/* ---------- priser, historik og alarmer ---------- */
function prices(card){
  const p = (card && card.pricing) || {}; const out = {cm:null, tcg:null, rows:[], cmRaw:null};
  const cm = p.cardmarket;
  if (cm){
    out.cmRaw = cm;
    const trend = cm.trend ?? cm.avg30 ?? cm.avg ?? cm.avg7;
    if (trend != null && +trend > 0) out.cm = +trend;
    [['trend','Trend'],['avg','Gennemsnit'],['low','Laveste'],['avg7','Snit 7 dage'],['avg30','Snit 30 dage'],['trend-holo','Trend (holo)'],['avg-holo','Gennemsnit (holo)']]
      .forEach(([k, l]) => { if (cm[k] != null && +cm[k] > 0) out.rows.push({src:'Cardmarket', l, v:eur(cm[k]), dkk:+cm[k]*EUR_DKK}); });
  }
  const x = card && card._ptcg;
  if (x && !out.rows.length){
    if (x.cm > 0){ out.cm = +x.cm; out.rows.push({src:'Cardmarket', l:'Trend', v:eur(x.cm), dkk:+x.cm * EUR_DKK}); }
    Object.keys(x.tp || {}).forEach(k => { const v = x.tp[k]; const m = v && (v.market || v.mid); if (!m) return; if (out.tcg == null) out.tcg = +m; out.rows.push({src:'TCGplayer', l:'Markedspris (' + k.replace(/([A-Z])/g, ' $1').toLowerCase() + ')', v:usd(m), dkk:+m * USD_DKK}); if (v.low) out.rows.push({src:'TCGplayer', l:'Laveste (' + k.replace(/([A-Z])/g, ' $1').toLowerCase() + ')', v:usd(v.low), dkk:+v.low * USD_DKK}); });
    out.alt = x.upd || true;
  }
  const tp = p.tcgplayer;
  if (tp){
    Object.keys(tp).forEach(k => {
      const v = tp[k]; if (!v || typeof v !== 'object') return;
      const m = v.marketPrice ?? v.midPrice; if (m == null) return;
      if (out.tcg == null) out.tcg = +m;
      out.rows.push({src:'TCGplayer', l:'Markedspris (' + k.replace(/-/g, ' ') + ')', v:usd(m)});
    });
  }
  return out;
}
/* ---------- gradede priser (eBay-salg via PokemonPriceTracker, gennem vores egen server-funktion) ---------- */
const GP_KEY = 'kortscanner.graded.v1', FX_KEY = 'kortscanner.usd.v1';
let USD_DKK = 6.8; // opdateres med dagens kurs
const GP = (() => { try { const o = JSON.parse(localStorage.getItem(GP_KEY) || '{}'); const now = Date.now(); Object.keys(o).forEach(k => { if (now - o[k].t > 864e5) delete o[k]; }); return o; } catch(e){ return {}; } })();
const saveGP = () => { try { localStorage.setItem(GP_KEY, JSON.stringify(GP)); } catch(e){} };
async function loadFx(){
  try { const c = JSON.parse(localStorage.getItem(FX_KEY) || 'null'); if (c && Date.now() - c.t < 864e5){ USD_DKK = c.r; return; } } catch(e){}
  for (const [u, pick] of [['https://api.frankfurter.dev/v1/latest?base=USD&symbols=DKK', j => j.rates && j.rates.DKK], ['https://open.er-api.com/v6/latest/USD', j => j.rates && j.rates.DKK]]){
    try { const j = await fetch(u).then(r => r.json()); const r = +pick(j); if (r > 3 && r < 15){ USD_DKK = r; localStorage.setItem(FX_KEY, JSON.stringify({t:Date.now(), r})); if (user) render(); return; } } catch(e){}
  }
}
// TCGplayer-nummeret bruges til at finde kortet i prisdatabasen
const tcgId = card => { const tp = card && card.pricing && card.pricing.tcgplayer; if (!tp) return null; for (const k of Object.keys(tp)){ const v = tp[k]; if (v && typeof v === 'object' && v.productId) return String(v.productId); } return null; };
const gData = id => id && GP[id] && GP[id].d;
// pris i dollar for en karakter: medianen af de seneste salg (mere stabil), ellers "smart" markedsprisen
const gUsd = (id, k) => { const d = gData(id); const v = d && d.g && d.g[k]; return v ? (+v[1] || +v[0] || 0) : 0; };
const gDkk = (id, k) => gUsd(id, k) * USD_DKK;
const gKnown = id => !!(id && GP[id]);
let gBusy = false, gLimited = false; const gTried = new Set();
async function fetchGraded(ids, max){
  ids = [...new Set(ids.filter(Boolean).map(String))].filter(id => !GP[id] && !gTried.has(id));
  if (!ids.length || !sb || !user || gLimited) return false;
  ids.forEach(id => gTried.add(id)); // spørg kun én gang pr. kort pr. besøg
  let got = false;
  for (let round = 0; round < 4 && ids.length; round++){
    let res;
    try { res = await sb.functions.invoke('graded', {body:{ids:ids.slice(0, 40), max:max || 8}}); } catch(e){ break; }
    const d = res && res.data && res.data.data; if (!d) break;
    let n = 0;
    Object.keys(d).forEach(id => { const v = d[id]; if (v && !v.error){ GP[id] = {t:Date.now(), d:v}; n++; } else if (v && v.error === 404){ GP[id] = {t:Date.now(), d:{g:{}}}; n++; } });
    if (n){ got = true; saveGP(); }
    if (res.data.limited){ gLimited = true; break; }
    ids = ids.filter(id => !GP[id]);
    if (!n || max === 1) break;
  }
  return got;
}
/* ---------- reserve-priser fra pokemontcg.io (bruges når TCGdex ikke har en pris, f.eks. gamle promo-kort) ---------- */
const PT_KEY = 'kortscanner.ptcg.v1';
const PT = (() => { try { const o = JSON.parse(localStorage.getItem(PT_KEY) || '{}'); const now = Date.now(); Object.keys(o).forEach(k => { if (now - o[k].t > 3 * 864e5) delete o[k]; }); return o; } catch(e){ return {}; } })();
async function ptGet(url){
  for (let i = 0; i < 3; i++){ try { const t = await fetch(url).then(r => r.ok || r.status === 404 ? r.text() : ''); if (t) return JSON.parse(t); } catch(e){} await new Promise(r => setTimeout(r, 600)); }
  return null;
}
const hasPrice = c => { const p = c && c.pricing; return !!(p && ((p.cardmarket && (p.cardmarket.trend || p.cardmarket.avg30 || p.cardmarket.avg)) || (p.tcgplayer && Object.values(p.tcgplayer).some(v => v && typeof v === 'object' && (v.marketPrice || v.midPrice))))); };
async function ptcgFill(card, lang){
  if (!card || (lang || 'en') !== 'en' || hasPrice(card) || card._ptcg !== undefined) return false;
  const k = card.id;
  if (PT[k]){ card._ptcg = PT[k].d; return !!card._ptcg; }
  let d = await ptGet('https://api.pokemontcg.io/v2/cards/' + encodeURIComponent(card.id));
  let c = d && d.data && !Array.isArray(d.data) ? d.data : null;
  if (!c && card.localId){
    const nm = String(card.name || '').replace(/["\\]/g, '').split(' ')[0];
    const r = await ptGet('https://api.pokemontcg.io/v2/cards?pageSize=10&q=' + encodeURIComponent(`number:"${card.localId}" name:"${nm}*"`));
    const list = (r && r.data) || [];
    const setName = (card.set && card.set.name || '').toLowerCase();
    c = list.find(x => x.set && x.set.name && x.set.name.toLowerCase() === setName) || (list.length === 1 ? list[0] : null);
  }
  const v = c ? {tp:(c.tcgplayer && c.tcgplayer.prices) || {}, cm:c.cardmarket && c.cardmarket.prices && (c.cardmarket.prices.trendPrice || c.cardmarket.prices.averageSellPrice) || 0, upd:(c.tcgplayer && c.tcgplayer.updatedAt) || (c.cardmarket && c.cardmarket.updatedAt) || ''} : null;
  const ok = v && (v.cm > 0 || Object.keys(v.tp).length);
  card._ptcg = ok ? v : null;
  PT[k] = {t:Date.now(), d:card._ptcg}; try { localStorage.setItem(PT_KEY, JSON.stringify(PT)); } catch(e){}
  return !!ok;
}
const unitValue = e => (+e.manual > 0) ? +e.manual : (e.grade && +e.gusd > 0) ? +e.gusd * USD_DKK : (+e.eur > 0 ? +e.eur * EUR_DKK : (+e.usd > 0 ? +e.usd * USD_DKK : 0));
// gemmer den gradede pris på dit eget kort, så samlingens værdi passer
function applyGraded(e){
  const k = gradeKey(e.grade); if (!k || !e.tcg || !gKnown(e.tcg)) return false;
  const u = gUsd(e.tcg, k); if (!u) return false;
  const changed = +e.gusd !== u; e.gusd = u; e.gk = k; if (changed) checkAlert(e); return changed;
}
const value = e => unitValue(e) * (+e.qty || 1);
function applyPrice(e, card){
  const p = prices(card);
  if (p.cm != null){
    e.eur = p.cm;
    const d = isoDay(); e.hist = Array.isArray(e.hist) ? e.hist : [];
    const last = e.hist[e.hist.length - 1];
    if (last && last[0] === d) last[1] = p.cm; else e.hist.push([d, p.cm]);
    if (e.hist.length > 400) e.hist = e.hist.slice(-400);
    if (p.cmRaw && p.cmRaw.avg30) e.avg30 = +p.cmRaw.avg30;
    if (p.cmRaw && p.cmRaw.avg7) e.avg7 = +p.cmRaw.avg7;
  }
  if (p.cm == null && p.tcg > 0) e.usd = +p.tcg;
  const t = tcgId(card); if (t) e.tcg = t;
  e.eurDate = Date.now();
  checkAlert(e);
}
function checkAlert(e){
  const a = e.alert; if (!a) return;
  const v = unitValue(e); if (!v) return;
  let hit = null;
  if (+a.below > 0 && v <= +a.below) hit = 'below';
  else if (+a.above > 0 && v >= +a.above) hit = 'above';
  if (hit && a.last !== hit){
    a.last = hit;
    S.notes.push({id:uid(), t:Date.now(), kind:'price', entry:e.id, text:`${e.name} er ${hit === 'below' ? 'faldet til' : 'steget til'} ${kr(v)} (din grænse: ${kr(hit === 'below' ? a.below : a.above)})`, read:false});
    toast(`Prisalarm: ${e.name} – ${kr(v)}`);
  } else if (!hit) a.last = null;
}
async function refreshPrices(all){
  if (S.refreshing) return; S.refreshing = true; render();
  const list = S.data.entries.filter(e => all || !e.eurDate || Date.now() - e.eurDate > 864e5);
  let n = 0;
  let stop = false, k = 0;
  const one = async e => { try { delete S.cardCache[ck(e.cardId, e.api)]; const c = await getCard(e.cardId, e.api); if (c){ await ptcgFill(c, e.api); applyPrice(e, c); if (c.image && c.image !== e.image) e.image = c.image; } n++; } catch(x){ stop = true; } };
  // fire kort ad gangen, så en stor samling ikke tager evigheder
  const work = async () => { while (!stop && k < list.length){ const e = list[k++]; await one(e); if (n % 20 === 0){ persistLocal(); if (S.tab === 'samling' && !S.view) render(); } await new Promise(r => setTimeout(r, 60)); } };
  await Promise.all([work(), work(), work(), work()]);
  const gr = S.data.entries.filter(e => e.grade && e.grade.co && e.tcg);
  if (gr.length){ await fetchGraded(gr.map(e => e.tcg), 8); gr.forEach(applyGraded); }
  save(); S.refreshing = false; render();
  if (all) toast(n ? 'Priserne er opdateret.' : 'Kunne ikke hente priser lige nu.');
}

/* ---------- profiler, venner, kvitteringer ---------- */
async function loadProfiles(ids){
  const need = [...new Set(ids)].filter(id => id && !S.profiles[id]);
  if (!need.length) return;
  const {data} = await sb.from('profiles').select('id,username,display_name,color').in('id', need);
  (data || []).forEach(p => S.profiles[p.id] = p);
}
const pname = id => { if (user && id === user.id) return 'Dig'; const p = S.profiles[id]; return p ? (p.display_name || p.username) : 'Slettet bruger'; };
const puser = id => { const p = S.profiles[id]; return p ? '@' + p.username : ''; };
function avatar(p, size){
  size = size || 40; const name = p ? (p.display_name || p.username) : '?';
  return `<span class="avatar" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;background:${esc(p && p.color || '#C0C6D0')}" aria-hidden="true">${esc(initials(name))}</span>`;
}
async function loadSocial(){
  if (!sb || !user) return;
  try {
    const [f, r] = await Promise.all([sb.from('friendships').select('*'), sb.from('receipts').select('*').order('created_at', {ascending:false})]);
    if (!f.error) S.friends = f.data || [];
    if (!r.error) S.receipts = r.data || [];
    const ids = []; S.friends.forEach(x => ids.push(x.requester, x.addressee)); S.receipts.forEach(x => ids.push(x.seller, x.buyer));
    await loadProfiles(ids);
    applyTrades();
  } catch(e){}
  calNotes(); checkBadges(); if (S.tab === 'venner' || (S.view && S.view.type === 'trade')) loadFriendColls();
  updateBadges(); render();
}
const otherOf = f => f.requester === user.id ? f.addressee : f.requester;
const acceptedFriends = () => S.friends.filter(f => f.status === 'accepted').map(otherOf);
const incomingReq = () => S.friends.filter(f => f.status === 'pending' && f.addressee === user.id);
const outgoingReq = () => S.friends.filter(f => f.status === 'pending' && f.requester === user.id);
const toConfirm = () => S.receipts.filter(r => r.buyer === user.id && r.status === 'pending');
function noteCount(){ return incomingReq().length + toConfirm().length + S.notes.filter(n => !n.read).length; }
function updateBadges(){
  const n = user ? noteCount() : 0;
  const b = $('#bellDot'); if (b){ b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); }
  const av = $('#meBtn'); if (av && S.profile) av.innerHTML = avatar(S.profile, 36);
}

/* ---------- små byggeklodser ---------- */
function artEl(base, name, qty, grade){
  return `<div class="art"><span class="ph" aria-hidden="true">${esc((name||'?')[0])}</span>${base ? `<img src="${img(base,'low')}" alt="" loading="lazy" onerror="this.remove()">` : ''}${(+qty||1) > 1 ? `<span class="qty">×${esc(qty)}</span>` : ''}${grade && grade.co ? `<span class="gbadge">${esc(gradeText(grade))}</span>` : ''}</div>`;
}
const back = l => `<button class="btn text" data-act="back" style="align-self:flex-start;padding:0">‹ ${esc(l || 'Tilbage')}</button>`;
const opts = (arr, v) => arr.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('');
const spinner = t => `<p class="row b"><svg class="spin" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9"/></svg>${esc(t)}</p>`;
const langPills = () => `<div class="pills" role="group" aria-label="Sprog"><button class="pill" data-act="lang" data-v="en" aria-pressed="${S.lang === 'en'}">Engelske kort</button><button class="pill" data-act="lang" data-v="ja" aria-pressed="${S.lang === 'ja'}">Japanske kort</button></div>`;
function marketLinks(name, number){
  const q = encodeURIComponent([name, number].filter(Boolean).join(' '));
  return `<div class="row wrapr"><a class="btn ghost" href="https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${q}" target="_blank" rel="noopener">Cardmarket</a><a class="btn ghost" href="https://www.tcgplayer.com/search/pokemon/product?q=${q}" target="_blank" rel="noopener">TCGplayer</a><a class="btn ghost" href="https://www.ebay.com/sch/i.html?_nkw=${q}" target="_blank" rel="noopener">eBay</a></div>`;
}
function pUpd(card){ const p = card.pricing || {}; const u = (p.cardmarket && p.cardmarket.updated) || (p.tcgplayer && p.tcgplayer.updated); try { return u ? new Date(u).toLocaleDateString(loc()) : ''; } catch(e){ return ''; } }
function priceBox(card){
  const p = prices(card);
  if (!p.rows.length) return `<div class="box col"><h3>Markedspris</h3><p class="small mut" style="margin:0">Ingen prisdata for dette kort${card && card._lang === 'ja' ? ' (japanske kort har sjældent priser her – sæt en egen værdi)' : ''}.</p>${marketLinks(card.name, card.localId)}</div>`;
  return `<div class="box col" style="gap:6px"><h3>Markedspris</h3>
  ${p.cm != null ? `<div class="row between"><span class="mut small">Cardmarket trend</span><span class="big" style="font-size:28px">${kr(p.cm * EUR_DKK)}</span></div>` : p.tcg != null ? `<div class="row between"><span class="mut small">TCGplayer markedspris</span><span class="big" style="font-size:28px">${kr(p.tcg * USD_DKK)}</span></div>` : ''}
  <div>${p.rows.map(r => `<div class="price"><span>${esc(r.src)} · ${esc(r.l)}</span><span class="nw b">${esc(r.v)}${r.dkk ? ` <span class="mut">(${kr(r.dkk)})</span>` : ''}</span></div>`).join('')}</div>
  <span class="tiny mut">${p.alt ? `Priser fra pokemontcg.io${typeof p.alt === 'string' ? ', opdateret ' + esc(p.alt) : ''}. Dollar omregnet med ${USD_DKK.toFixed(2).replace('.', ',')}.` : `Priser fra TCGdex${pUpd(card) ? ', opdateret ' + esc(pUpd(card)) : ''}. Euro omregnet med 7,46.`}</span>
  ${marketLinks(card.name, card.localId)}</div>`;
}
function sparkline(points){
  if (points.length < 2) return '';
  const W = 320, H = 90, P = 6, vals = points.map(p => p[1]);
  const min = Math.min(...vals), max = Math.max(...vals), r = (max - min) || 1;
  const xy = points.map((p, i) => [P + i * (W - 2 * P) / (points.length - 1), H - P - (p[1] - min) / r * (H - 2 * P)]);
  const up = vals[vals.length - 1] >= vals[0];
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Prisudvikling"><polyline points="${xy.map(a => a.map(n => n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="${up ? 'var(--up)' : 'var(--down)'}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${xy.map(a => `<circle cx="${a[0].toFixed(1)}" cy="${a[1].toFixed(1)}" r="2.5" fill="currentColor" opacity=".5"/>`).join('')}</svg>`;
}
function historyBox(e){
  const hist = (e.hist || []).filter(h => +h[1] > 0);
  const now = +e.eur || 0;
  let pts = hist.map(h => [h[0], h[1] * EUR_DKK]);
  let note = '';
  if (pts.length < 2 && (e.avg30 || e.avg7) && now){
    pts = [['30 d', (e.avg30 || e.avg7) * EUR_DKK], ['7 d', (e.avg7 || e.avg30) * EUR_DKK], ['Nu', now * EUR_DKK]];
    note = 'Viser Cardmarkets 30- og 7-dages snit indtil appen har samlet din egen historik (én måling pr. dag).';
  }
  const ch30 = e.avg30 && now ? (now - e.avg30) / e.avg30 * 100 : null;
  const first = hist[0], chAll = first && now ? (now - first[1]) / first[1] * 100 : null;
  return `<div class="box col" style="gap:8px"><h3>Prisudvikling</h3>
  ${pts.length >= 2 ? sparkline(pts) : '<p class="small mut" style="margin:0">Der er ikke nok prisdata endnu. Appen gemmer prisen én gang om dagen.</p>'}
  <div class="row wrapr small" style="gap:16px">${ch30 != null ? `<span>30 dage: <b class="${ch30 >= 0 ? 'up' : 'down'}">${pct(ch30)}</b></span>` : ''}${chAll != null && hist.length > 1 ? `<span>Siden ${esc(new Date(first[0]).toLocaleDateString(loc()))}: <b class="${chAll >= 0 ? 'up' : 'down'}">${pct(chAll)}</b></span>` : ''}</div>
  ${note ? `<span class="tiny mut">${esc(note)}</span>` : ''}</div>`;
}

function gradedBox(name, number, mine, tid){
  const q = g => encodeURIComponent([name, number, g].filter(Boolean).join(' '));
  const mk = gradeKey(mine);
  const base = ['psa10','psa9','psa8','bgs9_5','cgc10'];
  const keys = (mk ? [mk] : []).concat(base.filter(k => k !== mk));
  const d = gData(tid), loading = tid && !gKnown(tid) && gBusy;
  const trendTxt = t => t === 'up' ? '<span class="tiny b up">↑ stiger</span>' : t === 'down' ? '<span class="tiny b down">↓ falder</span>' : '';
  const row = k => { const v = d && d.g && d.g[k]; const lbl = gradeLabel(k);
    return `<div class="price"><span><b>${esc(lbl)}</b>${k === mk ? ' <span class="tiny mut">(dit kort)</span>' : ''}${v ? `<br><span class="tiny mut">${esc(v[2])} salg ${trendTxt(v[3])}</span>` : ''}</span>
    ${v && (+v[1] || +v[0]) ? `<span class="nw b" style="text-align:right">${kr((+v[1] || +v[0]) * USD_DKK)}<br><span class="tiny mut">${esc(usd(+v[1] || +v[0]))}</span></span>` : `<a class="b small" style="color:var(--link)" href="https://www.ebay.com/sch/i.html?_nkw=${q(lbl)}&LH_Sold=1&LH_Complete=1" target="_blank" rel="noopener">${loading ? 'Henter …' : 'Solgte på eBay ›'}</a>`}</div>`; };
  const extra = d && d.g ? Object.keys(d.g).filter(k => !keys.includes(k) && /^(psa|bgs|cgc)/.test(k) && d.g[k][2] >= 3).sort((a, b) => (d.g[b][1] || 0) - (d.g[a][1] || 0)) : [];
  const note = !tid ? 'Kortet findes ikke i den amerikanske prisdatabase (typisk japanske kort og kort fra Pocket).'
    : !user ? 'Log ind for at se gradede priser.'
    : gLimited && !d ? 'Dagens kvote på gradede priser er brugt op – prøv igen i morgen.'
    : d ? `Medianpris af solgte kort på eBay m.fl.${d.u ? ', opdateret ' + esc(new Date(d.u).toLocaleDateString(loc())) : ''}. Dollar omregnet med ${USD_DKK.toFixed(2).replace('.', ',')}.` : '';
  return `<div class="box col" style="gap:6px"><h3>Gradede priser</h3>
  <p class="small mut" style="margin:0">Hvad kortet sælges for, når det er gradet (PSA, BGS, CGC).</p>
  <div>${keys.map(row).join('')}</div>
  ${extra.length ? `<details><summary class="small b" style="cursor:pointer">Flere karakterer (${extra.length})</summary><div>${extra.map(row).join('')}</div></details>` : ''}
  ${note ? `<span class="tiny mut">${note}</span>` : ''}
  <a class="btn ghost" href="https://www.pricecharting.com/search-products?type=prices&q=${q('')}" target="_blank" rel="noopener">Se alle karakterer på PriceCharting</a></div>`;
}
const filterCount = f => ['serie','price'].filter(k => f[k] !== 'all').length + (f.grade && f.grade !== 'raw' ? 1 : 0) + (f.rarity ? 1 : 0) + (f.sort && f.sort !== 'rel' ? 1 : 0) + (['hot','pop','sets','mine'].filter(k => f[k] === false).length);
const filterBtn = (which, f) => { const n = filterCount(f); return `<button class="btn ghost" data-act="openSheet" data-v="${which}" style="min-height:44px;padding:0 14px;flex:none" aria-label="Filter${n ? ', ' + n + ' aktive' : ''}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M3 5h18M6 12h12M10 19h4"/></svg>Filter${n ? ` <span class="fcount">${n}</span>` : ''}</button>`; };
const pillGroup = (which, key, list, cur) => `<div class="pills">${list.map(([k, l]) => `<button class="pill" data-act="fset" data-w="${which}" data-k="${key}" data-v="${esc(k)}" aria-pressed="${cur === k}">${esc(l)}</button>`).join('')}</div>`;
function filterSheet(){
  const w = S.sheet; if (!w) return '';
  const f = w === 'search' ? S.sf : S.hf;
  const rar = S.rarities[S.lang] || [];
  return `<div class="sheet-bg" data-act="closeSheet"></div><div class="sheet" role="dialog" aria-label="Filter">
  <div class="row between"><h2>Filter</h2><button class="btn text" data-act="resetFilter" data-v="${w}">Nulstil</button></div>
  <div class="col" style="gap:6px"><span class="small b mut">Serie</span>${pillGroup(w, 'serie', SERIES, f.serie)}</div>
  <div class="col" style="gap:6px"><span class="small b mut">Vis priser for</span>${pillGroup(w, 'grade', GRADE_OPTS, f.grade || 'raw')}${f.grade && f.grade !== 'raw' ? `<span class="tiny mut">Priserne viser hvad ${esc(gradeLabel(f.grade))}-kort er solgt for.${user ? '' : ' Log ind for at se gradede priser.'}</span>` : ''}</div>
  <div class="col" style="gap:6px"><span class="small b mut">Pris pr. stk.${f.grade && f.grade !== 'raw' ? ' (' + esc(gradeLabel(f.grade)) + ')' : ''}</span>${pillGroup(w, 'price', PRICE_BANDS_FN().map(b => [b[0], b[1]]), f.price)}</div>
  ${w === 'search' ? `<label class="f">Sjældenhed<select class="i" data-f="sfRarity"><option value="">Alle sjældenheder</option>${rar.map(r => `<option${f.rarity === r ? ' selected' : ''}>${esc(r)}</option>`).join('')}</select></label>
  <div class="col" style="gap:6px"><span class="small b mut">Sortér</span>${pillGroup(w, 'sort', [['rel','Relevans'],['priceDesc','Dyreste først'],['priceAsc','Billigste først'],['new','Nyeste sæt']], f.sort)}</div>
  ${f.price !== 'all' || f.sort.startsWith('price') || (f.grade && f.grade !== 'raw') ? `<span class="tiny mut">Priser hentes for de første ${f.grade && f.grade !== 'raw' ? 24 : 48} resultater.</span>` : ''}` :
  `<div class="col" style="gap:6px"><span class="small b mut">Vis på startsiden</span><div class="pills">${[['hot','Nye jagtkort'],['pop','Populære kort'],['sets','Nyeste sæt'],['mine','Mine kort']].map(([k, l]) => `<button class="pill" data-act="ftoggle" data-k="${k}" aria-pressed="${f[k] !== false}">${l}</button>`).join('')}</div></div>`}
  <button class="btn full" data-act="closeSheet">Vis resultater</button></div>`;
}

/* ==========================================================================
   Ekstra: egne samlinger, badges, venners samlinger (ønskeliste-match og ranglister),
   boosterpakker, sæt-kalender, scan af flere kort, grading-rådgiver og byttehandel.
   ========================================================================== */
// ekstra data gemmes som én skjult række sammen med kortene, så den følger med til alle telefoner
function meta(){
  if (!S.data.meta) S.data.meta = {id:'meta-' + uid(), meta:true};
  const m = S.data.meta; ['colls','boosters','badges','trades','remind'].forEach(k => { if (!Array.isArray(m[k])) m[k] = []; });
  return m;
}
const cardData = (e, extra) => ({name:e.name, cardId:e.cardId, api:e.api || 'en', setId:e.setId, setName:e.setName, localId:e.localId, official:e.official, rarity:e.rarity || '', variant:e.variant || 'normal', image:e.image || '', cond:e.cond || 'Near Mint', game:gameOf(e), ...(extra || {})});
function newEntry(d, coll, note, buy){
  return {id:uid(), cardId:d.cardId, api:d.api || 'en', name:d.name, setId:d.setId, setName:d.setName, localId:d.localId, official:d.official, image:d.image || '', rarity:d.rarity || '', game:d.game || 'pokemon', coll:coll || 'binder', qty:+d.qty || 1, cond:d.cond || 'Near Mint', variant:d.variant || 'normal', lang:(d.api || 'en') === 'ja' ? 'Japansk' : 'Engelsk', buy:+buy || 0, manual:0, note:note || '', added:new Date().toISOString()};
}
async function priceUp(list){ for (const e of list){ try { const c = await getCard(e.cardId, e.api); if (c){ applyPrice(e, c); } } catch(x){} } save(); render(); }
// fjern ét eksemplar af et kort (bruges ved byttehandler)
function takeOne(eid, d){
  let e = entry(eid);
  if (!e && d) e = S.data.entries.find(x => x.cardId === d.cardId && (x.api || 'en') === (d.api || 'en') && x.coll !== 'wish');
  if (!e) return false;
  if ((+e.qty || 1) > 1) e.qty = (+e.qty || 1) - 1; else S.data.entries = S.data.entries.filter(x => x.id !== e.id);
  return true;
}

/* --- egne samlinger --- */
function collSave(){
  const ce = S.collEdit; if (!ce) return;
  const name = String(ce.name || '').trim().slice(0, 30);
  if (!name){ toast('Giv samlingen et navn.'); return; }
  const m = meta();
  if (ce.id){ const c = m.colls.find(x => x.id === ce.id); if (c) c.name = name; toast('Samlingen hedder nu ' + name + '.'); }
  else {
    if (Object.values(collMap()).some(n => n.toLowerCase() === name.toLowerCase())){ toast('Du har allerede en samling med det navn.'); return; }
    const id = 'c_' + uid(); m.colls.push({id, name, at:new Date().toISOString()}); S.coll = id; toast('Samlingen ' + name + ' er oprettet.');
  }
  S.collEdit = null; save(); render();
}
function collDelete(){
  const m = meta(), id = S.coll, c = m.colls.find(x => x.id === id); if (!c) return;
  S.data.entries.forEach(e => { if (e.coll === id) e.coll = 'binder'; });
  m.colls = m.colls.filter(x => x.id !== id); S.coll = 'all'; S.delArm = false; save(); toast('Samlingen ' + c.name + ' er slettet. Kortene ligger nu i Binderen.'); render();
}

/* --- badges (præstationer) --- */
function setStats(){
  const by = {};
  S.data.entries.filter(e => e.coll !== 'wish').forEach(e => { const k = (e.api || 'en') + ':' + e.setId; (by[k] = by[k] || {official:+e.official || 0, ids:new Set()}).ids.add(e.localId); });
  const v = Object.values(by).filter(s => s.official > 0);
  return {count:Object.keys(by).length, best:v.reduce((a, s) => Math.max(a, s.ids.size / s.official), 0)};
}
function badgeCtx(){
  const held = S.data.entries.filter(e => e.coll !== 'wish'), m = S.data.meta || {};
  const conf = (S.receipts || []).filter(r => r.status === 'confirmed');
  const trades = conf.filter(r => r.data && r.data.kind === 'trade').length;
  const sales = S.data.sold.length + conf.filter(r => r.seller === (user && user.id) && !(r.data && r.data.kind === 'trade')).length;
  const st = setStats();
  return {cards:held.reduce((a, e) => a + (+e.qty || 1), 0), value:held.reduce((a, e) => a + value(e), 0), wish:S.data.entries.filter(e => e.coll === 'wish').length,
    sets:st.count, best:st.best, graded:held.some(e => e.grade && e.grade.co), jp:held.some(e => e.api === 'ja'), sales, trades,
    friends:user ? acceptedFriends().length : 0, boosters:(m.boosters || []).length, lucky:(m.boosters || []).some(b => boosterValue(b) > (+b.price || 0) * 2 && +b.price > 0), colls:(m.colls || []).length};
}
const BADGES = [
  {id:'first', icon:'🎴', name:'Første kort', desc:'Læg dit første kort i samlingen.', ok:c => c.cards >= 1},
  {id:'c25', icon:'📦', name:'Samler', desc:'Hav 25 kort i samlingen.', ok:c => c.cards >= 25},
  {id:'c100', icon:'🗃️', name:'Hundrede kort', desc:'Hav 100 kort i samlingen.', ok:c => c.cards >= 100},
  {id:'c500', icon:'🏛️', name:'Mestersamler', desc:'Hav 500 kort i samlingen.', ok:c => c.cards >= 500},
  {id:'v1k', icon:'💰', name:'Værdifuld samling', desc:'Samlingen er værd over 1.000 kr.', ok:c => c.value >= 1000},
  {id:'v10k', icon:'💎', name:'Skattekammer', desc:'Samlingen er værd over 10.000 kr.', ok:c => c.value >= 10000},
  {id:'sets5', icon:'🧭', name:'Sæt-jæger', desc:'Hav kort fra 5 forskellige sæt.', ok:c => c.sets >= 5},
  {id:'half', icon:'🌗', name:'Halvvejs', desc:'Hav halvdelen af et sæt.', ok:c => c.best >= 0.5},
  {id:'full', icon:'🏆', name:'Komplet sæt', desc:'Saml alle kort i et sæt.', ok:c => c.best >= 1},
  {id:'graded', icon:'🥇', name:'Gradet', desc:'Hav et gradet kort (PSA, BGS, CGC).', ok:c => c.graded},
  {id:'jp', icon:'🗾', name:'Japansk import', desc:'Hav et japansk kort.', ok:c => c.jp},
  {id:'wish10', icon:'⭐', name:'Drømmer', desc:'Hav 10 kort på ønskelisten.', ok:c => c.wish >= 10},
  {id:'sale1', icon:'🤝', name:'Første salg', desc:'Sælg et kort med kvittering.', ok:c => c.sales >= 1},
  {id:'sale10', icon:'🏪', name:'Handelsmand', desc:'Sælg 10 kort med kvittering.', ok:c => c.sales >= 10},
  {id:'trade1', icon:'🔄', name:'Første byt', desc:'Gennemfør en byttehandel.', ok:c => c.trades >= 1},
  {id:'friend1', icon:'👋', name:'Første ven', desc:'Få din første ven i appen.', ok:c => c.friends >= 1},
  {id:'friend5', icon:'🎉', name:'Populær', desc:'Hav 5 venner i appen.', ok:c => c.friends >= 5},
  {id:'booster1', icon:'🎁', name:'Pakkeåbner', desc:'Registrér din første boosterpakke.', ok:c => c.boosters >= 1},
  {id:'lucky', icon:'🍀', name:'Heldig pakke', desc:'Få en pakke, der er værd over det dobbelte af prisen.', ok:c => c.lucky},
  {id:'coll1', icon:'🗂️', name:'Arkivar', desc:'Opret din egen samling.', ok:c => c.colls >= 1},
];
let badgeT = null;
function checkBadges(){
  if (!user) return;
  const c = badgeCtx(), have = new Set(((S.data.meta && S.data.meta.badges) || []).map(b => b.id));
  const fresh = BADGES.filter(b => !have.has(b.id) && b.ok(c));
  if (!fresh.length) return;
  const m = meta(), now = new Date().toISOString(); fresh.forEach(b => m.badges.push({id:b.id, at:now}));
  S.notes.push({id:uid(), t:Date.now(), kind:'badge', text: fresh.length === 1 ? 'Nyt badge: ' + fresh[0].icon + ' ' + fresh[0].name : 'Du har fået ' + fresh.length + ' nye badges: ' + fresh.map(b => b.icon).join(' '), read:false});
  persistLocal(); clearTimeout(syncT); syncT = setTimeout(syncUp, 700);
  clearTimeout(badgeT); badgeT = setTimeout(() => toast(fresh.length === 1 ? 'Nyt badge: ' + fresh[0].icon + ' ' + fresh[0].name : 'Du har fået ' + fresh.length + ' nye badges.'), 600);
  updateBadges();
}
function badgesBox(){
  const got = new Map(((S.data.meta && S.data.meta.badges) || []).map(b => [b.id, b.at]));
  return `<div class="box col"><div class="row between"><h3>Badges</h3><span class="small b">${got.size} af ${BADGES.length}</span></div>
  <div class="badges">${BADGES.map(b => `<div class="badgei${got.has(b.id) ? ' on' : ''}" title="${esc(b.desc)}"><span class="bico" aria-hidden="true">${b.icon}</span><b class="tiny">${esc(b.name)}</b><span class="tiny mut">${got.has(b.id) ? esc(new Date(got.get(b.id)).toLocaleDateString(loc())) : esc(b.desc)}</span></div>`).join('')}</div></div>`;
}

/* --- venners samlinger: ønskeliste-match og ranglister --- */
let fcBusy = false;
async function loadFriendColls(force){
  if (!sb || !user || fcBusy) return;
  const ids = acceptedFriends().filter(id => force || !S.fcolls[id] || Date.now() - S.fcolls[id].t > 10 * 60e3);
  if (!ids.length) return;
  fcBusy = true;
  await Promise.all(ids.map(async id => { try { const {data, error} = await sb.rpc('friend_collection', {friend:id}); if (!error) S.fcolls[id] = {t:Date.now(), entries:(data || []).filter(x => x && !x.meta)}; } catch(e){} }));
  fcBusy = false;
  wishNotes();
  if (S.tab === 'venner' && !S.view) render();
}
const ckey = e => (e.api || 'en') + ':' + e.cardId;
function wishMatches(){
  const mine = S.data.entries.filter(e => e.coll === 'wish'), out = [];
  if (!mine.length) return out;
  const want = new Map(mine.map(e => [ckey(e), e]));
  Object.keys(S.fcolls).forEach(fid => { if (!acceptedFriends().includes(fid)) return; (S.fcolls[fid].entries || []).forEach(fe => { if (fe.coll === 'wish') return; const w = want.get(ckey(fe)); if (w) out.push({wish:w, fid, fe, sale:fe.coll === 'sale'}); }); });
  return out.sort((a, b) => (b.sale - a.sale) || (value(b.fe) - value(a.fe)));
}
function theyWant(){
  const have = new Map(S.data.entries.filter(e => e.coll !== 'wish').map(e => [ckey(e), e])), out = [];
  Object.keys(S.fcolls).forEach(fid => { if (!acceptedFriends().includes(fid)) return; (S.fcolls[fid].entries || []).forEach(fe => { if (fe.coll !== 'wish') return; const h = have.get(ckey(fe)); if (h) out.push({mine:h, fid}); }); });
  return out;
}
// besked én gang, når en ven har et kort fra ønskelisten
function wishNotes(){
  const m = wishMatches(); if (!m.length) return;
  const seen = new Set(S.notes.filter(n => n.kind === 'wish').map(n => n.key)); let n = 0;
  m.forEach(x => { const key = x.fid + ':' + ckey(x.wish); if (seen.has(key)) return; seen.add(key); n++;
    S.notes.push({id:uid(), t:Date.now(), kind:'wish', key, text:pname(x.fid) + ' har ' + x.wish.name + (x.sale ? ' til salg' : '') + ' – et kort fra din ønskeliste.', read:false}); });
  if (n){ persistLocal(); updateBadges(); }
}
function rankRows(kind){
  const metric = list => { const held = list.filter(e => e.coll !== 'wish'); if (kind === 'cards') return held.reduce((a, e) => a + (+e.qty || 1), 0); if (kind === 'sets') return new Set(held.map(e => (e.api || 'en') + ':' + e.setId)).size; return held.reduce((a, e) => a + value(e), 0); };
  const rows = [{id:user.id, me:true, v:metric(S.data.entries)}];
  acceptedFriends().forEach(id => { const f = S.fcolls[id]; if (f && f.entries.length) rows.push({id, v:metric(f.entries)}); });
  return rows.sort((a, b) => b.v - a.v);
}
function socialBoxes(){
  const fr = acceptedFriends(); if (!fr.length) return '';
  const loading = fr.some(id => !S.fcolls[id]);
  const wm = wishMatches(), tw = theyWant();
  const rk = S.rank || 'value', rows = rankRows(rk), medal = i => ['🥇','🥈','🥉'][i] || (i + 1) + '.';
  const fmt = v => rk === 'value' ? kr(v) : rk === 'cards' ? v + ' kort' : v + ' sæt';
  return `<div class="box col"><h3>Ønskeliste-match</h3>
  ${wm.length ? wm.slice(0, 12).map(x => `<button class="li" data-act="openFriend" data-v="${esc(x.fid)}" style="padding:6px 0;background:transparent">${artEl(x.fe.image, x.fe.name)}<div class="grow"><div class="b">${esc(x.wish.name)}</div><div class="tiny mut">${esc(pname(x.fid))} har det${x.sale ? ' <b class="up">til salg</b>' : ''} · ${esc(x.fe.setName || '')}</div></div><span class="mut">›</span></button>`).join('')
  : `<p class="small mut" style="margin:0">${loading ? 'Kigger i dine venners samlinger …' : S.data.entries.some(e => e.coll === 'wish') ? 'Ingen af dine venner har kort fra din ønskeliste lige nu.' : 'Læg kort på din ønskeliste, så siger appen til, når en ven har dem.'}</p>`}
  ${tw.length ? `<details><summary class="small b" style="cursor:pointer">Dine venner ønsker sig ${tw.length} af dine kort</summary>${tw.slice(0, 12).map(x => `<button class="li" data-act="openFriend" data-v="${esc(x.fid)}" style="padding:6px 0;background:transparent">${artEl(x.mine.image, x.mine.name)}<div class="grow"><div class="b">${esc(x.mine.name)}</div><div class="tiny mut">På ${esc(gen(pname(x.fid)))} ønskeliste</div></div></button>`).join('')}</details>` : ''}</div>
  <div class="box col"><h3>Rangliste</h3>
  <div class="pills">${[['value','Værdi'],['cards','Antal kort'],['sets','Antal sæt']].map(([k, l]) => `<button class="pill" data-act="rank" data-v="${k}" aria-pressed="${rk === k}">${l}</button>`).join('')}</div>
  ${rows.map((r, i) => `<div class="li" style="padding:6px 0;background:transparent${r.me ? ';font-weight:700' : ''}"><span class="rankno">${medal(i)}</span>${avatar(r.me ? S.profile : S.profiles[r.id], 32)}<div class="grow">${esc(r.me ? 'Dig' : pname(r.id))}</div><b class="nw">${fmt(r.v)}</b></div>`).join('')}
  ${loading ? '<span class="tiny mut">Henter vennernes samlinger …</span>' : rows.length < fr.length + 1 ? '<span class="tiny mut">Venner, der ikke deler deres samling, er ikke med.</span>' : ''}</div>`;
}

/* --- boosterpakker: var pakken det værd? --- */
const boosterCards = b => S.data.entries.filter(e => e.booster === b.id);
const boosterValue = b => boosterCards(b).reduce((a, e) => a + value(e), 0);
function vBoosters(){
  const list = ((S.data.meta && S.data.meta.boosters) || []).slice().reverse();
  const spent = list.reduce((a, b) => a + (+b.price || 0), 0), worth = list.reduce((a, b) => a + boosterValue(b), 0);
  const nb = S.newBooster;
  let pick = '';
  if (nb){
    const sets = S.sets[nb.lang];
    if (!sets) getSets(nb.lang).then(() => render()).catch(() => {});
    const q = (nb.q || '').trim().toLowerCase();
    const hits = (sets || []).slice().reverse().filter(x => !isPocket(x.id + '-1') && (!q || x.name.toLowerCase().includes(q) || x.id.toLowerCase().includes(q))).slice(0, q ? 30 : 8);
    pick = `<div class="box col"><h3>Ny boosterpakke</h3>
    <label class="f">Hvad gav du for pakken? (${curSym()})<input class="i" id="bPrice" type="number" min="0" step="any" inputmode="decimal" value="${esc(nb.price || '')}" placeholder="F.eks. ${CUR === 'DKK' ? '45' : '6'}" data-nb="price"></label>
    <div class="pills"><button class="pill" data-act="nbLang" data-v="en" aria-pressed="${nb.lang === 'en'}">Engelsk</button><button class="pill" data-act="nbLang" data-v="ja" aria-pressed="${nb.lang === 'ja'}">Japansk</button></div>
    <input class="i" type="search" data-nb="q" value="${esc(nb.q || '')}" placeholder="Hvilket sæt? Søg efter navnet" aria-label="Søg efter sættet">
    <div class="col" style="gap:6px" id="nbHits">${sets ? hits.map(x => `<button class="li" data-act="nbPick" data-v="${esc(x.id)}" data-n="${esc(x.name)}"><div class="grow"><b>${esc(x.name)}</b><div class="tiny mut">${esc(x.official || '?')} kort</div></div><span class="mut">›</span></button>`).join('') || '<span class="small mut">Intet sæt matcher.</span>' : spinner('Henter sæt …')}</div>
    <button class="btn text" data-act="nbCancel">Fortryd</button></div>`;
  }
  return `<div class="col">${back('Samling')}<h1>Boosterpakker</h1><p class="small mut" style="margin:0">Registrér de pakker, du åbner, og de kort, du trækker. Så kan du se, om pakkerne var pengene værd.</p>
  ${list.length ? `<div class="kpis"><div class="kpi"><span class="tiny mut">Pakker</span><b>${list.length}</b></div><div class="kpi"><span class="tiny mut">Givet</span><b>${kr(spent)}</b></div><div class="kpi"><span class="tiny mut">Værdi nu</span><b class="${worth - spent >= 0 ? 'up' : 'down'}">${kr(worth)}</b></div></div>` : ''}
  ${nb ? pick : `<button class="btn full" data-act="nbStart">Åbn en ny pakke</button>`}
  ${list.map(b => { const v = boosterValue(b), n = boosterCards(b).length, d = v - (+b.price || 0);
    return `<button class="li" data-act="openBooster" data-v="${esc(b.id)}" style="flex-direction:column;align-items:stretch;gap:4px"><div class="row between"><b>${esc(b.setName)}${b.lang === 'ja' ? ' (JP)' : ''}</b><b class="nw ${d >= 0 ? 'up' : 'down'}">${sgn(d)}</b></div><div class="row between tiny mut"><span>${esc(new Date(b.at).toLocaleDateString(loc()))} · ${n} kort registreret</span><span><span>Givet</span> ${kr(+b.price || 0)} · <span>værd</span> ${kr(v)}</span></div></button>`; }).join('')}
  ${!list.length && !nb ? '<div class="box"><p class="mut small" style="margin:0">Ingen pakker endnu.</p></div>' : ''}</div>`;
}
function vBooster(){
  const b = ((S.data.meta && S.data.meta.boosters) || []).find(x => x.id === S.view.id); if (!b){ S.view = {type:'boosters'}; return vBoosters(); }
  const s = S.setCache[ck(b.setId, b.lang)];
  if (!s) getSet(b.setId, b.lang).then(() => render()).catch(() => toast('Kunne ikke hente sættet.'));
  const mine = boosterCards(b), v = boosterValue(b), price = +b.price || 0, d = v - price;
  const q = (S.view.q || '').trim().toLowerCase();
  const cards = s ? (s.cards || []).filter(c => !q || c.name.toLowerCase().includes(q) || String(c.localId).toLowerCase() === q.replace(/^#/, '')) : [];
  const verdict = !mine.length ? '' : price <= 0 ? '' : d >= 0 ? '<b class="up">Pakken var mere værd, end du gav.</b>' : '<b class="down">Pakken var mindre værd, end du gav.</b>';
  return `<div class="col">${back('Boosterpakker')}<h1>${esc(b.setName)}</h1>
  <div class="kpis"><div class="kpi"><span class="tiny mut">Givet</span><b>${kr(price)}</b></div><div class="kpi"><span class="tiny mut">Værdi</span><b>${kr(v)}</b></div><div class="kpi"><span class="tiny mut">Resultat</span><b class="${d >= 0 ? 'up' : 'down'}">${sgn(d)}</b></div></div>
  ${verdict ? `<p class="small" style="margin:0">${verdict}</p>` : ''}
  <div class="box col"><h3>Dine kort fra pakken (${mine.length})</h3>
  ${mine.length ? mine.map(e => `<div class="li" style="padding:6px 0;background:transparent">${artEl(e.image, e.name)}<div class="grow"><div class="b">${esc(e.name)}</div><div class="tiny mut">${esc(e.localId)} · ${unitValue(e) ? kr(value(e)) : 'henter pris …'}</div></div><button class="btn text small" data-act="bRemove" data-v="${esc(e.id)}" aria-label="Fjern ${esc(e.name)}">Fjern</button></div>`).join('') : '<p class="small mut" style="margin:0">Tryk på de kort, du trak, herunder. De lægges i din Binder.</p>'}</div>
  <h3>Tilføj kort fra ${esc(b.setName)}</h3>
  <input class="i" type="search" data-bq="1" value="${esc(S.view.q || '')}" placeholder="Søg navn eller nummer" aria-label="Søg i sættet">
  ${s ? `<div class="cards">${cards.map(c => `<button class="tile" data-act="bAdd" data-v="${esc(c.id)}">${artEl(c.image, c.name)}<span class="name">${esc(c.name)}</span><span class="tiny mut">${esc(c.localId)}</span></button>`).join('')}</div>` : spinner('Henter sættet …')}
  <button class="btn danger full" data-act="bDel">${S.delArm ? 'Tryk igen – kortene bliver i samlingen' : 'Slet pakken'}</button></div>`;
}
async function boosterAdd(cardId){
  const b = ((S.data.meta && S.data.meta.boosters) || []).find(x => x.id === S.view.id); if (!b) return;
  const s = S.setCache[ck(b.setId, b.lang)], c0 = s && (s.cards || []).find(x => x.id === cardId); if (!c0) return;
  const e = newEntry({cardId:c0.id, api:b.lang, name:c0.name, setId:s.id, setName:s.name, localId:c0.localId, official:s.cardCount && s.cardCount.official, image:c0.image, game:'pokemon'}, 'binder', 'Fra boosterpakke ' + new Date(b.at).toLocaleDateString(loc()));
  e.booster = b.id; S.data.entries.push(e); save(); render(); toast(c0.name + ' er lagt i Binderen.');
  try { const c = await getCard(c0.id, b.lang); if (c){ e.rarity = c.rarity || ''; applyPrice(e, c); if (!unitValue(e) && await ptcgFill(c, b.lang)) applyPrice(e, c); save(); render(); } } catch(x){}
}

/* --- kalender for nye sæt (opdateres med appen) --- */
const CAL_UPDATED = '2026-11-29';
const CALENDAR = [
  {d:'2026-11-06', name:'Delta Reign', reg:'EN', star:'Mega Rayquaza ex', sure:true},
  {d:'2026-11-27', name:'Aura Seeker', reg:'JP', star:'Mega Lucario Z ex', sure:true},
  {d:'2027-01-27', name:'Valentine’s Box', reg:'EN', star:'20 små boosterpakker med 3 kort', sure:true, product:true},
  {d:'2027-02-05', name:'Flowing Fists', reg:'EN', star:'Mega Lucario Z ex', sure:true},
  {d:'2027-02-19', name:'MEGA x MEGA Parade', reg:'JP', star:'Mega Raichu X og Y (High Class Pack)', sure:false},
  {d:'2027-03', name:'Engelsk udgave af MEGA x MEGA Parade', reg:'EN', star:'Mega Raichu X og Y', sure:false},
  {d:'2027-05-21', name:'Magma Heartbeat, Lightning Impact og Aurora Ripples', reg:'JP', star:'Entei, Raikou og Suicune', sure:false},
];
function calDays(d){ const t = new Date(d.length === 7 ? d + '-01' : d); t.setHours(0, 0, 0, 0); const n = new Date(); n.setHours(0, 0, 0, 0); return Math.round((t - n) / 864e5); }
function calDate(d){ try { return d.length === 7 ? new Date(d + '-01').toLocaleDateString(loc(), {month:'long', year:'numeric'}) : new Date(d).toLocaleDateString(loc(), {day:'numeric', month:'long', year:'numeric'}); } catch(e){ return d; } }
function vCalendar(){
  const rem = new Set((S.data.meta && S.data.meta.remind) || []);
  const up = CALENDAR.filter(x => calDays(x.d) >= 0 || x.d.length === 7), past = CALENDAR.filter(x => calDays(x.d) < 0 && x.d.length !== 7).slice(-2).reverse();
  const row = (x, isPast) => { const n = calDays(x.d), on = rem.has(x.name);
    return `<div class="box col" style="gap:6px"><div class="row between" style="align-items:flex-start"><div class="col" style="gap:2px"><b>${esc(x.name)}</b><span class="tiny mut">${esc(x.star)}</span></div><span class="regtag">${x.reg === 'JP' ? '🇯🇵 Japan' : '🇬🇧 Engelsk'}</span></div>
    <div class="row between small"><span>${esc(calDate(x.d))}${x.sure ? '' : ' <span class="tiny mut">(forventet)</span>'}</span><b class="nw">${isPast ? 'Er udkommet' : x.d.length === 7 ? '' : n === 0 ? 'I dag!' : n === 1 ? 'I morgen' : 'Om ' + n + ' dage'}</b></div>
    ${isPast ? '' : `<button class="btn ${on ? 'ghost' : 'text'} small" data-act="remind" data-v="${esc(x.name)}" aria-pressed="${on}" style="align-self:flex-start;min-height:36px">${on ? '🔔 Du får besked' : 'Giv mig besked, når det udkommer'}</button>`}</div>`; };
  return `<div class="col">${back('Samling')}<h1>Nye sæt</h1><p class="small mut" style="margin:0">Kommende Pokémon-sæt og produkter. Japanske sæt kommer typisk på engelsk et par måneder senere.</p>
  ${up.map(x => row(x, false)).join('')}
  ${past.length ? `<h3>Lige udkommet</h3>${past.map(x => row(x, true)).join('')}` : ''}
  <span class="tiny mut">Datoerne er fra The Pokémon Company og PokéBeach. "Forventet" betyder, at datoen ikke er officiel endnu. Listen er opdateret ${esc(new Date(CAL_UPDATED).toLocaleDateString(loc()))}.</span></div>`;
}
// besked på udgivelsesdagen for de sæt, man har bedt om
function calNotes(){
  const m = S.data.meta; if (!m || !m.remind || !m.remind.length) return;
  let ch = false;
  CALENDAR.forEach(x => { if (m.remind.includes(x.name) && x.d.length !== 7 && calDays(x.d) <= 0){ m.remind = m.remind.filter(r => r !== x.name); S.notes.push({id:uid(), t:Date.now(), kind:'cal', text:x.name + ' er udkommet i dag (' + (x.reg === 'JP' ? 'Japan' : 'engelsk') + ').', read:false}); ch = true; } });
  if (ch){ save(); updateBadges(); }
}

/* --- scan flere kort på ét billede --- */
async function multiScan(canvas){
  S.multi = {phase:'busy', msg:'AI kigger på billedet …', img:canvas.toDataURL('image/jpeg', 0.6), items:[]}; S.tab = 'scan'; S.view = {type:'multi'}; render();
  const lang = S.lang;
  let cards = null;
  // 1) én AI-forespørgsel, der finder alle kort (kræver den nye server-funktion)
  if ((S.scanModes || []).includes('multi')){
    const r = await aiCall(canvas, {mode:'multi'}, 2000);
    if (r.cards) cards = r.cards.filter(c => c && c.name).map(c => ({ai:c, crop:cropBox(canvas, c.box)}));
    else if (r.err === 'month_limit'){ S.multi = {phase:'done', items:[], msg:'Månedens AI-scanninger er brugt op.'}; render(); return; }
  }
  // 2) ellers deles billedet op i et gitter, og hvert felt scannes for sig
  if (!cards){
    const [cols, rows] = S.multiGrid === 4 ? [2, 2] : S.multiGrid === 2 ? [2, 1] : [3, 3];
    cards = [];
    const cells = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) cells.push(cropBox(canvas, [x / cols, y / rows, (x + 1) / cols, (y + 1) / rows]));
    for (let i = 0; i < cells.length; i++){
      S.multi.msg = 'Kort ' + (i + 1) + ' af ' + cells.length + ' …'; render();
      const r = await aiScan(cells[i]);
      if (r.err === 'month_limit' || r.err === 'quota'){ S.multi.msg = 'AI-scanningerne er brugt op for nu.'; break; }
      if (r.card && (+r.card.confidence || 0) >= 0.25) cards.push({ai:r.card, crop:cells[i]});
    }
  }
  const items = [];
  for (let i = 0; i < cards.length; i++){
    S.multi.msg = 'Finder kort ' + (i + 1) + ' af ' + cards.length + ': ' + cards[i].ai.name + ' …'; render();
    try {
      let cands = await aiCandidates(cards[i].ai, lang, cards[i].crop);
      if (cands.length > 1 && !cands[0].sure && cards[i].crop) cands = await visualRank(cards[i].crop, cands);
      if (cands.length) items.push({c:cands[0], alt:cands.slice(1, 6), on:true, ai:cards[i].ai});
      else items.push({c:null, on:false, ai:cards[i].ai});
    } catch(e){ items.push({c:null, on:false, ai:cards[i].ai}); }
  }
  S.multi = {phase:'done', img:S.multi.img, items, lang, msg: items.length ? '' : 'Appen fandt ingen kort på billedet. Prøv med bedre lys og kortene ved siden af hinanden.'};
  if (S.view && S.view.type === 'multi') render();
}
function cropBox(src, box){
  if (!box || box.length !== 4) return src;
  let [x0, y0, x1, y1] = box.map(Number); if ([x0, y0, x1, y1].some(v => !(v >= 0 && v <= 1)) || x1 <= x0 || y1 <= y0) return src;
  const pad = 0.01; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(1, x1 + pad); y1 = Math.min(1, y1 + pad);
  const c = document.createElement('canvas'); c.width = Math.round(src.width * (x1 - x0)); c.height = Math.round(src.height * (y1 - y0));
  c.getContext('2d').drawImage(src, src.width * x0, src.height * y0, c.width, c.height, 0, 0, c.width, c.height); return c;
}
// fælles kald til AI-funktionen med en særlig opgave (flere kort eller grading)
async function aiCall(canvas, extra, size){
  if (!sb || !user) return {err:'login'};
  const k = Math.min(1, (size || 1600) / Math.max(canvas.width, canvas.height)), c = document.createElement('canvas');
  c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  try {
    const res = await Promise.race([sb.functions.invoke('scan', {body:{image:c.toDataURL('image/jpeg', 0.85), ...extra}}), new Promise(r => setTimeout(() => r({data:{error:'timeout'}}), 40000))]);
    const d = res && res.data; if (!d) return {err:'net'};
    if (d.used != null) S.scanUsage = {used:d.used, limit:d.limit};
    if (d.error) return {err:String(d.error)};
    return d;
  } catch(e){ return {err:'net'}; }
}
function vMulti(){
  const m = S.multi || {phase:'done', items:[]};
  if (m.phase === 'busy') return `<div class="col">${back('Scan')}<h1>Scan flere kort</h1>${m.img ? `<img src="${m.img}" alt="" style="width:100%;border-radius:12px;max-height:280px;object-fit:contain;background:#000">` : ''}${spinner(m.msg || 'Arbejder …')}<span class="tiny mut">Det tager lidt tid, når der er mange kort.</span></div>`;
  const on = m.items.filter(x => x.on && x.c);
  return `<div class="col">${back('Scan')}<h1>Fundne kort</h1>
  ${m.msg ? `<div class="note">${esc(m.msg)}</div>` : ''}
  ${m.items.map((x, i) => x.c ? `<div class="li" style="align-items:center">${`<button class="mcheck" data-act="mToggle" data-v="${i}" aria-pressed="${x.on}" aria-label="Medtag ${esc(x.c.name)}">${x.on ? '✓' : ''}</button>`}${artEl(x.c.image, x.c.name)}<div class="grow"><div class="b">${esc(x.c.name)}</div><div class="tiny mut">${esc(x.c.setName || '')} · ${esc(x.c.localId || '')}</div>${x.alt && x.alt.length ? `<select class="i" data-mi="${i}" style="margin-top:4px;min-height:36px;font-size:13px" aria-label="Vælg et andet kort"><option value="">Forkert kort? Vælg et andet</option>${x.alt.map(a => `<option value="${esc(a.id)}">${esc(a.name)} · ${esc(a.setName || '')} ${esc(a.localId || '')}</option>`).join('')}</select>` : ''}</div><button class="btn text small" data-act="openCard" data-v="${esc(x.c.id)}" data-l="${esc(m.lang || 'en')}">Se</button></div>`
    : `<div class="li"><div class="grow"><div class="b">${esc(x.ai.name || 'Ukendt kort')}</div><div class="tiny mut">Kunne ikke finde kortet i databasen – søg efter det manuelt.</div></div></div>`).join('')}
  ${on.length ? `<label class="f">Læg kortene i<select class="i" id="mColl">${Object.entries(collMap()).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('')}</select></label><button class="btn full" data-act="mAdd">Læg ${on.length} kort i samlingen</button>` : ''}
  <button class="btn ghost full" data-act="multiScan">Tag et nyt billede</button></div>`;
}
async function multiAdd(){
  const m = S.multi; if (!m) return;
  const coll = ($('#mColl') && $('#mColl').value) || 'binder', lang = m.lang || 'en', added = [];
  for (const x of m.items.filter(y => y.on && y.c)){
    const c = await getCard(x.c.id, lang).catch(() => null) || x.c;
    const e = newEntry({cardId:c.id, api:lang, name:c.name, setId:c.set ? c.set.id : setOf(c.id), setName:c.set ? c.set.name : x.c.setName, localId:c.localId, official:c.set && c.set.cardCount && c.set.cardCount.official, image:c.image, rarity:c.rarity, game:curGame().id}, coll);
    if (c.pricing || c._ptcg) applyPrice(e, c);
    S.data.entries.push(e); added.push(e);
  }
  save(); S.multi = null; S.coll = 'all'; S.tab = 'samling'; S.view = null; render(); window.scrollTo(0, 0);
  toast(added.length + ' kort er lagt i ' + collName(coll) + '.');
}

/* --- grading-rådgiver: kan det betale sig at sende kortet til gradering? --- */
const GRADE_PARTS = [['centering','Centrering','Er rammen lige bred hele vejen rundt?'],['corners','Hjørner','Er hjørnerne skarpe uden hvide prikker?'],['edges','Kanter','Er kanterne fri for hvide mærker og hak?'],['surface','Overflade','Ingen ridser, buler eller fingeraftryk?']];
const GRADE_LEVELS = [[10,'Perfekt'],[9,'Næsten perfekt'],[8,'Lidt slid'],[6,'Tydeligt slid'],[4,'Skadet']];
function gradeEstimate(sc){ const v = GRADE_PARTS.map(p => +sc[p[0]] || 0); if (v.some(x => !x)) return 0; const mn = Math.min(...v), avg = v.reduce((a, b) => a + b, 0) / v.length; return Math.max(1, Math.min(10, Math.round(mn * 0.6 + avg * 0.4))); }
// sandsynlighed for PSA 10 / 9 / 8 / lavere ud fra vurderingen
function gradeOdds(est){ return est >= 10 ? [0.45, 0.4, 0.12, 0.03] : est === 9 ? [0.12, 0.5, 0.3, 0.08] : est === 8 ? [0.02, 0.2, 0.55, 0.23] : est === 7 ? [0, 0.05, 0.3, 0.65] : [0, 0, 0.05, 0.95]; }
function openGrade(cardId, lang, eid){
  S.grade = {cardId, lang:lang || 'en', eid:eid || null, sc:{}, fee:'', ship:'', ai:null, busy:false};
  const c = cached(cardId, lang); if (c){ const t = tcgId(c); if (t) fetchGraded([t], 1).then(() => render()); }
  go({type:'grade', from:S.view});
}
function vGrade(){
  const g = S.grade; if (!g) return '';
  const c = cached(g.cardId, g.lang), e = g.eid ? entry(g.eid) : null;
  const name = (e && e.name) || (c && c.name) || 'Kortet';
  const tid = (e && e.tcg) || (c && tcgId(c));
  const raw = e && unitValue(e) && !e.grade ? unitValue(e) : c ? ((p => p.cm != null ? p.cm * EUR_DKK : p.tcg != null ? p.tcg * USD_DKK : 0)(prices(c))) : 0;
  const p10 = gDkk(tid, 'psa10'), p9 = gDkk(tid, 'psa9'), p8 = gDkk(tid, 'psa8');
  const est = gradeEstimate(g.sc), odds = gradeOdds(est);
  const fee = g.fee !== '' ? fromCur(+g.fee) : Math.round(25 * USD_DKK), ship = g.ship !== '' ? fromCur(+g.ship) : 150;
  const ev = est ? odds[0] * p10 + odds[1] * p9 + odds[2] * (p8 || raw) + odds[3] * raw : 0;
  const gain = ev - raw - fee - ship;
  const haveP = p10 > 0 && p9 > 0;
  const verdict = !est ? '' : !haveP ? `<div class="note">Der er ingen gradede priser for kortet, så appen kan ikke regne ud, om det kan betale sig. Se solgte gradede kort på eBay.</div>`
    : gain > Math.max(100, raw * 0.2) ? `<div class="verdict up"><b>Det kan betale sig ✓</b><span class="small"><span>Forventet gevinst efter gebyrer:</span> <b>${kr(gain)}</b></span></div>`
    : gain > 0 ? `<div class="verdict mid"><b>Måske</b><span class="small"><span>Lille forventet gevinst:</span> <b>${kr(gain)}</b></span><span class="small">Det afhænger af, om kortet får en høj karakter.</span></div>`
    : `<div class="verdict down"><b>Det kan nok ikke betale sig</b><span class="small"><span>Forventet tab i forhold til at beholde kortet ugradet:</span> <b>${kr(-gain)}</b></span></div>`;
  const aiOk = (S.scanModes || []).includes('grade');
  return `<div class="col">${back()}<h1>Grading-rådgiver</h1><p class="small mut" style="margin:0"><b>${esc(name)}</b><br>Vurdér kortets stand, så regner appen ud, om det kan betale sig at sende det til PSA.</p>
  <div class="box col"><h3>1. Kortets stand</h3>
  ${aiOk ? `<button class="btn ghost" data-act="gradeAi" ${g.busy ? 'disabled' : ''}>${g.busy ? 'AI kigger på kortet …' : '📷 Lad AI vurdere et billede af forsiden'}</button>${g.ai ? `<div class="note"><b>AI's vurdering: PSA ${esc(g.ai.estimate)}</b><br>${esc(g.ai.notes || '')}<br><span>Ret selv nedenfor, hvis noget ser forkert ud.</span></div>` : ''}` : ''}
  ${GRADE_PARTS.map(([k, l, h]) => `<div class="col" style="gap:6px"><span class="small b">${l} <span class="tiny mut" style="font-weight:400">${h}</span></span><div class="pills">${GRADE_LEVELS.map(([v, t]) => `<button class="pill" data-act="gsc" data-k="${k}" data-v="${v}" aria-pressed="${+g.sc[k] === v}">${t}</button>`).join('')}</div></div>`).join('')}
  ${est ? `<div class="row between"><span>Forventet karakter</span><b class="big" style="font-size:28px">PSA ${est}</b></div>` : '<span class="tiny mut">Vælg en vurdering for alle fire dele.</span>'}</div>
  <div class="box col"><h3>2. Priser</h3>
  <div class="price"><span>Ugradet (nu)</span><b>${raw ? kr(raw) : '–'}</b></div>
  <div class="price"><span>PSA 10</span><b>${p10 ? kr(p10) : '–'}</b></div>
  <div class="price"><span>PSA 9</span><b>${p9 ? kr(p9) : '–'}</b></div>
  <div class="price"><span>PSA 8</span><b>${p8 ? kr(p8) : '–'}</b></div>
  <div class="grid2"><label class="f">Gradering pr. kort (${curSym()})<input class="i" type="number" min="0" step="any" inputmode="decimal" data-g="fee" value="${esc(g.fee)}" placeholder="${esc(curIn(Math.round(25 * USD_DKK)))}"></label><label class="f">Porto og forsikring (${curSym()})<input class="i" type="number" min="0" step="any" inputmode="decimal" data-g="ship" value="${esc(g.ship)}" placeholder="${esc(curIn(150))}"></label></div>
  <span class="tiny mut">Gradering koster typisk ${usd(25)} pr. kort hos PSA (billigste niveau). Ret tallene, hvis du betaler noget andet.</span></div>
  ${est ? `<div class="box col"><h3>3. Resultat</h3>
  <div class="tiny mut">Chance for PSA 10: ${Math.round(odds[0] * 100)} % · PSA 9: ${Math.round(odds[1] * 100)} % · PSA 8: ${Math.round(odds[2] * 100)} % · lavere: ${Math.round(odds[3] * 100)} %</div>
  ${haveP ? `<div class="price"><span>Forventet værdi gradet</span><b>${kr(ev)}</b></div><div class="price"><span>Minus ugradet værdi og gebyrer</span><b>−${kr(raw + fee + ship)}</b></div>` : ''}
  ${verdict}<span class="tiny mut">Et skøn – ikke en garanti. PSA vurderer selv kortet.</span></div>` : ''}</div>`;
}
async function gradeAi(file){
  const g = S.grade; if (!g || !file) return;
  g.busy = true; render();
  const url = URL.createObjectURL(file), im = new Image();
  im.onload = async () => {
    const k = Math.min(1, 2000 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    const r = await aiCall(c, {mode:'grade', lang:UI}, 2000);
    g.busy = false;
    const gr = r.grade;
    if (gr){ const snap = v => { v = +v || 0; return v >= 9.5 ? 10 : v >= 8.5 ? 9 : v >= 7.5 ? 8 : v >= 5 ? 6 : v > 0 ? 4 : 0; };
      GRADE_PARTS.forEach(([k2]) => { const v = snap(gr[k2]); if (v) g.sc[k2] = v; }); g.ai = {estimate:gr.estimate || '', notes:gr.notes || ''}; }
    else toast(r.err === 'month_limit' ? 'Månedens AI-scanninger er brugt op.' : 'AI kunne ikke vurdere billedet. Vurdér selv kortet.');
    if (S.view && S.view.type === 'grade') render();
  };
  im.onerror = () => { g.busy = false; render(); toast('Billedet kunne ikke åbnes.'); };
  im.src = url;
}

/* --- byttehandel med venner (bruger kvitterings-systemet, så begge parter bekræfter) --- */
function startTrade(fid){
  S.trade = {fid, give:[], get:[], q:'', fq:'', msg:''};
  if (!S.fcolls[fid]) loadFriendColls(true).then(() => render());
  go({type:'trade', from:S.view});
}
function vTrade(){
  const t = S.trade; if (!t) return '';
  const theirs = ((S.fcolls[t.fid] && S.fcolls[t.fid].entries) || (S.friendView && S.friendView.id === t.fid ? S.friendView.entries : [])).filter(e => e.coll !== 'wish');
  const mine = S.data.entries.filter(e => e.coll !== 'wish');
  const flt = (list, q) => { q = (q || '').trim().toLowerCase(); return (q ? list.filter(e => [e.name, e.setName, e.localId].join(' ').toLowerCase().includes(q)) : list).slice().sort((a, b) => value(b) - value(a)).slice(0, 60); };
  const gv = t.give.reduce((a, id) => { const e = entry(id); return a + (e ? unitValue(e) : 0); }, 0);
  const tv = t.get.reduce((a, id) => { const e = theirs.find(x => x.id === id); return a + (e ? unitValue(e) : 0); }, 0);
  const wantSet = new Set(S.data.entries.filter(e => e.coll === 'wish').map(ckey));
  const pick = (e, side, on) => `<button class="tile${on ? ' picked' : ''}" data-act="tPick" data-k="${side}" data-v="${esc(e.id)}" aria-pressed="${on}">${artEl(e.image, e.name, e.qty)}<span class="name">${esc(e.name)}</span><span class="tiny mut">${esc(e.setName || '')} · ${esc(e.localId)}${side === 'get' && wantSet.has(ckey(e)) ? ' · ⭐' : ''}</span><b class="small">${unitValue(e) ? kr(unitValue(e)) : '–'}</b></button>`;
  const ok = t.give.length + t.get.length > 0 && t.give.length && t.get.length;
  return `<div class="col">${back()}<h1>Byt med ${esc(pname(t.fid))}</h1><p class="small mut" style="margin:0">Vælg de kort, du giver, og dem, du gerne vil have. ${esc(pname(t.fid))} skal acceptere i sin app, før byttet gennemføres.</p>
  <div class="kpis"><div class="kpi"><span class="tiny mut">Du giver</span><b>${kr(gv)}</b></div><div class="kpi"><span class="tiny mut">Du får</span><b>${kr(tv)}</b></div><div class="kpi"><span class="tiny mut">Forskel</span><b class="${tv - gv >= 0 ? 'up' : 'down'}">${sgn(tv - gv)}</b></div></div>
  <div class="box col"><h3>Du giver (${t.give.length})</h3><input class="i" type="search" data-t="q" value="${esc(t.q)}" placeholder="Søg i din samling" aria-label="Søg i din samling">
  <div class="cards">${flt(mine, t.q).map(e => pick(e, 'give', t.give.includes(e.id))).join('') || '<span class="small mut">Ingen kort.</span>'}</div></div>
  <div class="box col"><h3>Du får (${t.get.length})</h3>${!theirs.length ? (S.fcolls[t.fid] ? `<p class="small mut" style="margin:0">${esc(pname(t.fid))} deler ikke sin samling, eller den er tom.</p>` : spinner('Henter samlingen …')) : `<input class="i" type="search" data-t="fq" value="${esc(t.fq)}" placeholder="Søg i ${esc(gen(pname(t.fid)))} samling" aria-label="Søg i vennens samling">
  <div class="cards">${flt(theirs, t.fq).map(e => pick(e, 'get', t.get.includes(e.id))).join('')}</div>`}</div>
  <label class="f">Besked (valgfri)<input class="i" data-t="msg" value="${esc(t.msg)}" maxlength="140" placeholder="F.eks. Mødes vi i skolen i morgen?"></label>
  <button class="btn full" data-act="tSend" ${ok ? '' : 'disabled'}>Send bytteforslag</button>
  ${ok ? '' : '<span class="tiny mut" style="text-align:center">Vælg mindst ét kort på hver side.</span>'}</div>`;
}
async function tradeSend(){
  const t = S.trade; if (!t || !t.give.length || !t.get.length) return;
  const theirs = (S.fcolls[t.fid] && S.fcolls[t.fid].entries) || (S.friendView ? S.friendView.entries : []);
  const give = t.give.map(id => entry(id)).filter(Boolean).map(e => cardData(e, {eid:e.id, qty:1, val:Math.round(unitValue(e))}));
  const get = t.get.map(id => theirs.find(x => x.id === id)).filter(Boolean).map(e => cardData(e, {eid:e.id, qty:1, val:Math.round(unitValue(e))}));
  const d = new Date();
  const data = {kind:'trade', no:'KB-' + d.toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 5).toUpperCase(), date:d.toLocaleDateString(loc()), give, get, msg:t.msg.trim().slice(0, 140),
    name:give.length + ' kort ⇄ ' + get.length + ' kort', qty:1, total:0};
  const row = {id:uid(), seller:user.id, buyer:t.fid, data, status:'pending'};
  const btn = $('[data-act="tSend"]'); if (btn){ btn.disabled = true; btn.textContent = 'Sender …'; }
  const {error} = await sb.from('receipts').insert(row);
  if (error){ toast('Kunne ikke sende bytteforslaget. Tjek forbindelsen og prøv igen.'); render(); return; }
  S.receipts.unshift({...row, created_at:new Date().toISOString()}); S.trade = null;
  toast('Bytteforslaget er sendt til ' + pname(row.buyer) + '.'); go({type:'receipt', kind:'app', id:row.id});
}
const gen = n => /[sxz]$/i.test(n) ? n + "'" : n + 's'; // Mads' / Peters
const isTrade = r => !!(r && r.data && r.data.kind === 'trade');
function tradePaper(row){
  const d = row.data || {}, me = row.seller === user.id;
  const side = (list, title) => `<div class="col" style="gap:4px"><h3>${title}</h3>${(list || []).map(c => `<div class="li" style="padding:6px 0;background:transparent">${artEl(c.image, c.name)}<div class="grow"><div class="b">${esc(c.name)}</div><div class="tiny mut">${esc(c.setName || '')} · ${esc(c.localId || '')}</div></div><b class="nw small">${c.val ? kr(c.val) : ''}</b></div>`).join('')}</div>`;
  return `<div class="box col">${side(me ? d.give : d.get, 'Du giver')}${side(me ? d.get : d.give, 'Du får')}
  ${d.msg ? `<div class="note"><span class="tiny mut">${esc(pname(row.seller))}:</span><br>${esc(d.msg)}</div>` : ''}
  <span class="tiny mut"><span>Bytte nr.</span> ${esc(d.no)} · ${esc(d.date)}</span></div>`;
}
async function answerTrade(ok){
  const row = S.receipts.find(x => x.id === S.view.id); if (!row || !isTrade(row)) return;
  if (ok){ // tjek at man stadig har kortene
    const miss = (row.data.get || []).filter(c => !entry(c.eid) && !S.data.entries.some(x => x.cardId === c.cardId && x.coll !== 'wish'));
    if (miss.length){ toast('Du har ikke længere ' + miss[0].name + '. Afvis byttet, eller tilføj kortet først.'); return; }
  }
  const {error} = await sb.from('receipts').update({status: ok ? 'confirmed' : 'rejected'}).eq('id', row.id);
  if (error){ toast('Kunne ikke gemme dit svar. Måske har du allerede svaret – genindlæs appen.'); return; }
  row.status = ok ? 'confirmed' : 'rejected';
  if (ok){
    (row.data.get || []).forEach(c => takeOne(c.eid, c));
    const added = (row.data.give || []).map(c => newEntry(c, 'binder', 'Byttet med ' + pname(row.seller) + ' (' + row.data.no + ')'));
    S.data.entries.push(...added); meta().trades.push(row.id); save();
    toast('Byttet er gennemført. De nye kort ligger i din Binder.'); priceUp(added);
  } else toast('Du har afvist byttet.');
  render();
}
// når en ven har accepteret ens bytteforslag, gennemføres det også hos en selv
function applyTrades(){
  if (!user) return;
  const done = new Set((S.data.meta && S.data.meta.trades) || []);
  const rows = S.receipts.filter(r => isTrade(r) && r.seller === user.id && r.status === 'confirmed' && !done.has(r.id));
  if (!rows.length) return;
  const added = [];
  rows.forEach(r => {
    (r.data.give || []).forEach(c => takeOne(c.eid, c));
    (r.data.get || []).forEach(c => added.push(newEntry(c, 'binder', 'Byttet med ' + pname(r.buyer) + ' (' + r.data.no + ')')));
    meta().trades.push(r.id);
    S.notes.push({id:uid(), t:Date.now(), kind:'trade', text:pname(r.buyer) + ' har accepteret dit bytte. De nye kort ligger i din Binder.', read:false});
  });
  S.data.entries.push(...added); save(); toast(rows.length === 1 ? 'Et bytte er gennemført.' : rows.length + ' byttehandler er gennemført.'); priceUp(added);
}

/* --- overfør samling fra andre apps (CSV, regneark eller en liste) --- */
// guider til at eksportere fra andre apps, på tre sprog (menuerne kan ændre sig, når apps opdateres)
const L3 = a => Array.isArray(a) ? a[{da:0, en:1, ja:2}[UI] || 0] || a[0] : a;
const IMP_GUIDES = [
  {id:'collectr', name:'Collectr', note:['Eksport kræver Collectr PRO.', 'Export requires Collectr PRO.', 'エクスポートにはCollectr PROが必要です。'], steps:[
    ['Åbn <b>Portfolio</b> i Collectr.', 'Open <b>Portfolio</b> in Collectr.', 'Collectrで<b>Portfolio</b>を開きます。'],
    ['Tryk på de <b>tre prikker</b> øverst til højre, og vælg <b>Export</b>.', 'Tap the <b>three dots</b> at the top right and choose <b>Export</b>.', '右上の<b>︙（3つの点）</b>をタップし、<b>Export</b>を選びます。'],
    ['Skriv din e-mail. Collectr sender filen til dig.', 'Enter your email. Collectr sends you the file.', 'メールアドレスを入力すると、Collectrからファイルが届きます。']]},
  {id:'tcgplayer', name:'TCGplayer', steps:[
    ['Gå til <b>indstillingerne</b> i TCGplayer-appen.', 'Go to the <b>settings</b> in the TCGplayer app.', 'TCGplayerアプリの<b>設定</b>を開きます。'],
    ['Sæt eksport-formatet (<b>Email Export</b> eller <b>Default share format</b>) til <b>CSV</b>, og slå <b>Export Email as Attachment</b> til.', 'Set the export format (<b>Email Export</b> or <b>Default share format</b>) to <b>CSV</b>, and turn on <b>Export Email as Attachment</b>.', 'エクスポート形式（<b>Email Export</b>または<b>Default share format</b>）を<b>CSV</b>にし、<b>Export Email as Attachment</b>をオンにします。'],
    ['Åbn <b>CSV Output Settings</b>, og slå kolonnerne for navn, sæt, nummer, antal og stand til.', 'Open <b>CSV Output Settings</b> and turn on the columns for name, set, number, quantity and condition.', '<b>CSV Output Settings</b>で、名前・セット・番号・枚数・状態の列をオンにします。'],
    ['Gå til fanen <b>Collection</b>, åbn listen, og tryk på de <b>tre prikker</b> øverst til højre.', 'Go to the <b>Collection</b> tab, open the list and tap the <b>three dots</b> at the top right.', '<b>Collection</b>タブでリストを開き、右上の<b>︙</b>をタップします。'],
    ['Vælg eksport, og send listen til dig selv på mail.', 'Choose export and email the list to yourself.', 'エクスポートを選び、自分宛てにメールで送ります。']]},
  {id:'dragon', name:'Dragon Shield', steps:[
    ['Åbn den mappe (folder) med kort, du vil overføre.', 'Open the folder with the cards you want to transfer.', '移行したいカードのフォルダを開きます。'],
    ['Find <b>Export</b> i mappens menu.', 'Find <b>Export</b> in the folder menu.', 'フォルダのメニューから<b>Export</b>を選びます。'],
    ['Vælg <b>CSV</b>, og gem eller send filen til dig selv.', 'Choose <b>CSV</b> and save or send the file to yourself.', '<b>CSV</b>を選び、ファイルを保存するか自分宛てに送ります。'],
    ['Har du flere mapper, gentager du det for hver mappe.', 'If you have several folders, repeat this for each one.', 'フォルダが複数ある場合は、それぞれ繰り返します。']]},
  {id:'manabox', name:'ManaBox', steps:[
    ['Gå til fanen <b>Collection</b>.', 'Go to the <b>Collection</b> tab.', '<b>Collection</b>タブを開きます。'],
    ['Tryk på menuen øverst til højre, og vælg <b>Export</b>.', 'Tap the menu at the top right and choose <b>Export</b>.', '右上のメニューから<b>Export</b>を選びます。'],
    ['Vælg <b>CSV</b>, og gem filen.', 'Choose <b>CSV</b> and save the file.', '<b>CSV</b>を選んで保存します。']]},
  {id:'eyevo', name:'Eyevo', steps:[
    ['Åbn den samling, du vil overføre.', 'Open the collection you want to transfer.', '移行したいコレクションを開きます。'],
    ['Vælg <b>Export Collection</b>.', 'Choose <b>Export Collection</b>.', '<b>Export Collection</b>を選びます。'],
    ['Vælg <b>CSV</b>, og gem filen.', 'Choose <b>CSV</b> and save the file.', '<b>CSV</b>を選んで保存します。']]},
  {id:'sheet', name:['Regneark', 'Spreadsheet', 'スプレッドシート'], steps:[
    ['Sørg for, at regnearket har en kolonne med <b>kortnavn</b> og helst også <b>nummer</b> (f.eks. 223/197), <b>sæt</b> og <b>antal</b>. Første række skal være overskrifter.', 'Make sure the sheet has a <b>card name</b> column and preferably <b>number</b> (e.g. 223/197), <b>set</b> and <b>quantity</b>. The first row must be headings.', '<b>カード名</b>の列と、できれば<b>番号</b>（例：223/197）・<b>セット</b>・<b>枚数</b>の列を用意し、1行目を見出しにします。'],
    ['<b>Excel:</b> Filer → Gem som → vælg <b>CSV</b>.', '<b>Excel:</b> File → Save As → choose <b>CSV</b>.', '<b>Excel：</b>ファイル → 名前を付けて保存 → <b>CSV</b>。'],
    ['<b>Google Sheets:</b> Filer → Download → <b>CSV</b>.', '<b>Google Sheets:</b> File → Download → <b>CSV</b>.', '<b>Googleスプレッドシート：</b>ファイル → ダウンロード → <b>CSV</b>。'],
    ['<b>Numbers:</b> Del → Eksportér → <b>CSV</b>.', '<b>Numbers:</b> Share → Export → <b>CSV</b>.', '<b>Numbers：</b>共有 → 書き出す → <b>CSV</b>。']]},
  {id:'other', name:['Anden app', 'Other app', 'その他のアプリ'], steps:[
    ['Kig efter <b>Export</b>, <b>Eksportér</b>, <b>Del samling</b> eller <b>Download CSV</b> – ofte i indstillingerne eller i samlingens menu (tre prikker).', 'Look for <b>Export</b>, <b>Share collection</b> or <b>Download CSV</b> – often in the settings or the collection menu (three dots).', '<b>Export</b>、<b>コレクションを共有</b>、<b>CSVをダウンロード</b>などを探してください（設定やコレクションのメニュー「︙」にあることが多いです）。'],
    ['Vælg <b>CSV</b>, hvis du kan vælge format. En tekstliste virker også.', 'Choose <b>CSV</b> if you can pick a format. A text list works too.', '形式を選べる場合は<b>CSV</b>を選びます。テキストのリストでも大丈夫です。'],
    ['Kan appen slet ikke eksportere, kan du skrive til appens support og spørge, eller bruge "Indsæt en liste" nederst.', 'If the app can\'t export at all, ask the app\'s support, or use "Paste a list" at the bottom.', 'エクスポートできない場合は、そのアプリのサポートに問い合わせるか、下の「リストを貼り付け」を使ってください。']]},
];
const IMP_FILE = [
  ['Får du filen på mail: åbn mailen på telefonen, tryk på den vedhæftede fil, tryk på Del-knappen og vælg <b>Gem i Filer</b>.', 'If you get the file by email: open the email on your phone, tap the attachment, tap the Share button and choose <b>Save to Files</b>.', 'メールで届いた場合：スマホでメールを開き、添付ファイルをタップして共有ボタンから<b>"ファイル"に保存</b>を選びます。'],
  ['Ligger filen allerede på telefonen (i Filer eller Overførsler), er du klar.', 'If the file is already on your phone (in Files or Downloads), you\'re ready.', 'すでにスマホ（ファイルやダウンロード）にあれば準備完了です。']];
const IMP_APP = [
  ['Appen finder selv ud af, hvilke kolonner der er navn, sæt, nummer, antal, stand og købspris. <b>Du tjekker</b>, at det ser rigtigt ud, og trykker "Find kortene".', 'The app works out which columns are name, set, number, quantity, condition and purchase price. <b>You check</b> it looks right and tap "Find the cards".', 'アプリが名前・セット・番号・枚数・状態・購入価格の列を自動で判断します。<b>あなたは</b>内容を確認して「カードを探す」をタップします。'],
  ['Appen leder kortene op i kortdatabasen og deler dem i <b>Fundet</b>, <b>Usikre</b> og <b>Ikke fundet</b>.', 'The app looks the cards up in the card database and sorts them into <b>Found</b>, <b>Unsure</b> and <b>Not found</b>.', 'アプリがデータベースでカードを探し、<b>見つかった</b>・<b>不確か</b>・<b>見つからない</b>に分けます。'],
  ['<b>Du kigger</b> listen med usikre kort igennem og fjerner fluebenet ved de forkerte.', '<b>You go</b> through the unsure cards and untick the wrong ones.', '<b>あなたは</b>不確かなカードを確認し、間違っているもののチェックを外します。'],
  ['<b>Du vælger</b> samling og trykker "Overfør". Priserne hentes bagefter af sig selv – lad appen være åben i et par minutter.', '<b>You pick</b> a collection and tap "Transfer". Prices load by themselves afterwards – keep the app open for a few minutes.', '<b>あなたは</b>コレクションを選んで「移行」をタップします。価格は後から自動で取得されるので、数分間アプリを開いたままにしてください。'],
  ['Kort under "Ikke fundet" søger du selv frem bagefter.', 'You search for the cards under "Not found" yourself afterwards.', '「見つからない」のカードは、後でご自身で検索してください。']];

const IMP_FIELDS = [
  ['name', 'Kortnavn', ['name','card name','cardname','product name','productname','card','navn','kortnavn','product','title','pokemon']],
  ['set', 'Sæt', ['set','set name','setname','expansion','expansion name','edition name','group','series name','sæt','serie','set_name']],
  ['number', 'Nummer', ['number','card number','cardnumber','no','no.','#','collector number','collector_number','card no','card #','nummer','nr','number in set','num']],
  ['qty', 'Antal', ['quantity','qty','count','amount','antal','total quantity','owned','copies','have','add to quantity']],
  ['cond', 'Stand', ['condition','cond','stand','card condition']],
  ['variant', 'Variant', ['printing','variant','finish','foil','holo','edition','print','version','type']],
  ['buy', 'Købspris pr. stk.', ['purchase price','price paid','paid','cost','average cost paid','avg cost','buy price','købspris','purchase','cost basis','acquired price']],
  ['grade', 'Gradering', ['grade','graded','grading','psa','grade value','grading company']],
  ['lang', 'Sprog', ['language','lang','sprog']],
];
function parseCsv(text){
  text = String(text || '').replace(/^﻿/, '');
  const first = text.split(/\r?\n/).find(l => l.trim()) || '';
  const delim = [',', ';', '\t', '|'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0];
  const d = delim[1] > 1 ? delim[0] : null;
  if (!d) return {rows:text.split(/\r?\n/).map(l => [l.trim()]).filter(r => r[0]), delim:null};
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++){
    const ch = text[i];
    if (q){ if (ch === '"'){ if (text[i + 1] === '"'){ cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"' && !cell) q = true;
    else if (ch === d){ row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r'){ if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some(x => x)) rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell.trim()); if (row.some(x => x)) rows.push(row);
  return {rows, delim:d};
}
const normH = h => String(h || '').toLowerCase().replace(/[_\-]+/g, ' ').replace(/[^a-z0-9æøå #.]/g, '').trim();
function autoMap(header){
  const map = {}, used = new Set(), H = header.map(normH);
  IMP_FIELDS.forEach(([k, , syn]) => { let i = H.findIndex((h, j) => !used.has(j) && syn.includes(h)); if (i < 0) i = H.findIndex((h, j) => !used.has(j) && syn.some(s => s.length > 3 && h.includes(s))); if (i >= 0){ map[k] = i; used.add(i); } });
  return map;
}
// en linje fra en tekstliste: "4x Charizard ex 223/197 Obsidian Flames"
function parseLine(l){
  let s = l.replace(/\s+/g, ' ').trim(), qty = 1;
  const mq = s.match(/^(\d{1,3})\s*[x×]?\s+(.+)$/i) || s.match(/^(.+?)\s+[x×]\s*(\d{1,3})$/i);
  if (mq){ if (/^\d/.test(mq[1])){ qty = +mq[1]; s = mq[2]; } else { qty = +mq[2]; s = mq[1]; } }
  const mn = s.match(/(?:#\s*)?\b([A-Z]{0,5}\d{1,4}[a-z]?)\s*\/\s*([A-Z]{0,4}\d{1,4})\b/) || s.match(/(?:#\s*)?\b((?:SWSH|SVP?|SM|XY|BW|DP|HGSS|TG|GG|SV)\d{1,4})\b/i);
  let number = '', name = s, set = '';
  if (mn){ number = mn[1]; const parts = s.split(mn[0]); name = parts[0].replace(/[-–·,#(]+\s*$/, '').trim(); set = (parts[1] || '').replace(/^[\s\-–·,)]+/, '').trim(); }
  return {name, number, set, qty};
}
const normSet = s => String(s || '').toLowerCase().replace(/pok[eé]mon( tcg)?/g, '').replace(/^\s*(sv|swsh|sm|xy|me)\s*\d*[a-z]?\s*[:\-–]\s*/, '').replace(/scarlet (&|and) violet|sword (&|and) shield|sun (&|and) moon|mega evolution/g, m => m).replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const normNum = n => String(n || '').split('/')[0].trim().toLowerCase().replace(/^#/, '').replace(/^0+(?=\d)/, '');
function impMatcher(idx){
  const sets = {}, byKey = new Map(), byNum = new Map(), bySet = new Map();
  idx.forEach(c => { const sid = setOf(c.id); const k = sid + '|' + c.loc; byKey.set(k, c); (bySet.get(sid) || bySet.set(sid, []).get(sid)).push(c); (byNum.get(c.loc) || byNum.set(c.loc, []).get(c.loc)).push(c); if (c.setName && !sets[sid]) sets[sid] = {id:sid, n:normSet(c.setName), raw:c.setName}; });
  const setList = Object.values(sets);
  const setCache = {};
  const findSets = name => {
    const n = normSet(name); if (!n) return [];
    if (setCache[n]) return setCache[n];
    let hit = setList.filter(s => s.n === n);
    if (!hit.length) hit = setList.filter(s => s.n.length > 3 && (n.endsWith(s.n) || s.n.endsWith(n)));
    if (!hit.length){ const w = n.split(' ').filter(x => x.length > 2); hit = setList.map(s => ({s, sc:w.filter(x => s.n.split(' ').includes(x)).length / Math.max(w.length, s.n.split(' ').length)})).filter(x => x.sc >= 0.5).sort((a, b) => b.sc - a.sc).map(x => x.s).slice(0, 3); }
    if (!hit.length){ const id = String(name).trim().toLowerCase(); if (sets[id]) hit = [sets[id]]; }
    return setCache[n] = hit;
  };
  const nameOk = (c, name) => { const a = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), b = c.nw.join(' '); if (!a) return true; return b === a || b.startsWith(a.split(' ')[0]) || a.startsWith(c.nw[0] || '§'); };
  return r => {
    const num = normNum(r.number), ss = findSets(r.set);
    if (num){
      for (const s of ss){ const c = byKey.get(s.id + '|' + num); if (c) return {c, sure:nameOk(c, r.name)}; }
      const cands = (byNum.get(num) || []).filter(c => nameOk(c, r.name));
      if (cands.length === 1) return {c:cands[0], sure:!r.set};
      if (cands.length > 1){ cands.sort((a, b) => b.ord - a.ord); return {c:cands[0], sure:false, alt:cands.slice(1, 6)}; }
    }
    if (r.name){
      const words = String(r.name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const pool = ss.flatMap(s => bySet.get(s.id) || []);
      const hit = pool.filter(c => c.nw.join(' ') === words);
      if (hit.length) return {c:hit[0], sure:hit.length === 1 && !num, alt:hit.slice(1, 6)};
    }
    return null;
  };
}
function impCond(s){ s = String(s || '').toLowerCase().trim(); if (!s) return 'Near Mint'; if (/grade|psa|bgs|cgc/.test(s)) return 'Gradet (PSA/BGS/CGC)'; if (/near|^nm/.test(s)) return 'Near Mint'; if (/gem|^m$|^mint/.test(s)) return 'Mint'; if (/light|^lp|excellent|^ex$|^sp/.test(s)) return 'Let brugt'; if (/moderate|^mp|good|^gd/.test(s)) return 'Brugt'; if (/heav|^hp|damage|dmg|poor|played|^pl/.test(s)) return 'Slidt'; return 'Near Mint'; }
function impVariant(s){ s = String(s || '').toLowerCase(); return /reverse/.test(s) ? 'reverse' : /1st|first/.test(s) ? 'firstEdition' : /holo|foil/.test(s) && !/non/.test(s) ? 'holo' : 'normal'; }
function impStart(text, fname){
  if (/^\s*\{/.test(text)){ try { const d = JSON.parse(text); if (Array.isArray(d.entries)){ const blob = new File([text], fname || 'backup.json'); importData(blob); return; } } catch(e){} }
  const {rows, delim} = parseCsv(text);
  if (!rows.length){ toast('Filen er tom.'); return; }
  let header = null, body = rows, map = {};
  if (delim){ const m = autoMap(rows[0]); if (m.name != null || m.number != null){ header = rows[0]; body = rows.slice(1); map = m; } }
  S.imp = {phase:'map', fname:fname || '', header, body, map, coll:'binder', dupe:'add'};
  go({type:'import'});
}
async function impMatch(){
  const I = S.imp; I.phase = 'busy'; I.msg = 'Henter kortdatabasen …'; render();
  let idx; try { idx = await loadIndex(); } catch(e){ I.phase = 'map'; toast('Kunne ikke hente kortdatabasen. Prøv igen.'); render(); return; }
  const match = impMatcher(idx), m = I.map, get = (r, k) => m[k] != null ? (r[m[k]] || '') : '';
  const sets = {}; (await getSets('en').catch(() => [])).forEach(s => sets[s.id] = s);
  const out = [];
  for (let i = 0; i < I.body.length; i++){
    const r = I.body[i];
    let row = I.header ? {name:get(r, 'name'), set:get(r, 'set'), number:get(r, 'number'), qty:parseInt(get(r, 'qty'), 10) || 1, cond:get(r, 'cond'), variant:get(r, 'variant'), buy:get(r, 'buy'), grade:get(r, 'grade'), lang:get(r, 'lang')} : {...parseLine(r.join(' ')), cond:'', variant:'', buy:'', grade:'', lang:''};
    if (!row.name && !row.number) continue;
    if (!row.number && /\d+\s*\/\s*\d+/.test(row.name)){ const p = parseLine(row.name); row = {...row, name:p.name, number:p.number}; }
    const hit = match(row);
    out.push({row, hit, on:!!hit, i});
    if (i % 200 === 0){ I.msg = 'Finder kort ' + (i + 1) + ' af ' + I.body.length + ' …'; render(); await new Promise(res => setTimeout(res, 0)); }
  }
  I.items = out; I.sets = sets; I.phase = 'review'; I.show = out.some(x => x.hit && !x.hit.sure) ? 'unsure' : out.some(x => !x.hit) ? 'none' : 'ok'; render();
}
function vImport(){
  const I = S.imp;
  if (!I){
    const g = IMP_GUIDES.find(x => x.id === S.impApp);
    const steps = list => `<ol class="steps notr">${list.map(t => `<li>${L3(t)}</li>`).join('')}</ol>`;
    return `<div class="col">${back()}<h1>Overfør kort fra en anden app</h1>
  <p class="small mut" style="margin:0">Har du scannet dine kort i en anden app, behøver du ikke scanne dem igen. Følg guiden – det tager et par minutter.</p>
  <div class="box col"><h3>Trin 1: Hvilken app kommer du fra?</h3>
  <div class="pills" role="group" aria-label="Vælg app">${IMP_GUIDES.map(x => `<button class="pill notr" data-act="impApp" data-v="${x.id}" aria-pressed="${S.impApp === x.id}">${esc(L3(x.name))}</button>`).join('')}</div></div>
  ${g ? `<div class="box col"><h3>Trin 2: Det gør du i den anden app</h3>${g.note ? `<div class="note notr">${L3(g.note)}</div>` : ''}${steps(g.steps)}</div>
  <div class="box col"><h3>Trin 3: Få filen over på telefonen</h3>${steps(IMP_FILE)}</div>
  <div class="box col"><h3>Trin 4: Hent filen ind her</h3><label class="btn full" for="impIn">Vælg fil</label><span class="tiny mut">Tryk "Gennemse" eller "Filer", og find filen. Den ender typisk på .csv eller .txt.</span></div>
  <div class="box col"><h3>Trin 5: Det klarer appen</h3>${steps(IMP_APP)}</div>` : ''}
  <details class="box"><summary class="b" style="cursor:pointer">Har du ingen fil? Indsæt en liste</summary><div class="col" style="margin-top:10px"><p class="small mut" style="margin:0">Skriv eller indsæt ét kort pr. linje: antal, navn, nummer og sæt.</p><textarea class="i" id="impText" rows="5" placeholder="2 Charizard ex 223/197 Obsidian Flames&#10;Umbreon VMAX 215/203 Evolving Skies"></textarea><button class="btn ghost" data-act="impPaste">Find kortene</button></div></details></div>`;
  }
  if (I.phase === 'busy') return `<div class="col">${back()}<h1>Overfør kort</h1>${spinner(I.msg || 'Arbejder …')}</div>`;
  if (I.phase === 'map'){
    const sample = I.body.slice(0, 3);
    return `<div class="col">${back()}<h1>Overfør kort</h1>
    <p class="small mut" style="margin:0">${esc(I.fname)} · ${I.body.length} linjer</p>
    ${I.header ? `<div class="box col"><h3>Hvilke kolonner er hvad?</h3><p class="small mut" style="margin:0">Appen har gættet. Ret det, hvis noget er forkert. Kortnavn og nummer er de vigtigste – sæt gør det mere præcist.</p>
      ${IMP_FIELDS.map(([k, l]) => `<label class="f">${l}<select class="i" data-im="${k}"><option value="">– ingen –</option>${I.header.map((h, i) => `<option value="${i}"${I.map[k] === i ? ' selected' : ''}>${esc(h)}${sample[0] && sample[0][i] ? ' (f.eks. ' + esc(String(sample[0][i]).slice(0, 24)) + ')' : ''}</option>`).join('')}</select></label>`).join('')}</div>`
    : `<div class="box col"><h3>Liste uden kolonner</h3><p class="small mut" style="margin:0">Appen læser hver linje som f.eks. "2 Charizard ex 223/197 Obsidian Flames": antal, navn, nummer og sæt.</p><div class="tiny mut">${sample.map(r => esc(r.join(' '))).join('<br>')}</div></div>`}
    <button class="btn full" data-act="impMatch" ${I.header && I.map.name == null && I.map.number == null ? 'disabled' : ''}>Find kortene</button></div>`;
  }
  const it = I.items || [], ok = it.filter(x => x.hit && x.hit.sure), unsure = it.filter(x => x.hit && !x.hit.sure), none = it.filter(x => !x.hit);
  const chosen = it.filter(x => x.on && x.hit), cnt = chosen.reduce((a, x) => a + (x.row.qty || 1), 0);
  const list = I.show === 'none' ? none : I.show === 'ok' ? ok : unsure;
  const rowHtml = x => { const c = x.hit && x.hit.c, s = c && I.sets[setOf(c.id)];
    return `<div class="li" style="align-items:center">${c ? `<button class="mcheck" data-act="impToggle" data-v="${x.i}" aria-pressed="${x.on}" aria-label="Medtag ${esc(c.name)}">${x.on ? '✓' : ''}</button>${artEl(c.image, c.name)}` : ''}<div class="grow"><div class="b">${esc(c ? c.name : x.row.name || '?')}${(x.row.qty || 1) > 1 ? ' ×' + x.row.qty : ''}</div><div class="tiny mut">${c ? esc((s && s.name) || c.setName || '') + ' · ' + esc(c.localId) : 'Ikke fundet'}</div><div class="tiny mut">Fra filen: ${esc([x.row.name, x.row.number, x.row.set].filter(Boolean).join(' · '))}</div></div></div>`; };
  return `<div class="col">${back()}<h1>Overfør kort</h1>
  <div class="kpis"><div class="kpi"><span class="tiny mut">Fundet</span><b class="up">${ok.length}</b></div><div class="kpi"><span class="tiny mut">Usikre</span><b>${unsure.length}</b></div><div class="kpi"><span class="tiny mut">Ikke fundet</span><b class="${none.length ? 'down' : ''}">${none.length}</b></div></div>
  <div class="pills"><button class="pill" data-act="impShow" data-v="unsure" aria-pressed="${I.show === 'unsure'}">Usikre ${unsure.length}</button><button class="pill" data-act="impShow" data-v="none" aria-pressed="${I.show === 'none'}">Ikke fundet ${none.length}</button><button class="pill" data-act="impShow" data-v="ok" aria-pressed="${I.show === 'ok'}">Fundet ${ok.length}</button></div>
  <p class="small mut" style="margin:0">${I.show === 'unsure' ? 'Appen er ikke helt sikker på disse. Fjern fluebenet ved dem, der er forkerte – du kan rette dem bagefter i samlingen.' : I.show === 'none' ? 'Disse kort kunne appen ikke finde. Søg efter dem manuelt bagefter.' : 'Disse passer på navn, nummer og sæt.'}</p>
  ${list.slice(0, 80).map(rowHtml).join('') || '<div class="box"><span class="small mut">Ingen her.</span></div>'}
  ${list.length > 80 ? `<span class="tiny mut">Viser 80 af ${list.length}.</span>` : ''}
  <div class="box col"><label class="f">Læg kortene i<select class="i" data-im="coll">${Object.entries(collMap()).map(([k, n]) => `<option value="${esc(k)}"${I.coll === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
  <label class="f">Kort, du allerede har<select class="i" data-im="dupe"><option value="add"${I.dupe === 'add' ? ' selected' : ''}>Læg dem til (flere eksemplarer)</option><option value="skip"${I.dupe === 'skip' ? ' selected' : ''}>Spring dem over</option></select></label></div>
  <button class="btn full" data-act="impDo" ${cnt ? '' : 'disabled'}>Overfør ${cnt} kort</button>
  <span class="tiny mut" style="text-align:center">Priserne hentes bagefter i baggrunden. Det kan tage et par minutter ved mange kort.</span></div>`;
}
function impDo(){
  const I = S.imp; if (!I || !I.items) return;
  const have = new Set(S.data.entries.filter(e => e.coll !== 'wish').map(e => (e.api || 'en') + ':' + e.cardId));
  const merged = new Map(); let skipped = 0;
  I.items.filter(x => x.on && x.hit).forEach(x => {
    const c = x.hit.c, r = x.row;
    if (I.dupe === 'skip' && have.has('en:' + c.id)){ skipped++; return; }
    const cond = impCond(r.cond), variant = impVariant(r.variant), buyRaw = parseFloat(String(r.buy).replace(/[^\d.,-]/g, '').replace(',', '.')) || 0;
    const k = c.id + '|' + cond + '|' + variant + '|' + buyRaw;
    if (merged.has(k)){ merged.get(k).qty += r.qty || 1; return; }
    const s = I.sets[setOf(c.id)];
    const e = newEntry({cardId:c.id, api:'en', name:c.name, setId:setOf(c.id), setName:(s && s.name) || c.setName, localId:c.localId, official:s && s.official, image:c.image, game:'pokemon', qty:r.qty || 1, cond, variant}, I.coll, 'Overført' + (I.fname ? ' fra ' + I.fname : ''), buyRaw ? fromCur(buyRaw) : 0);
    merged.set(k, e);
  });
  const list = [...merged.values()], n = list.reduce((a, e) => a + e.qty, 0);
  S.data.entries.push(...list); S.imp = null; save();
  S.tab = 'samling'; S.coll = 'all'; S.view = null; render(); window.scrollTo(0, 0);
  toast(n + ' kort er overført' + (skipped ? ', ' + skipped + ' sprunget over' : '') + '. Priserne hentes nu.');
  setTimeout(() => refreshPrices(), 1500);
}

/* ---------- visninger ---------- */
function vSamling(){
  const all = S.data.entries, held = all.filter(e => e.coll !== 'wish');
  const total = held.reduce((a, e) => a + value(e), 0), paid = held.reduce((a, e) => a + (+e.buy || 0) * (+e.qty || 1), 0), cnt = held.reduce((a, e) => a + (+e.qty || 1), 0);
  const cm = collMap(); if (S.coll !== 'all' && !cm[S.coll]) S.coll = 'all';
  let list = S.coll === 'all' ? all.slice() : all.filter(e => e.coll === S.coll);
  const f = S.filter.trim().toLowerCase();
  if (f) list = list.filter(e => [e.name, e.setName, e.localId].join(' ').toLowerCase().includes(f));
  list.sort(S.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : S.sort === 'new' ? (a, b) => String(b.added).localeCompare(String(a.added)) : S.sort === 'set' ? (a, b) => String(a.setId).localeCompare(String(b.setId)) || String(a.localId).localeCompare(String(b.localId), undefined, {numeric:true}) : (a, b) => value(b) - value(a));
  const custom = S.coll.startsWith('c_'), ce = S.collEdit;
  const tag = e => e.coll === 'wish' ? 'Ønske' : e.coll === 'sale' ? 'Til salg' : e.coll.startsWith('c_') && S.coll === 'all' ? collName(e.coll) : '';
  const tiles = list.map(e => `<button class="tile" data-act="openEntry" data-v="${esc(e.id)}">${artEl(e.image, e.name, e.qty, e.grade)}<span class="name">${esc(e.name)}</span><span class="tiny mut">${esc(e.setName)} · ${esc(e.localId)}${e.api === 'ja' ? ' · JP' : ''}</span><span class="row between small"><b>${unitValue(e) ? kr(value(e)) : '<span class="mut">–</span>'}</b><span class="tiny mut">${e.alert && (e.alert.below || e.alert.above) ? 'Alarm · ' : ''}${esc(tag(e))}</span></span></button>`).join('');
  const pockets = list.map(e => ({img:e.image, name:e.name, qty:e.qty, act:'openEntry', v:e.id, have:true}));
  return `<div class="col">
  <div class="box col" style="gap:4px"><div class="row between"><span class="small mut">Samlet værdi</span>${S.refreshing ? '<span class="tiny mut">Opdaterer priser …</span>' : `<button class="btn text tiny" data-act="refresh" style="min-height:32px">Opdater priser</button>`}</div>
  <span class="big">${kr(total)}</span>
  <span class="small mut">${cnt} kort · investeret ${kr(paid)} · <b class="${total - paid >= 0 ? 'up' : 'down'}">${sgn(total - paid)}</b></span></div>
  <div class="row wrapr"><button class="btn ghost" data-act="tab" data-v="saet">Alle sæt</button><button class="btn ghost" data-act="boosters">Boosterpakker</button><button class="btn ghost" data-act="calendar">Nye sæt</button><button class="btn ghost" data-act="impOpen">Overfør kort</button><button class="btn ghost" data-act="tab" data-v="kvit">Kvitteringer</button></div>
  <div class="pills" role="group" aria-label="Vælg samling">${[['all','Alle']].concat(Object.entries(cm)).map(([k, l]) => `<button class="pill" data-act="coll" data-v="${esc(k)}" aria-pressed="${S.coll === k}">${esc(l)} ${k === 'all' ? all.length : all.filter(e => e.coll === k).length}</button>`).join('')}<button class="pill" data-act="collNew" aria-label="Ny samling">+ Ny samling</button></div>
  ${ce ? `<div class="box col"><h3>${ce.id ? 'Omdøb samlingen' : 'Ny samling'}</h3><input class="i" id="collName" data-f="collName" value="${esc(ce.name)}" maxlength="30" placeholder="F.eks. Charizard-samling eller Byttekort" aria-label="Navn på samlingen"><div class="row"><button class="btn" data-act="collSave">Gem</button><button class="btn text" data-act="collCancel">Fortryd</button></div></div>`
  : custom ? `<div class="row wrapr"><button class="btn text small" data-act="collRename">Omdøb</button><button class="btn text small down" data-act="collDel">${S.delArm ? 'Tryk igen – kortene flyttes til Binderen' : 'Slet samlingen'}</button></div>` : ''}
  <div class="row"><input class="i grow" type="search" data-f="filter" value="${esc(S.filter)}" placeholder="Søg i din samling" aria-label="Søg i din samling">
  <select class="i" style="width:auto" data-f="sort" aria-label="Sortér">${[['value','Værdi'],['name','Navn'],['new','Nyeste'],['set','Sæt og nummer']].map(([k, l]) => `<option value="${k}"${S.sort === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
  ${list.length ? viewToggle() + (S.bmode === 'binder' ? binderHtml(pockets, 'samling:' + S.coll) : `<div class="cards">${tiles}</div>`)
  : `<div class="box col" style="align-items:flex-start"><h2>${all.length ? (custom && !f ? 'Samlingen er tom' : 'Ingen kort matcher') : 'Din samling er tom'}</h2><p class="mut" style="margin:0">${custom ? 'Åbn et kort og vælg samlingen under "Dit eksemplar", eller vælg den, når du tilføjer et kort.' : 'Scan dit første kort med kameraet, eller søg efter det.'}</p><div class="row wrapr"><button class="btn" data-act="tab" data-v="scan">Scan kort</button><button class="btn ghost" data-act="tab" data-v="sog">Søg kort</button>${all.length ? '' : '<button class="btn ghost" data-act="impOpen">Overfør fra en anden app</button>'}</div></div>`}
  </div>`;
}
/* --- digital binder: 3 × 3 lommer pr. side --- */
const viewToggle = () => `<div class="pills" role="group" aria-label="Visning"><button class="pill" data-act="bmode" data-v="grid" aria-pressed="${S.bmode !== 'binder'}">Liste</button><button class="pill" data-act="bmode" data-v="binder" aria-pressed="${S.bmode === 'binder'}">Binder</button></div>`;
function binderHtml(items, key){
  const pages = Math.max(1, Math.ceil(items.length / 9));
  let p = Math.min(pages - 1, Math.max(0, S.bpage[key] || 0)); S.bpage[key] = p;
  const slice = items.slice(p * 9, p * 9 + 9); while (slice.length < 9) slice.push(null);
  return `<div class="binder" data-bkey="${esc(key)}"><div class="bpage">${slice.map(it => !it ? '<div class="pocket empty" aria-hidden="true"></div>'
    : `<button class="pocket${it.have ? '' : ' miss'}" data-act="${it.act}" data-v="${esc(it.v)}"${it.l ? ` data-l="${esc(it.l)}"` : ''} aria-label="${esc(it.name)}">${it.img ? `<img src="${img(it.img, 'low')}" alt="" loading="lazy" onerror="this.remove()">` : ''}<span class="pnum">${esc(it.num || (it.name || '?'))}</span>${(+it.qty || 1) > 1 ? `<span class="qty">×${esc(it.qty)}</span>` : ''}</button>`).join('')}</div>
  <div class="row between" style="align-items:center"><button class="btn ghost" data-act="bpage" data-v="-1" data-k="${esc(key)}" ${p ? '' : 'disabled'} aria-label="Forrige side">‹</button><span class="small b">Side ${p + 1} af ${pages}</span><button class="btn ghost" data-act="bpage" data-v="1" data-k="${esc(key)}" ${p < pages - 1 ? '' : 'disabled'} aria-label="Næste side">›</button></div></div>`;
}
// stryg til siden på binderen
function bindBinder(){
  const b = document.querySelector('.binder'); if (!b || b.dataset.bound) return; b.dataset.bound = '1';
  let x0 = null, y0 = 0;
  b.addEventListener('touchstart', ev => { x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; }, {passive:true});
  b.addEventListener('touchend', ev => { if (x0 == null) return; const dx = ev.changedTouches[0].clientX - x0, dy = ev.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5){ const k = b.dataset.bkey; S.bpage[k] = (S.bpage[k] || 0) + (dx < 0 ? 1 : -1); render(); } });
}

function multiBox(){
  const ai = (S.scanModes || []).includes('multi');
  return `<div class="box col"><h3>Scan flere kort på én gang</h3><p class="small mut" style="margin:0">Læg kortene ved siden af hinanden, eller tag et billede af en hel binder-side.${ai ? '' : ' Billedet deles op i felter, og hvert felt bruger én AI-scanning.'}</p>
  ${ai ? '' : `<div class="pills" role="group" aria-label="Antal kort"><button class="pill" data-act="mgrid" data-v="2" aria-pressed="${S.multiGrid === 2}">2 kort (side om side)</button><button class="pill" data-act="mgrid" data-v="4" aria-pressed="${S.multiGrid === 4}">4 kort (2 × 2)</button><button class="pill" data-act="mgrid" data-v="9" aria-pressed="${S.multiGrid === 9}">9 kort (binder-side)</button></div>`}
  <button class="btn ghost" data-act="multiScan">Tag billede af flere kort</button></div>`;
}
function vScan(){
  const sc = S.scan;
  let body = '';
  if (sc.phase === 'live' || sc.phase === 'starting'){
    body = `<div class="cam"><video id="vid" playsinline muted autoplay></video><div class="frame"></div><div class="msg">${sc.phase === 'starting' ? 'Starter kameraet …' : 'Hold kortet inden for rammen og tryk på knappen'}</div></div>
    <button class="shutter" data-act="snap" aria-label="Tag billede og find kortet"></button>
    <label class="btn ghost full" for="camIn">Brug telefonens kamera i stedet</label>`;
  } else if (sc.phase === 'crop'){
    body = `<p style="margin:0"><b>Træk en firkant rundt om kortet</b> med fingeren. Så zoomer appen ind på kortet.</p>
    <div class="cropwrap" id="cropWrap"><img id="cropImg" src="${esc(sc.img)}" alt="Dit billede" draggable="false"><div id="cropBox" class="cropbox"${sc.box ? ` style="left:${sc.box[0] * 100}%;top:${sc.box[1] * 100}%;width:${sc.box[2] * 100}%;height:${sc.box[3] * 100}%"` : ' hidden'}></div></div>
    <button class="btn full" data-act="cropGo">${sc.box ? 'Find kortet' : 'Find kortet (hele billedet)'}</button>
    <div class="row wrapr"><label class="btn ghost" for="camIn">Tag nyt billede</label><button class="btn ghost" data-act="toSearch">Søg i stedet</button></div>`;
  } else if (sc.phase === 'busy'){
    body = `<div class="cam">${sc.img ? `<img src="${esc(sc.img)}" alt="Dit billede af kortet" style="object-fit:contain">` : ''}</div>${spinner(sc.msg || 'Læser kortet …')}`;
  } else if (sc.phase === 'result'){
    body = `${sc.cands.length ? `<h2>${sc.cands.length === 1 ? 'Er det dette kort?' : 'Hvilket kort er det?'}</h2>
    ${sc.guess ? `<p class="small mut" style="margin:0">${sc.ai ? 'AI læste' : 'Læst'}: ${esc([sc.guess.name, sc.guess.num, sc.guess.set].filter(Boolean).join(' · '))}</p>` : ''}
    <div class="cards">${sc.cands.map(c => `<button class="tile" data-act="openCard" data-v="${esc(c.id)}" data-l="${esc(sc.lang || 'en')}"${c.best ? ' style="outline:3px solid var(--acc)"' : ''}>${artEl(c.image, c.name)}${c.best ? '<span class="tiny b" style="color:var(--acc)">Bedste match</span>' : ''}<span class="name">${esc(c.name)}</span><span class="tiny mut">${esc(c.setName || '')}${c.localId ? ' · ' + esc(c.localId) : ''}</span></button>`).join('')}</div>`
    : `<div class="box col"><h2>Kortet blev ikke fundet</h2><p class="small" style="margin:0">${esc(sc.msg || '')}</p>
      ${sc.img ? `<img src="${esc(sc.img)}" alt="Dit billede" style="width:140px;border-radius:8px;align-self:center">` : ''}
      <ul class="small mut" style="margin:0;padding-left:18px"><li>Tag kortet ud af plastiklommen (genskin gør tallene ulæselige)</li><li>Hold telefonen stille på normal afstand, så billedet er skarpt</li><li>Markér kun selve kortet – ikke bordet omkring</li><li>Virker det ikke, så søg på navnet i stedet</li></ul></div>`}
    ${multiBox()}
    <div class="row wrapr"><button class="btn" data-act="rescan">Scan igen</button>${cropSrc ? '<button class="btn ghost" data-act="recrop">Markér kortet</button>' : ''}<button class="btn ghost" data-act="toSearch">Søg i stedet</button></div>`;
  } else if (sc.phase === 'nocam'){
    body = `<div class="box col"><h2>Kameraet kunne ikke startes</h2><p class="small mut" style="margin:0">${esc(sc.msg)}</p></div>
    <label class="btn full" for="camIn">Tag billede af kortet</label><label class="btn ghost full" for="fileIn">Vælg fra dine billeder</label><button class="btn ghost full" data-act="startCam">Prøv kameraet igen</button>`;
  } else {
    body = `${langPills()}<div class="box col"><p style="margin:0">Appen læser kortets <b>nummer</b> (f.eks. 223/197) og finder det officielle billede og prisen.${S.lang === 'ja' ? ' Japanske kort findes via nummeret – navnet kan ikke læses.' : ''}</p>
    <p class="small mut" style="margin:0">Tag et billede af kortet, og tryk "Brug billede" – så finder AI'en kortet med det samme. Det virker også med glans og plastiklommer.</p></div>
    <label class="btn full" for="camIn">Tag billede af kortet</label>
    <label class="btn ghost full" for="fileIn">Vælg fra dine billeder</label>
    ${multiBox()}`;
  }
  return `<div class="col"><h1>Scan kort</h1>${body}${usageLine()}<span class="tiny mut" style="text-align:center">Version ${APP_VERSION}</span></div>`;
}

function vSog(){
  return `<div class="col"><h1>Søg kort</h1>${langPills()}
  <div class="row"><input class="i grow" type="search" data-f="q" value="${esc(S.search.q)}" placeholder="${S.lang === 'ja' ? 'Navn på japansk, f.eks. ピカチュウ' : 'Navn, f.eks. Charizard eller Pikachu'}" aria-label="Søg efter kort" enterkeyhint="search">${filterBtn('search', S.sf)}</div>
  <div id="results">${resultsHtml()}</div></div>`;
}
// prisen der vises i søgningen: normalpris eller den valgte karakter
const sPrice = (id, lang) => { const g = S.sf.grade; if (!g || g === 'raw') return S.sp[ck(id, lang)]; const t = S.tcg[ck(id, lang)]; if (t === undefined) return undefined; if (!t || !gKnown(t)) return t === null ? 0 : undefined; return gDkk(t, g); };
function searchView(){
  const s = S.search, f = S.sf; if (!s.results) return [];
  let list = s.results.filter(c => f.serie === 'all' || serieOf(c.id) === f.serie);
  const P = c => sPrice(c.id, s.lang);
  if (f.price !== 'all') list = list.filter(c => P(c) != null && inBand(P(c), f.price));
  if (f.sort === 'priceDesc') list = list.slice().sort((a, b) => (P(b) || 0) - (P(a) || 0));
  else if (f.sort === 'priceAsc') list = list.filter(c => P(c) > 0).sort((a, b) => P(a) - P(b));
  else if (f.sort === 'new'){ const idx = {}; (S.sets[s.lang] || []).forEach((x, i) => idx[x.id] = i); list = list.slice().sort((a, b) => (idx[setOf(b.id)] ?? -1) - (idx[setOf(a.id)] ?? -1)); }
  return list;
}
const gradedOn = f => f.grade && f.grade !== 'raw';
const needPrices = () => S.sf.price !== 'all' || S.sf.sort.startsWith('price') || gradedOn(S.sf);
let enrichN = 0;
async function enrichSearch(){
  const s = S.search; if (!s.results || !needPrices()) return;
  const n = ++enrichN, lang = s.lang;
  const lim = gradedOn(S.sf) ? 24 : 48;
  const first = s.results.filter(c => S.sf.serie === 'all' || serieOf(c.id) === S.sf.serie).slice(0, lim);
  const todo = first.filter(c => S.sp[ck(c.id, lang)] == null);
  const doGraded = async () => {
    if (!gradedOn(S.sf) || lang !== 'en') return;
    const ids = first.map(c => S.tcg[ck(c.id, lang)]).filter(t => t && !gKnown(t));
    if (!ids.length) return;
    s.enriching = true; gBusy = true; const r1 = $('#results'); if (r1) r1.innerHTML = resultsHtml();
    await fetchGraded(ids, 8); gBusy = false;
    if (n !== enrichN) return;
    s.enriching = false; const r2 = $('#results'); if (r2) r2.innerHTML = resultsHtml();
  };
  if (!todo.length){ const r = $('#results'); if (r) r.innerHTML = resultsHtml(); await doGraded(); return; }
  s.enriching = true; const r0 = $('#results'); if (r0) r0.innerHTML = resultsHtml();
  for (let i = 0; i < todo.length; i += 6){
    await Promise.all(todo.slice(i, i + 6).map(async c => { try { const full = await getCard(c.id, lang); const p = prices(full); S.sp[ck(c.id, lang)] = p.cm != null ? p.cm * EUR_DKK : 0; S.tcg[ck(c.id, lang)] = tcgId(full); } catch(e){ S.sp[ck(c.id, lang)] = 0; S.tcg[ck(c.id, lang)] = null; } }));
    if (n !== enrichN) return;
    const r = $('#results'); if (r) r.innerHTML = resultsHtml();
  }
  s.enriching = false; const r = $('#results'); if (r) r.innerHTML = resultsHtml();
  await doGraded();
}
function resultsHtml(){
  const s = S.search;
  if (s.busy) return spinner('Søger …');
  if (s.err) return `<div class="note">${esc(s.err)}</div>`;
  if (!s.results) return `<p class="small mut">${S.lang === 'ja' ? 'Skriv mindst 2 tegn. Japanske kort søges med japanske navne.' : 'Søg på navn, sæt, nummer, angreb eller kunstner – f.eks. "charizard promo", "blastoise ex mega", "umbreon evolving skies", "215/203" eller "dp45". Stavefejl er ok.'}</p>`;
  const list = searchView();
  if (gradedOn(S.sf) && s.lang === 'ja') return '<p class="small mut">Gradede priser findes kun for engelske kort.</p>';
  if (!list.length) return `${s.enriching ? spinner('Henter priser …') : ''}<p class="small mut">Ingen kort matcher.${filterCount(S.sf) ? ' Prøv at ændre filteret.' : S.lang === 'en' ? ' Tjek stavningen – navne er på engelsk.' : ''}</p>`;
  return `<p class="small mut">${list.length}${s.results.length >= 120 && !filterCount(S.sf) ? '+' : ''} kort${s.textHits ? ' · også fundet via angreb, evner eller kunstner' : ''}${s.enriching ? ' · henter priser …' : ''}</p><div class="cards">${list.slice(0, 120).map(c => { const p = sPrice(c.id, s.lang), g = gradedOn(S.sf); return `<button class="tile" data-act="openCard" data-v="${esc(c.id)}" data-l="${esc(s.lang)}">${artEl(c.image, c.name)}<span class="name">${esc(c.name)}</span><span class="tiny mut">${esc(c.setName || c.id)} · ${esc(c.localId)}</span>${p > 0 ? `<span class="row between small"><b>${kr(p)}</b>${g ? `<span class="gbadge" style="position:static">${esc(gradeLabel(S.sf.grade))}</span>` : ''}</span>` : g && p === 0 ? '<span class="tiny mut">Ingen gradet pris</span>' : ''}</button>`; }).join('')}</div>`;
}
function vCard(){
  const {id, lang} = S.view, c = cached(id, lang);
  if (!c){ return `<div class="col">${back()}${spinner('Henter kortet …')}</div>`; }
  c._lang = lang;
  const owned = S.data.entries.filter(e => e.cardId === id && (e.api || 'en') === (lang || 'en'));
  const vars = Object.keys(c.variants || {}).filter(k => c.variants[k] && VARIANTS[k]);
  const p = prices(c);
  return `<div class="col"><div class="row between" style="align-items:center">${back()}<button class="plusbtn" data-act="quickAdd" aria-label="Læg i Binder" title="Læg i Binder"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>
  <div class="big-art">${c.image ? `<div class="art"><span class="ph" aria-hidden="true">${esc((c.name||'?')[0])}</span><img src="${img(c.image,'high')}" alt="${esc(c.name)}" onerror="this.remove()"></div>` : artEl(null, c.name)}</div>
  <div class="col" style="gap:2px"><h1>${esc(c.name)}</h1><span class="small mut">${esc([c.set && c.set.name, c.localId + (c.set && c.set.cardCount && c.set.cardCount.official ? '/' + c.set.cardCount.official : ''), c.rarity, lang === 'ja' ? 'Japansk' : ''].filter(Boolean).join(' · '))}</span>
  ${owned.length ? `<span class="small b up">Du har ${owned.reduce((a, e) => a + (+e.qty || 1), 0)} stk.</span>` : ''}</div>
  ${priceBox(c)}
  ${gradedBox(c.name, c.localId, null, tcgId(c))}
  <button class="btn ghost full" data-act="grade" data-c="${esc(c.id)}" data-l="${esc(lang || 'en')}">Grading-rådgiver: kan det betale sig?</button>
  <div class="box col"><h3>Tilføj til samling</h3>
  <div class="grid2"><label class="f">Samling<select class="i" id="aColl">${Object.entries(collMap()).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('')}</select></label>
  <label class="f">Antal<input class="i" id="aQty" type="number" min="1" inputmode="numeric" value="1"></label></div>
  <div class="grid2"><label class="f">Gradering<select class="i" id="aCo"><option value="">Ikke gradet</option>${GRADERS.map(g => `<option>${g}</option>`).join('')}</select></label>
  <label class="f">Karakter<select class="i" id="aG">${GRADES.map(g => `<option>${g}</option>`).join('')}</select></label></div>
  <div class="grid2"><label class="f">Stand<select class="i" id="aCond">${opts(CONDS, 'Near Mint')}</select></label>
  <label class="f">Udgave<select class="i" id="aVar">${(vars.length ? vars : ['normal']).map(k => `<option value="${k}">${VARIANTS[k]}</option>`).join('')}</select></label></div>
  <div class="grid2"><label class="f">Sprog<select class="i" id="aLang">${opts(LANGS, lang === 'ja' ? 'Japansk' : 'Engelsk')}</select></label>
  <label class="f">Købspris pr. stk. (${curSym()})<input class="i" id="aBuy" type="number" min="0" step="any" inputmode="decimal" placeholder="${p.cm != null ? curIn(p.cm * EUR_DKK) : ''}"></label></div>
  <button class="btn full" data-act="add">Tilføj kortet</button></div></div>`;
}

function vEntry(){
  const e = entry(S.view.id); if (!e){ S.view = null; return vSamling(); }
  const c = cached(e.cardId, e.api);
  if (c) c._lang = e.api;
  const g = value(e) - (+e.buy || 0) * (+e.qty || 1);
  const a = e.alert || {};
  return `<div class="col"><div class="row between" style="align-items:center">${back('Samling')}<button class="plusbtn" data-act="plusOne" aria-label="Læg ét kort mere i samlingen" title="Læg ét kort mere i samlingen"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>
  <div class="big-art">${e.image ? `<div class="art"><span class="ph" aria-hidden="true">${esc((e.name||'?')[0])}</span><img src="${img(e.image,'high')}" alt="${esc(e.name)}" onerror="this.remove()"></div>` : artEl(null, e.name)}</div>
  <div class="col" style="gap:2px"><h1>${esc(e.name)}${e.grade ? ` <span class="gpill">${esc(gradeText(e.grade))}</span>` : ''}</h1><span class="small mut">${esc([e.setName, e.localId + (e.official ? '/' + e.official : ''), e.rarity, VARIANTS[e.variant], e.api === 'ja' ? 'Japansk' : ''].filter(Boolean).join(' · '))}</span></div>
  ${e.grade && !(+e.manual > 0) ? (+e.gusd > 0 ? `<div class="note">Værdien er hvad ${esc(gradeText(e.grade))}-kort sælges for (median af solgte). Du kan sætte din egen værdi under "Dit eksemplar".</div>` : `<div class="note">Der er ingen gradet pris for dit ${esc(gradeText(e.grade))} endnu, så værdien er for et kort <b>uden</b> gradering. Sæt din egen værdi under "Dit eksemplar".</div>`) : ''}
  <div class="kpis"><div class="kpi"><span class="tiny mut">Betalt</span><b>${kr((+e.buy || 0) * (+e.qty || 1))}</b></div><div class="kpi"><span class="tiny mut">Værdi</span><b>${kr(value(e))}</b></div><div class="kpi"><span class="tiny mut">Gevinst</span><b class="${g >= 0 ? 'up' : 'down'}">${sgn(g)}</b></div></div>
  ${historyBox(e)}
  <div class="box col"><h3>Prisalarm</h3><p class="small mut" style="margin:0">Få besked i appen, når værdien pr. stk. kommer under eller over din grænse. Prisen tjekkes, når du åbner appen.</p>
  <div class="grid2"><label class="f">Under (${curSym()})<input class="i" type="number" min="0" step="any" inputmode="decimal" data-a="below" value="${esc(curIn(a.below))}" placeholder="–"></label><label class="f">Over (${curSym()})<input class="i" type="number" min="0" step="any" inputmode="decimal" data-a="above" value="${esc(curIn(a.above))}" placeholder="–"></label></div>
  ${a.below || a.above ? `<span class="tiny mut">Nu: ${kr(unitValue(e))} pr. stk.</span>` : ''}</div>
  ${c ? priceBox(c) : spinner('Henter priser …')}
  ${gradedBox(e.name, e.localId, e.grade, e.tcg || (c && tcgId(c)))}
  ${e.grade ? '' : `<button class="btn ghost full" data-act="grade" data-v="${esc(e.id)}" data-c="${esc(e.cardId)}" data-l="${esc(e.api || 'en')}">Grading-rådgiver: kan det betale sig?</button>`}
  <div class="box col"><h3>Dit eksemplar</h3>
  <div class="pills" role="group" aria-label="Samling">${Object.entries(collMap()).map(([k, n]) => `<button class="pill" data-act="move" data-v="${esc(k)}" aria-pressed="${e.coll === k}">${esc(n)}</button>`).join('')}</div>
  <div class="grid2"><label class="f">Antal<input class="i" type="number" min="1" inputmode="numeric" data-e="qty" value="${esc(e.qty || 1)}"></label>
  <label class="f">Købspris pr. stk. (${curSym()})<input class="i" type="number" min="0" step="any" inputmode="decimal" data-e="buy" value="${esc(curIn(e.buy))}"></label></div>
  <div class="grid2"><label class="f">Gradering<select class="i" data-gr="co"><option value="">Ikke gradet</option>${GRADERS.map(g => `<option${e.grade && e.grade.co === g ? ' selected' : ''}>${g}</option>`).join('')}</select></label>
  <label class="f">Karakter<select class="i" data-gr="g" ${e.grade ? '' : 'disabled'}>${GRADES.map(g => `<option${e.grade && e.grade.g === g ? ' selected' : ''}>${g}</option>`).join('')}</select></label></div>
  <div class="grid2"><label class="f">Stand<select class="i" data-e="cond">${opts(CONDS, e.cond)}</select></label>
  <label class="f">Sprog<select class="i" data-e="lang">${opts(LANGS, e.lang)}</select></label></div>
  <label class="f">Egen værdi pr. stk. (${curSym()}) – overstyrer markedsprisen<input class="i" type="number" min="0" step="any" inputmode="decimal" data-e="manual" value="${esc(curIn(e.manual))}" placeholder="Tom = brug Cardmarket"></label>
  <label class="f">Noter<textarea class="i" rows="3" data-e="note" placeholder="Hvor du købte det, små skader …">${esc(e.note || '')}</textarea></label></div>
  ${e.coll !== 'wish' ? `<button class="btn full" data-act="sell">Sælg kort</button>` : ''}
  <button class="btn danger full" data-act="del">${S.delArm ? 'Tryk igen for at slette' : 'Slet fra samlingen'}</button></div>`;
}

function vSaet(){
  const by = {};
  S.data.entries.filter(e => e.coll !== 'wish').forEach(e => { const k = (e.api || 'en') + ':' + e.setId; (by[k] = by[k] || {id:e.setId, lang:e.api || 'en', name:e.setName, official:e.official, ids:new Set()}).ids.add(e.localId); });
  const mine = Object.values(by).map(s => ({...s, have:s.ids.size}));
  let list;
  if (S.setsAll){
    const lang = S.lang, all = S.sets[lang];
    if (!all){ getSets(lang).then(() => { if (S.tab === 'saet' && !S.view) render(); }).catch(() => {}); return `<div class="col">${back('Samling')}<h1>Sæt</h1>${setsPills()}${spinner('Henter alle sæt …')}</div>`; }
    list = all.filter(x => !isPocket(x.id + '-1')).map((x, i) => { const m = by[lang + ':' + x.id]; return {id:x.id, lang, name:x.name, official:x.official, have:m ? m.ids.size : 0, i}; }).reverse();
  } else list = mine;
  const q = (S.setq || '').trim().toLowerCase();
  if (q) list = list.filter(s => String(s.name).toLowerCase().includes(q) || String(s.id).toLowerCase().includes(q));
  list = list.map(s => ({...s, pct: s.official ? Math.min(100, Math.round(s.have / s.official * 100)) : 0}));
  if (!S.setsAll) list.sort((a, b) => b.pct - a.pct);
  const shown = list.slice(0, S.setsAll ? 120 : 999);
  return `<div class="col">${back('Samling')}<h1>Sæt</h1><p class="small mut" style="margin:0">Se hvor tæt du er på at gøre hvert sæt færdigt. Tryk på et sæt for at se kortene som en binder.</p>
  ${setsPills()}
  ${S.setsAll ? langPills() : ''}
  <input class="i" type="search" data-f="setq" value="${esc(S.setq || '')}" placeholder="Søg efter et sæt" aria-label="Søg efter et sæt">
  ${shown.length ? shown.map(s => `<button class="li" data-act="openSet" data-v="${esc(s.id)}" data-l="${esc(s.lang)}" style="flex-direction:column;align-items:stretch;gap:8px"><div class="row between"><b>${esc(s.name)}${s.lang === 'ja' ? ' (JP)' : ''}</b><b class="nw">${s.pct} %</b></div><div class="bar"><i style="width:${s.pct}%"></i></div><div class="row between tiny mut"><span>${s.have} af ${esc(s.official || '?')} kort</span><span>${s.official ? Math.max(0, s.official - s.have) + ' mangler' : ''}</span></div></button>`).join('')
  : `<div class="box"><p class="mut" style="margin:0">${q ? 'Intet sæt matcher.' : 'Når du har kort i samlingen, vises dine sæt her. Tryk på "Alle sæt" for at se hele listen.'}</p></div>`}
  ${list.length > shown.length ? `<p class="small mut" style="text-align:center;margin:0">Viser ${shown.length} af ${list.length} sæt. Søg for at finde ældre sæt.</p>` : ''}</div>`;
}
const setsPills = () => `<div class="pills" role="group" aria-label="Hvilke sæt"><button class="pill" data-act="setsAll" data-v="0" aria-pressed="${!S.setsAll}">Mine sæt</button><button class="pill" data-act="setsAll" data-v="1" aria-pressed="${!!S.setsAll}">Alle sæt</button></div>`;
function vSet(){
  const s = S.setCache[ck(S.view.id, S.view.lang)];
  if (!s) return `<div class="col">${back('Sæt')}${spinner('Henter sættet …')}</div>`;
  const mineHere = S.data.entries.filter(e => e.setId === s.id && (e.api || 'en') === S.view.lang && e.coll !== 'wish');
  const have = new Set(mineHere.map(e => e.localId));
  const wish = new Set(S.data.entries.filter(e => e.setId === s.id && (e.api || 'en') === S.view.lang && e.coll === 'wish').map(e => e.localId));
  const official = (s.cardCount && s.cardCount.official) || 0;
  const cards = s.cards || [];
  const mainHave = cards.filter((c, i) => i < official && have.has(c.localId)).length;
  const show = S.view.missing ? cards.filter(c => !have.has(c.localId)) : cards;
  const pockets = show.map(c => ({img:c.image, name:c.name, num:c.localId, act:'openCard', v:c.id, l:S.view.lang, have:have.has(c.localId)}));
  const worth = mineHere.reduce((a, e) => a + value(e), 0);
  return `<div class="col">${back('Sæt')}<h1>${esc(s.name)}</h1>
  <div class="box col" style="gap:8px"><div class="row between"><span>${mainHave} af ${official} kort</span><b>${official ? Math.round(mainHave / official * 100) : 0} %</b></div><div class="bar"><i style="width:${official ? Math.round(mainHave / official * 100) : 0}%"></i></div>${cards.length > official ? `<span class="tiny mut">Sættet har også ${cards.length - official} hemmelige/ekstra kort.</span>` : ''}${worth ? `<span class="tiny mut">Dine kort fra sættet er værd ${kr(worth)}.</span>` : ''}${s.releaseDate ? `<span class="tiny mut">Udgivet ${esc(new Date(s.releaseDate).toLocaleDateString(loc()))}</span>` : ''}</div>
  <div class="pills"><button class="pill" data-act="setMissing" data-v="0" aria-pressed="${!S.view.missing}">Alle kort</button><button class="pill" data-act="setMissing" data-v="1" aria-pressed="${!!S.view.missing}">Kun dem jeg mangler</button></div>
  ${viewToggle()}
  ${S.bmode === 'binder' ? binderHtml(pockets, 'set:' + s.id + (S.view.missing ? ':m' : '')) : `<div class="cards">${show.map(c => `<button class="tile" data-act="openCard" data-v="${esc(c.id)}" data-l="${esc(S.view.lang)}" style="${have.has(c.localId) ? '' : 'opacity:.45'}">${artEl(c.image, c.name)}<span class="name">${esc(c.name)}</span><span class="tiny mut">${esc(c.localId)}${have.has(c.localId) ? ' · <b class="up">Har</b>' : wish.has(c.localId) ? ' · Ønske' : ''}</span></button>`).join('')}</div>`}</div>`;
}

function vStat(){
  const held = S.data.entries.filter(e => e.coll !== 'wish');
  const total = held.reduce((a, e) => a + value(e), 0), paid = held.reduce((a, e) => a + (+e.buy || 0) * (+e.qty || 1), 0);
  const group = fn => { const o = {}; held.forEach(e => { const k = fn(e) || 'Ukendt'; o[k] = (o[k] || 0) + value(e); }); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  const bars = rows => { const m = Math.max(1, ...rows.map(r => r[1])); return rows.map(([k, v]) => `<div class="col" style="gap:4px"><div class="row between small"><span>${esc(k)}</span><b class="nw">${kr(v)}</b></div><div class="bar"><i style="width:${Math.round(v / m * 100)}%"></i></div></div>`).join('') || '<span class="small mut">Ingen kort med værdi endnu.</span>'; };
  const top = held.slice().sort((a, b) => unitValue(b) - unitValue(a)).slice(0, 5);
  // samlet historik: summer hver dags værdi for kort med historik
  const days = {}; held.forEach(e => (e.hist || []).forEach(h => { days[h[0]] = (days[h[0]] || 0) + h[1] * EUR_DKK * (+e.qty || 1); }));
  const dayPts = Object.keys(days).sort().map(d => [d, days[d]]);
  const movers = held.filter(e => e.avg30 && e.eur).map(e => ({e, ch:(e.eur - e.avg30) / e.avg30 * 100})).sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch)).slice(0, 5);
  const confirmed = S.receipts.filter(r => r.status === 'confirmed' && !isTrade(r));
  const soldApp = confirmed.filter(r => r.seller === user.id), boughtApp = confirmed.filter(r => r.buyer === user.id);
  return `<div class="col"><h1>Statistik</h1>
  <div class="kpis"><div class="kpi"><span class="tiny mut">Værdi</span><b>${kr(total)}</b></div><div class="kpi"><span class="tiny mut">Investeret</span><b>${kr(paid)}</b></div><div class="kpi"><span class="tiny mut">Gevinst</span><b class="${total - paid >= 0 ? 'up' : 'down'}">${sgn(total - paid)}</b></div></div>
  <div class="box col"><h3>Samlingens værdi over tid</h3>${dayPts.length >= 2 ? sparkline(dayPts) : '<p class="small mut" style="margin:0">Grafen fyldes ud, efterhånden som appen gemmer priser – én gang om dagen, når du åbner den.</p>'}</div>
  <div class="box col"><h3>Største bevægelser (30 dage)</h3>${movers.length ? movers.map(m => `<button class="li" data-act="openEntry" data-v="${esc(m.e.id)}" style="padding:6px 0;background:transparent">${artEl(m.e.image, m.e.name)}<div class="grow"><div class="b">${esc(m.e.name)}</div><div class="tiny mut">${esc(m.e.setName)}</div></div><b class="nw ${m.ch >= 0 ? 'up' : 'down'}">${pct(m.ch)}</b></button>`).join('') : '<span class="small mut">Ingen data endnu.</span>'}</div>
  <div class="box col"><h3>Dyreste kort</h3>${top.length ? top.map(e => `<button class="li" data-act="openEntry" data-v="${esc(e.id)}" style="padding:6px 0;background:transparent">${artEl(e.image, e.name)}<div class="grow"><div class="b">${esc(e.name)}</div><div class="tiny mut">${esc(e.setName)}</div></div><b class="nw">${kr(unitValue(e))}</b></button>`).join('') : '<span class="small mut">Ingen kort endnu.</span>'}</div>
  <div class="box col"><h3>Værdi pr. samling</h3>${bars(group(e => collName(e.coll)))}</div>
  <div class="box col"><h3>Værdi pr. sæt</h3>${bars(group(e => e.setName).slice(0, 10))}</div>
  <div class="box col"><h3>Handler</h3>
  <div class="row between small"><span>Solgt til brugere (bekræftet): ${soldApp.length}</span><b>${kr(soldApp.reduce((a, r) => a + (+r.data.total || 0), 0))}</b></div>
  <div class="row between small"><span>Købt af brugere (bekræftet): ${boughtApp.length}</span><b>${kr(boughtApp.reduce((a, r) => a + (+r.data.total || 0), 0))}</b></div>
  <div class="row between small"><span>Solgt til andre: ${S.data.sold.length}</span><b>${kr(S.data.sold.reduce((a, s) => a + s.total, 0))}</b></div>
  <button class="btn ghost" data-act="tab" data-v="kvit">Se alle kvitteringer</button></div></div>`;
}

/* --- salg --- */
// afrunding af salgspris: hele 5 kr (under 20 kr: hele kroner)
function sellRound(v){ v = +v || 0; if (S.sell && S.sell.round === false) return Math.round(v); return v >= 20 ? Math.round(v / 5) * 5 : Math.round(v); }
// underskriftsfelt (tegnes med fingeren)
function sigPad(key, label, who){
  const has = S.sell && S.sell[key];
  return `<div class="col" style="gap:4px"><div class="row between" style="align-items:baseline"><span class="small b">${esc(label)}</span>${has ? `<button class="btn text small" data-act="sigClear" data-v="${key}" style="min-height:32px;padding:0">Ryd</button>` : ''}</div>
  <div class="sigwrap${has ? ' done' : ''}"><canvas class="sigpad" data-sig="${key}" aria-label="${esc(label)}"></canvas>${has ? '' : '<span class="sighint">Skriv under her</span>'}</div>
  ${who ? `<span class="tiny mut">${esc(who)}</span>` : ''}</div>`;
}
function bindSigPads(){
  document.querySelectorAll('canvas.sigpad').forEach(cv => {
    if (cv.dataset.bound) return; cv.dataset.bound = '1';
    const key = cv.dataset.sig, r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#15171C';
    const saved = S.sell && S.sell[key];
    if (saved){ const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, r.width, r.height); im.src = saved; }
    let drawing = false, last = null, moved = 0;
    const pos = ev => { const b = cv.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
    cv.addEventListener('pointerdown', ev => { ev.preventDefault(); cv.setPointerCapture(ev.pointerId); drawing = true; last = pos(ev); const h = cv.parentElement.querySelector('.sighint'); if (h) h.remove(); });
    cv.addEventListener('pointermove', ev => { if (!drawing) return; const p = pos(ev); g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); moved += Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]); last = p; });
    const end = () => {
      if (!drawing) return; drawing = false;
      if (moved < 25 || !S.sell) return; // et prik er ikke en underskrift
      // gem en lille udgave af underskriften (gennemsigtig PNG)
      const o = document.createElement('canvas'); o.width = 420; o.height = Math.round(420 * cv.height / cv.width); o.getContext('2d').drawImage(cv, 0, 0, o.width, o.height);
      const first = !S.sell[key]; S.sell[key] = o.toDataURL('image/png'); S.sell[key + 'At'] = new Date().toISOString();
      if (first) render(); // opdater knapper og tekst
    };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  });
}
function vSell(){
  const sl = S.sell, e = entry(sl.id); if (!e){ S.view = null; return vSamling(); }
  const unit = +sl.price || 0, total = unit * sl.qty;
  const appMode = sl.mode === 'app';
  const needBuyerSig = !appMode; // køber uden app skal skrive under her; en app-køber bekræfter også i sin egen app
  const ok = unit > 0 && sl.got && (!appMode || sl.buyer) && !!sl.sigSeller && (!needBuyerSig || !!sl.sigBuyer);
  const friends = acceptedFriends();
  const hint = !unit ? 'Skriv en pris.' : appMode && !sl.buyer ? 'Vælg køberen.' : !sl.got ? 'Bekræft at du har fået pengene.' : !sl.sigSeller ? 'Sælger skal skrive under.' : needBuyerSig && !sl.sigBuyer ? 'Køber skal skrive under.' : '';
  const market = Math.round(unitValue(e)), pctNow = market > 0 && unit > 0 ? Math.round(unit / market * 100) : 0;
  return `<div class="col">${back('Kortet')}<h1>Sælg kort</h1>
  <div class="li">${artEl(e.image, e.name)}<div class="grow"><div class="b">${esc(e.name)}</div><div class="tiny mut">${esc(e.setName)} · ${esc(e.localId)} · ${esc(e.cond)}</div></div></div>
  <div class="box col" style="gap:8px"><div class="row between" style="align-items:baseline"><h3 style="margin:0">Prisberegner</h3>${market > 0 ? `<span class="small mut">Markedspris: <b>${krDK(market)}</b> pr. stk.</span>` : ''}</div>
  ${market > 0 ? `<div class="pctgrid">${[70, 80, 90, 100, 110].map(p => `<button class="pill" data-act="spct" data-v="${p}" aria-pressed="${pctNow === p}"><b>${p} %</b><span class="tiny">${krDK(sellRound(market * p / 100))}</span></button>`).join('')}</div>
  <div class="row" style="gap:8px;align-items:center"><label class="f grow" style="margin:0">Egen procent<input class="i" type="number" min="1" max="500" inputmode="numeric" data-s="pctc" value="${esc(sl.pctc || '')}" placeholder="f.eks. 85"></label><button class="btn ghost" data-act="spctc" style="align-self:flex-end">Brug</button></div>
  <button class="li" data-act="sround" aria-pressed="${sl.round !== false}" style="border:0;padding:4px 0;min-height:36px"><span style="width:22px;height:22px;border-radius:6px;border:2px solid ${sl.round !== false ? 'var(--acc)' : 'var(--mut)'};background:${sl.round !== false ? 'var(--acc)' : 'transparent'};color:var(--accInk);display:grid;place-items:center;flex:none;font-size:13px" aria-hidden="true">${sl.round !== false ? '✓' : ''}</span><span class="small">Rund af til hele 5 kr</span></button>` : '<p class="small mut" style="margin:0">Der er ingen markedspris på kortet, så skriv prisen selv.</p>'}
  </div>
  <div class="row" style="align-items:flex-end"><label class="f grow">Pris pr. stk. (kr)${pctNow ? ` <span class="tiny mut">= ${pctNow} % af markedsprisen</span>` : ''}<input class="i" type="number" min="0" inputmode="numeric" data-s="price" value="${esc(sl.price)}"></label>
  <div class="col" style="gap:6px"><span class="small b mut">Antal</span><div class="row" style="gap:4px"><button class="btn ghost" style="width:48px;padding:0" data-act="sq" data-v="-1" aria-label="Færre">−</button><b style="width:28px;text-align:center">${sl.qty}</b><button class="btn ghost" style="width:48px;padding:0" data-act="sq" data-v="1" aria-label="Flere">+</button></div></div></div>
  <div class="col" style="gap:8px"><span class="small b mut">Køber</span>
  <div class="pills"><button class="pill" data-act="smode" data-v="app" aria-pressed="${appMode}">Bruger af Kortscanner</button><button class="pill" data-act="smode" data-v="other" aria-pressed="${!appMode}">Køber uden appen</button></div>
  ${appMode ? (sl.buyer ? `<div class="li">${avatar(S.profiles[sl.buyer], 36)}<div class="grow"><div class="b">${esc(pname(sl.buyer))}</div><div class="tiny mut">${esc(puser(sl.buyer))}</div></div><button class="btn text" data-act="clearBuyer">Skift</button></div>`
    : `${friends.length ? `<div class="col" style="gap:6px">${friends.map(id => `<button class="li" data-act="pickBuyer" data-v="${esc(id)}">${avatar(S.profiles[id], 32)}<span class="b">${esc(pname(id))}</span><span class="tiny mut">${esc(puser(id))}</span></button>`).join('')}</div>` : ''}
      <input class="i" type="search" data-s="q" value="${esc(sl.q)}" placeholder="Eller søg brugernavn" aria-label="Søg brugernavn" autocapitalize="none"><div id="hits" class="col" style="gap:6px">${hitsHtml()}</div>
      <span class="tiny mut">Køber og sælger får begge kvitteringen på deres konto. Køberen bekræfter handlen i sin app, og bagefter kan kvitteringen ikke ændres.</span>`)
    : `<label class="f">Køberens navn<input class="i" data-s="buyerName" value="${esc(sl.buyerName)}" autocomplete="off"></label><label class="f">Køberens e-mail (til kvitteringen)<input class="i" type="email" data-s="email" value="${esc(sl.email)}" autocomplete="off"></label>`}
  </div>
  <div class="pills">${['Kontant','MobilePay'].map(m => `<button class="pill" data-act="pay" data-v="${m}" aria-pressed="${sl.method === m}">${m}</button>`).join('')}</div>
  <button class="li" data-act="got" aria-pressed="${sl.got}" style="border:1px solid var(--line)"><span style="width:24px;height:24px;border-radius:6px;border:2px solid ${sl.got ? 'var(--acc)' : 'var(--mut)'};background:${sl.got ? 'var(--acc)' : 'transparent'};color:var(--accInk);display:grid;place-items:center;flex:none" aria-hidden="true">${sl.got ? '✓' : ''}</span><b>Jeg har modtaget ${krDK(total)} ${sl.method === 'Kontant' ? 'kontant' : 'via MobilePay'}</b></button>
  <div class="row between"><span class="mut">I alt</span><span class="big" style="font-size:28px">${krDK(total)}</span></div>
  <div class="box col" style="gap:10px"><h3 style="margin:0">Underskrifter</h3>
  <p class="small mut" style="margin:0">Skriv under med fingeren i felterne. Underskrifterne kommer på kvitteringen sammen med tidspunktet og en kontrolkode.</p>
  ${sigPad('sigSeller', 'Sælgers underskrift', (S.profile && (S.profile.display_name || S.profile.username)) || '')}
  ${sigPad('sigBuyer', needBuyerSig ? 'Køberens underskrift' : 'Køberens underskrift (valgfri – køberen bekræfter også i sin app)', appMode ? (sl.buyer ? pname(sl.buyer) : '') : sl.buyerName)}</div>
  <button class="btn full" data-act="doSell" ${ok ? '' : 'disabled'}>Registrér salg og lav kvittering</button>
  ${hint ? `<p class="small mut" style="text-align:center;margin:0">${esc(hint)}</p>` : ''}</div>`;
}
function hitsHtml(){
  const h = (S.sell && S.sell.hits) || [];
  return h.length ? h.map(p => `<button class="li" data-act="pickBuyer" data-v="${esc(p.id)}">${avatar(p, 32)}<span class="b">${esc(p.display_name || p.username)}</span><span class="tiny mut">@${esc(p.username)}</span></button>`).join('') : (S.sell && S.sell.q.length >= 2 ? '<span class="small mut">Ingen bruger med det navn.</span>' : '');
}
function receiptText(r){
  return ['Kvittering ' + r.no, 'Dato: ' + r.date, 'Sælger: ' + (r.sellerName || '-'), 'Køber: ' + (r.buyerName || '-'), '', r.qty + ' × ' + r.name, '   ' + [r.setName, r.localId, r.cond].filter(Boolean).join(' · '), '   ' + r.qty + ' × ' + krDK(r.unit), '', 'I alt: ' + krDK(r.total), 'Betalt med: ' + r.method, 'Privat salg, ingen moms.', 'Kontrolkode: ' + r.code].concat(r.sign ? ['Underskrevet af sælger' + (r.sign.buyer ? ' og køber' : '') + (r.signHash ? ' · underskrift-kode ' + r.signHash : '')] : []).join('\n');
}
function paper(r, extra){
  return `<div class="box col" style="background:#fff;color:#15171C;gap:8px"><div class="row between"><b style="font:700 20px 'Space Grotesk',sans-serif">Kvittering</b><span style="color:#5C626C">${esc(r.no)}</span></div>
  <div style="color:#5C626C;font-size:14px">Dato: ${esc(r.date)}<br>Sælger: <b style="color:#15171C">${esc(r.sellerName || '-')}</b><br>Køber: <b style="color:#15171C">${esc(r.buyerName || '-')}</b>${r.email ? ' · ' + esc(r.email) : ''}</div>
  <div class="row between" style="border-top:1px dashed #C9C4B8;border-bottom:1px dashed #C9C4B8;padding:10px 0;align-items:flex-start;gap:10px">${r.image ? `<img src="${img(r.image,'low')}" alt="" style="width:48px;border-radius:4px">` : ''}<div class="grow"><b>${esc(r.qty)} × ${esc(r.name)}</b><br><span style="color:#5C626C;font-size:14px">${esc([r.setName, r.localId, r.cond].filter(Boolean).join(' · '))}</span><br><span style="color:#5C626C;font-size:14px">${esc(r.qty)} × ${krDK(r.unit)}</span></div><b class="nw">${krDK(r.total)}</b></div>
  <div class="row between b"><span>I alt</span><span>${krDK(r.total)}</span></div>
  <span style="color:#5C626C;font-size:14px">Betalt med ${esc(r.method)}. Privat salg, ingen moms.</span>
  ${r.sign ? `<div class="sigrow">${[['seller', 'Sælgers underskrift'], ['buyer', 'Køberens underskrift']].map(([k, l]) => `<div class="sigbox"><span style="color:#5C626C;font-size:12px">${l}</span>${r.sign[k] ? `<img src="${esc(r.sign[k])}" alt="${l}" style="width:100%;height:56px;object-fit:contain">` + `<span style="color:#5C626C;font-size:11px">${esc(new Date(r.sign[k + 'At']).toLocaleString(loc(), {day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit'}))}</span>` : '<span style="color:#5C626C;font-size:12px;padding:18px 0">Bekræftes i køberens app</span>'}</div>`).join('')}</div>` : ''}
  <div style="background:#F1EEE6;border-radius:10px;padding:8px 12px"><span style="color:#5C626C;font-size:12px">Kontrolkode</span><div style="font:700 17px 'Space Grotesk',monospace;letter-spacing:1px">${esc(r.code)}</div>${r.signHash ? `<span style="color:#5C626C;font-size:12px">Underskrift-kode: ${esc(r.signHash)}</span>` : ''}</div>
  ${extra || ''}</div>`;
}
function statusOf(row){
  if (row.status === 'confirmed') return {t:'Bekræftet af begge parter', s:'Bekræftet', col:'var(--up)'};
  if (row.status === 'rejected') return {t:'Afvist af køberen', s:'Afvist', col:'var(--down)'};
  return row.buyer === user.id ? {t:'Afventer din bekræftelse', s:'Venter på dig', col:'var(--link)'} : {t:'Venter på at ' + pname(row.buyer) + ' bekræfter', s:'Venter på køber', col:'var(--link)'};
}
function rData(row){ return {...row.data, sellerName: pname(row.seller) + (puser(row.seller) ? ' (' + puser(row.seller) + ')' : ''), buyerName: pname(row.buyer) + (puser(row.buyer) ? ' (' + puser(row.buyer) + ')' : '')}; }
function vReceipt(){
  const v = S.view;
  if (v.kind === 'local'){
    const s = S.data.sold.find(x => x.id === v.id); if (!s){ S.view = null; return vKvit(); }
    const r = {...s, sellerName: S.profile ? (S.profile.display_name || S.profile.username) : 'Dig', buyerName: s.buyer};
    const mail = `mailto:${encodeURIComponent(s.email || '')}?subject=${encodeURIComponent('Kvittering ' + s.no)}&body=${encodeURIComponent(receiptText(r))}`;
    return `<div class="col">${back()}<h1>Kvittering</h1>${paper(r)}
    ${navigator.share ? `<button class="btn full" data-act="shareR">Send kvittering</button>` : ''}
    <a class="btn ${navigator.share ? 'ghost' : ''} full" href="${esc(mail)}">Send som e-mail</a>
    <button class="btn ghost full" data-act="copyR">Kopiér som tekst</button></div>`;
  }
  const row = S.receipts.find(x => x.id === v.id); if (!row){ S.view = null; return vKvit(); }
  const st = statusOf(row), r = rData(row), needMe = row.buyer === user.id && row.status === 'pending';
  if (isTrade(row)) return `<div class="col">${back()}<h1>${needMe ? 'Bytteforslag' : 'Byttehandel'}</h1>
  <div class="row" style="border:2px solid ${st.col};border-radius:12px;padding:12px 14px;gap:10px"><span style="width:10px;height:10px;border-radius:50%;background:${st.col};flex:none"></span><b>${esc(row.status === 'rejected' ? 'Afvist' : row.status === 'confirmed' ? 'Byttet er gennemført' : needMe ? pname(row.seller) + ' vil bytte med dig' : 'Venter på at ' + pname(row.buyer) + ' svarer')}</b></div>
  ${tradePaper(row)}
  ${needMe ? `<button class="btn full" data-act="tAccept">Accepter byttet</button><p class="small mut" style="text-align:center;margin:0">Dine kort fjernes fra samlingen, og de nye lægges i din Binder.</p><button class="btn danger full" data-act="tReject">Afvis</button>` : ''}</div>`;
  return `<div class="col">${back()}<h1>${needMe ? 'Bekræft dit køb' : 'Kvittering'}</h1>
  <div class="row" style="border:2px solid ${st.col};border-radius:12px;padding:12px 14px;gap:10px"><span style="width:10px;height:10px;border-radius:50%;background:${st.col};flex:none"></span><b>${esc(st.t)}</b></div>
  ${paper(r, '<span style="color:#5C626C;font-size:12px">Kvitteringen ligger på både sælgers og købers konto. Når køberen har svaret, er den låst og kan ikke ændres.</span>')}
  ${needMe ? `<button class="btn full" data-act="rcConfirm">Bekræft køb</button><p class="small mut" style="text-align:center;margin:0">Kortet lægges i din Binder med købsprisen.</p><button class="btn danger full" data-act="rcReject">Afvis – det passer ikke</button>` : ''}
  ${navigator.share ? `<button class="btn ghost full" data-act="shareR">Del kvittering</button>` : ''}
  <button class="btn ghost full" data-act="copyR">Kopiér som tekst</button></div>`;
}
function vKvit(){
  const rows = S.receipts.filter(r => S.rcFilter === 'all' || (S.rcFilter === 'sold' ? r.seller === user.id : r.buyer === user.id));
  const locals = S.rcFilter === 'bought' ? [] : S.data.sold.slice().reverse();
  const pend = toConfirm();
  return `<div class="col">${back()}<h1>Kvitteringer</h1>
  ${pend.length ? `<div class="col" style="gap:8px"><h3>Venter på dig</h3>${pend.map(rcRow).join('')}</div>` : ''}
  <div class="pills">${[['all','Alle'],['sold','Solgt'],['bought','Købt']].map(([k, l]) => `<button class="pill" data-act="rcf" data-v="${k}" aria-pressed="${S.rcFilter === k}">${l}</button>`).join('')}</div>
  ${rows.length || locals.length ? rows.map(rcRow).join('') + locals.map(s => `<button class="li" data-act="openLocalR" data-v="${esc(s.id)}"><div class="grow col" style="gap:2px"><span class="b">${esc(s.qty)} × ${esc(s.name)}</span><span class="tiny mut">Solgt til ${esc(s.buyer || 'køber uden app')} · ${esc(s.date)}</span><span class="tiny mut">Kvittering uden app</span></div><b class="nw">${krDK(s.total)}</b></button>`).join('')
  : `<div class="box"><p class="mut" style="margin:0">Ingen kvitteringer endnu. Når du sælger et kort, ligger kvitteringen her.</p></div>`}</div>`;
}
function rcRow(row){
  const st = statusOf(row), sold = row.seller === user.id, d = row.data || {};
  if (isTrade(row)) return `<button class="li" data-act="openR" data-v="${esc(row.id)}"><div class="grow col" style="gap:2px"><span class="b">🔄 Bytte: ${esc(d.name)}</span><span class="tiny mut">Med ${esc(pname(sold ? row.buyer : row.seller))} · ${esc(d.date || '')}</span><span class="tiny b" style="color:${st.col}">${esc(row.status === 'pending' && !sold ? 'Venter på dig' : row.status === 'pending' ? 'Venter på svar' : st.s)}</span></div></button>`;
  return `<button class="li" data-act="openR" data-v="${esc(row.id)}"><div class="grow col" style="gap:2px"><span class="b">${esc(d.qty)} × ${esc(d.name)}</span><span class="tiny mut">${sold ? 'Solgt til' : 'Købt af'} ${esc(pname(sold ? row.buyer : row.seller))} · ${esc(d.date || '')}</span><span class="tiny b" style="color:${st.col}">${esc(st.s)}</span></div><b class="nw">${krDK(d.total)}</b></button>`;
}

/* --- venner --- */
function vVenner(){
  const inc = incomingReq(), out = outgoingReq(), fr = acceptedFriends();
  return `<div class="col"><h1>Venner</h1>
  <div class="box col"><h3>Tilføj venner</h3>
  <div class="grid2"><button class="btn" data-act="myQr">Min QR-kode</button><button class="btn ghost" data-act="scanQr">Scan QR-kode</button></div>
  ${S.profile ? `<div class="row between" style="align-items:center"><span class="small">Din vennekode: <b>@${esc(S.profile.username)}</b></span><button class="btn text small" data-act="copyCode" style="min-height:36px">Kopiér</button></div>` : ''}
  <input class="i" type="search" data-f="fq" value="${esc(S.fq)}" placeholder="Skriv en vens vennekode, f.eks. @kortsamler" aria-label="Vennekode" autocapitalize="none"><div id="fhits" class="col" style="gap:6px">${fhitsHtml()}</div></div>
  ${inc.length ? `<div class="col" style="gap:8px"><h3>Venneanmodninger</h3>${inc.map(f => `<div class="li">${avatar(S.profiles[f.requester], 40)}<div class="grow"><div class="b">${esc(pname(f.requester))}</div><div class="tiny mut">${esc(puser(f.requester))}</div></div><button class="btn" data-act="fAccept" data-v="${f.id}" style="min-height:40px">Accepter</button><button class="btn text" data-act="fRemove" data-v="${f.id}">Afvis</button></div>`).join('')}</div>` : ''}
  <div class="col" style="gap:8px"><h3>Dine venner (${fr.length})</h3>
  ${fr.length ? fr.map(id => `<button class="li" data-act="openFriend" data-v="${esc(id)}">${avatar(S.profiles[id], 40)}<div class="grow"><div class="b">${esc(pname(id))}</div><div class="tiny mut">${esc(puser(id))}</div></div><span class="mut">›</span></button>`).join('') : '<div class="box"><p class="mut small" style="margin:0">Du har ingen venner i appen endnu. Søg efter deres brugernavn ovenfor.</p></div>'}</div>
  ${socialBoxes()}
  ${out.length ? `<div class="col" style="gap:8px"><h3>Sendte anmodninger</h3>${out.map(f => `<div class="li">${avatar(S.profiles[f.addressee], 36)}<div class="grow"><div class="b">${esc(pname(f.addressee))}</div><div class="tiny mut">Venter på svar</div></div><button class="btn text" data-act="fRemove" data-v="${f.id}">Annullér</button></div>`).join('')}</div>` : ''}</div>`;
}
function fhitsHtml(){
  if (S.fq.trim().length < 2) return '';
  if (!S.fhits.length) return '<span class="small mut">Ingen bruger med det navn.</span>';
  return S.fhits.map(p => {
    const rel = S.friends.find(f => otherOf(f) === p.id);
    const state = rel ? (rel.status === 'accepted' ? '<span class="tiny b up">Ven</span>' : '<span class="tiny mut">Anmodning sendt</span>') : `<button class="btn" data-act="fAdd" data-v="${esc(p.id)}" style="min-height:40px">Tilføj</button>`;
    return `<div class="li">${avatar(p, 36)}<div class="grow"><div class="b">${esc(p.display_name || p.username)}</div><div class="tiny mut">@${esc(p.username)}</div></div>${state}</div>`;
  }).join('');
}
/* ---------- vennekoder og QR-koder ---------- */
const QR_LIB = 'lib/qrcode.js'; // QR Code Generator (MIT, Kazuhiko Arase)
const JSQR_LIB = 'lib/jsQR.js'; // jsQR (Apache 2.0, Cosmo Wolfe)
function loadLib(src, name){ return window[name] ? Promise.resolve(window[name]) : new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = src; sc.async = true; sc.onload = () => window[name] ? res(window[name]) : rej(new Error('lib')); sc.onerror = () => rej(new Error('lib')); document.head.appendChild(sc); }); }
const friendLink = u => location.origin + location.pathname + '#f=' + encodeURIComponent(u);
// finder et brugernavn i det, en QR-kode indeholder (et link med #f=navn, eller bare @navn)
function codeToUser(t){
  t = String(t || '').trim();
  const m = t.match(/[#&?]f=([a-z0-9_.%]+)/i); if (m) return decodeURIComponent(m[1]).toLowerCase();
  const u = t.replace(/^@/, '').toLowerCase(); return /^[a-z0-9_.]{3,20}$/.test(u) ? u : '';
}
function vMyQr(){
  const p = S.profile || {};
  return `<div class="col">${back('Venner')}
  <div class="box col" style="align-items:center;text-align:center;gap:10px">
    ${avatar(p, 56)}<h2 style="margin:0">${esc(p.display_name || p.username || '')}</h2><span class="mut">@${esc(p.username || '')}</span>
    <div id="qrBox" class="qrbox" aria-label="QR-kode med din vennekode">${spinner('Laver QR-koden …')}</div>
    <p class="small mut" style="margin:0">Lad din ven åbne Kortscanner, gå til <b>Venner → Scan QR-kode</b> og scanne koden.</p></div>
  <div class="grid2"><button class="btn ghost" data-act="copyCode">Kopiér vennekode</button><button class="btn ghost" data-act="shareCode">Del link</button></div></div>`;
}
async function drawMyQr(){
  const box = $('#qrBox'); if (!box || !S.profile) return;
  try {
    const qrcode = await loadLib(QR_LIB, 'qrcode');
    const q = qrcode(0, 'M'); q.addData(friendLink(S.profile.username)); q.make();
    const b = $('#qrBox'); if (b) b.innerHTML = q.createSvgTag({cellSize:8, margin:3, scalable:true});
  } catch(e){ const b = $('#qrBox'); if (b) b.innerHTML = '<p class="small down">QR-koden kunne ikke laves. Tjek internetforbindelsen. Din ven kan i stedet skrive din vennekode.</p>'; }
}
let qrStream = null, qrTimer = null;
function stopQrScan(){ clearInterval(qrTimer); qrTimer = null; if (qrStream){ qrStream.getTracks().forEach(t => t.stop()); qrStream = null; } }
function vScanQr(){
  return `<div class="col">${back('Venner')}<h1>Scan vens QR-kode</h1>
  <div class="cam"><video id="qrVid" playsinline muted autoplay></video><div class="frame" style="aspect-ratio:1;height:70%"></div><div class="msg">${esc(S.qrMsg || 'Hold vennens QR-kode inden for rammen')}</div></div>
  <p class="small mut" style="margin:0">Din ven finder sin kode under <b>Venner → Min QR-kode</b>.</p></div>`;
}
async function startQrScan(){
  stopQrScan(); S.qrMsg = '';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){ S.qrMsg = 'Kameraet kan ikke bruges her. Skriv vennekoden i stedet.'; render(); return; }
  try { qrStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment', width:{ideal:1280}, height:{ideal:720}}, audio:false}); }
  catch(e){ S.qrMsg = 'Appen fik ikke lov til at bruge kameraet. Tillad kameraet i telefonens indstillinger, eller skriv vennekoden.'; render(); return; }
  if (!S.view || S.view.type !== 'scanqr'){ stopQrScan(); return; }
  const vid = $('#qrVid'); if (!vid){ stopQrScan(); return; }
  vid.srcObject = qrStream; vid.play().catch(() => {});
  let det = null; try { if ('BarcodeDetector' in window){ const f = await BarcodeDetector.getSupportedFormats(); if (f.includes('qr_code')) det = new BarcodeDetector({formats:['qr_code']}); } } catch(e){}
  let jsQR = null; if (!det){ try { jsQR = await loadLib(JSQR_LIB, 'jsQR'); } catch(e){ S.qrMsg = 'QR-læseren kunne ikke hentes. Tjek internettet.'; render(); return; } }
  const cv = document.createElement('canvas'), g = cv.getContext('2d', {willReadFrequently:true});
  let busy = false;
  qrTimer = setInterval(async () => {
    const v2 = $('#qrVid'); if (busy || !v2 || !v2.videoWidth) return; busy = true;
    try {
      let text = '';
      if (det){ const r = await det.detect(v2); if (r && r[0]) text = r[0].rawValue; }
      else { const k = Math.min(1, 640 / v2.videoWidth); cv.width = Math.round(v2.videoWidth * k); cv.height = Math.round(v2.videoHeight * k); g.drawImage(v2, 0, 0, cv.width, cv.height); const im = g.getImageData(0, 0, cv.width, cv.height); const r = jsQR(im.data, im.width, im.height, {inversionAttempts:'dontInvert'}); if (r) text = r.data; }
      if (text){
        const u = codeToUser(text);
        if (u){ stopQrScan(); if (navigator.vibrate) navigator.vibrate(60); openAddFriend(u); return; }
        S.qrMsg = 'Det er ikke en Kortscanner-vennekode.'; const m = document.querySelector('.cam .msg'); if (m) m.textContent = S.qrMsg;
      }
    } catch(e){}
    busy = false;
  }, 250);
}
async function openAddFriend(username){
  go({type:'addfriend', u:username});
  const {data} = await sb.from('profiles').select('id,username,display_name,color').eq('username', username).maybeSingle();
  if (!S.view || S.view.type !== 'addfriend' || S.view.u !== username) return;
  S.view.p = data || false; if (data) S.profiles[data.id] = S.profiles[data.id] || data;
  render();
}
function vAddFriend(){
  const v = S.view;
  if (v.p === undefined) return `<div class="col">${back('Venner')}${spinner('Finder ' + esc('@' + v.u) + ' …')}</div>`;
  if (!v.p) return `<div class="col">${back('Venner')}<div class="box col"><h2>Ingen bruger fundet</h2><p class="small mut" style="margin:0">Der er ingen med vennekoden @${esc(v.u)}.</p><button class="btn" data-act="scanQr">Scan igen</button></div></div>`;
  const p = v.p, rel = S.friends.find(f => otherOf(f) === p.id);
  const me = user && p.id === user.id;
  const action = me ? '<p class="small mut" style="margin:0">Det er din egen kode.</p>'
    : rel && rel.status === 'accepted' ? `<p class="up b" style="margin:0">I er allerede venner.</p><button class="btn ghost" data-act="openFriend" data-v="${esc(p.id)}">Se ${esc(p.display_name || p.username)}s samling</button>`
    : rel && rel.addressee === user.id ? `<button class="btn" data-act="fAccept" data-v="${esc(rel.id)}">Accepter venneanmodning</button>`
    : rel ? '<p class="small mut" style="margin:0">Du har sendt en venneanmodning. Den venter på svar.</p>'
    : `<button class="btn full" data-act="fAdd" data-v="${esc(p.id)}">Tilføj som ven</button>`;
  return `<div class="col">${back('Venner')}<div class="box col" style="align-items:center;text-align:center;gap:10px">${avatar(p, 72)}<h2 style="margin:0">${esc(p.display_name || p.username)}</h2><span class="mut">@${esc(p.username)}</span>${action}</div></div>`;
}
function vFriend(){
  const fv = S.friendView, id = S.view.id;
  if (!fv || fv.id !== id) return `<div class="col">${back('Venner')}${spinner('Henter samlingen …')}</div>`;
  const p = S.profiles[id];
  const list = fv.entries.filter(e => fv.coll === 'wish' ? e.coll === 'wish' : e.coll !== 'wish');
  const total = fv.entries.filter(e => e.coll !== 'wish').reduce((a, e) => a + value(e), 0);
  return `<div class="col">${back('Venner')}
  <div class="row">${avatar(p, 56)}<div><h1 style="font-size:24px">${esc(pname(id))}</h1><span class="small mut">${esc(puser(id))}</span></div></div>
  ${fv.hidden ? '<div class="box"><p class="mut" style="margin:0">Din ven deler ikke sin samling lige nu.</p></div>' : `
  <div class="box col" style="gap:4px"><span class="small mut">Samlingens værdi</span><span class="big">${kr(total)}</span><span class="small mut">${fv.entries.filter(e => e.coll !== 'wish').length} kort · ${fv.entries.filter(e => e.coll === 'wish').length} på ønskelisten</span></div>
  <div class="pills"><button class="pill" data-act="fvColl" data-v="have" aria-pressed="${fv.coll !== 'wish'}">Samling</button><button class="pill" data-act="fvColl" data-v="wish" aria-pressed="${fv.coll === 'wish'}">Ønskeliste</button></div>
  ${list.length ? `<div class="cards">${list.sort((a, b) => value(b) - value(a)).map(e => `<button class="tile" data-act="openCard" data-v="${esc(e.cardId)}" data-l="${esc(e.api || 'en')}">${artEl(e.image, e.name, e.qty)}<span class="name">${esc(e.name)}</span><span class="tiny mut">${esc(e.setName)} · ${esc(e.localId)}</span><b class="small">${unitValue(e) ? kr(value(e)) : '–'}</b></button>`).join('')}</div>` : '<p class="mut small">Ingen kort her.</p>'}`}
  ${fv.hidden ? '' : `<button class="btn full" data-act="trade" data-v="${esc(id)}">🔄 Foreslå et bytte</button>`}
  <button class="btn danger full" data-act="unfriend">${S.delArm ? 'Tryk igen for at fjerne som ven' : 'Fjern som ven'}</button></div>`;
}

/* --- profil og konto --- */
function vProfil(){
  const p = S.profile || {}, n = S.data.entries.length;
  return `<div class="col">${back()}
  <div class="row">${avatar(p, 64)}<div class="col" style="gap:2px"><h1 style="font-size:24px">${esc(p.display_name || p.username || 'Din profil')}</h1><span class="small mut">@${esc(p.username || '')} · ${esc(user ? user.email : '')}</span></div></div>
  <div class="box col"><h3>Profil</h3>
  <label class="f">Visningsnavn<input class="i" data-p="display_name" value="${esc(p.display_name || '')}" maxlength="40" placeholder="Valgfrit, f.eks. dit fornavn"></label>
  <div class="col" style="gap:6px"><span class="small b mut">Farve</span><div class="row wrapr">${COLORS.map(c => `<button class="swatch" data-act="color" data-v="${c}" aria-label="Vælg farve" aria-pressed="${p.color === c}" style="background:${c}"></button>`).join('')}</div></div>
  <button class="li" data-act="toggleShare" aria-pressed="${!!p.share_collection}" style="border:1px solid var(--line)"><span style="width:24px;height:24px;border-radius:6px;border:2px solid ${p.share_collection ? 'var(--acc)' : 'var(--mut)'};background:${p.share_collection ? 'var(--acc)' : 'transparent'};color:var(--accInk);display:grid;place-items:center;flex:none" aria-hidden="true">${p.share_collection ? '✓' : ''}</span><span><b>Del min samling med venner</b><br><span class="tiny mut">Venner kan se dine kort og din ønskeliste – aldrig købspriser eller noter.</span></span></button></div>
  ${badgesBox()}
  <div class="box col"><h3>Korttype</h3><p class="small mut" style="margin:0">Du samler på: <b>${esc(curGame().name)}</b>. Flere korttyper kommer senere.</p><button class="btn ghost" data-act="pickGame">Skift korttype</button></div>
  <div class="box col"><h3>Log ind</h3><p class="small mut" style="margin:0">${remembered() ? 'Du er husket på denne telefon i 7 dage efter sidste brug.' : 'Du skal logge ind igen, når appen lukkes.'}</p><button class="btn ghost" data-act="remToggle">${remembered() ? 'Glem mig på denne telefon' : 'Husk mig på denne telefon'}</button></div>
  <div class="row wrapr"><button class="btn ghost" data-act="tab" data-v="venner">Venner</button><button class="btn ghost" data-act="tab" data-v="kvit">Kvitteringer</button><button class="btn ghost" data-act="tab" data-v="noter">Beskeder</button></div>
  <div class="box col"><h3>Skift adgangskode</h3><label class="f">Ny adgangskode<input class="i" type="password" id="newPass" autocomplete="new-password" minlength="8"></label><span class="tiny mut">Mindst 8 tegn.</span><button class="btn ghost" data-act="changePass">Gem ny adgangskode</button></div>
  <div class="box col"><h3>Læg appen på hjemmeskærmen</h3><p class="small mut" style="margin:0"><b>iPhone:</b> tryk på Del-knappen i Safari og vælg “Føj til hjemmeskærm”.<br><b>Android:</b> tryk på menuen ⋮ i Chrome og vælg “Installer app”.</p></div>
  <div class="box col"><h3>Backup</h3><p class="small mut" style="margin:0">Din samling (${n} kort) ligger på din konto${S.syncErr ? ' – <b class="down">seneste gemning fejlede, prøver igen</b>' : ''}. Du kan også gemme en kopi som fil.</p>
  <button class="btn ghost" data-act="export">Gem backup-fil</button><label class="btn ghost" for="importIn">Hent fra backup-fil</label><button class="btn ghost" data-act="impOpen">Overfør kort fra en anden app</button></div>
  <div class="box col"><h3>Om data</h3><p class="small mut" style="margin:0">Kortdata, billeder og priser kommer fra <a href="https://tcgdex.dev" target="_blank" rel="noopener" style="color:var(--link)">TCGdex</a> (Cardmarket og TCGplayer). Billederne tilhører The Pokémon Company. Din konto og samling gemmes hos Supabase i EU.</p></div>
  <button class="btn ghost full" data-act="logout">Log ud</button>
  <div class="box col" style="border:1px solid var(--down)"><h3 class="down">Slet konto</h3><p class="small mut" style="margin:0">Sletter din konto, din samling og dine venskaber for altid. Kvitteringer, du har med andre, bliver hos dem.</p>
  ${S.delAcc ? `<label class="f">Skriv SLET for at bekræfte<input class="i" id="delConfirm" autocomplete="off" autocapitalize="characters"></label><button class="btn danger" data-act="deleteAccount">Slet min konto for altid</button><button class="btn text" data-act="cancelDel">Fortryd</button>` : `<button class="btn danger" data-act="armDelete">Slet min konto</button>`}</div></div>`;
}
function vNoter(){
  const inc = incomingReq(), pend = toConfirm(), notes = S.notes.slice().reverse();
  const empty = !inc.length && !pend.length && !notes.length;
  return `<div class="col">${back()}<h1>Beskeder</h1>
  ${pend.map(r => isTrade(r) ? `<button class="li" data-act="openR" data-v="${esc(r.id)}" style="border:2px solid var(--acc)"><div class="grow"><div class="b">${esc(pname(r.seller))} vil bytte kort med dig</div><div class="tiny mut">${esc(r.data.name)} · tryk for at se forslaget</div></div></button>` : `<button class="li" data-act="openR" data-v="${esc(r.id)}" style="border:2px solid var(--acc)"><div class="grow"><div class="b">${esc(pname(r.seller))} har registreret et salg til dig</div><div class="tiny mut">${esc(r.data.name)} · ${kr(r.data.total)} · tryk for at bekræfte</div></div></button>`).join('')}
  ${inc.map(f => `<button class="li" data-act="tab" data-v="venner"><div class="grow"><div class="b">${esc(pname(f.requester))} vil være venner</div><div class="tiny mut">${esc(puser(f.requester))} · tryk for at svare</div></div></button>`).join('')}
  ${notes.map(n => `<button class="li" data-act="${n.entry ? 'openEntry' : 'noop'}" data-v="${esc(n.entry || '')}" style="${n.read ? '' : 'border:1px solid var(--acc)'}"><div class="grow"><div class="b">${esc(n.text)}</div><div class="tiny mut">${esc(new Date(n.t).toLocaleString(loc()))}</div></div></button>`).join('')}
  ${empty ? '<div class="box"><p class="mut" style="margin:0">Ingen beskeder. Her kommer prisalarmer, venneanmodninger og køb, du skal bekræfte.</p></div>' : ''}
  ${notes.length ? '<button class="btn text" data-act="clearNotes">Ryd beskeder</button>' : ''}</div>`;
}


/* ---------- startside (highlights) ---------- */
const POPULAR_CARDS = ['sv08.5-161','swsh7-215','swsh7-218','sv03.5-199','base1-4','swsh11-186','swsh8-271','sv04.5-234','sv08-238','sv02-203','sv03-223','sv03.5-205'];
const POPULAR_SETS = ['sv08.5','sv03.5','swsh7','sv08','swsh12.5','base1'];
const HOME_KEY = 'kortscanner.home.v3';
const imageOk = base => new Promise(res => { if (!base) return res(false); const i = new Image(); const t = setTimeout(() => res(false), 5000); i.onload = () => { clearTimeout(t); res(true); }; i.onerror = () => { clearTimeout(t); res(false); }; i.src = base + '/low.webp'; });
const onlyWithImages = async list => { const ok = await Promise.all(list.map(c => imageOk(c.image))); return list.filter((c, i) => ok[i]); };
const isMainSet = s => !isPocket(s.id + '-0') && !/promo/i.test(s.name) && !/-c$/.test(s.id);
const cardBrief = c => { const cm = (c.pricing || {}).cardmarket || {}; return {id:c.id, name:c.name, set:c.set && c.set.name, setId:c.set && c.set.id, localId:c.localId, image:c.image || '', rarity:c.rarity || '', eur:+(cm.trend || cm.avg30 || cm.avg || 0), avg30:+(cm.avg30 || 0), tcg:tcgId(c)}; };
async function loadHome(force){
  const H = S.home;
  if (H.loading) return;
  if (!force && !H.data){ try { const c = JSON.parse(localStorage.getItem(HOME_KEY) || 'null'); if (c && Date.now() - c.t < 6 * 36e5) H.data = c.data; } catch(e){} }
  if (H.data && !force){ render(); return; }
  H.loading = true; H.err = ''; render();
  try {
    const sets = await getSets('en');
    const main = sets.filter(isMainSet);
    const recent = await Promise.all(main.slice(-8).map(s => getSet(s.id, 'en').catch(() => null)));
    const newest = recent.filter(Boolean).filter(s => s.releaseDate).sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)));
    const newSets = newest.slice(0, 6).map(s => ({id:s.id, name:s.name, date:s.releaseDate, official:s.cardCount && s.cardCount.official, total:s.cardCount && s.cardCount.total, logo:s.logo || '', serie:s.serie && s.serie.name}));
    // nye jagtkort: de sidste kort i de to nyeste sæt er typisk de sjældne specialkort
    const hotIds = []; newest.slice(0, 2).forEach(s => (s.cards || []).slice(-8).forEach(c => hotIds.push(c.id)));
    const [hotCards, popCards] = await Promise.all([
      Promise.all(hotIds.map(id => getCard(id, 'en').catch(() => null))),
      Promise.all(POPULAR_CARDS.map(id => getCard(id, 'en').catch(() => null)))]);
    const hot = (await onlyWithImages(hotCards.filter(Boolean).map(cardBrief).filter(c => c.eur > 0 && c.image))).sort((a, b) => b.eur - a.eur).slice(0, 10);
    const popular = await onlyWithImages(popCards.filter(Boolean).map(cardBrief).filter(c => c.image));
    const byId = {}; sets.forEach(s => byId[s.id] = s);
    const popSets = POPULAR_SETS.map(id => byId[id]).filter(Boolean).map(s => ({id:s.id, name:s.name, official:s.official, total:s.total}));
    H.data = {t:Date.now(), hot, popular, newSets, popSets};
    try { localStorage.setItem(HOME_KEY, JSON.stringify({t:Date.now(), data:H.data})); } catch(e){}
  } catch(e){ H.err = 'Kunne ikke hente nyheder lige nu. Tjek din internetforbindelse.'; }
  H.loading = false; render();
}
const chg = c => c.avg30 > 0 && c.eur > 0 ? (c.eur - c.avg30) / c.avg30 * 100 : null;
// startsidens pris: normalpris eller den valgte karakter (i kroner)
const hPrice = c => gradedOn(S.hf) ? (gKnown(c.tcg) ? gDkk(c.tcg, S.hf.grade) : null) : c.eur * EUR_DKK;
async function loadHomeGraded(){
  const d = S.home.data; if (!d || !gradedOn(S.hf)) return;
  const ids = d.hot.concat(d.popular).map(c => c.tcg).filter(t => t && !gKnown(t));
  if (!ids.length || gBusy) return;
  gBusy = true; render();
  await fetchGraded(ids, 8); gBusy = false; render();
}
function miniCard(c){
  if (gradedOn(S.hf)){
    const v = hPrice(c), t = c.tcg && gData(c.tcg) && gData(c.tcg).g[S.hf.grade];
    return `<button class="hcard" data-act="openCard" data-v="${esc(c.id)}" data-l="en">${artEl(c.image, c.name)}<span class="name">${esc(c.name)}</span><span class="tiny mut">${esc(c.set || '')}</span><span class="row between small"><b class="nw">${v ? kr(v) : v === null ? '…' : '–'}</b><span class="tiny b ${t && t[3] === 'down' ? 'down' : 'up'}">${esc(gradeLabel(S.hf.grade))}${t && t[3] === 'up' ? ' ↑' : t && t[3] === 'down' ? ' ↓' : ''}</span></span></button>`;
  }
  const ch = chg(c);
  return `<button class="hcard" data-act="openCard" data-v="${esc(c.id)}" data-l="en">${artEl(c.image, c.name)}<span class="name">${esc(c.name)}</span><span class="tiny mut">${esc(c.set || '')}</span><span class="row between small"><b class="nw">${kr(c.eur * EUR_DKK)}</b>${ch != null ? `<span class="tiny b ${ch >= 0 ? 'up' : 'down'}">${pct(ch)}</span>` : ''}</span></button>`;
}
function vHome(){
  const H = S.home, d = H.data, p = S.profile || {};
  const held = S.data.entries.filter(e => e.coll !== 'wish');
  const total = held.reduce((a, e) => a + value(e), 0), cnt = held.reduce((a, e) => a + (+e.qty || 1), 0);
  const with30 = held.filter(e => e.avg30 && e.eur && !(+e.manual > 0));
  const then = with30.reduce((a, e) => a + e.avg30 * EUR_DKK * (+e.qty || 1), 0), nowV = with30.reduce((a, e) => a + e.eur * EUR_DKK * (+e.qty || 1), 0);
  const ch30 = then > 0 ? (nowV - then) / then * 100 : null;
  const pend = toConfirm().length, req = incomingReq().length, alerts = S.notes.filter(n => !n.read).length;
  const movers = held.filter(e => e.avg30 && e.eur).map(e => ({e, ch:(e.eur - e.avg30) / e.avg30 * 100})).sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch)).slice(0, 3);
  const F = S.hf, okC = c => (F.serie === 'all' || serieOf(c.id) === F.serie) && (F.price === 'all' || (hPrice(c) != null && inBand(hPrice(c), F.price)));
  if (d && gradedOn(F)) setTimeout(loadHomeGraded, 0);
  let pop = d ? d.popular.filter(okC) : [];
  const hotF = d ? d.hot.filter(okC).sort((a, b) => (hPrice(b) || 0) - (hPrice(a) || 0)) : [], setsF = d ? d.newSets.filter(x => F.serie === 'all' || serieOf(x.id + '-0') === F.serie) : [];
  if (H.mode === 'up') pop = pop.filter(c => chg(c) != null).sort((a, b) => chg(b) - chg(a));
  else if (H.mode === 'down') pop = pop.filter(c => chg(c) != null).sort((a, b) => chg(a) - chg(b));
  else pop.sort((a, b) => (hPrice(b) || 0) - (hPrice(a) || 0));
  const fmtDate = s => { try { return new Date(s).toLocaleDateString(loc(), {day:'numeric', month:'short', year:'numeric'}); } catch(e){ return s; } };
  return `<div class="col">
  <h1 style="font-size:24px">Hej${p.display_name || p.username ? ' ' + esc(p.display_name || p.username) : ''}</h1>
  <button class="box col" data-act="tab" data-v="samling" style="gap:4px;border:0;text-align:left;color:var(--ink);width:100%">
    <div class="row between"><span class="small mut">Din samling</span><span class="small b" style="color:var(--link)">Se samling ›</span></div>
    <span class="big">${kr(total)}</span>
    <span class="small mut">${cnt} kort${ch30 != null ? ` · 30 dage: <b class="${ch30 >= 0 ? 'up' : 'down'}">${pct(ch30)}</b>` : ''}</span>
  </button>
  ${pend || req || alerts ? `<button class="li" data-act="tab" data-v="noter" style="border:2px solid var(--acc)"><div class="grow"><div class="b">Du har ${[pend ? pend + ' køb at bekræfte' : '', req ? req + ' venneanmodning' + (req > 1 ? 'er' : '') : '', alerts ? alerts + ' prisalarm' + (alerts > 1 ? 'er' : '') : ''].filter(Boolean).join(', ')}</div><div class="tiny mut">Tryk for at se beskeder</div></div><span class="mut">›</span></button>` : ''}
  ${!cnt ? `<div class="row wrapr"><button class="btn" data-act="tab" data-v="scan">Scan dit første kort</button><button class="btn ghost" data-act="tab" data-v="sog">Søg kort</button></div>` : ''}
  ${H.err ? `<div class="note">${esc(H.err)} <button class="btn text" data-act="homeReload">Prøv igen</button></div>` : ''}
  ${!d && H.loading ? spinner('Henter nyheder …') : ''}
  ${d ? `
  <div class="row between"><span class="small mut">${filterCount(F) ? 'Filter er slået til' : 'Nyheder og priser'}</span>${filterBtn('home', F)}</div>
  ${F.hot !== false ? `<section class="col" style="gap:8px"><div class="row between"><h2>Nye jagtkort</h2><span class="tiny mut">Fra de nyeste sæt</span></div>
    <div class="hscroll" role="list">${hotF.length ? hotF.map(miniCard).join('') : '<span class="small mut">Ingen kort matcher.</span>'}</div></section>` : ''}
  ${F.pop !== false ? `<section class="col" style="gap:8px"><h2>Populære kort</h2>
    <div class="pills" role="group" aria-label="Sortér populære kort"><button class="pill" data-act="homeMode" data-v="value" aria-pressed="${H.mode === 'value'}">Mest værdifulde</button><button class="pill" data-act="homeMode" data-v="up" aria-pressed="${H.mode === 'up'}">Stiger mest</button><button class="pill" data-act="homeMode" data-v="down" aria-pressed="${H.mode === 'down'}">Falder mest</button></div>
    <div class="hscroll" role="list">${pop.length ? pop.map(miniCard).join('') : '<span class="small mut">Ingen kort matcher.</span>'}</div>
    <span class="tiny mut">${gradedOn(F) ? `Priser er median af solgte ${esc(gradeLabel(F.grade))}-kort på eBay m.fl., omregnet til din valuta.${gLimited ? ' Dagens kvote er brugt op, så nogle kort mangler pris.' : ''}${!user ? ' Log ind for at se gradede priser.' : ''}` : 'Priser er Cardmarket trend for kort uden gradering, omregnet til din valuta. Ændringen er i forhold til 30-dages gennemsnittet.'}</span></section>` : ''}
  ${F.sets !== false ? `<section class="col" style="gap:8px"><h2>Nyeste sæt</h2>
    <div class="hscroll" role="list">${setsF.length ? '' : '<span class="small mut">Ingen sæt matcher.</span>'}${setsF.map(s => `<button class="hset" data-act="openSet" data-v="${esc(s.id)}" data-l="en"><span class="hset-logo">${s.logo ? `<img src="${esc(s.logo)}.png" alt="" loading="lazy" onerror="this.remove()">` : ''}<span>${esc(s.name)}</span></span><span class="tiny mut">${esc(s.serie || '')}</span><span class="tiny">${esc(fmtDate(s.date))} · ${esc(s.official || '?')} kort</span></button>`).join('')}</div></section>` : ''}
  ${movers.length && F.mine !== false ? `<section class="col" style="gap:8px"><h2>Dine kort, der bevæger sig</h2>${movers.map(m => `<button class="li" data-act="openEntry" data-v="${esc(m.e.id)}">${artEl(m.e.image, m.e.name)}<div class="grow"><div class="b">${esc(m.e.name)}</div><div class="tiny mut">${esc(m.e.setName)} · ${kr(unitValue(m.e))}</div></div><b class="nw ${m.ch >= 0 ? 'up' : 'down'}">${pct(m.ch)}</b></button>`).join('')}</section>` : ''}
  <section class="col" style="gap:8px"><h2>Populære sæt</h2>
    <div class="grid2">${d.popSets.map(s => `<button class="li" data-act="openSet" data-v="${esc(s.id)}" data-l="en" style="flex-direction:column;align-items:flex-start;gap:2px"><b>${esc(s.name)}</b><span class="tiny mut">${esc(s.official || '?')} kort${s.total > s.official ? ' + ' + (s.total - s.official) + ' ekstra' : ''}</span></button>`).join('')}</div></section>
  <p class="tiny mut" style="margin:0">Opdateret ${esc(new Date(d.t).toLocaleString(loc(), {hour:'2-digit', minute:'2-digit', day:'numeric', month:'short'}))} · <button class="btn text tiny" data-act="homeReload" style="min-height:32px;padding:0">Opdater nu</button></p>` : ''}
  </div>`;
}

/* ---------- render ---------- */
function render(){
  if (!user) return;
  const app = $('#app'); const v = S.view;
  if (v && v.type === 'scanqr' && qrStream && $('#qrVid')){ updateBadges(); return; } // QR-kameraet tegnes ikke om
  if (!(v && v.type === 'scanqr')) stopQrScan();
  // mens live-kameraet kører, tegnes siden ikke om (ellers blinker det)
  if (!v && !S.sheet && S.tab === 'scan' && S.scan.phase === 'live' && stream && $('#vid') && app.dataset.live === '1'){ updateBadges(); return; }
  app.dataset.live = (!v && S.tab === 'scan' && S.scan.phase === 'live') ? '1' : '';
  let html;
  if (v){ html = v.type === 'card' ? vCard() : v.type === 'entry' ? vEntry() : v.type === 'set' ? vSet() : v.type === 'sell' ? vSell() : v.type === 'receipt' ? vReceipt() : v.type === 'friend' ? vFriend() : v.type === 'myqr' ? vMyQr() : v.type === 'scanqr' ? vScanQr() : v.type === 'addfriend' ? vAddFriend() : v.type === 'boosters' ? vBoosters() : v.type === 'booster' ? vBooster() : v.type === 'calendar' ? vCalendar() : v.type === 'multi' ? vMulti() : v.type === 'grade' ? vGrade() : v.type === 'trade' ? vTrade() : v.type === 'import' ? vImport() : ''; }
  else html = ({home:vHome, scan:vScan, sog:vSog, saet:vSaet, stat:vStat, venner:vVenner, kvit:vKvit, profil:vProfil, noter:vNoter})[S.tab]?.() ?? vSamling();
  // kameraet må ikke tegnes om (det blinker og mister billedet), så vi flytter det levende video-element over i den nye side
  const oldVid = $('#vid');
  app.innerHTML = html + filterSheet();
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', !v && b.dataset.v === S.tab ? 'page' : 'false'));
  const vid = $('#vid');
  if (vid && stream){
    if (oldVid && oldVid !== vid && oldVid.srcObject === stream){ vid.replaceWith(oldVid); oldVid.play().catch(() => {}); }
    else { vid.srcObject = stream; vid.play().catch(() => {}); }
  }
  if (!v && S.tab === 'scan' && S.scan.phase === 'crop') bindCrop();
  if (v && v.type === 'myqr') drawMyQr();
  if (v && v.type === 'sell') bindSigPads();
  bindBinder();
  updateBadges();
}
function go(view){ S.view = view; S.delArm = false; render(); window.scrollTo(0, 0); }

/* ---------- kamera ---------- */
let stream = null;
async function startCam(){
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){ S.scan = {phase:'nocam', msg:'Denne browser giver ikke adgang til kameraet her. Vælg et billede i stedet.'}; render(); return; }
  S.scan = {phase:'starting'}; render();
  try {
    stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}, width:{ideal:1920}, height:{ideal:1440}}, audio:false});
    S.scan = {phase:'live'}; render();
  } catch(e){
    S.scan = {phase:'nocam', msg: e && e.name === 'NotAllowedError' ? 'Du har ikke givet appen lov til at bruge kameraet. Tillad kameraet i browserens indstillinger, eller vælg et billede.' : 'Kameraet kunne ikke startes. Du kan stadig tage eller vælge et billede.'}; render();
  }
}
function stopCam(){ if (stream){ stream.getTracks().forEach(t => t.stop()); stream = null; } }
let snapping = false;
async function snap(){
  if (snapping) return;
  let vid = $('#vid');
  if (!vid || !stream){ toast('Kameraet er ikke startet. Tryk "Start kameraet" igen.'); S.scan = {phase:'idle'}; render(); return; }
  snapping = true;
  // vent op til 2 sek. på at kameraet leverer et billede
  for (let i = 0; i < 20 && !(vid.videoWidth > 0 && vid.readyState >= 2); i++){ await new Promise(r => setTimeout(r, 100)); vid = $('#vid') || vid; }
  snapping = false;
  if (!vid.videoWidth){ toast('Kameraet er ikke klar endnu. Prøv igen om et øjeblik.'); return; }
  const cam = vid.parentElement; cam.classList.add('flash'); setTimeout(() => cam.classList.remove('flash'), 250);
  const box = vid.parentElement.getBoundingClientRect(), W = box.width, H = box.height, vw = vid.videoWidth, vh = vid.videoHeight;
  const sc = Math.max(W / vw, H / vh), ox = (W - vw * sc) / 2, oy = (H - vh * sc) / 2;
  const fh = Math.min(H * 0.84 * 1.08, H), fw = fh * 63 / 88, fx = (W - fw) / 2, fy = (H - fh) / 2;
  const sx = (fx - ox) / sc, sy = (fy - oy) / sc, sw = fw / sc, sh = fh / sc;
  const c = document.createElement('canvas'); c.width = 1100; c.height = Math.round(1100 * 88 / 63);
  c.getContext('2d').drawImage(vid, sx, sy, sw, sh, 0, 0, c.width, c.height);
  stopCam(); identify(c);
}
let cropSrc = null;
// kortet skæres ud af det fulde billede ud fra firkanten (andele af billedet: x, y, bredde, højde)
function cropGo(){
  const src = cropSrc; if (!src) return;
  const b = S.scan.box;
  if (!b || b[2] < 0.05 || b[3] < 0.05){ identify(src, true); return; }
  const sx = b[0] * src.width, sy = b[1] * src.height, sw = b[2] * src.width, sh = b[3] * src.height;
  const k = Math.min(3, Math.max(1, 1400 / sw)); const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  identify(c, true);
}
function bindCrop(){
  const wrap = $('#cropWrap'), box = $('#cropBox'); if (!wrap || wrap.dataset.bound) return; wrap.dataset.bound = '1';
  let st = null;
  const pos = ev => { const r = wrap.getBoundingClientRect(); return [Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))]; };
  const draw = (a, b) => { const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]); box.hidden = false; Object.assign(box.style, {left:x * 100 + '%', top:y * 100 + '%', width:w * 100 + '%', height:h * 100 + '%'}); return [x, y, w, h]; };
  wrap.addEventListener('pointerdown', ev => { ev.preventDefault(); st = pos(ev); wrap.setPointerCapture(ev.pointerId); });
  wrap.addEventListener('pointermove', ev => { if (st) draw(st, pos(ev)); });
  const end = ev => { if (!st) return; const bx = draw(st, pos(ev)); st = null; if (bx[2] > 0.05 && bx[3] > 0.05){ S.scan.box = bx; const btn = $('[data-act=cropGo]'); if (btn) btn.textContent = 'Find kortet'; } };
  wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
}
async function fromFile(file){
  if (!file) return;
  const url = URL.createObjectURL(file); const im = new Image();
  S.scan = {phase:'busy', msg:'Indlæser billedet …'}; S.tab = 'scan'; S.view = null; render();
  im.onload = () => {
    const k = Math.min(1, 3200 / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); stopCam();
    cropSrc = c;
    if (S.multiNext){ S.multiNext = false; window.scrollTo(0, 0); multiScan(c); return; }
    S.tab = 'scan'; S.view = null; window.scrollTo(0, 0);
    identify(c, true);
  };
  im.onerror = () => { S.scan = {phase:'result', cands:[], msg:'Billedet kunne ikke åbnes. Prøv at tage det igen.'}; render(); };
  im.src = url;
}

/* ---------- kortlæser (OCR) ---------- */
let worker = null;
async function getWorker(){
  if (worker) return worker;
  if (!window.Tesseract) throw new Error('ocr-missing');
  worker = await Tesseract.createWorker('eng');
  return worker;
}
function region(src, y0, y1, x0 = 0, x1 = 1, filter = 'grayscale(1) contrast(1.6)', width = 1600){
  const sx = src.width * x0, sy = src.height * y0, sw = src.width * (x1 - x0), sh = src.height * (y1 - y0);
  const k = Math.max(1, width / sw); const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext('2d'); g.filter = filter; g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}
const STOP = new Set(['BASIC','STAGE','HP','TRAINER','ITEM','SUPPORTER','STADIUM','EVOLVES','FROM','POKEMON','POKÉMON','ENERGY','TOOL','PUT','THIS','CARD','ONTO','ACE','SPEC']);
function guessName(text){
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  for (const l of lines){
    const words = l.replace(/[^A-Za-zÀ-ÿ'\-\s]/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !STOP.has(w.toUpperCase()));
    const keep = words.filter(w => /[a-z]/.test(w) || w.length > 2);
    if (keep.length && keep.join('').length >= 3) return keep.slice(0, 3).join(' ');
  }
  return '';
}
function guessNumber(text){
  const t = text.replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, '0').replace(/[|\\]/g, '/');
  const m = t.match(/(?:^|[^A-Za-z0-9])([A-Z]{0,3})(\d{1,3})\s?\/\s?([A-Z]{0,3})(\d{2,3})(?![0-9])/);
  if (!m) return null;
  return {pre:(m[1] || '').toUpperCase(), local:m[2], total:+m[4], text:(m[1] || '') + m[2] + '/' + (m[3] || '') + m[4]};
}
// promo-kort har numre uden skråstreg, f.eks. DP45, SM60, SWSH050, XY121, SVP 085
function guessPromo(text){
  const t = String(text || '').toUpperCase().replace(/[O](?=\d)/g, '0');
  const m = t.match(/(?:^|[^A-Z0-9])(DP|HGSS|BW|XY|SM|SWSH|SVP|NP|POP)\s?[-#]?\s?(\d{1,3})(?![0-9])/);
  if (!m) return null;
  return {pre:m[1], local:String(+m[2]), total:0, promo:true, text:m[1] + m[2]};
}
const readNum = t => guessNumber(t) || guessPromo(t);
const norm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
function nameScore(a, b){
  a = norm(a); b = norm(b); if (!a || !b) return 0;
  if (a === b) return 100; if (b.includes(a) || a.includes(b)) return 80;
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  return p * 10;
}
// enkel kvalitetskontrol af billedet: lysstyrke og skarphed i bunden, hvor nummeret står
function quality(canvas){
  try {
    const w = 240, h = Math.round(w * canvas.height / canvas.width), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(canvas, 0, 0, w, h);
    const y0 = Math.floor(h * 0.8), d = g.getImageData(0, y0, w, h - y0).data, n = d.length / 4, L = new Float32Array(n);
    let sum = 0; for (let i = 0; i < n; i++){ L[i] = 0.299 * d[i*4] + 0.587 * d[i*4+1] + 0.114 * d[i*4+2]; sum += L[i]; }
    const mean = sum / n, W = w, H = h - y0; let lap = 0, m = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++){ const i = y * W + x; const v = 4 * L[i] - L[i-1] - L[i+1] - L[i-W] - L[i+W]; lap += v * v; m++; }
    return {bright:mean, sharp: m ? lap / m : 0};
  } catch(e){ return null; }
}
// billed-sammenligning: kortets tegning (øverste halvdel) skaleres ned til 12x9 farvefelter og sammenlignes
function artVec(src, w, h){
  const c = document.createElement('canvas'); c.width = 12; c.height = 9; const g = c.getContext('2d');
  g.drawImage(src, w * 0.08, h * 0.11, w * 0.84, h * 0.42, 0, 0, 12, 9);
  const d = g.getImageData(0, 0, 12, 9).data, v = new Float32Array(12 * 9 * 3);
  let m = 0; for (let i = 0, j = 0; i < d.length; i += 4){ v[j++] = d[i]; v[j++] = d[i+1]; v[j++] = d[i+2]; }
  for (const x of v) m += x; m /= v.length; let sd = 0; for (const x of v) sd += (x - m) ** 2; sd = Math.sqrt(sd / v.length) || 1;
  for (let i = 0; i < v.length; i++) v[i] = (v[i] - m) / sd;
  return v;
}
async function visualRank(canvas, cands, onStep){
  if (cands.length < 2) return cands;
  const me = artVec(canvas, canvas.width, canvas.height);
  const list = cands.slice(0, 150), dist = {};
  for (let i = 0; i < list.length; i += 12){
    await Promise.all(list.slice(i, i + 12).map(async c => {
      if (!c.image) return;
      try { const b = await fetch(c.image + '/low.webp', {mode:'cors'}).then(r => r.ok ? r.blob() : null); if (!b) return; const bm = await createImageBitmap(b); const v = artVec(bm, bm.width, bm.height); let d = 0; for (let k = 0; k < v.length; k++) d += (v[k] - me[k]) ** 2; dist[c.id] = d; } catch(e){}
    }));
    if (onStep) onStep(Math.min(list.length, i + 12), list.length);
  }
  if (!Object.keys(dist).length) return cands;
  const ranked = list.slice().sort((a, b) => (dist[a.id] ?? 1e9) - (dist[b.id] ?? 1e9));
  if (ranked[0] && dist[ranked[0].id] != null) ranked[0].best = true;
  return ranked.concat(cands.slice(150));
}
/* ---------- AI-scanning (Google Gemini via vores server-funktion "scan") ---------- */
async function loadScanUsage(){
  if (!sb || !user) return;
  try { const res = await sb.functions.invoke('scan', {body:{usage:true}}); const d = res && res.data; if (d && d.limit){ S.scanUsage = {used:d.used, limit:d.limit}; S.scanModes = d.modes || []; if (S.tab === 'scan' && !S.view) render(); } } catch(e){}
}
const usageLine = () => { const u = S.scanUsage; if (!u) return ''; const left = Math.max(0, u.limit - u.used); return `<span class="tiny mut" style="text-align:center">AI-scanninger denne måned: ${u.used.toLocaleString(loc())} af ${u.limit.toLocaleString(loc())} brugt${left ? '' : ' – resten af måneden bruges den simple tekstlæser'}</span>`; };
async function aiScan(canvas){
  if (!sb || !user) return {err:'login'};
  const k = Math.min(1, 1600 / Math.max(canvas.width, canvas.height)), c = document.createElement('canvas');
  c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  try {
    const res = await Promise.race([sb.functions.invoke('scan', {body:{image:c.toDataURL('image/jpeg', 0.85)}}), new Promise(r => setTimeout(() => r({data:{error:'timeout'}}), 25000))]);
    const d = res && res.data; if (!d) return {err:'net'};
    if (d.used != null) S.scanUsage = {used:d.used, limit:d.limit};
    if (d.error) return {err:String(d.error)};
    return d.card && d.card.name ? {card:d.card} : {err:'nocard'};
  } catch(e){ return {err:'net'}; }
}
const baseName = n => String(n || '').replace(/\b(LV\.?\s?X|LEVEL[- ]UP)\b/ig, '').replace(/[★☆δ]/g, '').replace(/\s+/g, ' ').trim();
async function aiCandidates(ai, lang, canvas){
  const found = [], seen = new Set();
  const add = c => { if (c && !seen.has(c.id) && !isPocket(c.id)){ seen.add(c.id); S.cardCache[ck(c.id, lang)] = c; found.push(c); } };
  const num = ai.number ? readNum(String(ai.number)) : null;
  const sets = await getSets(lang);
  const sn = norm(ai.set);
  const setHits = sn ? sets.filter(x => { const a = norm(x.name); return a && (a === sn || a.includes(sn) || sn.includes(a)); }).slice(0, 4) : [];
  if (num){
    const locals = [...new Set([num.pre + num.local, num.pre + String(+num.local), num.pre + num.local.padStart(2, '0'), num.pre + num.local.padStart(3, '0'), num.local])];
    // 1) sættet AI'en nævner + nummeret
    for (const st of setHits){ for (const l of locals){ add(await api('/sets/' + encodeURIComponent(st.id) + '/' + encodeURIComponent(l), lang).catch(() => null)); } }
    // 2) promo-numre (DP45, SWSH050 ...)
    if (!found.length && num.pre){ for (const l of locals.filter(x => /^[A-Z]/.test(x))){ const r = await api('/cards?localId=eq:' + encodeURIComponent(l), lang).catch(() => null); for (const b of (r || []).slice(0, 6)) add(await getCard(b.id, lang).catch(() => null)); } }
    // 3) alle sæt med det rigtige antal kort
    if (!found.length && num.total){ const hits = sets.filter(x => x.official === num.total || (num.pre && x.total === num.total)).slice(0, 30); const got = await Promise.all(hits.flatMap(x => locals.slice(0, 3).map(l => api('/sets/' + encodeURIComponent(x.id) + '/' + encodeURIComponent(l), lang).catch(() => null)))); got.forEach(add); }
  }
  let list = found.map(c => ({id:c.id, name:c.name, image:c.image, setName:c.set && c.set.name, localId:c.localId}));
  const bn = baseName(ai.name);
  if (list.length > 1){ const good = list.filter(c => nameScore(bn, baseName(c.name)) >= 80); if (good.length) list = good; }
  if (list.length === 1 && nameScore(bn, baseName(list[0].name)) >= 80) list[0].sure = true;
  // 4) navnesøgning + billedsammenligning
  if (!list.length || (list.length && nameScore(bn, baseName(list[0].name)) < 80)){
    const words = bn.split(' ').filter(Boolean);
    for (const q of [...new Set([ai.name, bn, words.slice(0, 2).join(' '), words[0]].filter(Boolean))]){
      const r = await api('/cards?name=' + encodeURIComponent(q), lang).catch(() => null);
      let l2 = (r || []).filter(c => !isPocket(c.id));
      if (!l2.length) continue;
      if (num) l2.sort((a, b) => ((b.localId === num.local || b.localId === num.pre + num.local) ? 1 : 0) - ((a.localId === num.local || a.localId === num.pre + num.local) ? 1 : 0));
      list = list.concat(l2.slice(0, 150).map(c => ({id:c.id, name:c.name, image:c.image, localId:c.localId})).filter(c => !list.some(x => x.id === c.id)));
      break;
    }
  }
  return list;
}
async function identify(canvas, photo){
  const lang = S.lang;
  S.scan = {phase:'busy', img:canvas.toDataURL('image/jpeg', 0.7), msg:'Gør kortlæseren klar (første gang tager det lidt tid) …', lang}; render();
  try {
    // først AI'en – den kan se hele kortet, også med glans og holo
    S.scan.msg = 'AI kigger på kortet …'; render();
    const air = await aiScan(canvas);
    if (air.card && (+air.card.confidence || 0) >= 0.25){
      const ai = air.card; S.scan.msg = 'Finder ' + ai.name + ' …'; render();
      let cands = await aiCandidates(ai, lang, canvas);
      if (cands.length > 1 && !cands[0].sure){ S.scan.msg = 'Sammenligner med kortbilleder …'; render(); cands = await visualRank(canvas, cands); }
      cands = cands.slice(0, 40);
      if (cands.length){
        S.scan = {phase:'result', lang, cands, img:S.scan.img, ai:true, guess:{name:ai.name, num:ai.number, set:ai.set}};
        if (cands.length === 1 || cands[0].sure){ openCard(cands[0].id, lang); return; }
        render(); return;
      }
    }
    S.scan.aiErr = air.err || (air.card ? 'lowconf' : '');
    const w = await getWorker();
    S.scan.msg = 'Læser kortet …'; render();
    const bottom = await w.recognize(region(canvas, 0.86, 1));
    const top = lang === 'en' ? await w.recognize(region(canvas, 0, 0.16)) : {data:{text:''}};
    let num = readNum(bottom.data.text), name = guessName(top.data.text); const topRaw = top.data.text || '';
    if (!num){ const left = await w.recognize(region(canvas, 0.84, 1, 0, 0.55)); num = readNum(left.data.text); }
    if (!num){ const z = await w.recognize(region(canvas, 0.88, 0.99, 0, 0.45, 'grayscale(1) contrast(2.5) brightness(1.1)', 2200)); num = readNum(z.data.text); }
    if (!num && photo){
      // telefonens eget foto: kortet ligger et sted i billedet, så hele billedet læses
      S.scan.msg = 'Læser hele billedet …'; render();
      const all = await w.recognize(region(canvas, 0, 1, 0, 1, 'grayscale(1) contrast(1.8)', Math.min(2400, Math.max(1600, canvas.width))));
      num = readNum(all.data.text);
      if (!name) name = guessName(all.data.text);
    }
    S.scan.msg = 'Finder kortet …'; render();
    let cands = [];
    if (num){
      const sets = await getSets(lang);
      const hits = sets.filter(s => s.official === num.total || (num.pre && s.total === num.total));
      const locals = [...new Set([num.pre + num.local, num.pre + String(+num.local), num.pre + num.local.padStart(3, '0'), num.local])];
      const tries = []; hits.slice(0, 30).forEach(s => locals.forEach(l => tries.push({s, l})));
      const found = await Promise.all(tries.map(t => api('/sets/' + encodeURIComponent(t.s.id) + '/' + encodeURIComponent(t.l), lang).catch(() => null)));
      if (num.pre){
        for (const l of [...new Set([num.pre + num.local, num.pre + num.local.padStart(2, '0'), num.pre + num.local.padStart(3, '0')])]){
          const byId = await api('/cards?localId=eq:' + encodeURIComponent(l), lang).catch(() => null);
          for (const b of (byId || []).filter(x => !isPocket(x.id)).slice(0, 6)){ const full = await getCard(b.id, lang).catch(() => null); if (full) found.push(full); }
        }
      }
      const seen = new Set();
      found.forEach(c => { if (c && !seen.has(c.id)){ seen.add(c.id); S.cardCache[ck(c.id, lang)] = c; cands.push({id:c.id, name:c.name, image:c.image, setName:c.set && c.set.name, localId:c.localId}); } });
      if (name) cands.sort((a, b) => nameScore(name, b.name) - nameScore(name, a.name));
      if (name && cands.length > 1 && nameScore(name, cands[0].name) >= 80) cands = cands.filter(c => nameScore(name, c.name) >= 80);
    }
    if (!cands.length && name && lang === 'en'){
      const words = name.split(/\s+/).filter(w => w.length >= 3);
      for (const q of [name, words.slice(0, 2).join(' '), words[0]].filter((x, i, a) => x && a.indexOf(x) === i)){
        const r = await api('/cards?name=' + encodeURIComponent(q), lang).catch(() => null);
        let list = (r || []).filter(c => !isPocket(c.id));
        // rangér efter hvor godt kortets fulde navn passer med det, der står øverst på kortet (f.eks. "Charizard G LV.X")
        const raw = ' ' + topRaw.toUpperCase().replace(/[^A-Z0-9]+/g, ' ') + ' ';
        const sc = c => { const parts = String(c.name).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' '); let v = 0; parts.forEach(w => { if (raw.includes(' ' + w + ' ')) v += w.length >= 3 ? 3 : 2; else v -= 1; }); if (num && (c.localId === num.local || c.localId === num.pre + num.local)) v += 20; return v; };
        list.sort((a, b) => sc(b) - sc(a));
        if (list.length){ cands = list.slice(0, 150).map(c => ({id:c.id, name:c.name, image:c.image, localId:c.localId})); break; }
      }
    }
    const aiErr = S.scan.aiErr;
    const q = quality(canvas);
    const why = !q ? '' : q.bright < 55 ? ' Billedet er for mørkt – find mere lys.' : q.bright > 235 ? ' Billedet er overbelyst – undgå genskin fra lampen.' : q.sharp < 40 ? ' Billedet er uskarpt – hold telefonen stille og lidt længere væk, så den kan fokusere.' : '';
    if (cands.length > 1){ S.scan.msg = 'Sammenligner med kortbilleder …'; render(); cands = await visualRank(canvas, cands, (a, b) => { S.scan.msg = `Sammenligner med kortbilleder (${a}/${b}) …`; const m = document.querySelector('#app .spin'); if (m && m.parentElement) m.parentElement.lastChild.textContent = S.scan.msg; }); }
    cands = cands.slice(0, 40);
    S.scan = {phase:'result', lang, cands, img:S.scan.img, guess:{name, num: num && num.text},
      msg: (aiErr === 'month_limit' ? 'Månedens AI-scanninger er brugt, så appen brugte den simple tekstlæser. ' : aiErr === 'quota' ? 'AI-scanneren har brugt dagens gratis kvote, så appen brugte den simple tekstlæser. ' : aiErr && !['missing_key','login'].includes(aiErr) ? 'AI-scanneren svarede ikke, så appen brugte den simple tekstlæser. ' : '') + (num ? `Appen læste nummeret ${num.text}, men fandt intet kort med det nummer.` : name ? `Appen kunne ikke læse nummeret i bunden af kortet (den læste navnet "${name}").` : 'Appen kunne ikke læse nummeret i bunden af kortet.') + why};
    if (cands.length === 1){ go({type:'card', id:cands[0].id, lang}); return; }
  } catch(e){
    console.error('scan', e);
    S.scan = {phase:'result', lang, cands:[], img:S.scan && S.scan.img, msg: e && e.message === 'ocr-missing' ? 'Kortlæseren kunne ikke hentes. Tjek din internetforbindelse og genindlæs appen.' : 'Der skete en fejl under læsningen (' + String(e && (e.message || e)).slice(0, 80) + '). Tjek din internetforbindelse og prøv igen.'};
  }
  render();
}

/* ---------- søgning ---------- */
// Smart søgning: hele kortlisten (ca. 24.000 engelske kort) hentes én gang og gemmes,
// så appen selv kan søge med stavefejl ("chariard"), nøgleord ("promo", "mega", "ex") , sæt-navne og numre.
const IDX_CACHE = 'kortscanner-index-v1', IDX_URL = 'https://api.tcgdex.net/v2/en/cards';
let IDX = null, IDXP = null;
async function loadIndex(){
  if (IDX) return IDX; if (IDXP) return IDXP;
  IDXP = (async () => {
    let list = null;
    try {
      const c = await caches.open(IDX_CACHE); const hit = await c.match(IDX_URL);
      if (hit && Date.now() - (+hit.headers.get('x-t') || 0) < 3 * 864e5) list = await hit.json();
      if (!list){ const r = await fetch(IDX_URL); const t = await r.text(); list = JSON.parse(t); c.put(IDX_URL, new Response(t, {headers:{'content-type':'application/json', 'x-t':String(Date.now())}})).catch(() => {}); }
    } catch(e){ if (!list){ const r = await fetch(IDX_URL); list = await r.json(); } }
    const sets = await getSets('en').catch(() => []); const sn = {}, order = {}, off = {}; sets.forEach((x, i) => { sn[x.id] = x.name; order[x.id] = i; off[x.id] = x.official || 0; });
    const words = s => String(s || '').toLowerCase().replace(/[δ]/g, ' delta ').replace(/[☆★]/g, ' star ').replace(/[^a-z0-9/]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    IDX = list.filter(c => !isPocket(c.id)).map(c => { const sid = setOf(c.id), setName = sn[sid] || ''; return {id:c.id, localId:c.localId, name:c.name, image:c.image, setName, nw:words(c.name), sw:words(setName), promo:/promo/i.test(setName), ord:order[sid] ?? -1, off:off[sid] || 0, loc:String(c.localId || '').toLowerCase().replace(/^0+(?=\d)/, '')}; });
    return IDX;
  })();
  try { return await IDXP; } finally { IDXP = null; }
}
function lev(a, b, max){
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({length:b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++){ const cur = [i]; let best = i; for (let j = 1; j <= b.length; j++){ cur[j] = Math.min(prev[j] + 1, cur[j-1] + 1, prev[j-1] + (a[i-1] === b[j-1] ? 0 : 1)); best = Math.min(best, cur[j]); } if (best > max) return max + 1; prev = cur; }
  return prev[b.length];
}
// hvor godt et søgeord passer til et ord på kortet (0 = slet ikke)
function wordScore(t, w){
  if (t === w) return 10;
  if (t.length >= 2 && w.startsWith(t)) return t.length >= 3 ? 8 : 5;
  if (t.length >= 4 && t[0] === w[0]){ const m = t.length >= 7 ? 2 : 1; if (lev(t, w, m) <= m) return 6; if (t.length >= 5 && w.length > t.length && lev(t, w.slice(0, t.length), 1) <= 1) return 5; }
  return 0;
}
const KEY_ALIAS = {lvx:['lv','x'], 'lv.x':['lv','x'], vmax:['vmax'], vstar:['vstar'], fullart:[], shiny:['shiny'], delta:['delta']};
function smartSearch(idx, q){
  let toks = q.toLowerCase().replace(/[δ]/g, ' delta ').replace(/[☆★]/g, ' star ').replace(/[^a-z0-9/.\s-]+/g, ' ').replace(/[-.](?![a-z0-9])/g, ' ').trim().split(/\s+/).filter(Boolean);
  let wantPromo = false, wantMega = false; const nums = [], terms = []; let total = 0;
  toks.forEach(t => {
    t = t.replace(/\.$/, '');
    if (/^promo(s)?$/.test(t)) wantPromo = true;
    else if (t === 'mega') wantMega = true;
    else if (/^\d{1,3}\/\d{1,3}$/.test(t)){ nums.push(t.split('/')[0].replace(/^0+(?=\d)/, '')); total = +t.split('/')[1]; }
    else if (/^\d{1,3}$/.test(t)) nums.push(t.replace(/^0+(?=\d)/, ''));
    else if (/^[a-z]{1,5}\d{1,3}[a-z]?$/.test(t) && !/^(v|gx|ex)$/.test(t)) nums.push(t.replace(/^([a-z]+)0+(?=\d)/, '$1'));
    else if (KEY_ALIAS[t.replace('.', '')]) terms.push(...KEY_ALIAS[t.replace('.', '')]);
    else terms.push(t);
  });
  if (!terms.length && !nums.length && !wantPromo && !wantMega) return [];
  // ordforråd: beregn hver ords match én gang
  const cacheN = {}, ws = (t, w) => { const k = t + '|' + w; return k in cacheN ? cacheN[k] : (cacheN[k] = wordScore(t, w)); };
  const out = [];
  for (const c of idx){
    let sc = 0, miss = 0;
    for (const t of terms){
      let best = 0; for (const w of c.nw){ const v = ws(t, w); if (v > best) best = v; if (best === 10) break; }
      if (best < 5){ let sb2 = 0; for (const w of c.sw){ const v = ws(t, w); if (v > sb2) sb2 = v; } if (sb2 >= 5) best = Math.max(best, sb2 * 0.5); }
      if (best >= 2.5) sc += best; else miss++;
    }
    if (nums.length){ const hit = nums.some(n => c.loc === n || c.loc === n.replace(/^([a-z]+)/, '$1')); if (hit){ sc += 12; if (total && c.off === total) sc += 10; } else if (!terms.length) continue; else miss += 0.5; }
    if (wantPromo){ if (c.promo) sc += 6; else miss += 0.7; }
    if (wantMega){ if (c.nw[0] === 'mega' || c.nw[0] === 'm') sc += 8; else miss += 1; }
    if (sc <= 0) continue;
    sc -= miss * 9;
    sc -= Math.max(0, c.nw.length - terms.length) * 0.6; // kortere navne først ("Blastoise ex" før "Blastoise & Piplup GX")
    sc += (c.ord >= 0 ? c.ord : 0) * 0.002; // nyere sæt lidt højere ved lige stilling
    if (c.image) sc += 0.5;
    out.push([sc, miss, c]);
  }
  const perfect = out.filter(x => x[1] === 0);
  const pool = perfect.length ? perfect : out.filter(x => x[1] <= 1);
  const res = pool.sort((a, b) => b[0] - a[0]).slice(0, 200).map(x => x[2]);
  res.perfect = perfect.length > 0;
  return res;
}
// søg i angreb, evner og kunstner (bruges når navnet ikke giver noget)
async function textSearch(q, idx){
  const phrase = q.trim().replace(/["\\*]/g, '');
  if (phrase.length < 4) return [];
  const out = [], seen = new Set(), byId = {}; idx.forEach(c => byId[c.id] = c);
  const add = c => { if (c && !seen.has(c.id)){ seen.add(c.id); out.push(c); } };
  try { const ill = await api('/cards?illustrator=like:' + encodeURIComponent(phrase) + '&pagination:itemsPerPage=60', 'en'); (ill || []).forEach(x => add(byId[x.id])); } catch(e){}
  const r = await ptGet('https://api.pokemontcg.io/v2/cards?pageSize=60&q=' + encodeURIComponent(`attacks.name:"${phrase}*" OR abilities.name:"${phrase}*"`));
  ((r && r.data) || []).forEach(x => { add(byId[x.id] || idx.find(c => c.loc === String(x.number || '').toLowerCase() && c.nw.join(' ') === String(x.name || '').toLowerCase().replace(/-/g, ' ').replace(/[^a-z0-9 ]/g, '').trim())); });
  return out;
}
let searchT, searchN = 0;
function doSearch(q){
  clearTimeout(searchT);
  const s = S.search; s.q = q; s.lang = S.lang;
  const min = 2;
  if (q.trim().length < min && !S.sf.rarity){ s.results = null; s.err = ''; s.busy = false; const r = $('#results'); if (r) r.innerHTML = resultsHtml(); return; }
  searchT = setTimeout(async () => {
    const n = ++searchN, lang = S.lang; s.busy = true; s.err = ''; const r0 = $('#results'); if (r0) r0.innerHTML = resultsHtml();
    try {
      if (lang === 'en' && !S.sf.rarity && q.trim().length >= 2){
        // smart søgning i hele kortlisten
        const idx = await loadIndex(); if (n !== searchN) return;
        let list = smartSearch(idx, q);
        s.textHits = false;
        if (list.length < 3 || !list.perfect){ const extra = await textSearch(q, idx); if (n !== searchN) return; if (extra.length){ list = list.perfect ? list.concat(extra.filter(c => !list.includes(c))) : extra.concat(list.filter(c => !extra.includes(c))); s.textHits = true; } }
        s.results = list.map(c => ({id:c.id, localId:c.localId, name:c.name, image:c.image, setName:c.setName})); s.lang = lang;
        s.busy = false; const rr = $('#results'); if (rr) rr.innerHTML = resultsHtml();
        enrichSearch(); return;
      }
      const params = [];
      if (q.trim().length >= min) params.push('name=' + encodeURIComponent(q.trim()));
      if (S.sf.rarity) params.push('rarity=' + encodeURIComponent(S.sf.rarity));
      if (!params.some(p => p.startsWith('name='))) params.push('pagination:itemsPerPage=250');
      const [res, sets] = await Promise.all([api('/cards?' + params.join('&'), lang), getSets(lang).catch(() => [])]);
      if (n !== searchN) return;
      const names = {}; (sets || []).forEach(x => names[x.id] = x.name);
      const list = (res || []).filter(c => lang !== 'en' || !isPocket(c.id)).map(c => ({...c, setName: names[setOf(c.id)] || ''}));
      s.results = list.filter(c => c.image).concat(list.filter(c => !c.image)); s.lang = lang;
    } catch(e){ if (n !== searchN) return; s.err = 'Kunne ikke søge lige nu. Tjek din internetforbindelse.'; s.results = null; }
    s.busy = false; const r = $('#results'); if (r) r.innerHTML = resultsHtml();
    enrichSearch();
  }, 400);
}
async function loadRarities(lang){ if (S.rarities[lang]) return; try { S.rarities[lang] = (await api('/rarities', lang)) || []; } catch(e){ S.rarities[lang] = []; } if (S.sheet) render(); }
let fqT;
function friendSearch(q){
  S.fq = q; clearTimeout(fqT);
  const box = () => { const b = $('#fhits'); if (b) b.innerHTML = fhitsHtml(); };
  if (q.trim().length < 2){ S.fhits = []; box(); return; }
  fqT = setTimeout(async () => {
    const {data} = await sb.from('profiles').select('id,username,display_name,color').ilike('username', q.trim().toLowerCase().replace(/^@/, '').replace(/[%_]/g, '') + '%').limit(10);
    S.fhits = (data || []).filter(p => p.id !== user.id); S.fhits.forEach(p => S.profiles[p.id] = S.profiles[p.id] || p); box();
  }, 300);
}
let bqT;
function buyerSearch(q){
  S.sell.q = q; clearTimeout(bqT);
  const box = () => { const b = $('#hits'); if (b) b.innerHTML = hitsHtml(); };
  if (q.trim().length < 2){ S.sell.hits = []; box(); return; }
  bqT = setTimeout(async () => {
    const {data} = await sb.from('profiles').select('id,username,display_name,color').ilike('username', q.trim().toLowerCase().replace(/^@/, '').replace(/[%_]/g, '') + '%').limit(8);
    S.sell.hits = (data || []).filter(p => p.id !== user.id); S.sell.hits.forEach(p => S.profiles[p.id] = S.profiles[p.id] || p); box();
  }, 300);
}

/* ---------- handlinger ---------- */
async function openCard(id, lang){
  lang = lang || 'en';
  go({type:'card', id, lang});
  if (!cached(id, lang)){ try { await getCard(id, lang); } catch(e){ toast('Kunne ikke hente kortet.'); } if (S.view && S.view.id === id) render(); }
  if (await ptcgFill(cached(id, lang), lang)){ if (S.view && S.view.id === id) render(); }
  const t = tcgId(cached(id, lang));
  if (t && !gKnown(t) && user){ gBusy = true; render(); await fetchGraded([t], 1); gBusy = false; if (S.view && S.view.id === id) render(); }
}
async function openEntry(id){
  const e = entry(id); go({type:'entry', id});
  if (e && !cached(e.cardId, e.api)){ try { const c = await getCard(e.cardId, e.api); if (c){ applyPrice(e, c); save(); } } catch(x){} if (S.view && S.view.id === id) render(); }
  if (e){ const c = cached(e.cardId, e.api); if (await ptcgFill(c, e.api)){ applyPrice(e, c); save(); if (S.view && S.view.id === id) render(); } }
  if (e && !e.tcg){ const c = cached(e.cardId, e.api); const t = tcgId(c); if (t){ e.tcg = t; save(); } }
  if (e && e.tcg && user){
    if (!gKnown(e.tcg)){ gBusy = true; render(); await fetchGraded([e.tcg], 1); gBusy = false; }
    if (applyGraded(e)) save();
    if (S.view && S.view.id === id) render();
  }
}
async function openSet(id, lang){ lang = lang || 'en'; go({type:'set', id, lang, missing:false}); if (!S.setCache[ck(id, lang)]){ try { await getSet(id, lang); } catch(e){ toast('Kunne ikke hente sættet.'); } if (S.view && S.view.id === id) render(); } }
async function openFriend(id){
  S.friendView = null; go({type:'friend', id});
  const {data, error} = await sb.rpc('friend_collection', {friend:id});
  S.friendView = {id, coll:'have', entries:(data || []).filter(x => x && !x.meta), hidden: !error && (!data || !data.length) && S.profiles[id] && S.profiles[id].share_collection === false};
  if (S.view && S.view.id === id) render();
}
// hurtig tilføjelse med "+" øverst til højre: 1 stk. i Binderen, ikke gradet, Near Mint
function quickAdd(){
  const {id, lang} = S.view, c = cached(id, lang); if (!c) return;
  const vars = Object.keys(c.variants || {}).filter(k => c.variants[k] && VARIANTS[k]);
  const e = {id:uid(), cardId:c.id, api:lang || 'en', name:c.name, setId:c.set && c.set.id, setName:c.set && c.set.name, localId:c.localId, official:c.set && c.set.cardCount && c.set.cardCount.official,
    image:c.image || '', rarity:c.rarity || '', game:curGame().id, coll:'binder', qty:1, cond:'Near Mint', variant:vars[0] || 'normal', lang:lang === 'ja' ? 'Japansk' : 'Engelsk', buy:0, manual:0, note:'', added:new Date().toISOString()};
  applyPrice(e, c);
  S.data.entries.push(e); save(); render();
  toast(c.name + ' er lagt i Binderen.');
}
function addCard(){
  const {id, lang} = S.view, c = cached(id, lang); if (!c) return;
  const e = {id:uid(), cardId:c.id, api:lang || 'en', name:c.name, setId:c.set && c.set.id, setName:c.set && c.set.name, localId:c.localId, official:c.set && c.set.cardCount && c.set.cardCount.official,
    image:c.image || '', rarity:c.rarity || '', game:curGame().id, coll:$('#aColl').value, qty:Math.max(1, parseInt($('#aQty').value) || 1), cond:$('#aCond').value, variant:$('#aVar').value, lang:$('#aLang').value,
    buy:Math.max(0, fromCur(parseFloat($('#aBuy').value) || 0)), manual:0, note:'', added:new Date().toISOString()};
  if ($('#aCo').value){ e.grade = {co:$('#aCo').value, g:$('#aG').value}; e.cond = 'Gradet (PSA/BGS/CGC)'; }
  applyPrice(e, c); applyGraded(e);
  S.data.entries.push(e); save();
  toast(e.name + ' er lagt i ' + collName(e.coll) + '.');
  S.scan = {phase:'idle'}; S.tab = 'samling'; openEntry(e.id);
}
async function doSell(){
  const sl = S.sell, e = entry(sl.id); const unit = +sl.price || 0; if (!e || !unit || !sl.got) return;
  const d = new Date(), code = Math.random().toString(36).slice(2, 6).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const base = {no:'KS-' + d.toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 5).toUpperCase(), code, date:d.toLocaleDateString(loc()),
    name:e.name, cardId:e.cardId, api:e.api || 'en', setId:e.setId, setName:e.setName, localId:e.localId, official:e.official, rarity:e.rarity, variant:e.variant, image:e.image, cond:e.cond, qty:sl.qty, unit, total:unit * sl.qty, method:sl.method};
  if (!sl.sigSeller || (sl.mode !== 'app' && !sl.sigBuyer)) return;
  // underskrifter + kontrolkode (et fingeraftryk af kvitteringen og underskrifterne – ændres noget, passer koden ikke)
  base.sign = {seller:sl.sigSeller, sellerAt:sl.sigSellerAt, buyer:sl.sigBuyer || null, buyerAt:sl.sigBuyer ? sl.sigBuyerAt : null};
  try { base.signHash = (await sha(JSON.stringify([base.no, base.code, base.name, base.qty, base.unit, base.total, base.method, base.sign.seller, base.sign.buyer, base.sign.sellerAt, base.sign.buyerAt]))).slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1-'); } catch(x){}
  if (sl.mode === 'app'){
    if (!sl.buyer) return;
    const row = {id:uid(), seller:user.id, buyer:sl.buyer, data:base, status:'pending'};
    const btn = $('[data-act="doSell"]'); if (btn){ btn.disabled = true; btn.textContent = 'Gemmer …'; }
    const {error} = await sb.from('receipts').insert(row);
    if (error){ toast('Kunne ikke gemme kvitteringen. Tjek forbindelsen og prøv igen.'); render(); return; }
    S.receipts.unshift({...row, created_at:new Date().toISOString()});
    const left = (+e.qty || 1) - sl.qty; if (left > 0) e.qty = left; else S.data.entries = S.data.entries.filter(x => x.id !== e.id);
    save(); S.sell = null; toast('Salget er registreret. ' + pname(row.buyer) + ' skal bekræfte i sin app.'); go({type:'receipt', kind:'app', id:row.id});
  } else {
    const s = {id:uid(), ...base, buyer:sl.buyerName.trim(), email:sl.email.trim()};
    S.data.sold.push(s);
    const left = (+e.qty || 1) - sl.qty; if (left > 0) e.qty = left; else S.data.entries = S.data.entries.filter(x => x.id !== e.id);
    save(); S.sell = null; toast('Salget er registreret.'); go({type:'receipt', kind:'local', id:s.id});
  }
}
async function answerReceipt(ok){
  const row = S.receipts.find(x => x.id === S.view.id); if (!row) return;
  const {error} = await sb.from('receipts').update({status: ok ? 'confirmed' : 'rejected'}).eq('id', row.id);
  if (error){ toast('Kunne ikke gemme dit svar. Måske har du allerede svaret – genindlæs appen.'); return; }
  row.status = ok ? 'confirmed' : 'rejected';
  if (ok){
    const d = row.data;
    const e = {id:uid(), cardId:d.cardId, api:d.api || 'en', name:d.name, setId:d.setId, setName:d.setName, localId:d.localId, official:d.official, image:d.image || '', rarity:d.rarity || '', game:d.game || 'pokemon', coll:'binder', qty:d.qty, cond:d.cond || 'Near Mint', variant:d.variant || 'normal', lang:'Engelsk', buy:d.unit, manual:0, note:'Købt af ' + pname(row.seller) + ' (' + d.no + ')', added:new Date().toISOString()};
    S.data.entries.push(e); save();
    try { const c = await getCard(e.cardId, e.api); if (c){ applyPrice(e, c); save(); } } catch(x){}
    toast('Købet er bekræftet, og kortet ligger i din Binder.');
  } else toast('Du har afvist handlen.');
  render();
}
function exportData(){
  const blob = new Blob([JSON.stringify({app:'kortscanner', v:2, exported:new Date().toISOString(), ...S.data}, null, 1)], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'kortscanner-backup-' + isoDay() + '.json';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Backup-filen er gemt.');
}
function importData(file){
  if (!file) return; const r = new FileReader();
  r.onload = () => { try { const d = JSON.parse(r.result); if (!Array.isArray(d.entries)) throw 0;
      const have = new Set(S.data.entries.map(e => e.id)); let n = 0;
      d.entries.forEach(e => { if (e && e.id && e.cardId && !have.has(e.id)){ if (!e.api) e.api = 'en'; S.data.entries.push(e); n++; } });
      const hs = new Set(S.data.sold.map(s => s.id)); (d.sold || []).forEach(s => { if (s && s.id && !hs.has(s.id)) S.data.sold.push(s); });
      save(); render(); toast(n + ' kort hentet fra backup.'); }
    catch(e){ toast('Filen er ikke en gyldig Kortscanner-backup.'); } };
  r.readAsText(file);
}
async function saveProfile(patch){
  Object.assign(S.profile, patch); S.profiles[user.id] = S.profile; render();
  const {error} = await sb.from('profiles').update(patch).eq('id', user.id);
  if (error) toast('Kunne ikke gemme din profil.');
}

document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b || !user) return;
  const a = b.dataset.act, v = b.dataset.v;
  if (a !== 'del' && a !== 'unfriend') S.delArm = false;
  switch (a){
    case 'tab': stopCam(); if (v === 'scan'){ const ci = $('#camIn'); if (ci) ci.click(); S.scan = {phase:'idle'}; loadScanUsage(); } S.tab = v; S.view = null; if (v === 'home') loadHome(); if (v === 'noter'){ render(); S.notes.forEach(n => n.read = true); persistLocal(); updateBadges(); window.scrollTo(0, 0); return; } render(); window.scrollTo(0, 0); if (['venner','kvit'].includes(v)) loadSocial(); return;
    case 'back': if (S.view && S.view.type === 'sell'){ const id = S.sell.id; S.sell = null; go({type:'entry', id}); }
      else if (S.view && (S.view.type === 'grade' || S.view.type === 'trade') && S.view.from) go(S.view.from);
      else if (S.view && S.view.type === 'booster') go({type:'boosters'}); else if (S.view) go(null); else { S.tab = 'home'; render(); window.scrollTo(0, 0); } return;
    case 'coll': S.coll = v; break;
    case 'lang': S.lang = v; S.search = {q:'', results:null, busy:false, err:''}; S.sf.rarity = ''; break;
    case 'refresh': refreshPrices(true); return;
    case 'openEntry': openEntry(v); return;
    case 'openCard': openCard(v, b.dataset.l); return;
    case 'openSet': openSet(v, b.dataset.l); return;
    case 'setMissing': S.view.missing = v === '1'; break;
    case 'startCam': try { localStorage.setItem('kortscanner.camok', '1'); } catch(e){} startCam(); return;
    case 'snap': snap(); return;
    case 'rescan': { const ci = $('#camIn'); if (ci) ci.click(); S.scan = {phase:'idle'}; render(); return; }
    case 'cropGo': cropGo(); return;
    case 'recrop': if (cropSrc){ const d = Math.min(1, 1100 / Math.max(cropSrc.width, cropSrc.height)), c2 = document.createElement('canvas'); c2.width = Math.round(cropSrc.width * d); c2.height = Math.round(cropSrc.height * d); c2.getContext('2d').drawImage(cropSrc, 0, 0, c2.width, c2.height); S.scan = {phase:'crop', img:c2.toDataURL('image/jpeg', 0.85), box:null}; } render(); return;
    case 'toSearch': S.tab = 'sog'; S.view = null; render(); return;
    case 'add': addCard(); return;
    case 'quickAdd': quickAdd(); return;
    case 'myQr': go({type:'myqr'}); return;
    case 'scanQr': S.qrMsg = ''; go({type:'scanqr'}); startQrScan(); return;
    case 'copyCode': { const c = '@' + (S.profile && S.profile.username || ''); try { await navigator.clipboard.writeText(c); toast('Vennekoden ' + c + ' er kopieret.'); } catch(e){ toast('Din vennekode er ' + c); } return; }
    case 'shareCode': { const u = S.profile && S.profile.username; if (!u) return; const url = friendLink(u); if (navigator.share){ try { await navigator.share({title:'Bliv ven med mig på Kortscanner', text:'Min vennekode er @' + u, url}); } catch(e){} } else { try { await navigator.clipboard.writeText(url); toast('Linket er kopieret.'); } catch(e){ toast(url); } } return; }
    case 'pickGame': gamePicker(() => { chrome(true); S.view = null; S.tab = 'home'; render(); loadHome(); }); return;
    case 'plusOne': { const e = entry(S.view.id); if (e){ e.qty = (+e.qty || 1) + 1; save(); render(); toast('Du har nu ' + e.qty + ' stk. af ' + e.name + '.'); } return; }
    case 'move': entry(S.view.id).coll = v; save(); break;
    case 'del': if (!S.delArm){ S.delArm = true; break; } S.data.entries = S.data.entries.filter(e => e.id !== S.view.id); save(); toast('Kortet er slettet.'); go(null); return;
    case 'sell': { const e = entry(S.view.id); S.sell = {id:e.id, price:String(Math.round(unitValue(e)) || ''), qty:1, mode:'app', buyer:'', q:'', hits:[], buyerName:'', email:'', method:'Kontant', got:false}; go({type:'sell', id:e.id}); return; }
    case 'smode': S.sell.mode = v; break;
    case 'sq': { const e = entry(S.sell.id); S.sell.qty = Math.min(+e.qty || 1, Math.max(1, S.sell.qty + (+v))); break; }
    case 'pickBuyer': S.sell.buyer = v; break;
    case 'clearBuyer': S.sell.buyer = ''; break;
    case 'pay': S.sell.method = v; S.sell.got = false; break;
    case 'got': S.sell.got = !S.sell.got; break;
    case 'spct': { const e = entry(S.sell.id); const m = Math.round(unitValue(e)); if (m > 0){ S.sell.price = String(sellRound(m * (+v) / 100)); S.sell.got = false; } break; }
    case 'spctc': { const p = parseFloat(S.sell.pctc); const e = entry(S.sell.id); const m = Math.round(unitValue(e)); if (m > 0 && p > 0){ S.sell.price = String(sellRound(m * p / 100)); S.sell.got = false; } else toast('Skriv en procent, f.eks. 85.'); break; }
    case 'sround': S.sell.round = S.sell.round === false; break;
    case 'sigClear': if (S.sell){ S.sell[v] = null; S.sell[v + 'At'] = null; } break;
    case 'doSell': doSell(); return;
    case 'openR': go({type:'receipt', kind:'app', id:v}); return;
    case 'openLocalR': go({type:'receipt', kind:'local', id:v}); return;
    case 'rcf': S.rcFilter = v; break;
    case 'rcConfirm': answerReceipt(true); return;
    case 'rcReject': answerReceipt(false); return;
    case 'shareR': case 'copyR': {
      const r = S.view.kind === 'local' ? (() => { const s = S.data.sold.find(x => x.id === S.view.id); return {...s, sellerName: S.profile ? (S.profile.display_name || S.profile.username) : '', buyerName:s.buyer}; })() : rData(S.receipts.find(x => x.id === S.view.id));
      if (a === 'shareR') navigator.share({title:'Kvittering ' + r.no, text:receiptText(r)}).catch(() => {});
      else (navigator.clipboard ? navigator.clipboard.writeText(receiptText(r)) : Promise.reject()).then(() => toast('Kvitteringen er kopieret.'), () => toast('Kunne ikke kopiere.'));
      return; }
    case 'fAdd': { const {error} = await sb.from('friendships').insert({requester:user.id, addressee:v}); if (error) toast(/duplicate|unique/i.test(error.message) ? 'I er allerede forbundet, eller der ligger en anmodning.' : 'Kunne ikke sende anmodningen.'); else toast('Venneanmodning sendt.'); if (S.view && S.view.type === 'addfriend'){ await loadSocial(); render(); } await loadSocial(); const bx = $('#fhits'); if (bx) bx.innerHTML = fhitsHtml(); return; }
    case 'fAccept': { const {error} = await sb.from('friendships').update({status:'accepted'}).eq('id', +v); if (error) toast('Kunne ikke acceptere.'); else toast('I er nu venner.'); loadSocial(); return; }
    case 'fRemove': { await sb.from('friendships').delete().eq('id', +v); loadSocial(); return; }
    case 'openFriend': openFriend(v); return;
    case 'fvColl': S.friendView.coll = v; break;
    case 'unfriend': { if (!S.delArm){ S.delArm = true; break; } const f = S.friends.find(x => x.status === 'accepted' && otherOf(x) === S.view.id); if (f) await sb.from('friendships').delete().eq('id', f.id); S.delArm = false; toast('Fjernet som ven.'); S.tab = 'venner'; go(null); loadSocial(); return; }
    case 'color': saveProfile({color:v}); return;
    case 'toggleShare': saveProfile({share_collection: !S.profile.share_collection}); return;
    case 'changePass': { const p = $('#newPass').value; if (p.length < 8){ toast('Adgangskoden skal være mindst 8 tegn.'); return; } const {error} = await sb.auth.updateUser({password:p}); toast(error ? 'Kunne ikke skifte adgangskode.' : 'Din nye adgangskode er gemt.'); if (!error) $('#newPass').value = ''; return; }
    case 'armDelete': S.delAcc = true; break;
    case 'cancelDel': S.delAcc = false; break;
    case 'deleteAccount': {
      if (($('#delConfirm').value || '').trim().toUpperCase() !== 'SLET'){ toast('Skriv SLET for at bekræfte.'); return; }
      const {error} = await sb.rpc('delete_my_account');
      if (error){ toast('Kontoen kunne ikke slettes. Prøv igen.'); return; }
      try { localStorage.removeItem(cacheKey()); } catch(e){}
      S.delAcc = false; toast('Din konto er slettet.'); stopCam(); user = null; await sb.auth.signOut(); authScreen('login', 'Din konto og samling er slettet.', true); return; }
    case 'clearNotes': S.notes = []; persistLocal(); break;
    case 'export': exportData(); return;
    case 'logout': clearLogin(); stopCam(); user = null; S.data = {entries:[], sold:[], meta:null}; S.profile = null; await sb.auth.signOut(); return;
    case 'noop': return;
    case 'openSheet': S.sheet = v; if (v === 'search') loadRarities(S.lang); break;
    case 'closeSheet': S.sheet = null; render(); if (S.tab === 'sog' && !S.view) { if (S.search.q || S.sf.rarity) doSearch(S.search.q); } return;
    case 'fset': { const f = b.dataset.w === 'search' ? S.sf : S.hf; f[b.dataset.k] = v; break; }
    case 'ftoggle': S.hf[b.dataset.k] = S.hf[b.dataset.k] === false; break;
    case 'resetFilter': if (v === 'search') S.sf = {serie:'all', rarity:'', price:'all', sort:'rel', grade:'raw'}; else S.hf = {serie:'all', price:'all', hot:true, pop:true, sets:true, mine:true, grade:'raw'}; break;
    case 'homeReload': loadHome(true); return;
    case 'homeMode': S.home.mode = v; break;
    case 'collNew': S.collEdit = {id:null, name:''}; render(); setTimeout(() => { const n = $('#collName'); if (n) n.focus(); }, 50); return;
    case 'collRename': { const c = meta().colls.find(x => x.id === S.coll); if (c) S.collEdit = {id:c.id, name:c.name}; break; }
    case 'collSave': collSave(); return;
    case 'collCancel': S.collEdit = null; break;
    case 'collDel': if (!S.delArm){ S.delArm = true; break; } collDelete(); return;
    case 'bmode': S.bmode = v; try { localStorage.setItem('kortscanner.bmode', v); } catch(e){} break;
    case 'bpage': S.bpage[b.dataset.k] = (S.bpage[b.dataset.k] || 0) + (+v); break;
    case 'setsAll': S.setsAll = v === '1'; break;
    case 'boosters': S.newBooster = null; go({type:'boosters'}); return;
    case 'nbStart': S.newBooster = {lang:'en', q:'', price:''}; getSets('en').then(() => render()).catch(() => {}); break;
    case 'nbLang': S.newBooster.lang = v; break;
    case 'nbCancel': S.newBooster = null; break;
    case 'nbPick': { const nb = S.newBooster, pr = parseFloat(($('#bPrice') || {}).value || nb.price); const bo = {id:'b_' + uid(), setId:v, setName:b.dataset.n, lang:nb.lang, price:pr > 0 ? fromCur(pr) : 0, at:new Date().toISOString()}; meta().boosters.push(bo); S.newBooster = null; save(); go({type:'booster', id:bo.id, q:''}); return; }
    case 'openBooster': go({type:'booster', id:v, q:''}); return;
    case 'bAdd': boosterAdd(v); return;
    case 'bRemove': S.data.entries = S.data.entries.filter(e => e.id !== v); save(); toast('Kortet er fjernet fra pakken og samlingen.'); break;
    case 'bDel': { if (!S.delArm){ S.delArm = true; break; } const m = meta(); S.data.entries.forEach(e => { if (e.booster === S.view.id) delete e.booster; }); m.boosters = m.boosters.filter(x => x.id !== S.view.id); save(); toast('Pakken er slettet.'); go({type:'boosters'}); return; }
    case 'calendar': go({type:'calendar'}); return;
    case 'remind': { const m = meta(); if (m.remind.includes(v)){ m.remind = m.remind.filter(x => x !== v); toast('Du får ikke besked om ' + v + '.'); } else { m.remind.push(v); toast('Du får besked i appen, når ' + v + ' udkommer.'); } save(); break; }
    case 'rank': S.rank = v; break;
    case 'multiScan': S.multiNext = true; { const ci = $('#camIn'); if (ci) ci.click(); } return;
    case 'mgrid': S.multiGrid = +v; break;
    case 'mToggle': { const it = S.multi && S.multi.items[+v]; if (it) it.on = !it.on; break; }
    case 'mAdd': multiAdd(); return;
    case 'grade': openGrade(b.dataset.c, b.dataset.l, v || null); return;
    case 'gsc': S.grade.sc[b.dataset.k] = +v; break;
    case 'gradeAi': { const gi = $('#gradeIn'); if (gi) gi.click(); return; }
    case 'trade': startTrade(v); return;
    case 'tPick': { const t = S.trade, k = b.dataset.k; t[k] = t[k].includes(v) ? t[k].filter(x => x !== v) : t[k].concat(v); const y = window.scrollY; render(); window.scrollTo(0, y); return; }
    case 'tSend': tradeSend(); return;
    case 'impMatch': impMatch(); return;
    case 'impToggle': { const x = S.imp.items.find(y => y.i === +v); if (x) x.on = !x.on; const y = window.scrollY; render(); window.scrollTo(0, y); return; }
    case 'impShow': S.imp.show = v; break;
    case 'impDo': impDo(); return;
    case 'impPaste': { const t = ($('#impText') || {}).value || ''; if (!t.trim()){ toast('Indsæt din liste først.'); return; } impStart(t, ''); return; }
    case 'impOpen': S.imp = null; go({type:'import'}); return;
    case 'impApp': S.impApp = v; break;
    case 'remToggle': { const on = !remembered(); markLogin(on); toast(on ? 'Du bliver husket på denne telefon i 7 dage efter sidste brug.' : 'Du skal logge ind igen, næste gang appen åbnes.'); break; }
    case 'tAccept': answerTrade(true); return;
    case 'tReject': answerTrade(false); return;
    default: return;
  }
  render();
});
// tegn siden om, men behold markøren i søgefeltet
function keepFocus(t){ const sel = t.dataset.f ? `[data-f="${t.dataset.f}"]` : t.dataset.nb ? `[data-nb="${t.dataset.nb}"]` : t.dataset.bq ? '[data-bq]' : `[data-t="${t.dataset.t}"]`, pos = t.selectionStart, y = window.scrollY; render(); window.scrollTo(0, y); const n = $(sel); if (n){ n.focus(); try { n.setSelectionRange(pos, pos); } catch(e){} } }
document.addEventListener('input', ev => {
  const t = ev.target; if (!user) return;
  if (t.dataset.f === 'filter'){ S.filter = t.value; const pos = t.selectionStart; render(); const n = $('[data-f="filter"]'); if (n){ n.focus(); try { n.setSelectionRange(pos, pos); } catch(e){} } }
  else if (t.dataset.f === 'q') doSearch(t.value);
  else if (t.dataset.f === 'fq') friendSearch(t.value);
  else if (t.dataset.s === 'q' && S.sell) buyerSearch(t.value);
  else if (t.dataset.s && S.sell){ S.sell[t.dataset.s] = t.value; }
  else if (t.dataset.f === 'collName' && S.collEdit){ S.collEdit.name = t.value; }
  else if (t.dataset.f === 'setq'){ S.setq = t.value; keepFocus(t); }
  else if (t.dataset.nb && S.newBooster){ S.newBooster[t.dataset.nb] = t.value; if (t.dataset.nb === 'q') keepFocus(t); }
  else if (t.dataset.bq && S.view && S.view.type === 'booster'){ S.view.q = t.value; keepFocus(t); }
  else if (t.dataset.t && S.trade){ S.trade[t.dataset.t] = t.value; if (t.dataset.t !== 'msg') keepFocus(t); }
  else if (t.dataset.g && S.grade){ S.grade[t.dataset.g] = t.value; }
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.id === 'fileIn' || t.id === 'camIn'){ fromFile(t.files[0]); t.value = ''; return; }
  if (t.id === 'importIn'){ importData(t.files[0]); t.value = ''; return; }
  if (t.id === 'gradeIn'){ gradeAi(t.files[0]); t.value = ''; return; }
  if (t.id === 'impIn'){ const f = t.files[0]; t.value = ''; if (!f) return; if (/\.(xlsx|xls|numbers)$/i.test(f.name)){ toast('Gem regnearket som CSV først (Filer → Eksportér → CSV).'); return; } const r = new FileReader(); r.onload = () => impStart(String(r.result), f.name); r.readAsText(f); return; }
  if (t.dataset.im && S.imp){ if (t.dataset.im === 'coll' || t.dataset.im === 'dupe') S.imp[t.dataset.im] = t.value; else { if (t.value === '') delete S.imp.map[t.dataset.im]; else S.imp.map[t.dataset.im] = +t.value; render(); } return; }
  if (t.dataset.mi != null && S.multi && t.value){ const it = S.multi.items[+t.dataset.mi], a = it && it.alt.find(x => x.id === t.value); if (a){ it.alt = [it.c].concat(it.alt.filter(x => x.id !== a.id)); it.c = a; it.on = true; render(); } return; }
  if (t.dataset.g && S.grade){ S.grade[t.dataset.g] = t.value; render(); return; }
  if (!user) return;
  if (t.dataset.f === 'sort'){ S.sort = t.value; render(); }
  else if (t.dataset.e && S.view && S.view.type === 'entry'){
    const e = entry(S.view.id), k = t.dataset.e; let v = t.value;
    if (k === 'qty') v = Math.max(1, parseInt(v) || 0);
    else if (k === 'buy' || k === 'manual') v = Math.max(0, fromCur(parseFloat(v) || 0)); // indtastet i valgt valuta, gemt i kroner
    e[k] = v; if (k === 'manual') checkAlert(e); save(); if (k !== 'note') render();
  }
  else if (t.dataset.a && S.view && S.view.type === 'entry'){
    const e = entry(S.view.id); e.alert = e.alert || {}; e.alert[t.dataset.a] = Math.max(0, fromCur(parseFloat(t.value) || 0)); e.alert.last = null;
    if (!e.alert.below && !e.alert.above) delete e.alert; else checkAlert(e);
    save(); render(); toast(e.alert ? 'Prisalarmen er gemt.' : 'Prisalarmen er slået fra.');
  }
  else if (t.dataset.f === 'sfRarity'){ S.sf.rarity = t.value; render(); }
  else if (t.dataset.gr && S.view && S.view.type === 'entry'){
    const e = entry(S.view.id);
    if (t.dataset.gr === 'co'){ if (t.value){ e.grade = {co:t.value, g:(e.grade && e.grade.g) || '10'}; e.cond = 'Gradet (PSA/BGS/CGC)'; } else { delete e.grade; if (e.cond === 'Gradet (PSA/BGS/CGC)') e.cond = 'Near Mint'; } }
    else if (e.grade) e.grade.g = t.value;
    save(); render();
  }
  else if (t.dataset.p === 'display_name') saveProfile({display_name: t.value.trim().slice(0, 40) || null});
  else if (t.dataset.s === 'price' && S.sell) render();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && stream){ stopCam(); if (S.scan.phase === 'live'){ S.scan = {phase:'idle'}; render(); } }
  if (!document.hidden && user){ loadSocial(); }
});

/* ---------- privat adgang (invitationskode fra QR-koden) ---------- */
const INVITE_HASH = 'dba68eefcfdff056b437e06bf81a14923514a684f6f46e549cdc6df869bae200';
const KEY_STORE = 'kortscanner.invite';
const cleanCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
async function sha(t){ const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function validCode(c){ try { return !!c && (await sha(cleanCode(c))) === INVITE_HASH; } catch(e){ return false; } }
function chrome(show){ $('#tabs').hidden = !show; document.querySelectorAll('.topbtn').forEach(x => x.hidden = !show); }
function lockScreen(msg){
  chrome(false);
  $('#app').innerHTML = `<div class="col" style="padding-top:24px"><div class="logo" style="width:64px;height:64px;border-radius:18px" aria-hidden="true"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/></svg></div>
  <h1>Kortscanner er privat</h1><p class="mut" style="margin:0">Scan QR-koden, du har fået, med telefonens kamera. Eller skriv invitationskoden herunder.</p>
  <label class="f">Invitationskode<input class="i" id="inviteIn" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX" style="text-transform:uppercase;letter-spacing:2px"></label>
  ${msg ? `<p class="small down" style="margin:0">${esc(msg)}</p>` : ''}<button class="btn full" id="inviteBtn">Lås op</button></div>`;
  const go2 = async () => { const v = $('#inviteIn').value; if (await validCode(v)){ try { localStorage.setItem(KEY_STORE, cleanCode(v)); } catch(e){} start(); } else lockScreen('Koden passer ikke. Tjek at du har skrevet den rigtigt.'); };
  $('#inviteBtn').onclick = go2; $('#inviteIn').onkeydown = e => { if (e.key === 'Enter') go2(); };
}

/* ---------- login ---------- */
// "Husk mig": man forbliver logget ind i 7 dage efter sidste brug. Uden "Husk mig" gælder login kun, indtil appen lukkes.
const REM_KEY = 'kortscanner.remember', REM_PREF = 'kortscanner.rememberPref', SESS_KEY = 'kortscanner.sess', WEEK = 7 * 864e5;
const lsGet = k => { try { return localStorage.getItem(k); } catch(e){ return null; } };
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch(e){} };
const remembered = () => +lsGet(REM_KEY) > Date.now();
const thisVisit = () => { try { return sessionStorage.getItem(SESS_KEY) === '1'; } catch(e){ return false; } };
function markLogin(remember){
  try { sessionStorage.setItem(SESS_KEY, '1'); } catch(e){}
  lsSet(REM_PREF, remember ? '1' : '0');
  lsSet(REM_KEY, remember ? String(Date.now() + WEEK) : null);
}
let lastTouch = 0;
function touchRemember(){ if (Date.now() - lastTouch < 6e5) return; lastTouch = Date.now(); if (lsGet(REM_KEY)) lsSet(REM_KEY, String(Date.now() + WEEK)); }
function clearLogin(){ lsSet(REM_KEY, null); try { sessionStorage.removeItem(SESS_KEY); } catch(e){} }
document.addEventListener('click', () => { if (user) touchRemember(); }, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden && user) touchRemember(); });

// vælg korttype efter login
function gamePicker(then){
  chrome(false);
  const cur = curGame().id;
  $('#app').innerHTML = `<div class="col" style="padding-top:16px">
  <h1>Hvad samler du på?</h1><p class="mut" style="margin:0">Vælg den korttype, du vil arbejde med. Du kan altid skifte under din profil.</p>
  <div class="gamegrid">${GAMES.map(g => `<button class="gametile${g.ready ? '' : ' soon'}${g.id === cur ? ' on' : ''}" data-game="${g.id}" ${g.ready ? '' : 'disabled aria-disabled="true"'} style="--gc:${g.color};--gi:${g.ink}">
    <span class="gdot" aria-hidden="true">${esc(g.name.slice(0, 1))}</span><span class="gname">${esc(g.name)}</span><span class="tiny ${g.ready ? '' : 'mut'}">${g.ready ? esc(g.note || '') : 'Kommer snart'}</span></button>`).join('')}</div></div>`;
  document.querySelectorAll('[data-game]').forEach(b => b.onclick = () => { const g = gameById(b.dataset.game); if (!g.ready) return; lsSet(GAME_KEY, g.id); then(); });
}

let started = false;
// link fra en vens QR-kode (#f=brugernavn) huskes, til man er logget ind
(() => { const m = location.hash.match(/[#&]f=([a-z0-9_.%]+)/i); if (m){ try { sessionStorage.setItem('kortscanner.addf', decodeURIComponent(m[1]).toLowerCase()); } catch(e){} history.replaceState(null, '', location.pathname + location.search); } })();
// kommer man fra et link i en mail (bekræft konto / ny adgangskode), skal man ikke logge ind igen med det samme
const fromEmailLink = /access_token|type=(recovery|signup|magiclink)|[?&]code=/.test(location.hash + location.search);
async function start(){
  if (started) return; started = true;
  if (!window.supabase){ authScreen('login', 'Kunne ikke forbinde til login. Tjek din internetforbindelse og genindlæs siden.'); return; }
  sb = window.supabase.createClient(SUPA_URL, SUPA_KEY, {auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:true}});
  sb.auth.onAuthStateChange((ev) => {
    if (ev === 'PASSWORD_RECOVERY'){ authScreen('newpass'); return; }
    if (ev === 'SIGNED_OUT'){ user = null; authScreen('login'); }
  });
  const {data} = await sb.auth.getSession();
  if (data && data.session){
    // har man valgt "Husk mig" (inden for 7 dage), eller er man logget ind i dette besøg, går man direkte ind
    if (remembered() || thisVisit() || fromEmailLink){ if (fromEmailLink && !remembered()) markLogin(lsGet(REM_PREF) !== '0'); touchRemember(); enterApp(data.session.user); }
    else { await sb.auth.signOut({scope:'local'}).catch(() => {}); authScreen('login'); }
  } else authScreen('login');
}
let entered = false;
async function enterApp(u){
  user = u; load();
  // profil: findes den ikke, skal brugeren vælge et brugernavn først
  const {data: prof, error: perr} = await sb.from('profiles').select('*').eq('id', u.id).maybeSingle();
  if (!perr && !prof){ profileSetup(); return; }
  S.profile = prof || {id:u.id, username:'', share_collection:true}; S.profiles[u.id] = S.profile;
  chrome(true);
  S.view = null; S.tab = 'home'; render(); loadHome(); loadFx();
  let addf = ''; try { addf = sessionStorage.getItem('kortscanner.addf') || ''; sessionStorage.removeItem('kortscanner.addf'); } catch(e){}
  if (addf){ S.tab = 'venner'; loadSocial().then(() => openAddFriend(addf)); }
  if (!entered){
    entered = true;
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  }
  try { await syncDown(); render(); } catch(e){ S.syncErr = true; render(); toast('Kunne ikke hente din samling fra skyen. Du ser den, der er gemt på telefonen.'); }
  loadSocial();
  setTimeout(() => { if (S.data.entries.length) refreshPrices(false); }, 1500);
}
function profileSetup(msg){
  chrome(false);
  const suggest = String(user.email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20);
  $('#app').innerHTML = `<form class="col" id="profForm" style="padding-top:16px" novalidate>
  <h1>Vælg et brugernavn</h1><p class="mut" style="margin:0">Dit brugernavn bruges, når venner skal finde dig, og når I handler med hinanden.</p>
  <label class="f">Brugernavn<input class="i" id="pUser" value="${esc(suggest.length >= 3 ? suggest : '')}" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" placeholder="f.eks. kortsamler"></label>
  <span class="tiny mut">3–20 tegn: små bogstaver, tal, punktum og understreg.</span>
  <label class="f">Visningsnavn (valgfrit)<input class="i" id="pName" maxlength="40" placeholder="f.eks. dit fornavn"></label>
  ${msg ? `<div class="note down" role="alert">${esc(msg)}</div>` : ''}
  <button class="btn full" type="submit" id="pBtn">Fortsæt</button></form>`;
  $('#profForm').onsubmit = async ev => {
    ev.preventDefault();
    const username = $('#pUser').value.trim().toLowerCase(), display_name = $('#pName').value.trim().slice(0, 40) || null;
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) return profileSetup('Brugernavnet skal være 3–20 tegn og kun små bogstaver, tal, punktum og understreg.');
    $('#pBtn').disabled = true; $('#pBtn').textContent = 'Vent …';
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const {error} = await sb.from('profiles').insert({id:user.id, username, display_name, color});
    if (error) return profileSetup(/duplicate|unique/i.test(error.message) ? 'Brugernavnet er taget. Prøv et andet.' : 'Kunne ikke gemme. Prøv igen.');
    enterApp(user);
  };
}
function authScreen(mode, msg, ok){
  chrome(false);
  const titles = {login:'Log ind', signup:'Opret konto', forgot:'Glemt adgangskode', newpass:'Vælg ny adgangskode'};
  const btn = {login:'Log ind', signup:'Opret konto', forgot:'Send link', newpass:'Gem adgangskode'}[mode];
  $('#app').innerHTML = `<form class="col" id="authForm" style="padding-top:16px" novalidate>
  <h1>${titles[mode]}</h1>
  ${mode === 'signup' ? '<p class="mut" style="margin:0">Din samling og dine handler gemmes på din konto, så du har dem på alle dine enheder.</p>' : ''}
  ${mode === 'forgot' ? '<p class="mut" style="margin:0">Skriv din e-mail, så sender vi et link, hvor du kan vælge en ny adgangskode.</p>' : ''}
  ${mode !== 'newpass' ? `<label class="f">E-mail<input class="i" id="aEmail" type="email" autocomplete="email" inputmode="email" required></label>` : ''}
  ${mode !== 'forgot' ? `<label class="f">${mode === 'newpass' ? 'Ny adgangskode' : 'Adgangskode'}<input class="i" id="aPass" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" minlength="8" required></label>` : ''}
  ${mode === 'signup' || mode === 'newpass' ? '<span class="tiny mut">Mindst 8 tegn.</span>' : ''}
  ${mode === 'login' ? `<label class="check"><input type="checkbox" id="aRemember" ${lsGet(REM_PREF) === '0' ? '' : 'checked'}><span><b>Husk mig</b><br><span class="tiny mut">Du forbliver logget ind i 7 dage efter sidste brug.</span></span></label>` : ''}
  ${msg ? `<div class="note ${ok ? '' : 'down'}" role="alert">${esc(msg)}</div>` : ''}
  <button class="btn full" type="submit" id="aBtn">${btn}</button>
  ${mode === 'login' ? `<button class="btn text" type="button" data-auth="forgot">Glemt adgangskode?</button><div class="row" style="justify-content:center;gap:4px"><span class="mut small">Ny bruger?</span><button class="btn text" type="button" data-auth="signup">Opret konto</button></div>` : ''}
  ${mode === 'signup' || mode === 'forgot' ? `<button class="btn text" type="button" data-auth="login">Tilbage til log ind</button>` : ''}
  </form>`;
  document.querySelectorAll('[data-auth]').forEach(b => b.onclick = () => authScreen(b.dataset.auth));
  $('#authForm').onsubmit = async ev => {
    ev.preventDefault();
    const email = $('#aEmail') ? $('#aEmail').value.trim() : '', pass = $('#aPass') ? $('#aPass').value : '', remember = !!($('#aRemember') && $('#aRemember').checked);
    if (mode !== 'newpass' && !/^\S+@\S+\.\S+$/.test(email)) return authScreen(mode, 'Skriv en gyldig e-mail.');
    if ((mode === 'signup' || mode === 'newpass') && pass.length < 8) return authScreen(mode, 'Adgangskoden skal være mindst 8 tegn.');
    $('#aBtn').disabled = true; $('#aBtn').textContent = 'Vent …';
    const backUrl = location.origin + location.pathname;
    try {
      if (mode === 'login'){
        const {data, error} = await sb.auth.signInWithPassword({email, password:pass});
        if (error) return authScreen('login', /confirm/i.test(error.message) ? 'Du skal først bekræfte din e-mail. Tjek din indbakke (og spam).' : 'Forkert e-mail eller adgangskode.');
        markLogin(remember); gamePicker(() => enterApp(data.user));
      } else if (mode === 'signup'){
        const {data, error} = await sb.auth.signUp({email, password:pass, options:{emailRedirectTo:backUrl}});
        if (error) return authScreen('signup', /registered|exists/i.test(error.message) ? 'Der findes allerede en konto med den e-mail. Log ind i stedet.' : /rate|limit/i.test(error.message) ? 'Der er sendt for mange mails lige nu. Prøv igen om lidt.' : 'Kontoen kunne ikke oprettes: ' + error.message);
        if (data.session){ markLogin(lsGet(REM_PREF) !== '0'); gamePicker(() => enterApp(data.user)); }
        else authScreen('login', 'Næsten færdig! Vi har sendt en mail til ' + email + '. Tryk på linket i mailen, og log så ind her.', true);
      } else if (mode === 'forgot'){
        const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo:backUrl});
        if (error) return authScreen('forgot', /rate|limit/i.test(error.message) ? 'Der er sendt for mange mails lige nu. Prøv igen om lidt.' : 'Kunne ikke sende mailen. Prøv igen. (' + String(error.message || error.status || '').slice(0, 120) + ')');
        authScreen('login', 'Hvis der findes en konto med den e-mail, har vi sendt et link til at vælge en ny adgangskode.', true);
      } else if (mode === 'newpass'){
        const {data, error} = await sb.auth.updateUser({password:pass});
        if (error) return authScreen('newpass', 'Adgangskoden kunne ikke gemmes. Prøv igen.');
        toast('Din nye adgangskode er gemt.'); markLogin(lsGet(REM_PREF) !== '0'); enterApp(data.user);
      }
    } catch(e){ authScreen(mode, 'Ingen forbindelse. Tjek internettet og prøv igen.'); }
  };
}

(async () => {
  const m = location.hash.match(/k=([A-Za-z0-9-]+)/);
  let saved = ''; try { saved = localStorage.getItem(KEY_STORE) || ''; } catch(e){}
  if (m && await validCode(m[1])){ try { localStorage.setItem(KEY_STORE, cleanCode(m[1])); } catch(e){} history.replaceState(null, '', location.pathname); start(); }
  else if (await validCode(saved)) start();
  else lockScreen(m ? 'Koden i linket passer ikke længere. Bed om en ny QR-kode.' : '');
})();
})();
