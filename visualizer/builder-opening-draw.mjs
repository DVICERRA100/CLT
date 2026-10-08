// How a styled door or window is drawn: frames, glass, leaves and handles in 3D, and the plan symbol (swing arcs for
// swinging doors and sashes, sliding panels with an arrow, glazing lines for fixed glass). Display only. Single,
// double, fixed and garage keep the drawing the app always had (builder-canvas.mjs); everything else is here.
//
// g is the geometry of the opening in its wall: along (0 or 1), lo/hi along the wall, a0/a1 across it (the wall's two
// faces), z0/z1 height, selected, inward (which way an outside wall's room lies, 0 for an inside wall) and swingSide.
const GLASS=0xa9d3e6,FRAME_LIGHT0=0xf1eee6,FRAME_DARK=0x4a4f55,WOOD0=0x8b5e3c;
export const boxMesh=(along,l0,l1,p0,p1,z0,z1)=>{
  const [x0,x1,y0,y1]=along===0?[l0,l1,p0,p1]:[p0,p1,l0,l1];
  return {vertices:[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],triangles:[[0,1,2],[0,2,3],[4,6,5],[4,7,6],[0,4,5],[0,5,1],[1,5,6],[1,6,2],[2,6,7],[2,7,3],[3,7,4],[3,4,0]]};
};
/** The 3D parts of a styled opening, as annotation items. */
export function styled3D(o,style,g){
  const {along,lo,hi,a0,a1,z0,z1,selected}=g,m=(a0+a1)/2,W=hi-lo,H=z1-z0,items=[];
  const edge=selected?0xe1743f:0x7d786c;
  // The owner's Look: door colour and window-frame colour (homeowner 3D only; g.colors is null elsewhere).
  const WOOD=g.colors?.door??WOOD0,FRAME_LIGHT=g.colors?.frame??FRAME_LIGHT0,SASH=g.colors?.frame??FRAME_DARK;
  const part=(l0,l1,p0,p1,b0,b1,color,opacity=1,edgeColor=edge,edgeOpacity=.55)=>{if(l1-l0>.01&&b1-b0>.01)items.push({...boxMesh(along,l0,l1,p0,p1,b0,b1),color,opacity,edgeColor,edgeOpacity});};
  const glass=(l0,l1,b0,b1,p0=m-.5,p1=m+.5)=>part(l0,l1,p0,p1,b0,b1,GLASS,.42,selected?0xe1743f:0xf6f2e6,.9);
  // A frame round the opening: jambs, head and sill, a little proud of both wall faces.
  const frame=(color,f,depth=1.4,sill=f)=>{part(lo,lo+f,m-depth,m+depth,z0,z1,color);part(hi-f,hi,m-depth,m+depth,z0,z1,color);part(lo+f,hi-f,m-depth,m+depth,z1-f,z1,color);if(sill>0)part(lo+f,hi-f,m-depth,m+depth,z0,z0+sill,color);};
  const mid=(lo+hi)/2;
  if(style==='sliding'){
    // Two glass panels in a dark frame: one slides in front of the other.
    frame(SASH,2.2,1.5,1.6);
    part(lo+2.2,mid+3,m-1.6,m-.2,z0+1.6,z1-2.2,GLASS,.42,selected?0xe1743f:0xf6f2e6,.9);part(mid-3,hi-2.2,m+.2,m+1.6,z0+1.6,z1-2.2,GLASS,.42,selected?0xe1743f:0xf6f2e6,.9);
    for(const [l0,l1,p0,p1] of [[lo+2.2,lo+3.8,m-1.8,m-.2],[mid+1.4,mid+3,m-1.8,m-.2],[mid-3,mid-1.4,m+.2,m+1.8],[hi-3.8,hi-2.2,m+.2,m+1.8]])part(l0,l1,p0,p1,z0+1.6,z1-2.2,SASH);
    part(mid-1.6,mid-.8,m+1.6,m+2.4,z0+H*.42,z0+H*.58,FRAME_DARK);
  }else if(style==='french'){
    // A pair of glazed leaves: stiles and rails round a grid of panes.
    for(const [l0,l1] of [[lo+1.2,mid-.4],[mid+.4,hi-1.2]]){
      const w=l1-l0,s=3.5;
      part(l0,l0+s,m-1,m+1,z0,z1,WOOD);part(l1-s,l1,m-1,m+1,z0,z1,WOOD);part(l0+s,l1-s,m-1,m+1,z1-s,z1,WOOD);part(l0+s,l1-s,m-1,m+1,z0,z0+5,WOOD);
      glass(l0+s,l1-s,z0+5,z1-s);
      const cx=(l0+l1)/2;part(cx-.5,cx+.5,m-1,m+1,z0+5,z1-s,WOOD,.95,edge,.3);
      for(let i=1;i<5;i++){const z=z0+5+(H-5-s)*i/5;part(l0+s,l1-s,m-1,m+1,z-.5,z+.5,WOOD,.95,edge,.3);}
    }
    part(lo,lo+1.2,m-1.3,m+1.3,z0,z1,WOOD);part(hi-1.2,hi,m-1.3,m+1.3,z0,z1,WOOD);part(lo,hi,m-1.3,m+1.3,z1-1.2,z1,WOOD);
  }else if(style==='casement'){
    // One sash that swings: frame, glass, and a handle on the side away from the hinge.
    frame(FRAME_LIGHT,2.2,1.4,2.2);glass(lo+2.2,hi-2.2,z0+2.2,z1-2.2);
    const free=o.hinge==='left'?hi-2.2:lo+2.2,sgn=o.hinge==='left'?-1:1;
    part(free+(sgn>0?0:-1.2),free+(sgn>0?1.2:0),m-1.8,m+1.8,z0+H*.4,z0+H*.4+3.6,FRAME_DARK);
    const hinge=o.hinge==='left'?lo+2.2:hi-2.2;part(hinge-.8,hinge+.8,m-1.5,m+1.5,z0+2.2,z1-2.2,FRAME_LIGHT,1,edge,.25);
  }else if(style==='double_hung'){
    // Two sashes that slide up and down: a meeting rail across the middle.
    frame(FRAME_LIGHT,2.2,1.4,2.8);glass(lo+2.2,hi-2.2,z0+2.8,z1-2.2);
    const zm=(z0+z1)/2;part(lo+2.2,hi-2.2,m-1.7,m+1.7,zm-1.1,zm+1.1,FRAME_LIGHT);
    part(mid-2.2,mid+2.2,m-1.9,m+1.9,zm+1.1,zm+1.9,FRAME_DARK);
    part(lo+2.2,lo+3.4,m-.9,m+.9,z0+2.8,z1-2.2,FRAME_LIGHT,1,edge,.2);part(hi-3.4,hi-2.2,m-.9,m+.9,z0+2.8,z1-2.2,FRAME_LIGHT,1,edge,.2);
  }else if(style==='picture'){
    // A large pane flanked by two narrow ones, in a slim frame.
    frame(FRAME_LIGHT,1.8,1.3,1.8);
    const inner=W-3.6,side=Math.max(8,inner*.17),a=lo+1.8,b=hi-1.8;
    glass(a,a+side,z0+1.8,z1-1.8);glass(a+side+2,b-side-2,z0+1.8,z1-1.8);glass(b-side,b,z0+1.8,z1-1.8);
    part(a+side,a+side+2,m-1.3,m+1.3,z0+1.8,z1-1.8,FRAME_LIGHT);part(b-side-2,b-side,m-1.3,m+1.3,z0+1.8,z1-1.8,FRAME_LIGHT);
  }
  return items;
}
/** The plan symbol of a styled opening: lines in plan coordinates, drawn over the wall. */
export function styledPlan(o,style,g){
  const {along,lo,hi,a0,a1,base,color,side,face,P}=g,items=[],W=hi-lo,mid=(lo+hi)/2;
  const line=(points,opacity=.95)=>items.push({points,color,opacity,depthTest:false});
  const arc=(hinge,dir,r,steps=16,opacity=.9)=>{const pts=[];for(let i=0;i<=steps;i++){const th=i/steps*Math.PI/2;pts.push(P(hinge+dir*r*Math.cos(th),face+side*r*Math.sin(th)));}line(pts,opacity);line([P(hinge,face),P(hinge,face+side*r)],opacity+.05);};
  const across=f=>a0+(a1-a0)*f;
  if(style==='sliding'){
    // Two panels in their tracks, and an arrow for the way the moving one slides.
    line([P(lo,across(.34)),P(mid+4,across(.34))]);line([P(mid-4,across(.66)),P(hi,across(.66))]);
    const v=face+side*7;line([P(mid-12,v),P(mid+12,v)],.8);line([P(mid+12,v),P(mid+7,v+3)],.8);line([P(mid+12,v),P(mid+7,v-3)],.8);
  }else if(style==='french'){
    // Two glazed leaves: each drawn as a double line with its swing arc.
    for(const [hinge,dir] of [[lo,1],[hi,-1]]){arc(hinge,dir,W/2);line([P(hinge+dir*1.6,face),P(hinge+dir*1.6,face+side*W/2)],.8);}
    line([P(mid-.5,across(.5)),P(mid+.5,across(.5))],.6);
  }else if(style==='casement'){
    // A glazing line, and a small arc for the sash that swings out.
    line([P(lo,across(.5)),P(hi,across(.5))]);
    const hingeAt=o.hinge==='left'?lo:hi,dir=o.hinge==='left'?1:-1;arc(hingeAt,dir,Math.min(W,30)*.8,12,.6);
  }else if(style==='double_hung'){
    // Two sashes one behind the other, with an up-and-down mark between them.
    line([P(lo,across(.35)),P(hi,across(.35))]);line([P(lo,across(.65)),P(hi,across(.65))]);
    line([P(mid,across(.2)),P(mid,across(.8))],.7);line([P(mid,across(.2)),P(mid-2.5,across(.32))],.7);line([P(mid,across(.2)),P(mid+2.5,across(.32))],.7);line([P(mid,across(.8)),P(mid-2.5,across(.68))],.7);line([P(mid,across(.8)),P(mid+2.5,across(.68))],.7);
  }else if(style==='picture'){
    // One wide pane, drawn heavier, with the two narrow side panes marked off.
    for(const f of [.42,.5,.58])line([P(lo,across(f)),P(hi,across(f))]);
    const side2=Math.max(8,(W-3.6)*.17);for(const u of [lo+1.8+side2,hi-1.8-side2])line([P(u,a0),P(u,a1)],.8);
  }
  return items;
}
