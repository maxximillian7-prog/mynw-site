import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const backend=readFileSync(new URL("./prpublish.mjs",import.meta.url),"utf8");
const preview=readFileSync(new URL("../../journalstudio/cloud/portugal/index.html",import.meta.url),"utf8");
const apple="https://apps.apple.com/us/app/trailyo-events-in-portugal/id6832330654";
const google="https://play.google.com/store/apps/details?id=app.trailyo.trailyo";
test("Afisha Telegram uses both clickable store names in one heading above Instagram",()=>{
 const helper=backend.slice(backend.indexOf("const addInstagramHeading=()=>"),backend.indexOf("for(const section of paragraphs)",backend.indexOf("const addInstagramHeading=()=>")));
 assert.ok(helper.includes('if(isAfisha)blocks.push({type:"heading",size:4,text:["Больше событий в Trailyo: ",richUrl("AppStore",TRAILYO_APP_URL)," · ",richUrl("Google Play",TRAILYO_GOOGLE_PLAY_URL)]})'));
 assert.ok(helper.indexOf("Больше событий в Trailyo")<helper.indexOf("Наш канал в "));
 assert.ok(backend.includes(apple)&&backend.includes(google));
 assert.ok(backend.includes("if(!instagramPlaced)addInstagramHeading()"));
});
test("Afisha preview matches both store links and excludes old footer",()=>{
 const render=preview.slice(preview.indexOf("function renderTelegramMessage("),preview.indexOf("function activeTags("));
 assert.ok(render.includes('previewLink("AppStore","'+apple+'")'));
 assert.ok(render.includes('previewLink("Google Play","'+google+'")'));
 assert.ok(render.indexOf("Больше событий в Trailyo: '+previewLink")<render.indexOf("Наш канал в '+previewLink"));
 assert.ok(render.includes('class="pt-instagram-cta"'));
});
