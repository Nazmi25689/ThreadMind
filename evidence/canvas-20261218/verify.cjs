const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('assert/strict');
const html=fs.readFileSync(process.argv[2],'utf8');
let count=0;
(async()=>{
for(const width of [1024,736,390,320]){
 const dom=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,$=s=>d.querySelector(s),all=s=>Array.from(d.querySelectorAll(s));
 const root=$('#tm-shop');Object.defineProperty(root,'clientWidth',{value:width});
 const errs=[];
 w.addEventListener('error',e=>{errs.push(e.message);console.error(e.message)});
 w.ResizeObserver=class{observe(){}};w.TextEncoder=TextEncoder;w.Element.prototype.setPointerCapture=()=>{};
 let snap=null;w.openai={setWidgetState:async s=>{snap=structuredClone(s)}};
 w.eval($('script').textContent.replace('// End of interaction setup.','window.get=()=>JSON.parse(JSON.stringify({data,v,past:past.length,layout:layout.map(({id,x,y,w,h})=>({id,x,y,w,h})),H,W,mobile}));'));
 const click=a=>{let b=$('[data-a="'+a+'"]');assert(b,a);b.click();assert.deepEqual(errs,[])};
 const check=(x,msg)=>{assert(x,msg);count++};
 const text=()=>$('#tm-source').textContent;
 const data=()=>JSON.stringify(w.get().data);
 const boxes=()=>{const {layout,W,H}=w.get();for(const n of layout){
 assert(n.x-n.w/2>=-1&&n.x+n.w/2<=W+1&&n.y-n.h/2>=-1&&n.y+n.h/2<=H+1,JSON.stringify({n,W,H}));
 for(const m of layout)if(m.id!==n.id)assert(Math.abs(m.x-n.x)>=(m.w+n.w)/2||Math.abs(m.y-n.y)>=(m.h+n.h)/2,JSON.stringify({m,n,W,H}));
 }count++};
 check(all('.node').length===6,'overview');boxes();check(all('.rel').length===5,'relationships');
 click('topic:1');boxes();check(!!$('[data-id="local"]'),'local');click('card:rule');boxes();
 check(text().includes('照片只能留在店里，不能传到网上。'),'quote');
 click('next');check(text().includes('隐私方案评审'),'source 2');click('expand');check(all('#tm-source .block').length===3,'full');
 check($('#tm-source').classList.contains(width<695?'sheet':'side'),'side or sheet');click('collapse');click('closeSource');
 check(w.get().v.topic===1&&!w.get().v.id,'return');click('home');
 const q=$('#tm-q');q.focus();q.value='不能传到网上';q.dispatchEvent(new w.Event('input',{bubbles:true}));
 check(all('#tm-results button').length===1&&!!$('.match'),'result');click('hit:rule:0');check($('#tm-source mark').textContent==='不能传到网上','highlight');
 click('expand');click('chat:1');click('hit:money:0');check(text().includes('多少钱'),'reverse');click('home');
 const original=data();
 click('card:cloud');click('edit');click('staff');click('review');check(['上传测试','只同步金额','不受影响'].every(t=>$('#tm-dialog').textContent.includes(t)),'impact');
 click('apply');check(w.get().data.projects[0].edges[0][2]==='符合','updated');click('home');click('project');click('choose:1');click('back');click('undo');check(data()===original,'undo after project switch');
 click('home');const snapshots=[data()];
 click('import');click('example');click('addChat');snapshots.push(data());check(Object.keys(w.get().data.projects[0].cards).length===8,'import');
 const pointer=(el,type,x,y,id=1,pointerType='mouse')=>{const ev=new w.MouseEvent(type,{bubbles:true,clientX:x,clientY:y});Object.defineProperties(ev,{pointerId:{value:id},pointerType:{value:pointerType}});el.dispatchEvent(ev)};
 const card=$('[data-id="cloud"]');pointer(card,'pointerdown',115,150);pointer(card,'pointermove',129,190);pointer(card,'pointerup',129,190);
 snapshots.push(data());check(snapshots[2]!==snapshots[1],'move');click('tidy');snapshots.push(data());check(snapshots[2]!==snapshots[3],'tidy');
 click('card:cloud');click('edit');click('delete');click('apply');check(!w.get().data.projects[0].cards.cloud,'deleted');
 for(const state of snapshots.reverse()){click('undo');check(data()===state,'exact rollback')}
 click('home');click('menu');for(const [id,val] of [['theme','dark'],['mode','large']]){const el=$('#tm-'+id);el.value=val;el.dispatchEvent(new w.Event('change',{bubbles:true}))}
 click('dismiss');check(w.get().data.mode==='large'&&w.get().data.theme==='dark','accessibility');boxes();click('topic:1');boxes();click('card:rule');boxes();
 click('home');const area=$('#tm-area');pointer(area,'pointerdown',20,10,1,'touch');pointer(area,'pointerdown',120,10,2,'touch');pointer(area,'pointermove',160,10,2,'touch');pointer(area,'pointerup',20,10,1,'touch');pointer(area,'pointerup',160,10,2,'touch');
 check(w.get().v.z===112,'pinch');click('back');check(w.get().v.z===80,'zoom back');
 const touchCard=$('[data-id="rule"]'),pre=data();
 pointer(touchCard,'pointerdown',50,50,3,'touch');await new Promise(r=>setTimeout(r,410));
 pointer(touchCard,'pointermove',74,58,3,'touch');pointer(touchCard,'pointerup',74,58,3,'touch');
 check(pre!==data(),'long press');click('undo');check(data()===pre,'rollback long press');
 const short=$('[data-id="rule"]');
 pointer(short,'pointerdown',50,50,4,'touch');pointer(short,'pointermove',74,58,4,'touch');pointer(short,'pointerup',74,58,4,'touch');
 check(pre===data()&&w.get().v.x===24,'short gesture pans');click('back');
 click('plus');boxes();check(!!$('.summary'),'semantic zoom');click('home');
 click('card:rule');click('next');click('next');check(text().includes('同步需求确认'),'third quote');click('back');check(text().includes('隐私方案评审'),'previous source back');
 click('home');click('import');$('#tm-text').value='照片只能留在店里，不能传到网上。';click('addChat');check(!!$('[data-a="allow"]')&&pre===data(),'duplicate prompt');click('dismiss');
 click('new');$('#tm-title').value='<img src=x>';click('review');check(!root.querySelector('img'),'escaped');
 check(JSON.stringify(snap).length<16384,'snapshot');assert.deepEqual(errs,[]);console.log(width,'passed');w.close()
}
console.log('passed',count)
})().catch(e=>{console.error(e);process.exitCode=1})
