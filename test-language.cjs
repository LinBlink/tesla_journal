const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/static/language.js','utf8');
function browser(path,saved){const store=new Map(saved?[['journal-language',saved]]:[]),events={};const location={pathname:path,search:'',hash:'#positions',replace(url){this.redirect=url},assign(url){this.navigation=url}};vm.runInNewContext(source,{location,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},document:{addEventListener:(name,fn)=>events[name]=fn}});return{location,events,store};}
let b=browser('/','en');assert.equal(b.location.redirect,'/en#positions');
b=browser('/en');assert.equal(b.store.get('journal-language'),'en');
b.events.click({target:{closest:()=>({dataset:{language:'zh'}})},preventDefault(){}});assert.equal(b.location.navigation,'/#positions');assert.equal(b.store.get('journal-language'),'zh');
b=browser('/','zh');assert.equal(b.location.redirect,undefined);
b.events.click({target:{closest:()=>({dataset:{language:'en'}})},preventDefault(){}});assert.equal(b.location.navigation,'/en#positions');
console.log('PASS: language persistence, both switch directions and preserved section');
