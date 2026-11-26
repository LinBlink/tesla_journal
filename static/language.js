'use strict';
// Explicit switching keeps the current section and an existing login session.
(() => {
 const english=location.pathname==='/en';
 try {
  const selected=localStorage.getItem('journal-language');
  if(!english&&selected==='en')location.replace('/en'+location.search+location.hash);
  if(english)localStorage.setItem('journal-language','en');
 } catch {}
 document.addEventListener('click',event=>{
  const link=event.target.closest('[data-language]');
  if(!link)return;
  event.preventDefault();
  try{localStorage.setItem('journal-language',link.dataset.language);}catch{}
  location.assign((link.dataset.language==='en'?'/en':'/')+location.search+location.hash);
 });
})();
