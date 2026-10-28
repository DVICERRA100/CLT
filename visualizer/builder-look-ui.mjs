// The Look step: picture tiles and colour swatches, no paragraphs. Hovering one shows it on the 3D house before it is picked.
import {CLADDING,ROOFING,POSTS,RAILS,PALETTES,wallPalette,lookNames} from './builder-look.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// A small sample of the surface in the colour it has now, so the tile shows what you would get.
const pic=(kind,hex)=>'<span class="look-pic" data-pic="'+kind+'" style="--tint:'+esc(hex)+'" aria-hidden="true"></span>';
const sv=body=>'<svg viewBox="0 0 40 26" aria-hidden="true">'+body+'</svg>';
const POST_ICONS={
 square:sv('<path d="M17 3h6v17h-6zM14 20h12v3H14z"/>'),
 round:sv('<path d="M17.5 3h5v15h-5zM15 18h10v2H15zM13.5 20h13v3h-13z"/>'),
 tapered:sv('<path d="M17 3h6l1.6 11H15.4zM12.5 14h15v3h-15zM11 17h18v6H11z"/>'),
};
const RAIL_ICONS={
 none:sv('<path d="M3 22h34" stroke-dasharray="2.5 2.5"/>'),
 simple:sv('<path d="M3 8h34M3 15h34M3 21h34M5 6v17M20 6v17M35 6v17"/>'),
 picket:sv('<path d="M3 8h34M3 21h34M5 6v17M35 6v17M10 8v13M15 8v13M20 8v13M25 8v13M30 8v13"/>'),
 cable:sv('<path d="M3 7h34M5 5v18M35 5v18M5 11h30M5 14h30M5 17h30M5 20h30"/>'),
};
// A labelled row of round swatches; the current colour's name sits beside the label.
function swatches(label,spec,list,current){
 const now=list.find(c=>c.hex===current.toLowerCase());
 return '<p class="mini-label look-label">'+esc(label)+'<span>'+esc(now?.name??'Custom')+'</span></p><div class="swatches" role="group" aria-label="'+esc(label)+'">'+
  list.map(c=>'<button type="button" class="swatch" data-look="'+spec+':'+c.hex+'" aria-pressed="'+(c.hex===current.toLowerCase())+'" aria-label="'+esc(c.name)+'" title="'+esc(c.name)+'" style="--sw:'+c.hex+'"></button>').join('')+'</div>';
}
/**
 * "Finishes" for the design package: what the owner picked and how much of each, measured from the 3D model before waste.
 * Separate from the Sterling panels; no brands, no prices.
 */
export function finishesHTML(look,q){
 const names=lookNames(look),n1=v=>v.toLocaleString(undefined,{maximumFractionDigits:0}),row=(what,choice,amount)=>'<tr><td>'+esc(what)+'</td><td>'+esc(choice)+'</td><td class="num">'+esc(amount)+'</td></tr>';
 return '<section><h2>Finishes</h2><table><thead><tr><th>Part of the house</th><th>Your choice</th><th class="num">Amount</th></tr></thead><tbody>'+
  row('Outside walls',names.wall,n1(q.cladding.areaFt2)+' ft²')+row('Roof',names.roof,n1(q.roof.areaFt2)+' ft²')+
  row('Trim',names.trim,n1(q.trim.lengthFt)+' ft')+row('Doors',names.door,'')+row('Window frames',names.windowFrame,'')+
  (q.porchPosts.count?row('Porch posts',names.post,q.porchPosts.count+(q.porchPosts.count===1?' post':' posts')):'')+
  Object.entries(q.railing.byStyle??{}).filter(([,len])=>len>0).map(([st,len])=>row('Railing',lookNames({...look,rail:st}).rail,n1(len)+' ft')).join('')+
  '</tbody></table><p class="note">Measured from the 3D model, before any waste. Outside walls are net of doors and windows; trim is corner boards, roof edges and door and window casings. These are separate from the Sterling CLT panels above.</p></section>';
}
/**
 * @param look the owner's look (lookOf)
 * @param features {posts,edges,porches,balconies}: whether the house has porch posts, an open porch or balcony edge to rail,
 *   and how many of those are porches at the ground and how many are balconies
 * @param tile the step panel's tile helper (attr,label,pressed,icon)
 */
export function lookStepHTML({look,features,tile}){
 const wallList=wallPalette(look.wall.kind);
 let h='<h2>Look</h2><h3>Walls</h3><div class="tiles two look-tiles">'+CLADDING.map(c=>tile('data-look="wall.kind:'+c.id+'"',c.name,look.wall.kind===c.id,pic(c.id,look.wall.color))).join('')+'</div>'+
  swatches('Colour','wall.color',wallList,look.wall.color);
 h+='<h3>Roof</h3><div class="tiles three look-tiles">'+ROOFING.map(r=>tile('data-look="roof.kind:'+r.id+'"',r.name,look.roof.kind===r.id,pic(r.id,look.roof.color))).join('')+'</div>'+
  swatches('Colour','roof.color',PALETTES.roof,look.roof.color);
 h+='<h3>Trim and doors</h3>'+swatches('Trim','trim',PALETTES.trim,look.trim)+swatches('Doors','door',PALETTES.door,look.door)+swatches('Window frames','windowFrame',PALETTES.frame,look.windowFrame);
 // Posts and railings are chosen here whether or not the house has them yet; the labels say when nothing shows.
 const aside=text=>text?'<span>'+esc(text)+'</span>':'';
 h+='<h3>Porch'+(features.edges?'':' <small class="look-aside">shows once you add one</small>')+'</h3>'+
  '<p class="mini-label look-label">Posts'+aside(features.edges&&!features.posts?'none needed on this porch':'')+'</p><div class="tiles three">'+POSTS.map(p=>tile('data-look="post:'+p.id+'"',p.name,look.post===p.id,POST_ICONS[p.id])).join('')+'</div>'+
  '<p class="mini-label look-label">Balcony railing'+aside(features.edges&&!features.balconies?'no balcony yet':'')+'</p><div class="tiles four">'+RAILS.map(r=>tile('data-look="rail:'+r.id+'"',r.name,look.rail===r.id,RAIL_ICONS[r.id])).join('')+'</div>'+
  '<p class="mini-label look-label">Porch railing'+aside(features.edges&&!features.porches?'no porch at the ground yet':'along a porch at the ground')+'</p><div class="tiles four">'+RAILS.map(r=>tile('data-look="porchRail:'+r.id+'"',r.name,look.porchRail===r.id,RAIL_ICONS[r.id])).join('')+'</div>';
 return h;
}
