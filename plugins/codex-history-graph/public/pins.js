// Keep the shelf independent of graph pan, zoom, node folds and favorite flags.
export function createPinboard({bar,list,title,menu,hover,hideHint,activate,rename,change}){
  let state={items:[],hidden:false}, selected, drag, skipClick=false;
  const has=id=>state.items.some(n=>n.id===id);
  function mark(id){
    selected=id;
    for(const el of list.children){
      el.classList.toggle('current',el.dataset.id===id);
      el.setAttribute('aria-current',String(el.dataset.id===id));
    }
  }
  function render(next){
    if(!next || drag || JSON.stringify(next)===JSON.stringify(state))return;
    hideHint();
    state=next;
    const top=list.scrollTop;
    list.replaceChildren();
    bar.hidden=!next.items.length || next.hidden;
    if(bar.hidden)return;
    next.items.forEach((pin,i)=>{
      const b=document.createElement('button'),label=document.createElement('span');
      b.type='button';b.className='pin';b.dataset.id=pin.id;
      label.textContent=pin.unavailable?'Turn unavailable':title(pin);
      b.append(label);
      const actions=(x,y)=>menu(x,y,[
        ['Go to turn',()=>activate(pin,false),'',pin.unavailable],
        ['Rename turn',()=>rename(pin),'',pin.unavailable],
        ['Unpin',()=>change({op:'remove',id:pin.id})],
        ...(next.items.length>1?[null,
          ['Move earlier',()=>move(i,i-1),'',!i],
          ['Move later',()=>move(i,i+1),'',i===next.items.length-1]]:[]),
        null,['Hide pins',toggle,'P']
      ]);
      b.oncontextmenu=e=>{e.preventDefault();actions(e.clientX,e.clientY)};
      b.onkeydown=e=>{
        if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){
          e.preventDefault();const rect=b.getBoundingClientRect();actions(rect.left,rect.bottom);
        }
      };
      b.onclick=e=>{
        if(skipClick && e.detail!==0){skipClick=false;return}
        if(!pin.unavailable)activate(pin,true);
      };
      b.onpointerenter=()=>{if(!drag)hover(pin,b)};
      b.onpointerleave=hideHint;
      b.onpointerdown=e=>{
        if(e.button!==0 || drag)return;
        skipClick=false;hideHint();
        drag={b,i,pointer:e.pointerId,x:e.clientX,y:e.clientY};
        b.setPointerCapture(e.pointerId);
      };
      list.append(b);
    });
    list.scrollTop=top;
    mark(selected);
  }
  const move=(from,to)=>change({op:'move',id:state.items[from].id,target:state.items[to].id});
  function targetAt(x,y){
    const el=document.elementFromPoint(x,y)?.closest('.pin');
    drag.target?.classList.remove('before','after');
    drag.target=el&&list.contains(el)&&el!==drag.b?el:null;
    if(drag.target){
      drag.to=Array.prototype.indexOf.call(list.children,el);
      el.classList.add(drag.i<drag.to?'after':'before');
    }
  }
  function scrollEdge(){
    if(!drag?.moving)return;
    const rect=list.getBoundingClientRect();
    const dy=drag.y<rect.top+9?-4:drag.y>rect.bottom-9?4:0;
    if(!dy || drag.y<rect.top-16 || drag.y>rect.bottom+16)return;
    const old=list.scrollTop;
    list.scrollTop+=dy;
    if(list.scrollTop!==old){
      targetAt(drag.x,drag.y);
      drag.frame=requestAnimationFrame(scrollEdge);
    }
  }
  list.onpointermove=e=>{
    if(!drag || e.pointerId!==drag.pointer)return;
    if(!drag.moving && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
    drag.x=e.clientX;drag.y=e.clientY;drag.moving=skipClick=true;
    drag.b.classList.add('dragging');
    list.style.scrollSnapType='none';
    targetAt(drag.x,drag.y);
    cancelAnimationFrame(drag.frame);
    drag.frame=requestAnimationFrame(scrollEdge);
  };
  function finish(e){
    if(!drag || (e && drag.pointer!==e.pointerId))return;
    const done=drag;
    drag=null;
    cancelAnimationFrame(done.frame);
    list.style.scrollSnapType='';
    done.b.classList.remove('dragging');
    done.target?.classList.remove('before','after');
    if(e?.type==='pointerup' && done.target)move(done.i,done.to);
  }
  list.onpointerup=list.onlostpointercapture=list.onpointercancel=finish;
  window.addEventListener('blur',()=>finish());
  list.addEventListener('scroll',hideHint);
  const toggle=()=>change({op:'hide',hidden:!state.hidden});
  return {has,mark,render,toggle,change,cancel:()=>finish(),get dragging(){return !!drag},
    get count(){return state.items.length},get hidden(){return state.hidden}};
}
