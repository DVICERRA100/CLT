// Size guidance: where along a slider the house needs fewer Sterling panels, found by building it.
// sweepSlider samples a slider: every step near the current value, a coarse pass over the reachable
// range, then bisection wherever two samples differ, so each panel-count cliff is located to the
// slider's own step. sliderGuidance turns the samples into "round down" (the nearest size that needs
// fewer panels) and "round up" (the largest size at the same panels). Panel counts are what the person
// sees; purchased CLT volume decides "same". No prices exist.
const EPS=1e-6,VOLUME_TOL_IN3=1;

/** Inches (or pitch units) either side of the thumb sampled at every step. */
export const nearReach=spec=>spec.unit==='pitch'?2:12;
const lattice=(spec,k)=>Math.round((spec.value+k*spec.step)*1e6)/1e6;
const differ=(a,b)=>a.buildable!==b.buildable||a.panels!==b.panels||Math.abs((a.volume??0)-(b.volume??0))>VOLUME_TOL_IN3;

// Samples on the slider's step lattice through the current value, within reach, at most `budget` builds.
function sampler(spec,evaluate,budget){
 const lo=Math.max(spec.min,spec.value-spec.reach),hi=Math.min(spec.max,spec.value+spec.reach);
 const kLo=Math.ceil((lo-spec.value)/spec.step-EPS),kHi=Math.floor((hi-spec.value)/spec.step+EPS),seen=new Map();
 const state={kLo,kHi,seen,evaluated:0,cut:false};
 state.run=k=>{
  if(k<kLo||k>kHi||seen.has(k))return true;if(state.evaluated>=budget){state.cut=true;return false;}state.evaluated++;
  const value=lattice(spec,k);let r;try{r=evaluate(value);}catch{r={panels:null,volume:null,buildable:false};}
  // A value the solver had no time to try stays unknown (null), never unbuildable.
  seen.set(k,{value,panels:r.panels??null,volume:r.volume??null,buildable:r.buildable===undefined?false:r.buildable});return true;
 };
 // Bisect every pair of neighbouring samples in [a, b] that differ until they are one step apart.
 state.pin=(a,b)=>{
  for(;;){
   const ks=[...seen.keys()].filter(k=>k>=a&&k<=b).sort((x,y)=>x-y);let gap=null;
   for(let i=1;i<ks.length&&!gap;i++)if(ks[i]-ks[i-1]>1&&differ(seen.get(ks[i-1]),seen.get(ks[i])))gap=[ks[i-1],ks[i]];
   if(!gap)return true;if(!state.run(Math.floor((gap[0]+gap[1])/2)))return false;
  }
 };
 state.result=complete=>({points:[...seen.keys()].sort((a,b)=>a-b).map(k=>seen.get(k)),evaluated:state.evaluated,complete:complete&&!state.cut,near:nearReach(spec),step:spec.step});
 return state;
}

/**
 * Sample one slider across its reach for the builder view's track. evaluate(value) returns {panels, volume, buildable};
 * it is called at most `budget` times: every step near the thumb, a coarse pass, then bisection nearest the thumb first.
 */
export function sweepSlider(spec,evaluate,{budget=48,coarse=12}={}){
 const s=sampler(spec,evaluate,budget),near=Math.floor(nearReach(spec)/spec.step+EPS);
 s.run(0);for(let d=1;d<=near;d++){if(!s.run(d)||!s.run(-d))break;}
 for(let i=0;i<=coarse;i++)if(!s.run(Math.round(s.kLo+(s.kHi-s.kLo)*i/coarse)))break;
 return s.result(s.pin(s.kLo,s.kHi));
}

/**
 * Only what rounding needs, in far fewer builds: from the thumb, step outward in doubling strides until the house
 * changes (upward) or needs fewer panels (downward), then bisect every change in between to the slider's step.
 */
export function roundSlider(spec,evaluate,{budget=32}={}){
 const s=sampler(spec,evaluate,budget);s.run(0);const current=s.seen.get(0);
 if(!current?.buildable)return s.result(true);
 const side=(dir,found)=>{
  let last=0;
  for(let stride=1;;stride*=2){
   const k=dir>0?Math.min(s.kHi,last+stride):Math.max(s.kLo,last-stride);
   if(k===last)return true;if(!s.run(k))return false;
   // Whenever a stride lands on a different house, every change inside it is pinned, so a one-step dip is not jumped over.
   const [a,b]=dir>0?[last,k]:[k,last];
   if(differ(s.seen.get(k),s.seen.get(last))&&!s.pin(a,b))return false;
   if([...s.seen].some(([j,p])=>j>=a&&j<=b&&j!==0&&found(p)))return true;
   last=k;
  }
 };
 const up=side(1,p=>differ(p,current)),down=side(-1,p=>p.buildable===true&&p.panels<current.panels);
 return s.result(up&&down);
}

const pointAt=(points,v)=>points.find(p=>Math.abs(p.value-v)<EPS)??null;

/**
 * Rounding a slider to whole panels, from sweepSlider's result.
 * round.down: the nearest smaller value that needs fewer panels, {value, panelsSaved}: the largest value at that lower
 *   count, so rounding down gives up as little as possible.
 * round.up: the largest value that needs the same panels as now, {value}: the panels already bought, used fully.
 * round.full: the current value is already that largest value.
 * Each is offered only where the samples pin the panel-count change to the slider's own step; otherwise null.
 * bands (builder view): [{from,to,rel}] with rel 'less' | 'same' | 'more' | 'blocked' against the current value.
 */
export function sliderGuidance(spec,sweep){
 const empty={current:null,bands:[],round:{down:null,up:null,full:false}};
 if(!sweep?.points?.length)return empty;
 const points=sweep.points.filter(p=>p.buildable!==null).sort((a,b)=>a.value-b.value),current=pointAt(points,spec.value);
 if(!current?.buildable)return {...empty,current};
 const rel=p=>!p.buildable||p.volume===null?'blocked':p.volume<current.volume-VOLUME_TOL_IN3?'less':p.volume>current.volume+VOLUME_TOL_IN3?'more':'same';
 const bands=points.map((p,i)=>({from:i?(points[i-1].value+p.value)/2:p.value,to:i<points.length-1?(p.value+points[i+1].value)/2:p.value,rel:rel(p)}));
 const adjacent=(a,b)=>Math.abs(Math.abs(b.value-a.value)-spec.step)<EPS;
 const same=p=>p.buildable&&p.panels===current.panels&&p.volume<=current.volume+VOLUME_TOL_IN3;
 let down=null,above=current;
 for(const p of points.filter(p=>p.value<spec.value-EPS).reverse()){
  if(p.buildable&&p.panels<current.panels){if(adjacent(p,above))down={value:p.value,panelsSaved:current.panels-p.panels};break;}
  // Between two samples that differ, the change is only known once they are one step apart.
  if(!adjacent(p,above)&&(p.panels!==above.panels||p.buildable!==above.buildable))break;
  above=p;
 }
 // With nothing sampled above, the current size is the largest only when it is the slider's end.
 const higher=points.filter(p=>p.value>spec.value+EPS);
 let up=current,known=higher.length>0||spec.value>=spec.max-EPS;
 for(const p of higher){
  if(same(p)){up=p;continue;}
  known=adjacent(up,p);break;
 }
 return {current,bands,round:{down,up:known?{value:up.value}:null,full:known&&up===current}};
}
