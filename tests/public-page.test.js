import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');

test('public page excludes embedded business aggregates and internal origin notes',()=>{
 assert.doesNotMatch(html,/const DATA\s*=/);
 assert.doesNotMatch(html,/all_store_rankings|all_store_weight_totals|icc_weight_totals|active_members|members_with_positive_net_unit_orders|origin_breakdown_standalone_grams/);
 assert.doesNotMatch(html,/COFFEE_ORIGINS|Conflicting listings|Needs confirmation/);
});

test('coffee carousel shows only country and origin details',()=>{
 assert.match(html,/const COFFEE_DETAILS=/);
 assert.match(html,/"Double Blend":\{country:"Ethiopia",origin:"Limu & Jimma"\}/);
 assert.match(html,/"Microlot Series: Riverhut":\{country:"Kenya",origin:"Homa Bay County, western Kenya"\}/);
 assert.doesNotMatch(html,/Process:<\/strong>/);
 assert.match(html,/coffeeWindow'\)\.addEventListener\('pointerover',coffeeSelection\)/);
});

test('public story keeps the podium, join link, and impact claims without sales quantities',()=>{
 assert.match(html,/podium\(\['Triple Blend','Double Blend','Single Origin','Dark Roast'\]\)/);
 assert.match(html,/src="images\/triple-winner\.webp" alt="Kenya Triple winning coffee"/);
 assert.match(html,/podium-winner/);
 assert.match(html,/podium-rest/);
 assert.match(html,/Riverhut’s 20-acre farm sits 1,200 meters above sea level/);
 assert.match(html,/not traditionally known for coffee/);
 assert.match(html,/gallery\(\['JURA E8','Moccamaster KBG Select','Moccamaster KBGT Thermos'\],true\)/);
 assert.doesNotMatch(html,/gallery\(\['JURA E8','Moccamaster KBG Select','Moccamaster KBGT Thermos','Moccamaster One Cup'\]/);
 assert.match(html,/EXCLUDED_BAG_PRODUCTS=new Set\(\[[^\]]*"Christmas Microlot: Neri"/);
 assert.doesNotMatch(html,/\{name:"Christmas Microlot: Neri"/);
 assert.match(html,/object-fit:contain;object-position:center;filter:none/);
 assert.match(html,/figcaption>Moccamaster KBG Select - Forest Green<\/figcaption>/);
 assert.doesNotMatch(html,/Orange was another favourite/);
 assert.match(html,/We made every sip count — together, we’re part of something much bigger/);
 assert.match(html,/Explore the Impact Coffee Club ↗/);
 assert.match(html,/https:\/\/moyeecoffee\.ie\/pages\/subscriptions/);
 assert.match(html,/id="heroIccStart" class="coffee-showcase-jump" type="button">ICC members: exclusive Wrapped →<\/button>/);
 assert.match(html,/\$\('heroIccStart'\)\.onclick=\$\('personalStart'\)\.onclick=personal/);
 for(const claim of ['57.2%','136+','211,960','€3.3m'])assert.ok(html.includes(claim),`Missing impact claim ${claim}`);
 assert.match(html,/id="brandHome" href="#home"/);
 assert.match(html,/function memberScenes\(m\)/);
 assert.match(html,/Your year in numbers/);
});

test('coffee showcase is home-visible and only pauses while hovered on desktop',()=>{
 assert.match(html,/id="coffeeShowcase"[^>]+/);
 assert.match(html,/id="coffeeShowcaseTitle">Meet the coffees of the year\./);
 assert.match(html,/id===v\|\|\(v==='home'&&id==='coffeeShowcase'\)/);
 assert.match(html,/\.coffee-window:hover \.coffee-track\{animation-play-state:paused\}/);
 assert.doesNotMatch(html,/coffee-window:focus-within/);
 assert.match(html,/matchMedia\('\(hover: none\)'\)\.matches/);
 assert.match(html,/touchmove/);
 assert.match(html,/classList\.remove\('touch-paused'\)/);
});

test('inline frontend JavaScript parses after removing the public data object',()=>{
 const script=html.match(/<script>([\s\S]*?)<\/script>/);
 assert.ok(script,'Expected an inline application script');
 assert.doesNotThrow(()=>new Function(script[1]));
});
