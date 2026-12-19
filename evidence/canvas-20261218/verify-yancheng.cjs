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
 boxes();
 const y=w.get().data.projects[0];
 check(y.name==='盐城比赛'&&y.chats.length===9,'project');
 const keys=new Set();
 for(const [key,card] of Object.entries(y.cards)){
 click('topic:'+card.c);boxes();click('card:'+key);
 for(const [a,b] of card.refs){
 check(text().includes(y.chats[a][b+1])&&text().includes(y.meta[a][b]),key+' '+a+':'+b);
 keys.add(a+':'+b);if(card.refs.length>1)click('next')
 }
 click('expand');check(all('#tm-source .block').length===card.refs.length,'panel');click('home')
 }
 check(keys.size===49,'coverage');
 const q=$('#tm-q');q.focus();q.value='所有操作都要可以撤回';q.dispatchEvent(new w.Event('input',{bubbles:true}));
 click('hit:undo:0');check(text().includes('记得所有操作都要可以撤回'),'quote');
 click('expand');click('chat:7');click('hit:zoom:1');click('home');
 function wheel(el,deltaY){const ev=new w.WheelEvent('wheel',{bubbles:true,cancelable:true,clientX:width/2,clientY:210,deltaY});el.dispatchEvent(ev);return ev.defaultPrevented}
 const area=$('#tm-area');
 check(wheel(area,-100)&&w.get().v.z===90,'wheel in');
 check(wheel(area,-100)&&w.get().v.z===100&&$('.summary'),'zoom to summary');
 check(wheel(area,100)&&w.get().v.z===90,'wheel out');
 click('back');check(w.get().v.z===80,'undo wheel gesture');
 click('card:find');check(!wheel($('.quote'),100)&&w.get().v.z===120,'scroll quote');
 click('home');click('project');click('choose:1');check(!!$('[data-id="rule"]'),'shop');click('back');
 check(!JSON.stringify(snap).includes('当一个项目有太多会话'),'private data');
 check(w.get().v.p===0&&!!$('[data-id="find"]'),'return to contest');assert.deepEqual(errs,[]);console.log(width,'passed');w.close()
}
console.log('passed',count)
})().catch(e=>{console.error(e);process.exitCode=1})
