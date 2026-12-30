import assert from 'node:assert/strict';

// Measure real controls, including a wrapping label's delegated checkbox hit area.
// Every target is scrolled into view and hit-tested; boxes use one logical scope.
export async function assertPhoneTargets(page,scope){
 assert.equal(page.viewportSize().width,375);
 const controls=scope.locator('button,input,select,textarea,summary,[role="combobox"]');const boxes=[];
 for(const control of await controls.all()){
  if(!await control.isVisible()||await control.isDisabled())continue;
  if(await control.evaluate(el=>getComputedStyle(el).opacity==='0'||el.getAttribute('aria-hidden')==='true'))continue;
  // In the middle: a control behind the sticky header counts as in view, but nobody can press it there.
  await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const geometry=await control.evaluate(el=>{
   let target=el;const rect=el.getBoundingClientRect();
   if((rect.width<44||rect.height<44)&&el.closest('label'))target=el.closest('label');
   const box=target.getBoundingClientRect();const root=el.closest('[role="dialog"]')||el.closest('section')||el.closest('main')||document.body;
   const parent=root.getBoundingClientRect();let sy=0,sx=0;
   for(let p=target.parentElement;p;p=p.parentElement){sy+=p.scrollTop;sx+=p.scrollLeft;if(p===root)break;}
   // Three pixels in: the corners have a radius of 8, so the outermost two are not part of the control.
   const hits=[[3,3],[box.width-3,3],[3,box.height-3],[box.width-3,box.height-3]].map(([x,y])=>{
    const hit=document.elementFromPoint(box.left+x,box.top+y);return !!hit&&(target===hit||target.contains(hit));
   });
   return {name:el.getAttribute('aria-label')||el.id||el.textContent?.trim(),width:box.width,height:box.height,x:box.left-parent.left+sx,y:box.top-parent.top+sy,hits,scope:root.getAttribute('aria-label')||root.id||root.tagName};
  });
  assert.ok(geometry.width>=44&&geometry.height>=44,JSON.stringify(geometry));
  assert.ok(geometry.hits.every(Boolean),'Target corners are reachable: '+JSON.stringify(geometry));boxes.push(geometry);
 }
 for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
  const a=boxes[i],b=boxes[j];if(a.scope!==b.scope)continue;
  const w=Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x),h=Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y);
  assert.ok(w<=0||h<=0,'Phone targets overlap: '+JSON.stringify([a,b]));
 }
 return boxes;
}
