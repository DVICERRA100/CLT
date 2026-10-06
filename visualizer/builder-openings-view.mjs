// Builder view: what the openings cost the panels and what holds each one up. Conceptual; nothing here is an engineered result.
import {styleShort} from './opening-styles.mjs';
const inch=v=>Math.round(v*1000)/1000;
/** One row per opening, then the panels that are machined, with their offcuts. dim/esc are the app's own formatters. */
export function openingsBuilderHTML(openings,model,{dim,esc,num}){
  if(!openings?.count)return '';
  const hosts={clt:'CLT wall',bearing_stud:'load-bearing stud wall',partition:'stud partition'};
  const rows=openings.list.map(o=>{
    const h=openings.headers.find(x=>x.openingId===o.id),what=h?(h.framing?'king and jack studs, flat framed header':h.ok?'glulam header '+inch(h.widthIn)+'″ × '+inch(h.depthIn)+'″ ('+(h.carries.length?'carries '+h.carries.map(c=>c==='roof'?'the roof':'floor '+c).join(' and '):'carries only its own wall')+')':'<strong>no header fits in the '+Math.round(h.headroomIn)+'″ above it</strong>'):'beam, no wall to cut';
    return '<li><span class="sku">'+esc(styleShort({kind:o.kind,style:o.style}))+'<small>floor '+o.level+' · '+(h?hosts[h.host]??h.host:'—')+'</small></span><span class="size">'+dim(o.widthIn)+' × '+dim(o.heightIn)+'</span><span class="note">'+what+'</span></li>';
  }).join('');
  const cuts=(model.pieces??[]).filter(p=>p.operations.some(o=>o.kind==='cutout')).map(p=>{
    const ops=p.operations.filter(o=>o.kind==='cutout'),offcuts=(model.cutouts??[]).filter(c=>c.pieceId===p.id);
    return '<li><span class="sku">'+esc(p.id)+'<small>ordered whole, machined</small></span><span class="note">'+ops.map(o=>(o.role==='header'?'header pocket ':o.openingKind.replace('_',' ')+' ')+dim(o.end-o.start)+' × '+dim(o.lengthEnd-o.lengthStart)+(o.shippingBaseIn?' (2½″ shipping base, field cut)':'')).join(', ')+'</span><span class="size">'+(offcuts.some(c=>c.reusablePotential)?'offcut kept':'')+'</span></li>';
  }).join('');
  return '<section class="builder-section parts"><h3>Openings</h3><dl class="result-facts"><dt>Openings</dt><dd>'+openings.count+'</dd><dt>Panels machined</dt><dd>'+openings.cutPieceIds.length+'</dd><dt>Taken out of the CLT</dt><dd>'+num(openings.cutoutFt2,1)+' ft²</dd><dt>Offcuts</dt><dd>'+num(openings.offcutFt2,1)+' ft²</dd><dt>Offcuts 12″ × 12″ or more</dt><dd>'+num(openings.reusableOffcutFt2,1)+' ft²</dd><dt>Headers</dt><dd>'+openings.glulamHeaderCount+' glulam · '+openings.framingHeaderCount+' framed</dd></dl>'
    +'<ul class="stock-list">'+rows+'</ul>'+(cuts?'<h4>Panels machined</h4><ul class="stock-list">'+cuts+'</ul>':'')
    +'<p class="metrics-note">Header sizes are conceptual: basic mechanics for the strip of floor and roof the wall carries, with 24F-V4 reference values. They are not an engineered design. Offcuts are not credited against the purchase. The panel around each opening, bearing and connections are not checked, and cutting wall panels is not covered by ESR-5053. Sterling machines openings from the whole panel and coordinates them in shop drawings; the preferred 1″ bit leaves rounded inside corners.</p></section>';
}
