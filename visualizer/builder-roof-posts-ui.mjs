// The card for the roof's own framing (hip-framing.mjs) and the owner's choices for a post where roof lines meet:
// hold that point up with a room wall instead (the wall carries that point, built as its look: studs or CLT), or move
// the post a short way along the ridge. Plain words for the homeowner; sizes are placeholders and say so.
import {roofPostSites,ROOF_POST_SHIFT_MIN_IN} from './hip-framing.mjs';
import {applyBuilderCommand} from './builder-model.mjs';

const cache=new WeakMap();
/** Where each post where roof lines meet may stand (hip-framing.mjs roofPostSites), cached per project object. */
export function postSitesFor(project,catalog){let v=cache.get(project);if(!v){v=roofPostSites(project,catalog);cache.set(project,v);}return v;}
const NUMBERS=['no','one','two','three','four','five','six','seven','eight'];
/** "the ridge and two hips": the roof lines a post holds up, in words. */
export function holdsWords(roles){
  const n={};for(const r of roles)n[r]=(n[r]??0)+1;
  const one={ridge:'the ridge',hip:'a hip',valley:'a valley'},many={ridge:'ridges',hip:'hips',valley:'valleys'};
  const parts=['ridge','hip','valley'].filter(k=>n[k]).map(k=>n[k]===1?one[k]:(NUMBERS[n[k]]??n[k])+' '+many[k]);
  return parts.length>1?parts.slice(0,-1).join(', ')+' and '+parts.at(-1):parts[0]??'the roof';
}
function wallName(project,level,id){
  const f=project.architecture.floors.find(x=>x.level===level),w=f?.walls.find(x=>x.id===id),names=(w?.roomIds??[]).map(r=>f.rooms.find(x=>x.id===r)?.name).filter(Boolean);
  return names.length?'The '+names.join(' / ')+' wall':'A room wall';
}
const NAMES={hip:'Hip beam',valley:'Valley beam',ridge:'Ridge beam',post:'Roof post'};
const TOPS={ridge_beam:'the ridge beam it hangs from',post:'a post where the valleys meet',wall:'a room wall where the valleys meet',beam:'the beam it meets'};

/** The card for a hip, valley or ridge beam or a post where roof lines meet. part is the selected member. */
export function roofFramingCardHTML({part,project,built,catalog,close='',details='',dim,esc}){
  const h=built?.quantities?.timber?.hipFraming,id=part.pieceId??part.id,item=h?.items.find(x=>x.id===id);
  const size=item?dim(item.widthIn)+' × '+dim(item.depthIn):'',actions=details?'<div class="menu-actions"><span class="push"></span>'+details+'</div>':'';
  let html='<header><strong>'+NAMES[part.hipRole]+'</strong>'+(size?'<small>'+esc(size)+'</small>':'')+close+'</header>';
  const sizeNote=(item?.sizeStatus==='preliminary'?'Sized for the roof it carries (preliminary).':'Placeholder size: needs design.')+' An engineer sizes it and designs where it meets the rest of the roof.';
  if(part.hipRole!=='post'){
    const what={hip:'Holds up the roof panels along a hip, from the corner of the outside walls up to where the hips meet.',
      valley:'Holds up the roof panels where two roofs meet, from the outside wall up to '+(TOPS[item?.restsTop]??'where the roof lines meet')+'.',
      ridge:'Holds up the roof panels along the ridge, between the points where the roof lines meet.'}[part.hipRole];
    return html+'<p class="menu-note">'+esc(what)+' Placed by the app; it follows the roof when you change it.</p><p class="menu-note">'+esc(sizeNote)+'</p>'+actions;
  }
  if(item?.at==='hip_end')return html+'<p class="menu-note">Built into the stud corner of the outside walls, under the low end of a hip. Placed by the app.</p><p class="menu-note">'+esc(sizeNote)+'</p>'+actions;
  const site=postSitesFor(project,catalog).find(s=>s.id===id);
  if(!site)return html+'<p class="menu-note">Holds up the roof where its lines meet. Placed by the app.</p><p class="menu-note">'+esc(sizeNote)+'</p>'+actions;
  html+='<p class="menu-note">Holds up '+esc(holdsWords(site.holds))+' where they meet'+(site.room?', standing in '+(/^Room \d+$/.test(site.room)?'':'the ')+esc(site.room):'')+'. Placed by the app.</p>';
  if(site.ignored)html+='<div class="stair-fix" role="status"><p class="menu-note"><strong>Back where the roof lines meet.</strong> Your earlier choice for this post no longer fits the house.</p><div class="button-row"><button data-roof-post="reset">Forget that choice</button></div></div>';
  // A wall instead of the post: one under it now, or one crossing the ridge within reach (the post moves there).
  const under=site.wallsUnder[0],along=site.wallsAlong[0];
  html+='<p class="mini-label">Held up by</p><div class="segmented card-switch" role="group" aria-label="Held up by"><button aria-pressed="true">Post</button><button data-roof-post="wall" aria-pressed="false"'+(under||along?'':' disabled title="No room wall runs under it or across the ridge near it"')+'>Wall</button></div>';
  html+='<p class="menu-note">'+esc(under?wallName(project,site.level,under)+' runs under it: pick Wall and that wall holds up the roof here instead, built as its look.':
    along?wallName(project,site.level,along.wallId)+' crosses the ridge '+dim(along.shiftIn)+' along: pick Wall and the roof rests on that wall there instead, built as its look.':
    'Draw a room wall under it to hold up the roof here instead.')+'</p>';
  if(site.along&&site.maxShiftIn>=ROOF_POST_SHIFT_MIN_IN){
    html+='<p class="mini-label">Move along the ridge · '+(site.shiftIn?esc(dim(site.shiftIn))+' from where the lines meet':'where the lines meet')+'</p><input type="range" data-roof-post-shift="'+esc(id)+'" min="0" max="'+site.maxShiftIn+'" step="1" value="'+site.shiftIn+'" aria-label="Move the post along the ridge, up to '+esc(dim(site.maxShiftIn))+'">';
    if(site.shiftIn)html+='<p class="menu-note">The ridge now reaches past the post to where the roof lines meet; its size needs design.</p><div class="menu-actions"><button type="button" class="text-button" data-roof-post="reset">Back to where the lines meet</button></div>';
  }else html+='<p class="menu-note">'+(site.along?'The ridge is too short to move it along.':'It stands where the hips meet at the top, so it can’t move along a ridge.')+'</p>';
  return html+'<p class="menu-note">'+esc(sizeNote)+'</p>'+actions;
}

/** On a room wall's card: the points where roof lines meet that this wall holds up instead of a post. */
export function roofPostWallHTML({wall,kind,project,catalog,esc}){
  if(kind==='exterior'||wall.open||!project.roofPosts)return '';
  const mine=postSitesFor(project,catalog).filter(s=>s.wallId===wall.id);if(!mine.length)return '';
  const how=mine.some(s=>s.wallConstruction==='framed')?' Studs or a post built into the wall carry that point; their size needs design.':' The CLT wall carries that point; its bearing needs design.';
  return '<p class="menu-note">Also holds up the roof where its lines meet, in place of a post.'+how+'</p><div class="button-row">'+mine.map(s=>'<button data-roof-post="reset:'+esc(s.id)+'">Put the post back</button>').join('')+'</div>';
}

/**
 * The command for an owner's choice: 'wall' (a room wall takes over that point), 'reset'
 * (the post goes back), or a number of inches along the ridge. {command, label, select} or an Error in words.
 */
export function roofPostCommand(project,catalog,id,choice){
  const site=postSitesFor(project,catalog).find(s=>s.id===id),level=project.architecture.floors.length;if(!site)throw Error('This post is no longer in the house.');
  if(choice==='reset')return {command:{type:'setRoofPost',level,id,choice:null},label:'Put the roof post back'};
  if(choice==='wall'){
    const under=site.wallsUnder[0],along=site.wallsAlong[0],wallId=under??along?.wallId;if(!wallId)throw Error('No room wall runs under this post or across the ridge near it. Draw one, then pick Wall.');
    const shiftIn=under?site.shiftIn:along.shiftIn;
    return {command:{type:'setRoofPost',level,id,choice:{wallId,...(shiftIn?{shiftIn}:{})}},label:'A wall holds up the roof there now',select:{kind:'wall',id:wallId,level}};
  }
  const shiftIn=Math.round(Number(choice));if(!Number.isFinite(shiftIn))throw Error('Choose a place along the ridge.');
  if(shiftIn<ROOF_POST_SHIFT_MIN_IN)return site.shiftIn?{command:{type:'setRoofPost',level,id,choice:null},label:'Put the roof post back'}:null;
  const command={type:'setRoofPost',level,id,choice:{shiftIn}},trial=roofPostSites(applyBuilderCommand(project,command),catalog).find(s=>s.id===id);
  if(!trial||trial.ignored)throw Error('The post can’t stand there: it would be over the stairwell or outside the walls.');
  return {command,label:'Moved the roof post along the ridge'};
}
