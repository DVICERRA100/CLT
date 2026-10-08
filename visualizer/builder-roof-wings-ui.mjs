// The Roof step for a house with roof wings (roof-wings.mjs): pick the main roof or a wing from picture tiles or by
// clicking it on the house, then shape that part. A wing matches the main roof until the owner changes it.
import {roofWingLayout,roofWingSettings,roofWingLabel,MAIN_ROOF_ID} from './roof-wings.mjs';
import {effectiveFootprint} from './footprint.mjs';

/** The wing id a click lands on: the roof panel under the pointer, else the wing over the plan point. */
export function roofWingAt(built,shell,{physical=null,point=null}={}){
 const piece=physical&&built?.model?.pieces?.find(p=>p.id===physical.id||p.id===physical.pieceId);
 if(piece?.application==='roof'&&piece.segmentId)return piece.segmentId;
 if(!point)return null;const layout=roofWingLayout(shell);
 const hit=layout?.segments.filter(s=>point[0]>=s.rect.x0&&point[0]<=s.rect.x1&&point[1]>=s.rect.y0&&point[1]<=s.rect.y1);
 return hit?.length?hit.at(-1).id:null;
}
/** Outlines to draw for the chosen wing: its roof panels (3D, top surface) and its plan rectangle at the eaves. */
export function roofWingOutline(built,shell,id){
 const pieces=(built?.model?.pieces??[]).filter(p=>p.application==='roof'&&p.segmentId===id).map(p=>p.polygon);
 const seg=roofWingLayout(shell)?.segments.find(s=>s.id===id),r=seg?.rect;
 return {pieces,rect:r?[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]]:null};
}
// A small plan of the outline with the wing shaded, for its picture tile.
function wingIcon(shell,seg){
 const poly=effectiveFootprint(shell),L=shell.length,W=shell.width,k=Math.min(36/L,22/W),ox=(40-L*k)/2,oy=(26-W*k)/2,pt=([x,y])=>(ox+x*k).toFixed(1)+' '+(oy+(W-y)*k).toFixed(1);
 const r=seg.rect;return '<svg viewBox="0 0 40 26" aria-hidden="true"><path d="M'+poly.map(pt).join('L')+'Z" class="wing-outline"/><path d="M'+[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]].map(pt).join('L')+'Z" class="wing-part"/></svg>';
}
/**
 * The Roof step's HTML for a house with roof wings, or null for one roof. h: the app's own builders
 * {tile, slider, esc, pitchText, roofTileIcons, ridgeIcon}.
 */
export function roofWingsHTML(shell,selected,h){
 const layout=roofWingLayout(shell);if(!layout)return null;
 const seg=layout.segments.find(s=>s.id===selected)??layout.segments[0],id=seg.id,st=roofWingSettings(shell,seg),main=id===MAIN_ROOF_ID,key=f=>'wing:'+id+':'+f;
 const cap=v=>v[0].toUpperCase()+v.slice(1);
 let out='<h2>Roof</h2><div class="roof-wings"><p class="mini-label">Pick a part of the roof, here or on the house</p><div class="tiles '+(layout.segments.length>3?'four':layout.segments.length===3?'three':'two')+'">'+
  layout.segments.map(s=>h.tile('data-roof-wing="'+h.esc(s.id)+'"',roofWingLabel(layout,s.id),s.id===id,wingIcon(shell,s))).join('')+'</div></div>';
 out+='<section class="roof-wing" data-roof-wing-panel="'+h.esc(id)+'"><h3>'+h.esc(roofWingLabel(layout,id))+'</h3>';
 if(!main)out+='<div class="segmented card-switch roof-match" role="group" aria-label="Match the main roof"><button type="button" data-set="'+key('match')+':true" aria-pressed="'+st.match+'">Match the main roof</button><button type="button" data-set="'+key('match')+':false" aria-pressed="'+!st.match+'">Its own roof</button></div>';
 const own=!main&&!st.match,styleKey=v=>main?'roof:'+v:key('roof')+':'+v;
 if(main||own)out+='<div class="tiles four">'+['gable','hip','shed','flat'].map(v=>h.tile('data-set="'+styleKey(v)+'"',cap(v),st.roof===v,h.roofTileIcons[v])).join('')+'</div>';
 else out+='<p class="note">Follows the main roof: '+h.esc(cap(st.roof)+(st.roof==='flat'?'':' · '+h.pitchText(st.pitch)))+'.</p>';
 if((main||own)&&st.roof!=='flat')out+=h.slider(main?'pitch':key('pitch'),'Steepness',st.pitch,{min:1,max:18,step:.5,fmt:h.pitchText,limits:['Low','Steep']});
 if(st.roof!=='flat')out+='<h3>'+(st.roof==='shed'?'Slope':'Ridge')+'</h3><div class="tiles two">'+[['length','Along the house'],['width','Across the house']].map(([a,t])=>h.tile('data-set="'+key('ridge')+':'+a+'"',t,st.ridge===a,h.ridgeIcon(a))).join('')+'</div>';
 if(main||own){out+='<h3>Overhangs</h3>'+h.slider(main?'eaveOverhang':key('eaveOverhang'),'Eaves',st.eaveOverhang,{min:0,max:60,step:1,limits:['None','5′']});
  if(st.roof!=='hip')out+=h.slider(main?'rakeOverhang':key('rakeOverhang'),st.roof==='flat'?'Ends':'Gable ends',st.rakeOverhang,{min:0,max:36,step:1,limits:['None','3′']});}
 return out+'</section>';
}
/** History words for a roof wing change. */
export function roofWingWords(shell,key,value,{pitchText,dim}){
 const m=/^wing:([^:]+):(\w+)$/.exec(key);if(!m)return null;const layout=roofWingLayout(shell),name=layout?roofWingLabel(layout,m[1]):'Roof';
 const field=m[2];if(field==='match')return name+(value?' → matches the main roof':' → its own roof');
 if(field==='ridge')return name+' ridge → '+(value==='length'?'along the house':'across the house');
 if(field==='roof')return name+' → '+value[0].toUpperCase()+value.slice(1);
 return name+' '+({pitch:'steepness',eaveOverhang:'eaves',rakeOverhang:'gable ends'}[field])+' → '+(field==='pitch'?pitchText(value):dim(value));
}
/** The receipt line when a wing's eaves or steepness had to be held so its eaves clear the ground. */
export function roofWingNote(notes,{pitchText,dim}){
 return notes.map(n=>{const field=n.key.split(':')[2];return field==='pitch'?'Wing steepness set to '+pitchText(n.to)+', the steepest that keeps its eaves above the ground':'Wing eaves set to '+dim(n.to)+', the most that keeps them above the ground';}).join('; ');
}
